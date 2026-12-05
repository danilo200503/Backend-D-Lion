import { CASAS_INTERMEDIARIAS } from '../constants/tax-engine.constants';
import { AjusteBase, ConsolidadoCalculo, LinhaCalculoTributo, MemoriaCalculo, MemoriaItem, RedutorAplicado } from '../contracts/memoria-calculo.output';
import { Decimal, paraTexto } from './decimal.util';

const f = (v: Decimal, casas: number): string => paraTexto(v, casas);

function ajuste(a: AjusteBase) {
  return { descricao: a.descricao, valor: f(a.valor, CASAS_INTERMEDIARIAS), baseLegal: a.baseLegal };
}

function redutor(r: RedutorAplicado | null) {
  return r ? { origem: r.origem, percentual: f(r.percentual, 4), descricao: r.descricao, baseLegal: r.baseLegal } : null;
}

function linha(l: LinhaCalculoTributo, casasFinal: number) {
  return {
    tributo: l.tributo,
    regime: l.regime,
    baseOriginal: f(l.baseOriginal, CASAS_INTERMEDIARIAS),
    adicoes: l.adicoes.map(ajuste),
    exclusoes: l.exclusoes.map(ajuste),
    baseFinal: f(l.baseFinal, CASAS_INTERMEDIARIAS),
    aliquotaNominal: f(l.aliquotaNominal, 4),
    redutor: redutor(l.redutor),
    redutoresAdicionais: (l.redutoresAdicionais ?? []).map((r) => redutor(r)),
    aliquotaEfetiva: f(l.aliquotaEfetiva, CASAS_INTERMEDIARIAS),
    valorIntermediario: f(l.valorIntermediario, CASAS_INTERMEDIARIAS),
    valorCalculado: f(l.valorCalculado, casasFinal),
    baseLegal: l.baseLegal,
    regrasAplicadas: l.regrasAplicadas,
    observacoes: l.observacoes,
  };
}

function item(i: MemoriaItem, casasFinal: number) {
  return {
    numeroItem: i.numeroItem,
    valorBruto: f(i.valorBruto, casasFinal),
    desconto: f(i.desconto, casasFinal),
    freteRateado: f(i.freteRateado, casasFinal),
    seguroRateado: f(i.seguroRateado, casasFinal),
    outrasDespesasRateadas: f(i.outrasDespesasRateadas, casasFinal),
    valorTotalItem: f(i.valorTotalItem, casasFinal),
    linhas: i.linhas.map((l) => linha(l, casasFinal)),
    marcadores: i.marcadores,
    destinacao: i.destinacao,
    elegivelCashback: i.elegivelCashback,
    alertas: i.alertas,
  };
}

function consolidado(c: ConsolidadoCalculo, casasFinal: number) {
  return {
    totalProdutosServicos: f(c.totalProdutosServicos, casasFinal),
    totalDescontos: f(c.totalDescontos, casasFinal),
    totalFrete: f(c.totalFrete, casasFinal),
    totalSeguro: f(c.totalSeguro, casasFinal),
    totalOutrasDespesas: f(c.totalOutrasDespesas, casasFinal),
    porTributo: c.porTributo.map((t) => ({
      tributo: t.tributo,
      regime: t.regime,
      baseFinal: f(t.baseFinal, CASAS_INTERMEDIARIAS),
      valorCalculado: f(t.valorCalculado, casasFinal),
    })),
    totalTributosAtuais: f(c.totalTributosAtuais, casasFinal),
    totalTributosReforma: f(c.totalTributosReforma, casasFinal),
    totalTributos: f(c.totalTributos, casasFinal),
    valorTotalDocumento: f(c.valorTotalDocumento, casasFinal),
  };
}

/** Versão da memória de cálculo com todos os decimais em texto (segura para JSON, API e banco). */
export function serializarMemoria(m: MemoriaCalculo) {
  const c = m.casasValorFinal;
  return {
    versaoMotor: m.versaoMotor,
    calculadoEm: m.calculadoEm,
    dataReferencia: m.dataReferencia,
    modoCalculo: m.modoCalculo,
    anoTransicao: m.anoTransicao,
    arredondamento: m.arredondamento,
    casasValorFinal: m.casasValorFinal,
    itens: m.itens.map((i) => item(i, c)),
    consolidado: consolidado(m.consolidado, c),
    splitPayment: m.splitPayment
      ? {
          aplicavel: m.splitPayment.aplicavel,
          valorIbsCbs: f(m.splitPayment.valorIbsCbs, c),
          valorARecolherNaLiquidacao: f(m.splitPayment.valorARecolherNaLiquidacao, c),
          statusLiquidacao: m.splitPayment.statusLiquidacao,
        }
      : null,
    alertas: m.alertas,
    avisoLegal: m.avisoLegal,
  };
}

export type MemoriaCalculoSerializada = ReturnType<typeof serializarMemoria>;
