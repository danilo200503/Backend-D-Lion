import { CEM, Decimal, ZERO, arredondarFinal, dec, intermediario, somar } from '../utils/decimal.util';
import { PassoMemoria } from './tipos';

/** Parâmetros do IRPJ/CSLL (tabela versionada `IRPJ_CSLL`). */
export interface ParametrosIrpjCsll {
  irpjAliquota: number | string;
  irpjAdicionalAliquota: number | string;
  /** Limite do adicional por TRIMESTRE; o limite mensal é um terço (limite × meses ÷ 3). */
  irpjAdicionalLimiteTrimestral: number | string;
  csllAliquota: number | string;
}

/** Presunção por tipo de atividade (tabela `LUCRO_PRESUMIDO_PRESUNCAO`), em percentual da receita bruta. */
export interface ParametrosPresuncao {
  atividades: Record<string, { irpj: number | string; csll?: number | string }>;
}

export interface RetencoesCompensaveisRenda {
  irpj: Decimal;
  csll: Decimal;
}

export interface ResultadoImpostoRenda {
  baseIrpj: Decimal;
  irpjNormal: Decimal;
  irpjAdicional: Decimal;
  irpjDevido: Decimal;
  baseCsll: Decimal;
  csllDevida: Decimal;
  retencoesIrpj: Decimal;
  retencoesCsll: Decimal;
  irpjAPagar: Decimal;
  csllAPagar: Decimal;
  /** Quando as retenções superam o devido. */
  irpjCredor: Decimal;
  csllCredor: Decimal;
  passos: PassoMemoria[];
  alertas: string[];
}

const limiteAdicional = (p: ParametrosIrpjCsll, meses: number): Decimal => intermediario(dec(p.irpjAdicionalLimiteTrimestral).times(meses).div(3));

function calcularImposto(baseIrpj: Decimal, baseCsll: Decimal, p: ParametrosIrpjCsll, meses: number, retencoes: RetencoesCompensaveisRenda, passos: PassoMemoria[], alertas: string[]): ResultadoImpostoRenda {
  const bIrpj = baseIrpj.lt(ZERO) ? ZERO : baseIrpj;
  const bCsll = baseCsll.lt(ZERO) ? ZERO : baseCsll;
  const irpjNormal = intermediario(bIrpj.times(dec(p.irpjAliquota)).div(CEM));
  const limite = limiteAdicional(p, meses);
  const excedente = bIrpj.gt(limite) ? bIrpj.minus(limite) : ZERO;
  const irpjAdicional = intermediario(excedente.times(dec(p.irpjAdicionalAliquota)).div(CEM));
  const irpjDevido = irpjNormal.plus(irpjAdicional);
  const csllDevida = intermediario(bCsll.times(dec(p.csllAliquota)).div(CEM));

  passos.push({ descricao: `IRPJ: base ${bIrpj.toString()} × ${dec(p.irpjAliquota).toString()}%`, valor: irpjNormal, baseLegal: 'Lei 9.249/1995, art. 3º' });
  passos.push({ descricao: `Adicional de IRPJ: ${dec(p.irpjAdicionalAliquota).toString()}% sobre o que exceder ${limite.toString()} (limite do período de ${meses} mês(es))`, valor: irpjAdicional, baseLegal: 'Lei 9.249/1995, art. 3º, §1º' });
  passos.push({ descricao: `CSLL: base ${bCsll.toString()} × ${dec(p.csllAliquota).toString()}%`, valor: csllDevida });

  const liqIrpj = irpjDevido.minus(retencoes.irpj);
  const liqCsll = csllDevida.minus(retencoes.csll);
  if (retencoes.irpj.gt(ZERO)) passos.push({ descricao: 'IRRF retido na fonte compensado', valor: retencoes.irpj.negated() });
  if (retencoes.csll.gt(ZERO)) passos.push({ descricao: 'CSLL retida na fonte compensada', valor: retencoes.csll.negated() });
  if (liqIrpj.lt(ZERO)) alertas.push('Retenções de IRRF superam o IRPJ devido; diferença fica como crédito a compensar.');
  if (liqCsll.lt(ZERO)) alertas.push('Retenções de CSLL superam a CSLL devida; diferença fica como crédito a compensar.');

  return {
    baseIrpj: bIrpj,
    irpjNormal: arredondarFinal(irpjNormal),
    irpjAdicional: arredondarFinal(irpjAdicional),
    irpjDevido: arredondarFinal(irpjDevido),
    baseCsll: bCsll,
    csllDevida: arredondarFinal(csllDevida),
    retencoesIrpj: retencoes.irpj,
    retencoesCsll: retencoes.csll,
    irpjAPagar: arredondarFinal(liqIrpj.gt(ZERO) ? liqIrpj : ZERO),
    csllAPagar: arredondarFinal(liqCsll.gt(ZERO) ? liqCsll : ZERO),
    irpjCredor: arredondarFinal(liqIrpj.lt(ZERO) ? liqIrpj.negated() : ZERO),
    csllCredor: arredondarFinal(liqCsll.lt(ZERO) ? liqCsll.negated() : ZERO),
    passos,
    alertas,
  };
}

// ── Lucro Presumido (trimestral) ─────────────────────────────────────────────

export interface EntradaPresumido {
  /** Receita bruta do período por tipo de atividade, JÁ líquida de devoluções e cancelamentos. */
  receitasPorAtividade: Record<string, Decimal>;
  /** Ganhos de capital, rendimentos financeiros e demais acréscimos (entram na base sem presunção). */
  outrosAcrescimos?: Decimal;
  meses: number;
  parametros: ParametrosIrpjCsll;
  presuncao: ParametrosPresuncao;
  retencoes: RetencoesCompensaveisRenda;
}

/**
 * Lucro Presumido — renda: presunção por atividade sobre a receita bruta (excluídas devoluções, cancelamentos,
 * IPI, ICMS-ST, IBS, CBS e IS), mais acréscimos; IRPJ 15% + adicional acima do limite do período; CSLL.
 */
export function apurarRendaPresumido(e: EntradaPresumido): ResultadoImpostoRenda {
  const passos: PassoMemoria[] = [];
  const alertas: string[] = [];
  let baseIrpj = ZERO;
  let baseCsll = ZERO;

  for (const [atividade, receita] of Object.entries(e.receitasPorAtividade)) {
    const regra = e.presuncao.atividades[atividade];
    if (!regra) {
      alertas.push(`Presunção não cadastrada para a atividade ${atividade}; receita de ${receita.toString()} ficou FORA da base.`);
      continue;
    }
    const pIrpj = dec(regra.irpj);
    let pCsll: Decimal;
    if (regra.csll === undefined) {
      pCsll = pIrpj;
      alertas.push(`Presunção da CSLL não parametrizada para ${atividade}: usado o mesmo percentual do IRPJ (${pIrpj.toString()}%). Confira com o contador — a lei prevê percentuais próprios para a CSLL.`);
    } else pCsll = dec(regra.csll);
    const bI = intermediario(receita.times(pIrpj).div(CEM));
    const bC = intermediario(receita.times(pCsll).div(CEM));
    baseIrpj = baseIrpj.plus(bI);
    baseCsll = baseCsll.plus(bC);
    passos.push({ descricao: `Receita ${atividade} ${receita.toString()} × presunção ${pIrpj.toString()}% (IRPJ)`, valor: bI, baseLegal: 'Lei 9.249/1995, arts. 15 e 20' });
  }
  const acr = e.outrosAcrescimos ?? ZERO;
  if (acr.gt(ZERO)) {
    baseIrpj = baseIrpj.plus(acr);
    baseCsll = baseCsll.plus(acr);
    passos.push({ descricao: 'Outros acréscimos à base (ganhos de capital, rendimentos financeiros etc.)', valor: acr });
  }
  passos.push({ descricao: 'Receita bruta já exclui devoluções, cancelamentos, IPI, ICMS-ST, IBS, CBS e IS (tributos "por fora" não compõem a receita dos itens).', baseLegal: 'Lei 9.249/1995; LC 214/2025' });
  return calcularImposto(baseIrpj, baseCsll, e.parametros, e.meses, e.retencoes, passos, alertas);
}

// ── Lucro Real ───────────────────────────────────────────────────────────────

export interface AjusteLalur {
  descricao: string;
  valor: Decimal;
  /** TEMPORARIA vai para a Parte B (controle); PERMANENTE não volta. */
  natureza?: 'PERMANENTE' | 'TEMPORARIA';
}

export interface EntradaLucroReal {
  modalidade: 'TRIMESTRAL' | 'MENSAL_BALANCETE';
  lucroContabil: Decimal;
  adicoes: AjusteLalur[];
  exclusoes: AjusteLalur[];
  /** E-LACS: se omitidos, usa as mesmas adições/exclusões do e-LALUR. */
  adicoesCsll?: AjusteLalur[];
  exclusoesCsll?: AjusteLalur[];
  prejuizoFiscalAnterior: Decimal;
  baseNegativaCsllAnterior: Decimal;
  /** Meses acumulados no período (3 no trimestre; 1 a 12 no balancete acumulado do ano). */
  meses: number;
  /** Balancete: estimativas (IRPJ/CSLL) já pagas no ano, a deduzir. */
  estimativasPagas?: RetencoesCompensaveisRenda;
  parametros: ParametrosIrpjCsll;
  /** Limite de compensação de prejuízo, em % do lucro (parametrizado). */
  limiteCompensacaoPercentual: number | string;
  retencoes: RetencoesCompensaveisRenda;
}

export interface ParteB {
  saldoInicial: Decimal;
  constituido: Decimal;
  compensado: Decimal;
  saldoFinal: Decimal;
}

export interface ResultadoLucroReal extends ResultadoImpostoRenda {
  elalur: {
    parteA: { lucroLiquido: Decimal; adicoes: AjusteLalur[]; exclusoes: AjusteLalur[]; lucroRealAntesCompensacao: Decimal; compensacaoPrejuizo: Decimal; lucroReal: Decimal };
    parteB: { prejuizoFiscal: ParteB; ajustesTemporarios: { adicoes: Decimal; exclusoes: Decimal } };
  };
  elacs: {
    parteA: { lucroLiquido: Decimal; adicoes: AjusteLalur[]; exclusoes: AjusteLalur[]; baseAntesCompensacao: Decimal; compensacaoBaseNegativa: Decimal; baseCalculo: Decimal };
    parteB: { baseNegativa: ParteB };
  };
}

function compensar(base: Decimal, saldo: Decimal, limitePct: Decimal): { compensado: Decimal; constituido: Decimal; saldoFinal: Decimal; baseFinal: Decimal } {
  if (base.lte(ZERO)) {
    const constituido = base.negated();
    return { compensado: ZERO, constituido, saldoFinal: saldo.plus(constituido), baseFinal: ZERO };
  }
  const teto = intermediario(base.times(limitePct).div(CEM));
  const compensado = saldo.lt(teto) ? saldo : teto;
  return { compensado, constituido: ZERO, saldoFinal: saldo.minus(compensado), baseFinal: base.minus(compensado) };
}

/**
 * Lucro Real (renda): lucro contábil + adições − exclusões = lucro antes da compensação;
 * compensa prejuízo fiscal / base negativa de CSLL até o limite parametrizado (trava de 30%).
 * Estrutura e-LALUR e e-LACS (Parte A) e controle de saldos (Parte B).
 */
export function apurarLucroReal(e: EntradaLucroReal): ResultadoLucroReal {
  const passos: PassoMemoria[] = [];
  const alertas: string[] = [];
  const limite = dec(e.limiteCompensacaoPercentual);

  const somaAdic = somar(e.adicoes.map((a) => a.valor));
  const somaExc = somar(e.exclusoes.map((a) => a.valor));
  const lucroAntes = e.lucroContabil.plus(somaAdic).minus(somaExc);
  passos.push({ descricao: 'e-LALUR Parte A: lucro contábil + adições − exclusões', valor: lucroAntes, baseLegal: 'Decreto-Lei 1.598/1977; IN RFB 1.700/2017' });
  const irpjComp = compensar(lucroAntes, e.prejuizoFiscalAnterior, limite);
  passos.push({ descricao: `Compensação de prejuízo fiscal (limite de ${limite.toString()}% do lucro real)`, valor: irpjComp.compensado.negated(), baseLegal: 'Lei 9.065/1995, art. 15' });

  const adicCsll = e.adicoesCsll ?? e.adicoes;
  const excCsll = e.exclusoesCsll ?? e.exclusoes;
  const baseCsllAntes = e.lucroContabil.plus(somar(adicCsll.map((a) => a.valor))).minus(somar(excCsll.map((a) => a.valor)));
  passos.push({ descricao: 'e-LACS Parte A: base da CSLL antes da compensação', valor: baseCsllAntes });
  const csllComp = compensar(baseCsllAntes, e.baseNegativaCsllAnterior, limite);
  passos.push({ descricao: `Compensação de base negativa de CSLL (limite de ${limite.toString()}%)`, valor: csllComp.compensado.negated() });

  // Balancete: estimativas pagas no ano reduzem o imposto devido acumulado.
  const retencoes: RetencoesCompensaveisRenda = {
    irpj: e.retencoes.irpj.plus(e.estimativasPagas?.irpj ?? ZERO),
    csll: e.retencoes.csll.plus(e.estimativasPagas?.csll ?? ZERO),
  };
  if (e.estimativasPagas && (e.estimativasPagas.irpj.gt(ZERO) || e.estimativasPagas.csll.gt(ZERO))) {
    passos.push({ descricao: 'Estimativas mensais já pagas no ano (serão deduzidas como antecipação)', valor: e.estimativasPagas.irpj.plus(e.estimativasPagas.csll) });
  }

  const imposto = calcularImposto(irpjComp.baseFinal, csllComp.baseFinal, e.parametros, e.meses, retencoes, passos, alertas);
  const temporarias = (l: AjusteLalur[]): Decimal => somar(l.filter((a) => a.natureza === 'TEMPORARIA').map((a) => a.valor));

  return {
    ...imposto,
    elalur: {
      parteA: { lucroLiquido: e.lucroContabil, adicoes: e.adicoes, exclusoes: e.exclusoes, lucroRealAntesCompensacao: lucroAntes, compensacaoPrejuizo: irpjComp.compensado, lucroReal: irpjComp.baseFinal },
      parteB: {
        prejuizoFiscal: { saldoInicial: e.prejuizoFiscalAnterior, constituido: irpjComp.constituido, compensado: irpjComp.compensado, saldoFinal: irpjComp.saldoFinal },
        ajustesTemporarios: { adicoes: temporarias(e.adicoes), exclusoes: temporarias(e.exclusoes) },
      },
    },
    elacs: {
      parteA: { lucroLiquido: e.lucroContabil, adicoes: adicCsll, exclusoes: excCsll, baseAntesCompensacao: baseCsllAntes, compensacaoBaseNegativa: csllComp.compensado, baseCalculo: csllComp.baseFinal },
      parteB: { baseNegativa: { saldoInicial: e.baseNegativaCsllAnterior, constituido: csllComp.constituido, compensado: csllComp.compensado, saldoFinal: csllComp.saldoFinal } },
    },
  };
}
