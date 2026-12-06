import { PassoMemoria } from '../../tax-engine/apuracao/tipos';
import { AjusteLalur, ParametrosIrpjCsll, ParametrosPresuncao, apurarLucroReal, apurarRendaPresumido } from '../../tax-engine/apuracao/renda';
import { CEM, Decimal, ZERO, arredondarFinal, dec, intermediario } from '../../tax-engine/utils/decimal.util';

export interface AjusteEntrada {
  descricao: string;
  valor: number;
  natureza?: 'PERMANENTE' | 'TEMPORARIA';
}

export interface EntradaApuracaoLucro {
  regime: 'LUCRO_PRESUMIDO' | 'LUCRO_REAL';
  /** Receita bruta do MÊS (base do PIS/COFINS). */
  receitaBrutaMes: number;
  devolucoesCancelamentos: number;
  // consumo informado
  icmsDebitos: number; icmsCreditos: number;
  ipiDebitos: number; ipiCreditos: number;
  issDevido: number;
  /** Lucro Real: créditos de PIS/COFINS (não cumulativo) em R$. */
  pisCreditos: number; cofinsCreditos: number;
  // retenções sofridas (na fonte)
  retencaoIrrf: number; retencaoCsll: number; retencaoPis: number; retencaoCofins: number; retencaoIss: number;
  // Presumido (trimestre)
  receitasPorAtividade: Record<string, number>;
  outrosAcrescimos: number;
  // Real
  modalidadeLucroReal: 'TRIMESTRAL' | 'MENSAL_BALANCETE';
  mesesAcumulados: number;
  lucroContabil: number;
  adicoes: AjusteEntrada[];
  exclusoes: AjusteEntrada[];
  prejuizoFiscalAnterior: number;
  baseNegativaCsllAnterior: number;
  estimativaIrpjPaga: number;
  estimativaCsllPaga: number;
}

export interface ParametrosApuracaoLucro {
  irpjCsll: ParametrosIrpjCsll;
  presuncao: ParametrosPresuncao;
  limiteCompensacaoPercentual: number;
  pisCofins: { cumulativo: { pis: number; cofins: number }; naoCumulativo: { pis: number; cofins: number } };
}

export interface LinhaTributoApurado {
  tributo: string;
  debito: Decimal;
  credito: Decimal;
  aPagar: Decimal;
  saldoCredor: Decimal;
}

export interface ResultadoApuracaoLucro {
  linhas: LinhaTributoApurado[];
  totalDebitos: Decimal;
  totalCreditos: Decimal;
  valorApurado: Decimal;
  passos: PassoMemoria[];
  alertas: string[];
  renda: unknown;
}

const d = (v: number | undefined): Decimal => dec(v ?? 0);
const mapaAjustes = (l: AjusteEntrada[]): AjusteLalur[] => l.map((a) => ({ descricao: a.descricao, valor: d(a.valor), natureza: a.natureza }));

function linha(tributo: string, debito: Decimal, credito: Decimal): LinhaTributoApurado {
  const liquido = debito.minus(credito);
  return { tributo, debito, credito, aPagar: liquido.gt(ZERO) ? arredondarFinal(liquido) : ZERO, saldoCredor: liquido.lt(ZERO) ? arredondarFinal(liquido.negated()) : ZERO };
}

/** Apuração completa de Lucro Presumido ou Lucro Real: IRPJ, CSLL, PIS, COFINS e tributos de consumo informados. */
export function apurarLucro(e: EntradaApuracaoLucro, p: ParametrosApuracaoLucro): ResultadoApuracaoLucro {
  const passos: PassoMemoria[] = [];
  const alertas: string[] = [];
  const linhas: LinhaTributoApurado[] = [];
  const retencoes = { irpj: d(e.retencaoIrrf), csll: d(e.retencaoCsll) };

  // ── IRPJ e CSLL ──
  let renda;
  if (e.regime === 'LUCRO_PRESUMIDO') {
    const receitas: Record<string, Decimal> = {};
    for (const [k, v] of Object.entries(e.receitasPorAtividade)) if (v > 0) receitas[k] = d(v);
    renda = apurarRendaPresumido({ receitasPorAtividade: receitas, outrosAcrescimos: d(e.outrosAcrescimos), meses: 3, parametros: p.irpjCsll, presuncao: p.presuncao, retencoes });
  } else {
    renda = apurarLucroReal({
      modalidade: e.modalidadeLucroReal, lucroContabil: d(e.lucroContabil), adicoes: mapaAjustes(e.adicoes), exclusoes: mapaAjustes(e.exclusoes),
      prejuizoFiscalAnterior: d(e.prejuizoFiscalAnterior), baseNegativaCsllAnterior: d(e.baseNegativaCsllAnterior),
      meses: e.modalidadeLucroReal === 'TRIMESTRAL' ? 3 : Math.max(1, e.mesesAcumulados), estimativasPagas: { irpj: d(e.estimativaIrpjPaga), csll: d(e.estimativaCsllPaga) },
      parametros: p.irpjCsll, limiteCompensacaoPercentual: p.limiteCompensacaoPercentual, retencoes,
    });
  }
  passos.push(...renda.passos);
  alertas.push(...renda.alertas);
  const estim = e.regime === 'LUCRO_REAL' ? { irpj: d(e.estimativaIrpjPaga), csll: d(e.estimativaCsllPaga) } : { irpj: ZERO, csll: ZERO };
  linhas.push({ tributo: 'IRPJ', debito: renda.irpjDevido, credito: renda.retencoesIrpj.plus(estim.irpj), aPagar: renda.irpjAPagar, saldoCredor: renda.irpjCredor });
  linhas.push({ tributo: 'CSLL', debito: renda.csllDevida, credito: renda.retencoesCsll.plus(estim.csll), aPagar: renda.csllAPagar, saldoCredor: renda.csllCredor });

  // ── PIS e COFINS ──
  const baseContrib = d(e.receitaBrutaMes).minus(d(e.devolucoesCancelamentos));
  const base = baseContrib.gt(ZERO) ? baseContrib : ZERO;
  const taxas = e.regime === 'LUCRO_PRESUMIDO' ? p.pisCofins.cumulativo : p.pisCofins.naoCumulativo;
  const pisDev = arredondarFinal(intermediario(base.times(dec(taxas.pis)).div(CEM)));
  const cofDev = arredondarFinal(intermediario(base.times(dec(taxas.cofins)).div(CEM)));
  passos.push({ descricao: `PIS (${e.regime === 'LUCRO_PRESUMIDO' ? 'cumulativo' : 'não cumulativo'}): base ${base.toString()} × ${taxas.pis}%`, valor: pisDev });
  passos.push({ descricao: `COFINS (${e.regime === 'LUCRO_PRESUMIDO' ? 'cumulativo' : 'não cumulativo'}): base ${base.toString()} × ${taxas.cofins}%`, valor: cofDev });
  const creditaPc = e.regime === 'LUCRO_REAL';
  linhas.push(linha('PIS', pisDev, d(e.retencaoPis).plus(creditaPc ? d(e.pisCreditos) : ZERO)));
  linhas.push(linha('COFINS', cofDev, d(e.retencaoCofins).plus(creditaPc ? d(e.cofinsCreditos) : ZERO)));
  if (!creditaPc && (e.pisCreditos > 0 || e.cofinsCreditos > 0)) alertas.push('Lucro Presumido é cumulativo para PIS/COFINS: créditos informados foram desconsiderados.');

  // ── Consumo informado ──
  if (e.icmsDebitos > 0 || e.icmsCreditos > 0) linhas.push(linha('ICMS', d(e.icmsDebitos), d(e.icmsCreditos)));
  if (e.ipiDebitos > 0 || e.ipiCreditos > 0) linhas.push(linha('IPI', d(e.ipiDebitos), d(e.ipiCreditos)));
  if (e.issDevido > 0 || e.retencaoIss > 0) linhas.push(linha('ISS', d(e.issDevido), d(e.retencaoIss)));

  const soma = (f: (l: LinhaTributoApurado) => Decimal): Decimal => linhas.reduce((a, l) => a.plus(f(l)), ZERO);
  return { linhas, totalDebitos: soma((l) => l.debito), totalCreditos: soma((l) => l.credito), valorApurado: soma((l) => l.aPagar), passos, alertas, renda };
}
