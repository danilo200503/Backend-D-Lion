import { AjusteBase, LinhaCalculoTributo, RedutorAplicado, RegraAplicada } from '../contracts/memoria-calculo.output';
import { RegraBase } from '../contracts/regras-fiscais.contratos';
import { ModoArredondamento, RegimeDeCalculo, Tributo } from '../contracts/tipos-comuns';
import { aplicarAliquota, arredondarFinal, CEM, Decimal, intermediario, ZERO, somar } from '../utils/decimal.util';

export const regraAplicada = (tabela: string, r: RegraBase): RegraAplicada => ({
  tabela,
  id: r.id,
  vigenciaInicio: r.vigenciaInicio.toISOString().slice(0, 10),
  vigenciaFim: r.vigenciaFim ? r.vigenciaFim.toISOString().slice(0, 10) : null,
  statusConferencia: r.statusConferencia,
});

export const ajuste = (descricao: string, valor: Decimal, baseLegal?: string): AjusteBase => ({ descricao, valor, baseLegal });

export const redutor = (origem: RedutorAplicado['origem'], percentual: Decimal, descricao: string, baseLegal?: string): RedutorAplicado => ({
  origem,
  percentual,
  descricao,
  baseLegal,
});

export interface EntradaLinha {
  tributo: Tributo;
  regime: RegimeDeCalculo;
  baseOriginal: Decimal;
  adicoes?: AjusteBase[];
  exclusoes?: AjusteBase[];
  aliquotaNominal: Decimal;
  /** Redutor principal e adicionais; a alíquota efetiva é a nominal reduzida pelos de origem TRANSICAO/CCLASSTRIB/REGIME_ESPECIAL/SIMPLES. */
  redutores?: RedutorAplicado[];
  /** Quando o valor não é base × alíquota (ST, DIFAL, alíquota por unidade): informe o intermediário já calculado. */
  valorIntermediario?: Decimal;
  baseLegal: string[];
  regras: RegraAplicada[];
  observacoes?: string[];
  casasValorFinal: number;
  arredondamento: ModoArredondamento;
}

/** Origens de redutor que reduzem a ALÍQUOTA (a redução de base já aparece como exclusão). */
const REDUZ_ALIQUOTA: RedutorAplicado['origem'][] = ['TRANSICAO', 'CCLASSTRIB', 'REGIME_ESPECIAL', 'SIMPLES_NACIONAL', 'OUTRA'];

/**
 * Monta a linha da memória de cálculo.
 * baseFinal = baseOriginal + adições − exclusões; alíquota efetiva = nominal × Π(1 − redutor%/100);
 * valor intermediário (6 casas) → valor final (2 casas, bancário/ABNT por padrão).
 */
export function montarLinha(e: EntradaLinha): LinhaCalculoTributo {
  const adicoes = e.adicoes ?? [];
  const exclusoes = e.exclusoes ?? [];
  const redutores = e.redutores ?? [];

  const baseFinal = intermediario(e.baseOriginal.plus(somar(adicoes.map((a) => a.valor))).minus(somar(exclusoes.map((x) => x.valor))));

  let aliquotaEfetiva = e.aliquotaNominal;
  for (const r of redutores.filter((x) => REDUZ_ALIQUOTA.includes(x.origem))) {
    aliquotaEfetiva = aliquotaEfetiva.times(CEM.minus(r.percentual)).div(CEM);
  }
  aliquotaEfetiva = intermediario(aliquotaEfetiva);

  const valorIntermediario = e.valorIntermediario ?? aplicarAliquota(baseFinal.lessThan(0) ? ZERO : baseFinal, aliquotaEfetiva);

  return {
    tributo: e.tributo,
    regime: e.regime,
    baseOriginal: e.baseOriginal,
    adicoes,
    exclusoes,
    baseFinal,
    aliquotaNominal: e.aliquotaNominal,
    redutor: redutores[0] ?? null,
    redutoresAdicionais: redutores.slice(1),
    aliquotaEfetiva,
    valorIntermediario,
    valorCalculado: arredondarFinal(valorIntermediario, e.casasValorFinal, e.arredondamento),
    baseLegal: e.baseLegal,
    regrasAplicadas: e.regras,
    observacoes: e.observacoes ?? [],
  };
}

/** Aviso padrão para regra ainda não conferida por contador. */
export function avisoPendente(nome: string, r: RegraBase): string[] {
  return r.statusConferencia === 'CONFERIDO' ? [] : [`${nome}: regra com status PENDENTE de conferência por contador.`];
}
