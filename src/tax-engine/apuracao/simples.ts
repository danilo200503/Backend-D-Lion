import { CEM, Decimal, ZERO, arredondarFinal, dec, intermediario, somar } from '../utils/decimal.util';
import { PassoMemoria, dozeMesesAnteriores } from './tipos';

export type AnexoSimples = 'I' | 'II' | 'III' | 'IV' | 'V';

export interface FaixaSimples {
  ate: number | string;
  aliquotaNominal: number | string;
  parcelaDeduzir: number | string;
}

/** Repartição do DAS por tributo, por faixa de RBT12: percentuais da alíquota efetiva (tabela parametrizada). */
export interface PartilhaSimples {
  faixas: { ate: number | string; percentuais: Record<string, number | string> }[];
}

export interface ResultadoRbt12 {
  valor: Decimal;
  origem: 'HISTORICO' | 'INFORMADO';
  mesesComDados: number;
  completo: boolean;
  alertas: string[];
}

/**
 * RBT12 = receita bruta dos 12 meses ANTERIORES à competência.
 * Usa o histórico de documentos calculados; se faltarem meses e houver valor informado, usa o informado.
 */
export function calcularRbt12(receitaPorCompetencia: Record<string, Decimal>, competencia: string, informado?: Decimal): ResultadoRbt12 {
  const meses = dozeMesesAnteriores(competencia);
  const comDados = meses.filter((m) => receitaPorCompetencia[m] !== undefined);
  const historico = somar(comDados.map((m) => receitaPorCompetencia[m]));
  const completo = comDados.length === 12;
  const alertas: string[] = [];
  if (informado !== undefined && (!completo || informado.gt(ZERO))) {
    if (completo && !informado.equals(historico)) alertas.push(`RBT12 informado (${informado.toString()}) difere do histórico do sistema (${historico.toString()}); prevaleceu o informado.`);
    return { valor: informado, origem: 'INFORMADO', mesesComDados: comDados.length, completo, alertas };
  }
  if (!completo) alertas.push(`Histórico com ${comDados.length} de 12 meses; RBT12 pode estar subestimado. Informe o RBT12 ou, para empresa com menos de 12 meses, use a proporcionalização legal.`);
  return { valor: historico, origem: 'HISTORICO', mesesComDados: comDados.length, completo, alertas };
}

export interface ResultadoFatorR {
  anexoEfetivo: AnexoSimples;
  fatorR: Decimal | null;
  aplicado: boolean;
}

/** Fator R: Anexo V migra para o III quando folha ÷ RBT12 ≥ limiar (limiar vem da tabela de parâmetros). */
export function resolverFatorR(p: { anexo: AnexoSimples; rbt12: Decimal; folha12?: Decimal; limiar: Decimal }): ResultadoFatorR {
  if (p.anexo !== 'V' || p.folha12 === undefined || p.rbt12.lte(ZERO)) return { anexoEfetivo: p.anexo, fatorR: null, aplicado: false };
  const fator = intermediario(p.folha12.div(p.rbt12));
  return { anexoEfetivo: fator.gte(p.limiar) ? 'III' : 'V', fatorR: fator, aplicado: true };
}

export interface EntradaSimples {
  rbt12: Decimal;
  receitaMes: Decimal;
  /** Receitas do mês (já dentro de receitaMes) com tratamento diferenciado, para segregação. */
  receitaSt: Decimal;
  receitaMonofasica: Decimal;
  receitaExportacao: Decimal;
  anexo: AnexoSimples;
  faixas: FaixaSimples[];
  limiteAnual: Decimal;
  partilha?: PartilhaSimples | null;
  /** ISS já retido pelos tomadores nas notas do mês (a segregar do DAS). */
  issRetidoPrestador?: Decimal;
  hibrido?: { optaPorFora: boolean; tributosAbatidos: string[] } | null;
}

export interface ResultadoSimples {
  anexo: AnexoSimples;
  faixa: number;
  aliquotaNominal: Decimal;
  parcelaDeduzir: Decimal;
  aliquotaEfetiva: Decimal; // percentual
  dasBruto: Decimal;
  parcelas: { tributo: string; valor: Decimal }[];
  segregacao: { tributo: string; motivo: string; valor: Decimal }[];
  abatimentoHibrido: { tributo: string; valor: Decimal }[];
  issRetidoSegregado: Decimal;
  dasAPagar: Decimal;
  passos: PassoMemoria[];
  alertas: string[];
}

/** Receita de cada bucket em que cada tributo é excluído do DAS. */
const SEGREGACAO: { chave: 'receitaSt' | 'receitaMonofasica' | 'receitaExportacao'; rotulo: string; tributos: string[] }[] = [
  { chave: 'receitaSt', rotulo: 'Receita com substituição tributária (ICMS já recolhido)', tributos: ['ICMS'] },
  { chave: 'receitaMonofasica', rotulo: 'Receita de produtos monofásicos (PIS/COFINS já recolhidos)', tributos: ['PIS', 'COFINS'] },
  { chave: 'receitaExportacao', rotulo: 'Receita de exportação (imune/não incidente)', tributos: ['ICMS', 'ISS', 'PIS', 'COFINS'] },
];

/**
 * Simples Nacional: alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12; DAS = efetiva × receita do mês.
 * Com a partilha parametrizada, segrega receitas (ST, monofásicos, exportação), segrega o ISS retido e,
 * no modo híbrido (IBS/CBS "por fora"), abate do DAS as parcelas dos tributos substituídos.
 */
export function apurarSimples(e: EntradaSimples): ResultadoSimples {
  const passos: PassoMemoria[] = [];
  const alertas: string[] = [];

  if (e.rbt12.lte(ZERO)) throw new Error('A receita bruta dos últimos 12 meses (RBT12) deve ser maior que zero.');
  if (e.rbt12.gt(e.limiteAnual)) throw new Error(`RBT12 (${e.rbt12.toString()}) excede o limite do Simples Nacional (${e.limiteAnual.toString()}); a empresa deve ser tributada em outro regime.`);

  const faixas = e.faixas.map((f) => ({ ate: dec(f.ate), nominal: dec(f.aliquotaNominal), pd: dec(f.parcelaDeduzir) }));
  const idxEncontrado = faixas.findIndex((f) => e.rbt12.lte(f.ate));
  const idx = idxEncontrado === -1 ? faixas.length - 1 : idxEncontrado;
  const faixa = faixas[idx];

  const efetivaFracao = intermediario(e.rbt12.times(faixa.nominal).minus(faixa.pd).div(e.rbt12));
  const efetiva = efetivaFracao.lt(ZERO) ? ZERO : efetivaFracao;
  const dasBruto = intermediario(efetiva.times(e.receitaMes));
  passos.push({ descricao: `RBT12 = ${e.rbt12.toString()}; Anexo ${e.anexo}, faixa ${idx + 1}: alíquota nominal ${faixa.nominal.times(CEM).toString()}%, parcela a deduzir ${faixa.pd.toString()}`, baseLegal: 'LC 123/2006, art. 18' });
  passos.push({ descricao: 'Alíquota efetiva = (RBT12 × alíquota nominal − parcela a deduzir) ÷ RBT12', valor: efetiva.times(CEM) });
  passos.push({ descricao: 'DAS bruto = alíquota efetiva × receita do mês', valor: dasBruto });

  // Partilha do DAS por tributo
  const partilhaFaixa = e.partilha?.faixas.map((f) => ({ ate: dec(f.ate), p: f.percentuais })).find((f) => e.rbt12.lte(f.ate)) ?? e.partilha?.faixas.map((f) => ({ ate: dec(f.ate), p: f.percentuais })).slice(-1)[0];
  const segregacao: ResultadoSimples['segregacao'] = [];
  const abatimentoHibrido: ResultadoSimples['abatimentoHibrido'] = [];
  let parcelas: { tributo: string; valor: Decimal }[] = [];
  let issRetidoSegregado = ZERO;

  if (!partilhaFaixa) {
    alertas.push('Partilha do DAS por tributo não cadastrada: segregação de receitas, ISS retido e abatimento híbrido NÃO foram aplicados ao valor do DAS.');
    if (e.receitaSt.gt(ZERO) || e.receitaMonofasica.gt(ZERO) || e.receitaExportacao.gt(ZERO)) {
      alertas.push(`Há receitas a segregar (ST ${e.receitaSt.toString()}, monofásica ${e.receitaMonofasica.toString()}, exportação ${e.receitaExportacao.toString()}); cadastre a partilha para reduzir o DAS.`);
    }
    if (e.hibrido?.optaPorFora) alertas.push('Opção por IBS/CBS "por fora" ativa, mas sem a partilha não é possível abater os tributos substituídos do DAS.');
    if ((e.issRetidoPrestador ?? ZERO).gt(ZERO)) alertas.push(`ISS retido na fonte de ${(e.issRetidoPrestador as Decimal).toString()} não foi segregado do DAS (sem partilha).`);
    return { anexo: e.anexo, faixa: idx + 1, aliquotaNominal: faixa.nominal, parcelaDeduzir: faixa.pd, aliquotaEfetiva: efetiva.times(CEM), dasBruto, parcelas, segregacao, abatimentoHibrido, issRetidoSegregado, dasAPagar: arredondarFinal(dasBruto), passos, alertas };
  }

  parcelas = Object.entries(partilhaFaixa.p).map(([tributo, pct]) => ({ tributo, valor: intermediario(dasBruto.times(dec(pct)).div(CEM)) }));
  const parcela = (t: string): Decimal => parcelas.find((p) => p.tributo === t)?.valor ?? ZERO;
  passos.push({ descricao: 'Partilha do DAS por tributo (percentuais da alíquota efetiva na faixa)', baseLegal: 'LC 123/2006, Anexos I a V' });
  for (const p of parcelas) passos.push({ descricao: `Parcela de ${p.tributo}`, valor: p.valor });

  // Segregação de receitas
  const removido: Record<string, Decimal> = {};
  for (const s of SEGREGACAO) {
    const receita = e[s.chave];
    if (receita.lte(ZERO)) continue;
    for (const t of s.tributos) {
      const pct = dec(partilhaFaixa.p[t] ?? 0);
      const valor = intermediario(efetiva.times(receita).times(pct).div(CEM));
      if (valor.gt(ZERO)) {
        removido[t] = (removido[t] ?? ZERO).plus(valor);
        segregacao.push({ tributo: t, motivo: s.rotulo, valor });
      }
    }
  }
  // limita a retirada ao valor da parcela
  for (const t of Object.keys(removido)) if (removido[t].gt(parcela(t))) removido[t] = parcela(t);
  for (const s of segregacao) passos.push({ descricao: `Segregação — ${s.motivo}: retira ${s.tributo}`, valor: s.valor.negated(), baseLegal: 'LC 123/2006, art. 18, §4º' });

  // ISS retido na fonte
  const issRet = e.issRetidoPrestador ?? ZERO;
  if (issRet.gt(ZERO)) {
    const disponivel = parcela('ISS').minus(removido['ISS'] ?? ZERO);
    issRetidoSegregado = issRet.lt(disponivel) ? issRet : disponivel.lt(ZERO) ? ZERO : disponivel;
    removido['ISS'] = (removido['ISS'] ?? ZERO).plus(issRetidoSegregado);
    passos.push({ descricao: 'ISS retido na fonte pelo tomador, segregado para não ser cobrado em duplicidade', valor: issRetidoSegregado.negated(), baseLegal: 'LC 123/2006, art. 18, §6º' });
    if (issRet.gt(issRetidoSegregado)) alertas.push(`ISS retido (${issRet.toString()}) maior que a parcela de ISS do DAS; excedente de ${issRet.minus(issRetidoSegregado).toString()} deve ser tratado como crédito.`);
  }

  // Híbrido: IBS/CBS por fora
  if (e.hibrido?.optaPorFora) {
    for (const t of e.hibrido.tributosAbatidos) {
      const restante = parcela(t).minus(removido[t] ?? ZERO);
      if (restante.gt(ZERO)) {
        abatimentoHibrido.push({ tributo: t, valor: restante });
        removido[t] = (removido[t] ?? ZERO).plus(restante);
        passos.push({ descricao: `Simples Híbrido: abate a parcela de ${t} (substituída por IBS/CBS recolhidos por fora)`, valor: restante.negated(), baseLegal: 'LC 214/2025; LC 123/2006' });
      }
    }
  } else if (e.hibrido && !e.hibrido.optaPorFora) {
    passos.push({ descricao: 'Sem opção por IBS/CBS por fora: DAS mantém a parcela de consumo integral.' });
  }

  const totalRemovido = somar(Object.values(removido));
  const dasAPagar = arredondarFinal(dasBruto.minus(totalRemovido).lt(ZERO) ? ZERO : dasBruto.minus(totalRemovido));
  passos.push({ descricao: 'DAS a pagar = DAS bruto − segregações − ISS retido − abatimento híbrido', valor: dasAPagar });
  return { anexo: e.anexo, faixa: idx + 1, aliquotaNominal: faixa.nominal, parcelaDeduzir: faixa.pd, aliquotaEfetiva: efetiva.times(CEM), dasBruto, parcelas, segregacao, abatimentoHibrido, issRetidoSegregado, dasAPagar, passos, alertas };
}
