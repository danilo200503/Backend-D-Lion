import { AnexoSimples, calcularSimplesNacional, resolverAnexoFatorR } from '../../apuracao/utils/simples-nacional.util';
import { LIMIAR_FATOR_R, LIMITE_SIMPLES_ANUAL } from '../../parametros-fiscais/parametros-fiscais.defaults';

/**
 * Simulador de regimes (Simples × Presumido × Real) — estimativa ANUAL de carga federal + ISS.
 * TODAS as alíquotas e percentuais de presunção abaixo estão PENDENTES de conferência por contador.
 * É uma ferramenta de apoio: não substitui o estudo tributário completo (ICMS, folha completa, benefícios, retenções etc.).
 */
export type RegimeSimulado = 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO' | 'LUCRO_REAL';

export interface EntradaSimulacao {
  tipoAtividade: string;
  receitaAnual: number;
  folhaAnual?: number;
  anexoSimples?: AnexoSimples;
  /** Margem de lucro contábil usada no Lucro Real (% da receita). Sem dado real, vira HIPÓTESE. */
  margemLucroPercentual?: number;
  margemInformada?: boolean;
  /** Custos/insumos que geram crédito de PIS/COFINS no Real (% da receita). */
  creditoPisCofinsPercentual?: number;
  /** Alíquota de ISS (%). */
  issPercentual?: number;
  issInformado?: boolean;
  regimeAtual?: string | null;
  /** Reforma tributária: parâmetros do perfil da empresa (opcionais). */
  contribuinteIbsCbs?: boolean;
  aliquotaCbsPercentual?: number;
  aliquotaIbsPercentual?: number;
}

export interface TributoSimulado {
  nome: string;
  valor: number;
}

export interface CenarioRegime {
  regime: RegimeSimulado;
  viavel: boolean;
  motivo?: string;
  tributos: TributoSimulado[];
  totalAnual: number;
  cargaEfetivaPercentual: number;
  observacoes: string[];
}

export interface EstimativaIbsCbs {
  cbsPercentual: number;
  ibsPercentual: number;
  valorEstimadoAnual: number;
  observacoes: string[];
}

export interface ResultadoSimulacao {
  /** Estimativa INFORMATIVA da reforma tributária; não entra no total dos cenários. */
  ibsCbs: EstimativaIbsCbs | null;
  cenarios: CenarioRegime[];
  melhorRegime: RegimeSimulado | null;
  economiaAnualFrenteAoAtual: number | null;
  premissas: string[];
  hipoteses: string[];
  alertas: string[];
  oportunidades: string[];
  status: 'PENDENTE_CONFERENCIA';
}

export const PRESUNCAO: Record<string, { irpj: number; csll: number }> = {
  COMERCIO: { irpj: 0.08, csll: 0.12 },
  INDUSTRIA: { irpj: 0.08, csll: 0.12 },
  TRANSPORTE_CARGAS: { irpj: 0.08, csll: 0.12 },
  SERVICOS_HOSPITALARES: { irpj: 0.08, csll: 0.12 },
  TRANSPORTE_PASSAGEIROS: { irpj: 0.16, csll: 0.12 },
  SERVICOS: { irpj: 0.32, csll: 0.32 },
  MISTA: { irpj: 0.32, csll: 0.32 },
};

const ANEXO_PADRAO: Record<string, AnexoSimples> = {
  COMERCIO: 'I',
  INDUSTRIA: 'II',
  SERVICOS: 'III',
  SERVICOS_HOSPITALARES: 'III',
  TRANSPORTE_CARGAS: 'III',
  TRANSPORTE_PASSAGEIROS: 'III',
  MISTA: 'III',
};

const r2 = (n: number) => Number(n.toFixed(2));
const ehServico = (t: string) => !['COMERCIO', 'INDUSTRIA'].includes(t);

function simularSimples(e: EntradaSimulacao, anexoBase: AnexoSimples): CenarioRegime {
  const base: CenarioRegime = { regime: 'SIMPLES_NACIONAL', viavel: false, tributos: [], totalAnual: 0, cargaEfetivaPercentual: 0, observacoes: [] };
  if (e.receitaAnual > LIMITE_SIMPLES_ANUAL) {
    return { ...base, motivo: `Receita acima do limite do Simples (R$ ${LIMITE_SIMPLES_ANUAL.toLocaleString('pt-BR')}).` };
  }
  const fr = resolverAnexoFatorR({ anexo: anexoBase, receitaBrutaUltimos12Meses: e.receitaAnual, folhaSalarios12Meses: e.folhaAnual });
  const calc = calcularSimplesNacional({ anexo: fr.anexoEfetivo, receitaBrutaUltimos12Meses: e.receitaAnual, receitaBrutaDoMes: e.receitaAnual });
  const tributos: TributoSimulado[] = [{ nome: `DAS (Anexo ${fr.anexoEfetivo}, alíq. efetiva ${calc.aliquotaEfetiva.toFixed(2)}%)`, valor: calc.valorDevido }];
  const observacoes = ['O DAS já inclui ISS/ICMS e a CPP (exceto Anexo IV).'];
  if (fr.aplicado) observacoes.push(`Fator R = ${(fr.fatorR! * 100).toFixed(1)}% → Anexo ${fr.anexoEfetivo}.`);
  if (fr.anexoEfetivo === 'IV') {
    const cpp = r2((e.folhaAnual ?? 0) * 0.2);
    tributos.push({ nome: 'CPP patronal 20% (fora do DAS no Anexo IV)', valor: cpp });
    observacoes.push('Anexo IV: CPP recolhida à parte.');
  }
  const total = r2(tributos.reduce((s, t) => s + t.valor, 0));
  return { ...base, viavel: true, tributos, totalAnual: total, cargaEfetivaPercentual: r2((total / e.receitaAnual) * 100), observacoes };
}

function simularPresumido(e: EntradaSimulacao): CenarioRegime {
  const pres = PRESUNCAO[e.tipoAtividade] ?? PRESUNCAO['SERVICOS'];
  const baseIrpj = e.receitaAnual * pres.irpj;
  const baseCsll = e.receitaAnual * pres.csll;
  const irpj = baseIrpj * 0.15 + Math.max(0, baseIrpj - 240000) * 0.1; // adicional: R$ 60 mil/trimestre
  const csll = baseCsll * 0.09;
  const pis = e.receitaAnual * 0.0065;
  const cofins = e.receitaAnual * 0.03;
  const tributos: TributoSimulado[] = [
    { nome: `IRPJ (presunção ${(pres.irpj * 100).toFixed(0)}% + adicional)`, valor: r2(irpj) },
    { nome: `CSLL (presunção ${(pres.csll * 100).toFixed(0)}%)`, valor: r2(csll) },
    { nome: 'PIS 0,65% (cumulativo)', valor: r2(pis) },
    { nome: 'COFINS 3% (cumulativo)', valor: r2(cofins) },
  ];
  const observacoes: string[] = [];
  if (ehServico(e.tipoAtividade)) {
    const iss = e.receitaAnual * ((e.issPercentual ?? 5) / 100);
    tributos.push({ nome: `ISS ${(e.issPercentual ?? 5).toFixed(1)}%`, valor: r2(iss) });
  } else {
    observacoes.push('ICMS não estimado (depende de créditos e operações) — some ao comparar com o Simples.');
  }
  if ((e.folhaAnual ?? 0) > 0) tributos.push({ nome: 'CPP patronal 20% sobre a folha', valor: r2(e.folhaAnual! * 0.2) });
  else observacoes.push('Folha não informada: CPP patronal (20%) não considerada.');
  const total = r2(tributos.reduce((s, t) => s + t.valor, 0));
  const inviavel = e.receitaAnual > 78_000_000;
  return {
    regime: 'LUCRO_PRESUMIDO', viavel: !inviavel, motivo: inviavel ? 'Receita acima de R$ 78 milhões (limite do Presumido).' : undefined,
    tributos, totalAnual: total, cargaEfetivaPercentual: r2((total / e.receitaAnual) * 100), observacoes,
  };
}

function simularReal(e: EntradaSimulacao): CenarioRegime {
  const margem = (e.margemLucroPercentual ?? 10) / 100;
  const lucro = Math.max(0, e.receitaAnual * margem);
  const irpj = lucro * 0.15 + Math.max(0, lucro - 240000) * 0.1; // adicional: R$ 20 mil/mês
  const csll = lucro * 0.09;
  const credito = (e.creditoPisCofinsPercentual ?? 0) / 100;
  const pis = Math.max(0, e.receitaAnual * 0.0165 - e.receitaAnual * credito * 0.0165);
  const cofins = Math.max(0, e.receitaAnual * 0.076 - e.receitaAnual * credito * 0.076);
  const tributos: TributoSimulado[] = [
    { nome: `IRPJ (lucro ${(margem * 100).toFixed(1)}% da receita + adicional)`, valor: r2(irpj) },
    { nome: 'CSLL 9%', valor: r2(csll) },
    { nome: 'PIS 1,65% (não cumulativo, com créditos)', valor: r2(pis) },
    { nome: 'COFINS 7,6% (não cumulativo, com créditos)', valor: r2(cofins) },
  ];
  const observacoes: string[] = [];
  if (ehServico(e.tipoAtividade)) tributos.push({ nome: `ISS ${(e.issPercentual ?? 5).toFixed(1)}%`, valor: r2(e.receitaAnual * ((e.issPercentual ?? 5) / 100)) });
  else observacoes.push('ICMS não estimado (depende de créditos e operações).');
  if ((e.folhaAnual ?? 0) > 0) tributos.push({ nome: 'CPP patronal 20% sobre a folha', valor: r2(e.folhaAnual! * 0.2) });
  else observacoes.push('Folha não informada: CPP patronal (20%) não considerada.');
  const total = r2(tributos.reduce((s, t) => s + t.valor, 0));
  return { regime: 'LUCRO_REAL', viavel: true, tributos, totalAnual: total, cargaEfetivaPercentual: r2((total / e.receitaAnual) * 100), observacoes };
}

export function simularRegimes(e: EntradaSimulacao): ResultadoSimulacao {
  const premissas = [
    'Receita anual considerada igual à RBT12 e distribuída de forma uniforme.',
    'Alíquotas, presunções e limites PENDENTES de conferência por contador.',
    'Não considera ICMS (comércio/indústria), retenções, benefícios fiscais, RAT/terceiros nem prejuízos fiscais.',
  ];
  const hipoteses: string[] = [];
  const alertas: string[] = [];
  const oportunidades: string[] = [];

  if (!(e.receitaAnual > 0)) {
    return { ibsCbs: null, cenarios: [], melhorRegime: null, economiaAnualFrenteAoAtual: null, premissas, hipoteses, status: 'PENDENTE_CONFERENCIA', oportunidades,
      alertas: ['Receita anual não informada: informe a receita para simular os regimes.'] };
  }

  const anexo = e.anexoSimples ?? ANEXO_PADRAO[e.tipoAtividade] ?? 'III';
  if (!e.anexoSimples) hipoteses.push(`Anexo do Simples não informado: assumido Anexo ${anexo} pela atividade.`);
  if (!e.margemInformada) hipoteses.push(`Margem de lucro não informada: Lucro Real simulado com ${(e.margemLucroPercentual ?? 10)}% da receita (HIPÓTESE).`);
  if (ehServico(e.tipoAtividade) && !e.issInformado) hipoteses.push('Alíquota de ISS não informada: assumido 5% (HIPÓTESE).');
  if (e.folhaAnual === undefined) hipoteses.push('Folha não informada: Fator R e CPP não avaliados.');
  if (e.tipoAtividade === 'MISTA') hipoteses.push('Atividade mista: presunção de serviços (32%) usada por prudência.');

  const cenarios = [simularSimples(e, anexo), simularPresumido(e), simularReal(e)];
  const viaveis = cenarios.filter((c) => c.viavel);
  const melhor = viaveis.length ? viaveis.reduce((a, b) => (b.totalAnual < a.totalAnual ? b : a)) : null;
  const atual = cenarios.find((c) => c.regime === e.regimeAtual && c.viavel);
  const economia = melhor && atual ? r2(atual.totalAnual - melhor.totalAnual) : null;

  if (e.receitaAnual > LIMITE_SIMPLES_ANUAL * 0.9 && e.receitaAnual <= LIMITE_SIMPLES_ANUAL) alertas.push('Receita próxima do limite do Simples Nacional (acima de 90%).');
  if (e.regimeAtual === 'SIMPLES_NACIONAL' && e.receitaAnual > LIMITE_SIMPLES_ANUAL) alertas.push('Receita acima do limite do Simples: risco de desenquadramento.');

  if (anexo === 'V' && e.folhaAnual !== undefined) {
    const fator = e.folhaAnual / e.receitaAnual;
    if (fator < LIMIAR_FATOR_R && fator >= LIMIAR_FATOR_R - 0.08) {
      const faltam = r2(LIMIAR_FATOR_R * e.receitaAnual - e.folhaAnual);
      oportunidades.push(`Fator R em ${(fator * 100).toFixed(1)}%: faltam cerca de R$ ${faltam.toLocaleString('pt-BR')} de folha anual para atingir ${(LIMIAR_FATOR_R * 100).toFixed(0)}% e migrar do Anexo V ao III (avaliar com o contador).`);
    }
  }
  if (melhor && atual && melhor.regime !== atual.regime && economia! > 0) {
    oportunidades.push(`Na simulação, ${melhor.regime.replace('_', ' ')} teria carga menor que o regime atual em cerca de R$ ${economia!.toLocaleString('pt-BR')} por ano — validar antes de qualquer mudança.`);
  }
  let ibsCbs: EstimativaIbsCbs | null = null;
  if (e.contribuinteIbsCbs) {
    const cbs = e.aliquotaCbsPercentual ?? 0.9;
    const ibs = e.aliquotaIbsPercentual ?? 0.1;
    ibsCbs = {
      cbsPercentual: cbs,
      ibsPercentual: ibs,
      valorEstimadoAnual: r2(e.receitaAnual * ((cbs + ibs) / 100)),
      observacoes: [
        'Estimativa informativa sobre a receita; não foi somada aos cenários acima.',
        'Alíquotas padrão de referência do período de teste (CBS 0,9% e IBS 0,1%), PENDENTES de conferência. Confirme com o contador se há compensação com PIS/COFINS ou dispensa no período.',
        'Cronograma da reforma (EC 132/2023 e LC 214/2025) a confirmar: CBS substitui PIS/COFINS e IBS substitui ICMS/ISS gradualmente até 2033.',
      ],
    };
    if (e.aliquotaCbsPercentual === undefined || e.aliquotaIbsPercentual === undefined) hipoteses.push('Alíquotas de IBS/CBS não informadas no perfil: usadas as de referência do período de teste (HIPÓTESE).');
  }
  return { ibsCbs, cenarios, melhorRegime: melhor?.regime ?? null, economiaAnualFrenteAoAtual: economia, premissas, hipoteses, alertas, oportunidades, status: 'PENDENTE_CONFERENCIA' };
}
