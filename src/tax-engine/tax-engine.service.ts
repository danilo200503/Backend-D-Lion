import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { DocumentoFiscalInput } from './contracts/documento-fiscal.input';
import { REGRAS_FISCAIS_REPOSITORIO, RegrasFiscaisRepositorio } from './contracts/regras-fiscais.contratos';
import { apurarConsumo } from './apuracao/consumo';
import { classificarCreditosIbsCbs, dividirSplitPorTributo } from './apuracao/creditos';
import { DocumentoApuravel, ResumoApuracaoJson, documentoApuravel, resumirParaApuracao } from './apuracao/tipos';
import { EntradaInvalidaError, MotorCalculoFiscal } from './engine/motor-calculo';
import { MotorRetencoes } from './retencoes/motor-retencoes';
import { REGRAS_RETENCAO_REPOSITORIO, RegrasRetencaoRepositorio } from './retencoes/retencoes.contratos';
import { Decimal, ZERO, dec } from './utils/decimal.util';
import { paraJson } from './utils/json.util';
import { serializarMemoria } from './utils/serializar-memoria.util';

const competenciaDe = (data: string): string => data.slice(0, 7);

@Injectable()
export class TaxEngineService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REGRAS_FISCAIS_REPOSITORIO) private readonly regras: RegrasFiscaisRepositorio,
    @Inject(REGRAS_RETENCAO_REPOSITORIO) private readonly regrasRetencao: RegrasRetencaoRepositorio,
  ) {}

  private async garantirCliente(companyId: string, clienteId: string): Promise<void> {
    const c = await this.prisma.cliente.findFirst({ where: { id: clienteId, companyId }, select: { id: true } });
    if (!c) throw new NotFoundException('Cliente não encontrado para a sua empresa.');
  }

  /** Calcula um documento (simulação) e, se pedido, grava-o e gera os créditos do art. 47. */
  async calcularDocumento(companyId: string, userId: string, p: { clienteId: string; direcao: 'SAIDA' | 'ENTRADA'; documento: DocumentoFiscalInput; persistir?: boolean }) {
    await this.garantirCliente(companyId, p.clienteId);
    let memoria;
    try {
      memoria = await new MotorCalculoFiscal(this.regras).calcular(p.documento);
    } catch (e) {
      if (e instanceof EntradaInvalidaError) throw new BadRequestException(e.message);
      throw e;
    }
    const serializada = serializarMemoria(memoria);
    if (!p.persistir) return { persistido: false, memoria: serializada };

    const doc = p.documento;
    const dataFg = doc.dataFatoGerador ?? doc.dataEmissao;
    const status = doc.financeiro.splitPayment?.statusLiquidacao ?? doc.financeiro.statusLiquidacao;
    const valorTotal = memoria.consolidado.valorTotalDocumento;
    const totais: Record<string, string> = {};
    for (const t of memoria.consolidado.porTributo) totais[`${t.regime}:${t.tributo}`] = t.valorCalculado.toString();

    const gravado = await this.prisma.documentoCalculado.create({
      data: {
        companyId, clienteId: p.clienteId, direcao: p.direcao, modelo: doc.modelo,
        dataFatoGerador: new Date(`${dataFg}T00:00:00Z`), competencia: competenciaDe(dataFg),
        modoCalculo: memoria.modoCalculo, statusLiquidacao: status,
        dataLiquidacao: doc.financeiro.splitPayment?.dataLiquidacao ? new Date(`${doc.financeiro.splitPayment.dataLiquidacao}T00:00:00Z`) : null,
        valorLiquidado: doc.financeiro.splitPayment?.valorLiquidado !== undefined ? dec(doc.financeiro.splitPayment.valorLiquidado).toString() : null,
        valorTotalDocumento: valorTotal.toString(),
        totais: totais as never,
        marcadores: paraJson(resumirParaApuracao(memoria)) as never,
        entrada: doc as never,
        memoria: serializada as never,
        criadoPorId: userId,
      },
    });

    if (p.direcao === 'ENTRADA' && memoria.modoCalculo !== 'ATUAL') {
      const apuravel = this.paraApuravel(gravado.id, p.direcao, gravado.competencia, dataFg, status, resumirParaApuracao(memoria));
      const creditos = classificarCreditosIbsCbs({
        documento: apuravel,
        valorTotalDocumento: valorTotal,
        liquidacao: {
          status: status as 'NAO_LIQUIDADO' | 'PARCIAL' | 'LIQUIDADO',
          valorLiquidado: doc.financeiro.splitPayment?.valorLiquidado !== undefined ? dec(doc.financeiro.splitPayment.valorLiquidado) : undefined,
          competencia: doc.financeiro.splitPayment?.dataLiquidacao ? competenciaDe(doc.financeiro.splitPayment.dataLiquidacao) : null,
          comprovada: !!doc.financeiro.splitPayment?.aplicavel || status === 'LIQUIDADO',
        },
      });
      for (const c of creditos) {
        await this.prisma.creditoIbsCbs.create({
          data: {
            companyId, clienteId: p.clienteId, documentoCalculadoId: gravado.id, tributo: c.tributo,
            valor: c.valor.toString(), valorApropriavel: c.valorApropriavel.toString(), status: c.status,
            motivo: c.motivo, dataLiquidacao: doc.financeiro.splitPayment?.dataLiquidacao ? new Date(`${doc.financeiro.splitPayment.dataLiquidacao}T00:00:00Z`) : null,
            competenciaApropriavel: c.competenciaApropriavel,
          },
        });
      }
    }
    return { persistido: true, id: gravado.id, memoria: serializada };
  }

  private paraApuravel(id: string, direcao: 'SAIDA' | 'ENTRADA', competencia: string, dataFg: string, statusLiquidacao: string, resumo: ResumoApuracaoJson): DocumentoApuravel {
    return documentoApuravel({ id, direcao, competencia, dataFatoGerador: dataFg, statusLiquidacao, resumo });
  }

  /** Apuração mensal dos tributos de consumo (legislação atual e Reforma), a partir dos documentos gravados. */
  async apurarCompetencia(companyId: string, p: { clienteId: string; competencia: string; regime?: 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO' | 'LUCRO_REAL' }) {
    await this.garantirCliente(companyId, p.clienteId);
    const regime = p.regime ?? 'LUCRO_PRESUMIDO';
    const docsDb = await this.prisma.documentoCalculado.findMany({ where: { companyId, clienteId: p.clienteId, competencia: p.competencia }, orderBy: { dataFatoGerador: 'asc' } });
    const docs = docsDb.map((d) => this.paraApuravel(d.id, d.direcao as 'SAIDA' | 'ENTRADA', d.competencia, d.dataFatoGerador.toISOString().slice(0, 10), d.statusLiquidacao, d.marcadores as unknown as ResumoApuracaoJson));

    const creditosDb = await this.prisma.creditoIbsCbs.findMany({ where: { companyId, clienteId: p.clienteId, documentoCalculadoId: { in: docsDb.map((d) => d.id) } } });
    const carteiras = await this.prisma.carteiraSaldoCredor.findMany({ where: { companyId, clienteId: p.clienteId, tipo: { in: ['CBS', 'IBS'] } } });
    const saldo = (t: string): Decimal => dec(carteiras.find((c) => c.tipo === t)?.saldo?.toString() ?? '0');

    // Split já retido: soma do IBS/CBS das notas de SAÍDA liquidadas (total) ou proporcionalmente (parcial)
    const split = { CBS: ZERO, IBS: ZERO };
    for (const d of docsDb) {
      if (d.direcao !== 'SAIDA') continue;
      const m = d.memoria as unknown as { splitPayment?: { valorARecolherNaLiquidacao?: string } | null };
      const retido = dec(m?.splitPayment?.valorARecolherNaLiquidacao ?? '0');
      if (retido.lte(ZERO)) continue;
      const t = d.totais as unknown as Record<string, string>;
      const cbs = dec(t['REFORMA:CBS'] ?? '0');
      const ibs = dec(t['REFORMA:IBS_UF'] ?? '0').plus(dec(t['REFORMA:IBS_MUNICIPIO'] ?? '0'));
      const parte = dividirSplitPorTributo({ CBS: cbs, IBS: ibs }, retido);
      split.CBS = split.CBS.plus(parte.CBS);
      split.IBS = split.IBS.plus(parte.IBS);
    }

    const linhas = apurarConsumo(docs, {
      creditaPisCofins: regime === 'LUCRO_REAL',
      creditaIcms: regime !== 'SIMPLES_NACIONAL',
      creditosIbsCbs: creditosDb.map((c) => ({ tributo: c.tributo as 'CBS' | 'IBS', valor: dec(c.valor.toString()), valorApropriavel: dec(c.valorApropriavel.toString()), status: c.status as never })),
      splitRetido: split,
      saldoCarteira: { CBS: saldo('CBS'), IBS: saldo('IBS') },
      retencoes: {},
      ibsCbsAtivo: Number(p.competencia.slice(0, 4)) >= 2026,
    });

    const soma = (regimeLinha: 'ATUAL' | 'REFORMA', campo: 'debitos' | 'creditos' | 'splitRetido' | 'saldoAPagar' | 'creditosAguardandoLiquidacao'): Decimal =>
      linhas.filter((l) => l.regime === regimeLinha).reduce((a, l) => a.plus(l[campo]), ZERO);
    const totalizador = (r: 'ATUAL' | 'REFORMA') => ({
      debitos: soma(r, 'debitos'), creditos: soma(r, 'creditos'), creditosAguardandoLiquidacao: soma(r, 'creditosAguardandoLiquidacao'),
      splitRetido: soma(r, 'splitRetido'), saldoAPagar: soma(r, 'saldoAPagar'),
    });
    const atual = totalizador('ATUAL');
    const reforma = totalizador('REFORMA');

    return paraJson({
      clienteId: p.clienteId, competencia: p.competencia, regime, documentos: docs.length,
      linhas,
      totais: { atual, reforma, consolidado: { debitos: atual.debitos.plus(reforma.debitos), creditos: atual.creditos.plus(reforma.creditos), splitRetido: reforma.splitRetido, saldoAPagar: atual.saldoAPagar.plus(reforma.saldoAPagar) } },
      creditosIbsCbs: creditosDb.map((c) => ({ documentoCalculadoId: c.documentoCalculadoId, tributo: c.tributo, valor: c.valor.toString(), valorApropriavel: c.valorApropriavel.toString(), status: c.status, motivo: c.motivo })),
      avisoLegal: 'Ferramenta de apoio: valide sempre com o contador responsável. Regras com status PENDENTE exigem conferência.',
    });
  }

  async calcularRetencao(entrada: Record<string, unknown>) {
    const e = entrada as Record<string, any>;
    const converter = {
      ...e,
      valorServico: dec(e.valorServico),
      desconto: e.desconto !== undefined ? dec(e.desconto) : undefined,
      deducaoMateriaisEquipamentos: e.deducaoMateriaisEquipamentos !== undefined ? dec(e.deducaoMateriaisEquipamentos) : undefined,
      deducaoMateriaisIss: e.deducaoMateriaisIss !== undefined ? dec(e.deducaoMateriaisIss) : undefined,
      valorPagamento: e.valorPagamento !== undefined ? dec(e.valorPagamento) : undefined,
      dataEmissao: new Date(`${e.dataEmissao}T00:00:00Z`),
      dataPagamento: e.dataPagamento ? new Date(`${e.dataPagamento}T00:00:00Z`) : null,
      cessaoMaoDeObraOuEmpreitada: !!e.cessaoMaoDeObraOuEmpreitada,
    };
    if (!e.valorServico || !e.dataEmissao || !e.prestador || !e.tomador) throw new BadRequestException('Informe valorServico, dataEmissao, prestador e tomador.');
    const resultados = await new MotorRetencoes(this.regrasRetencao, this.regras).calcular(converter as never);
    return paraJson(resultados);
  }

  async listarCarteiras(companyId: string, clienteId: string) {
    await this.garantirCliente(companyId, clienteId);
    const c = await this.prisma.carteiraSaldoCredor.findMany({ where: { companyId, clienteId } });
    return c.map((x) => ({ tipo: x.tipo, saldo: x.saldo.toString(), parcelasTotais: x.parcelasTotais }));
  }
}
