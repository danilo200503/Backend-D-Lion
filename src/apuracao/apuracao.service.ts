import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AnthropicService } from '../ai/services/anthropic.service';
import { IaUsoService } from '../ai/services/ia-uso.service';
import { CreateApuracaoDto } from './dto/create-apuracao.dto';
import { RecebimentosAntecipadosService } from '../recebimentos-antecipados/recebimentos-antecipados.service';
import { calcularAjusteRecebimentosAntecipados } from './utils/recebimentos-antecipados.util';
import { ParametrosFiscaisService } from '../parametros-fiscais/parametros-fiscais.service';
import { ParametrosApuracaoLucro, apurarLucro } from './utils/apuracao-lucro.util';
import { paraJson } from '../tax-engine/utils/json.util';
import { FaixaSimplesNacional, calcularSimplesNacional, resolverAnexoFatorR } from './utils/simples-nacional.util';

@Injectable()
export class ApuracaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly anthropicService: AnthropicService,
    private readonly iaUsoService: IaUsoService,
    private readonly parametrosFiscais: ParametrosFiscaisService,
    private readonly recebimentosAntecipados: RecebimentosAntecipadosService,
  ) {}

  async calcularECriar(companyId: string, criadoPorId: string, dto: CreateApuracaoDto) {
    if (dto.regimeTributario === 'SIMPLES_NACIONAL') {
      return this.calcularSimples(companyId, criadoPorId, dto);
    }

    return this.calcularPresumidoOuReal(companyId, criadoPorId, dto);
  }

  private async calcularSimples(companyId: string, criadoPorId: string, dto: CreateApuracaoDto) {
    if (!dto.anexoSimples) {
      throw new BadRequestException('Informe o anexo do Simples Nacional (I a V).');
    }

    if (!dto.receitaBrutaUltimos12Meses) {
      throw new BadRequestException('Informe a receita bruta acumulada dos últimos 12 meses (RBT12).');
    }

    const fatorR = resolverAnexoFatorR({
      anexo: dto.anexoSimples,
      receitaBrutaUltimos12Meses: dto.receitaBrutaUltimos12Meses,
      folhaSalarios12Meses: dto.folhaSalarios12Meses,
      limiar: (
        await this.parametrosFiscais.obterVigente<{ limiar: number }>('SIMPLES_FATOR_R', dto.competencia)
      ).dados.limiar,
    });

    const tabela = await this.parametrosFiscais.obterVigente<{ faixas: FaixaSimplesNacional[]; limiteAnual: number }>(
      `SIMPLES_ANEXO_${fatorR.anexoEfetivo}`,
      dto.competencia,
    );

    // Ajuste opcional da receita do mês por recebimentos antecipados de clientes
    let ajusteAdiantamentos: ReturnType<typeof calcularAjusteRecebimentosAntecipados> | undefined;
    if (dto.ajustarRecebimentosAntecipados) {
      const recebimentos = await this.recebimentosAntecipados.listarParaApuracao(companyId, dto.clienteId);
      ajusteAdiantamentos = calcularAjusteRecebimentosAntecipados({
        competencia: dto.competencia,
        regime: dto.regimeReconhecimento ?? 'COMPETENCIA',
        receitaInformada: dto.receitaBrutaPeriodo,
        recebimentos,
      });
    }
    const receitaDoMes = ajusteAdiantamentos?.receitaAjustada ?? dto.receitaBrutaPeriodo;

    let resultado: ReturnType<typeof calcularSimplesNacional>;
    try {
      resultado = calcularSimplesNacional({
        anexo: fatorR.anexoEfetivo,
        receitaBrutaUltimos12Meses: dto.receitaBrutaUltimos12Meses,
        receitaBrutaDoMes: receitaDoMes,
        faixas: tabela.dados.faixas,
        limiteAnual: tabela.dados.limiteAnual,
      });
    } catch (erro) {
      throw new BadRequestException((erro as Error).message);
    }

    return this.prisma.apuracao.create({
      data: {
        companyId,
        criadoPorId,
        clienteId: dto.clienteId,
        competencia: dto.competencia,
        regimeTributario: dto.regimeTributario,
        receitaBrutaPeriodo: dto.receitaBrutaPeriodo,
        totalDebitos: resultado.valorDevido,
        totalCreditos: 0,
        valorApurado: resultado.valorDevido,
        detalhamento: this.comoJson({
          anexo: dto.anexoSimples,
          anexoAplicado: fatorR.anexoEfetivo,
          fatorR: fatorR.aplicado ? { valor: fatorR.fatorR, folhaSalarios12Meses: dto.folhaSalarios12Meses } : undefined,
          receitaBrutaUltimos12Meses: dto.receitaBrutaUltimos12Meses,
          recebimentosAntecipados: ajusteAdiantamentos,
          aliquotaEfetivaPercentual: resultado.aliquotaEfetiva,
          faixaUtilizada: resultado.faixaUtilizada,
          memoriaDeCalculo: {
            formula: 'aliquotaEfetiva = (RBT12 × aliquotaNominal − parcelaDeduzir) ÷ RBT12; valor = aliquotaEfetiva × receitaDoMes',
            aliquotaNominal: resultado.aliquotaNominal,
            parcelaDeduzir: resultado.parcelaDeduzir,
            tabela: {
              fonte: tabela.fonte,
              vigenciaInicio: tabela.vigenciaInicio,
              origem: tabela.origem,
              statusConferencia: tabela.statusConferencia,
            },
          },
          metodologia:
            'Cálculo baseado na tabela oficial do Simples Nacional (LC 123/2006, alterada pela LC 155/2016). Valores de referência — confirme sempre no PGDAS-D oficial antes de recolher.',
        }),
      },
    });
  }

  /** Converte um objeto tipado para JSON aceito pelo Prisma (remove undefined e interfaces sem index signature). */
  private comoJson(valor: unknown): Prisma.InputJsonObject {
    return JSON.parse(JSON.stringify(valor)) as Prisma.InputJsonObject;
  }

  private async calcularPresumidoOuReal(companyId: string, criadoPorId: string, dto: CreateApuracaoDto) {
    const regime = dto.regimeTributario as 'LUCRO_PRESUMIDO' | 'LUCRO_REAL';
    const temDetalhe =
      (regime === 'LUCRO_PRESUMIDO' && dto.receitasPorAtividade && Object.values(dto.receitasPorAtividade).some((v) => v > 0)) ||
      (regime === 'LUCRO_REAL' && dto.lucroContabil !== undefined);

    // Modo simplificado (compatível com o formulário antigo): só débitos e créditos totais.
    if (!temDetalhe) {
      if (dto.totalDebitos === undefined || dto.totalCreditos === undefined) {
        throw new BadRequestException(
          regime === 'LUCRO_PRESUMIDO'
            ? 'Informe a receita bruta do trimestre por tipo de atividade (ou os totais de débitos e créditos).'
            : 'Informe o lucro contábil do período (ou os totais de débitos e créditos).',
        );
      }
      const valorApurado = Math.max(0, dto.totalDebitos - dto.totalCreditos);
      return this.prisma.apuracao.create({
        data: {
          companyId, criadoPorId, clienteId: dto.clienteId, competencia: dto.competencia, regimeTributario: dto.regimeTributario,
          receitaBrutaPeriodo: dto.receitaBrutaPeriodo, totalDebitos: dto.totalDebitos, totalCreditos: dto.totalCreditos, valorApurado,
          detalhamento: { metodologia: 'Cálculo simplificado por débito e crédito (débitos informados menos créditos informados). Não substitui a apuração completa — valide com um contador.' },
        },
      });
    }

    const c = dto.competencia;
    const [irpjCsll, presuncao, compensacao, pisCofins] = await Promise.all([
      this.parametrosFiscais.obterVigente<ParametrosApuracaoLucro['irpjCsll']>('IRPJ_CSLL', c),
      this.parametrosFiscais.obterVigente<ParametrosApuracaoLucro['presuncao']>('LUCRO_PRESUMIDO_PRESUNCAO', c),
      this.parametrosFiscais.obterVigente<{ limitePercentual: number }>('LUCRO_REAL_COMPENSACAO', c),
      this.parametrosFiscais.obterVigente<ParametrosApuracaoLucro['pisCofins']>('PIS_COFINS_REGIMES', c),
    ]);
    const n = (v: number | undefined): number => v ?? 0;
    const resultado = apurarLucro(
      {
        regime, receitaBrutaMes: dto.receitaBrutaPeriodo, devolucoesCancelamentos: n(dto.devolucoesCancelamentos),
        icmsDebitos: n(dto.icmsDebitos), icmsCreditos: n(dto.icmsCreditos), ipiDebitos: n(dto.ipiDebitos), ipiCreditos: n(dto.ipiCreditos),
        issDevido: n(dto.issDevido), pisCreditos: n(dto.pisCreditos), cofinsCreditos: n(dto.cofinsCreditos),
        retencaoIrrf: n(dto.retencaoIrrf), retencaoCsll: n(dto.retencaoCsll), retencaoPis: n(dto.retencaoPis), retencaoCofins: n(dto.retencaoCofins), retencaoIss: n(dto.retencaoIss),
        receitasPorAtividade: dto.receitasPorAtividade ?? {}, outrosAcrescimos: n(dto.outrosAcrescimos),
        modalidadeLucroReal: dto.modalidadeLucroReal ?? 'TRIMESTRAL', mesesAcumulados: n(dto.mesesAcumulados) || 3, lucroContabil: n(dto.lucroContabil),
        adicoes: dto.adicoes ?? [], exclusoes: dto.exclusoes ?? [], prejuizoFiscalAnterior: n(dto.prejuizoFiscalAnterior),
        baseNegativaCsllAnterior: n(dto.baseNegativaCsllAnterior), estimativaIrpjPaga: n(dto.estimativaIrpjPaga), estimativaCsllPaga: n(dto.estimativaCsllPaga),
      },
      { irpjCsll: irpjCsll.dados, presuncao: presuncao.dados, limiteCompensacaoPercentual: compensacao.dados.limitePercentual, pisCofins: pisCofins.dados },
    );

    const pendentes = [irpjCsll, presuncao, compensacao, pisCofins].filter((p) => p.statusConferencia !== 'CONFERIDO');
    const alertas = [...resultado.alertas];
    if (pendentes.length > 0) alertas.push('Há parâmetros fiscais usados neste cálculo ainda pendentes de conferência por contador.');

    return this.prisma.apuracao.create({
      data: {
        companyId, criadoPorId, clienteId: dto.clienteId, competencia: dto.competencia, regimeTributario: dto.regimeTributario,
        receitaBrutaPeriodo: dto.receitaBrutaPeriodo,
        totalDebitos: resultado.totalDebitos.toNumber(), totalCreditos: resultado.totalCreditos.toNumber(), valorApurado: resultado.valorApurado.toNumber(),
        detalhamento: this.comoJson(
          paraJson({
            metodologia: regime === 'LUCRO_PRESUMIDO'
              ? 'Lucro Presumido: IRPJ/CSLL sobre a presunção da receita do trimestre; PIS/COFINS cumulativos; ICMS, IPI e ISS conforme valores informados.'
              : 'Lucro Real: e-LALUR/e-LACS com adições, exclusões e compensação limitada; PIS/COFINS não cumulativos; ICMS, IPI e ISS conforme valores informados.',
            tributos: resultado.linhas, memoriaDeCalculoRenda: resultado.passos, alertas,
            parametros: { irpjCsll: irpjCsll.dados, presuncao: presuncao.dados, compensacao: compensacao.dados, pisCofins: pisCofins.dados, fontes: [irpjCsll.fonte, presuncao.fonte, compensacao.fonte, pisCofins.fonte] },
            renda: resultado.renda,
          }),
        ),
      },
    });
  }

  async listar(companyId: string) {
    return this.prisma.apuracao.findMany({
      where: { companyId },
      include: { cliente: true },
      orderBy: { competencia: 'desc' },
    });
  }

  async buscarPorId(companyId: string, id: string) {
    const apuracao = await this.prisma.apuracao.findFirst({
      where: { id, companyId },
      include: { cliente: true },
    });

    if (!apuracao) {
      throw new NotFoundException('Apuração não encontrada.');
    }

    return apuracao;
  }

  async remover(companyId: string, id: string): Promise<void> {
    await this.buscarPorId(companyId, id);
    await this.prisma.apuracao.delete({ where: { id } });
  }

  async explicarComIA(companyId: string, id: string): Promise<string> {
    const apuracao = await this.buscarPorId(companyId, id);
    await this.iaUsoService.verificarEIncrementarUso(companyId);

    const detalhamento = apuracao.detalhamento as Record<string, unknown> | null;

    const userPrompt = `Explique esta apuração fiscal para um contador, em linguagem clara, destacando como o valor foi calculado e se há algo que mereça atenção:

Competência: ${apuracao.competencia}
Regime tributário: ${apuracao.regimeTributario}
Receita bruta do período: R$ ${apuracao.receitaBrutaPeriodo?.toFixed(2) ?? 'não informada'}
Total de débitos: R$ ${apuracao.totalDebitos.toFixed(2)}
Total de créditos: R$ ${apuracao.totalCreditos.toFixed(2)}
Valor apurado a recolher: R$ ${apuracao.valorApurado.toFixed(2)}
Metodologia utilizada: ${(detalhamento?.metodologia as string) ?? 'não informada'}
${detalhamento?.aliquotaEfetivaPercentual ? `Alíquota efetiva aplicada: ${detalhamento.aliquotaEfetivaPercentual}%` : ''}`;

    const systemPrompt =
      'Você é um assistente que explica cálculos de apuração fiscal para contadores brasileiros. ' +
      'Use apenas os números fornecidos, sem inventar valores. Deixe claro que esta é uma apuração de apoio ' +
      'e que a validação final deve ser feita pelo contador responsável antes do recolhimento. ' +
      'Responda em português, no máximo 5 parágrafos curtos.';

    const explicacao = await this.anthropicService.gerarTexto(systemPrompt, userPrompt);

    await this.prisma.apuracao.update({
      where: { id },
      data: { explicacaoIA: explicacao },
    });

    return explicacao;
  }
}
