import { AVISO_LEGAL_MOTOR, CASAS_VALOR_FINAL, VERSAO_MOTOR } from '../constants/tax-engine.constants';
import { DocumentoFiscalInput, ItemFiscal } from '../contracts/documento-fiscal.input';
import {
  ConsolidadoCalculo,
  ConsolidadoTributo,
  LinhaCalculoTributo,
  MarcadoresItem,
  MemoriaCalculo,
  MemoriaItem,
  ResumoSplitPayment,
} from '../contracts/memoria-calculo.output';
import { RegrasFiscaisRepositorio } from '../contracts/regras-fiscais.contratos';
import { ModoCalculo } from '../contracts/tipos-comuns';
import { arredondarFinal, Decimal, dec, ratear, somar, ZERO, limitar } from '../utils/decimal.util';
import { dataCivilParaUtc } from '../utils/vigencia.util';
import { calcularDifal } from './atual/difal';
import { calcularIcmsProprio, temSt } from './atual/icms';
import { calcularIcmsSt } from './atual/icms-st';
import { calcularIpi } from './atual/ipi';
import { calcularIss } from './atual/iss';
import { calcularPisCofins, pisCofinsMonofasico } from './atual/pis-cofins';
import { ContextoItem, ValoresItem } from './contexto';
import { calcularIbsCbs } from './reforma/ibs-cbs';
import { calcularImpostoSeletivo } from './reforma/imposto-seletivo';

export class EntradaInvalidaError extends Error {
  constructor(mensagem: string) {
    super(mensagem);
    this.name = 'EntradaInvalidaError';
  }
}

const CST_ST_MARCADOR = ['10', '30', '60', '70', '90'];
const CSOSN_ST_MARCADOR = ['201', '202', '203', '500', '900'];

function marcadores(doc: DocumentoFiscalInput, item: ItemFiscal): MarcadoresItem {
  return {
    substituicaoTributaria: temSt(item.cstIcms, item.csosn) || (item.cstIcms !== undefined && CST_ST_MARCADOR.includes(item.cstIcms)) || (item.csosn !== undefined && CSOSN_ST_MARCADOR.includes(item.csosn)),
    monofasico: pisCofinsMonofasico(item.cstPis),
    exportacao: doc.operacao.exterior === 'EXPORTACAO' || item.cfop.startsWith('7'),
    devolucao: doc.operacao.tipo === 'DEVOLUCAO_VENDA' || doc.operacao.tipo === 'DEVOLUCAO_COMPRA',
  };
}

/** Rateia o total do documento entre os itens quando nenhum item traz o valor próprio. */
function distribuir(total: Decimal, itens: ItemFiscal[], brutos: Decimal[], campo: 'frete' | 'seguro' | 'outrasDespesas', alertas: string[]): Decimal[] {
  const temExplicito = itens.some((i) => i[campo] !== undefined && i[campo] !== null && i[campo] !== '');
  if (!temExplicito) return ratear(total, brutos);
  const porItem = itens.map((i) => dec(i[campo], 0, `item ${i.numero}.${campo}`));
  if (!somar(porItem).equals(total) && total.gt(ZERO)) alertas.push(`Rateio de ${campo}: a soma informada nos itens difere do total do documento.`);
  return porItem;
}

export interface OpcoesMotor {
  /** Relógio injetável (testes). */
  agora?: () => Date;
}

/**
 * Motor de cálculo fiscal por item: legislação atual (Etapa 2) e Reforma Tributária (Etapa 3) em paralelo.
 * Só lê regras do repositório (tabelas versionadas); nenhuma alíquota vive no código.
 */
export class MotorCalculoFiscal {
  constructor(
    private readonly repo: RegrasFiscaisRepositorio,
    private readonly opcoes: OpcoesMotor = {},
  ) {}

  async calcular(doc: DocumentoFiscalInput): Promise<MemoriaCalculo> {
    if (!doc.itens || doc.itens.length === 0) throw new EntradaInvalidaError('O documento não possui itens.');

    const dataTexto = doc.dataFatoGerador ?? doc.dataEmissao;
    let data: Date;
    try {
      data = dataCivilParaUtc(dataTexto);
    } catch (e) {
      throw new EntradaInvalidaError((e as Error).message);
    }
    const ano = data.getUTCFullYear();
    const casas = doc.opcoes?.casasValorFinal ?? CASAS_VALOR_FINAL;
    const arredondamento = doc.opcoes?.arredondamento ?? 'BANCARIO_ABNT';
    const modo: ModoCalculo = doc.opcoes?.modo ?? (ano >= 2026 ? 'HIBRIDO' : 'ATUAL');
    const alertasDoc: string[] = [];

    const cronograma = await this.repo.cronogramaTransicao(data);
    if (!cronograma && ano >= 2026 && ano <= 2033) alertasDoc.push(`Cronograma de transição sem linha vigente para ${dataTexto}: reduções e escalonamentos não aplicados.`);

    // Valores por item
    const brutos = doc.itens.map((i) => {
      const bruto = i.valorBruto !== undefined && i.valorBruto !== '' ? dec(i.valorBruto, 0, `item ${i.numero}.valorBruto`) : dec(i.quantidade, 0, `item ${i.numero}.quantidade`).times(dec(i.valorUnitario, 0, `item ${i.numero}.valorUnitario`));
      if (bruto.isNegative()) throw new EntradaInvalidaError(`Item ${i.numero}: valor bruto negativo.`);
      return arredondarFinal(bruto, 6);
    });
    const fretes = distribuir(dec(doc.operacao.frete?.valor, 0, 'frete.valor'), doc.itens, brutos, 'frete', alertasDoc);
    const seguros = distribuir(dec(doc.operacao.seguro, 0, 'seguro'), doc.itens, brutos, 'seguro', alertasDoc);
    const outras = distribuir(dec(doc.operacao.outrasDespesas, 0, 'outrasDespesas'), doc.itens, brutos, 'outrasDespesas', alertasDoc);

    const ufDestino = (doc.operacao.localEntrega?.uf ?? doc.destinatario.uf).toUpperCase();
    const municipioDestino = doc.operacao.localEntrega?.municipioIbge ?? doc.destinatario.municipioIbge;
    const interestadual = doc.emitente.uf.toUpperCase() !== ufDestino;

    const itens: MemoriaItem[] = [];
    for (let idx = 0; idx < doc.itens.length; idx++) {
      const item = doc.itens[idx];
      const valores: ValoresItem = {
        produto: brutos[idx],
        desconto: dec(item.desconto, 0, `item ${item.numero}.desconto`),
        frete: fretes[idx],
        seguro: seguros[idx],
        outras: outras[idx],
      };
      const ctx: ContextoItem = { doc, item, valores, data, ano, repo: this.repo, cronograma, casasValorFinal: casas, arredondamento, ufDestino, municipioDestino, interestadual, alertas: [] };

      const linhas: LinhaCalculoTributo[] = [];
      let elegivelCashback = false;

      if (modo === 'ATUAL' || modo === 'HIBRIDO') linhas.push(...(await this.legislacaoAtual(ctx)));
      if (modo === 'REFORMA' || modo === 'HIBRIDO') {
        const is = await calcularImpostoSeletivo(ctx);
        if (is.linha) linhas.push(is.linha);
        const ibs = await calcularIbsCbs(ctx, is.valor);
        linhas.push(...ibs.linhas);
        elegivelCashback = ibs.elegivelCashback;
      }

      itens.push({
        numeroItem: item.numero,
        valorBruto: brutos[idx],
        desconto: valores.desconto,
        freteRateado: valores.frete,
        seguroRateado: valores.seguro,
        outrasDespesasRateadas: valores.outras,
        valorTotalItem: valores.produto.minus(valores.desconto).plus(valores.frete).plus(valores.seguro).plus(valores.outras),
        linhas,
        marcadores: marcadores(doc, item),
        destinacao: item.destinacao,
        elegivelCashback,
        alertas: ctx.alertas,
      });
    }

    const consolidado = this.consolidar(itens, casas, arredondamento);
    const pendentes = new Set<string>();
    for (const i of itens) for (const l of i.linhas) for (const r of l.regrasAplicadas) if (r.statusConferencia === 'PENDENTE') pendentes.add(r.tabela);
    if (pendentes.size > 0) alertasDoc.push(`Regras com status PENDENTE de conferência por contador em: ${[...pendentes].sort().join(', ')}.`);

    return {
      versaoMotor: VERSAO_MOTOR,
      calculadoEm: (this.opcoes.agora?.() ?? new Date()).toISOString(),
      dataReferencia: dataTexto.slice(0, 10),
      modoCalculo: modo,
      anoTransicao: cronograma?.ano ?? null,
      arredondamento,
      casasValorFinal: casas,
      itens,
      consolidado,
      splitPayment: this.resumoSplit(doc, consolidado, casas, arredondamento),
      alertas: alertasDoc,
      avisoLegal: AVISO_LEGAL_MOTOR,
    };
  }

  /** Pipeline da legislação atual na ordem: IPI → ICMS → ICMS-ST → DIFAL → PIS/COFINS → ISS. */
  private async legislacaoAtual(ctx: ContextoItem): Promise<LinhaCalculoTributo[]> {
    const ipi = await calcularIpi(ctx);
    const icms = await calcularIcmsProprio(ctx, ipi.valor);
    const st = await calcularIcmsSt(ctx, icms, ipi.valor);
    const difal = await calcularDifal(ctx, icms);
    // O ISS é calculado antes porque sai da base de PIS/COFINS; na memória ele continua por último.
    const iss = await calcularIss(ctx);
    const pisCofins = await calcularPisCofins(ctx, icms.valor, iss.valor);

    return [...(ipi.linha ? [ipi.linha] : []), ...icms.linhas, ...(st ? [st] : []), ...difal, ...pisCofins, ...(iss.linha ? [iss.linha] : [])];
  }

  private consolidar(itens: MemoriaItem[], casas: number, arredondamento: MemoriaCalculo['arredondamento']): ConsolidadoCalculo {
    const mapa = new Map<string, ConsolidadoTributo & { inter: Decimal }>();
    for (const item of itens) {
      for (const l of item.linhas) {
        const chave = `${l.regime}:${l.tributo}`;
        const atual = mapa.get(chave) ?? { tributo: l.tributo, regime: l.regime, baseFinal: ZERO, valorCalculado: ZERO, inter: ZERO };
        atual.baseFinal = atual.baseFinal.plus(l.baseFinal);
        // Soma dos valores finais de cada item (cada item já arredondado): o total fecha com a soma das linhas.
        atual.valorCalculado = atual.valorCalculado.plus(l.valorCalculado);
        mapa.set(chave, atual);
      }
    }
    const porTributo: ConsolidadoTributo[] = [...mapa.values()].map(({ tributo, regime, baseFinal, valorCalculado }) => ({ tributo, regime, baseFinal, valorCalculado: arredondarFinal(valorCalculado, casas, arredondamento) }));
    const soma = (reg: 'ATUAL' | 'REFORMA'): Decimal => somar(porTributo.filter((t) => t.regime === reg).map((t) => t.valorCalculado));
    const totalProdutos = somar(itens.map((i) => i.valorBruto));
    const totalDesc = somar(itens.map((i) => i.desconto));
    const totalFrete = somar(itens.map((i) => i.freteRateado));
    const totalSeguro = somar(itens.map((i) => i.seguroRateado));
    const totalOutras = somar(itens.map((i) => i.outrasDespesasRateadas));
    return {
      totalProdutosServicos: arredondarFinal(totalProdutos, casas, arredondamento),
      totalDescontos: arredondarFinal(totalDesc, casas, arredondamento),
      totalFrete,
      totalSeguro,
      totalOutrasDespesas: totalOutras,
      porTributo,
      totalTributosAtuais: soma('ATUAL'),
      totalTributosReforma: soma('REFORMA'),
      totalTributos: soma('ATUAL').plus(soma('REFORMA')),
      valorTotalDocumento: arredondarFinal(totalProdutos.minus(totalDesc).plus(totalFrete).plus(totalSeguro).plus(totalOutras), casas, arredondamento),
    };
  }

  private resumoSplit(doc: DocumentoFiscalInput, c: ConsolidadoCalculo, casas: number, arred: MemoriaCalculo['arredondamento']): ResumoSplitPayment | null {
    const split = doc.financeiro.splitPayment;
    if (!split) return null;
    const ibsCbs = somar(c.porTributo.filter((t) => t.tributo === 'CBS' || t.tributo === 'IBS_UF' || t.tributo === 'IBS_MUNICIPIO').map((t) => t.valorCalculado));
    let aRecolher = ZERO;
    if (split.aplicavel) {
      if (split.statusLiquidacao === 'LIQUIDADO') aRecolher = ibsCbs;
      else if (split.statusLiquidacao === 'PARCIAL' && c.valorTotalDocumento.gt(ZERO)) {
        const prop = limitar(dec(split.valorLiquidado, 0, 'splitPayment.valorLiquidado').div(c.valorTotalDocumento), ZERO, new Decimal(1));
        aRecolher = arredondarFinal(ibsCbs.times(prop), casas, arred);
      }
    }
    return { aplicavel: split.aplicavel, valorIbsCbs: ibsCbs, valorARecolherNaLiquidacao: aRecolher, statusLiquidacao: split.statusLiquidacao };
  }
}
