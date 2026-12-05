import { Decimal, ZERO, somar } from '../utils/decimal.util';
import { DocumentoApuravel, ItemApuravel, LinhaApuracao, ehDevolucao, linhaVazia, valorTributo } from './tipos';

/** Destinações que dão direito a crédito de PIS/COFINS (insumos essenciais/relevantes, mercadoria para revenda). */
export const DESTINACOES_CREDITO_PIS_COFINS = ['REVENDA', 'INDUSTRIALIZACAO', 'INSUMO_SERVICO'];
/** Destinações que NÃO dão direito a crédito de ICMS/IPI. */
export const DESTINACOES_SEM_CREDITO_ICMS = ['USO_CONSUMO', 'USO_CONSUMO_PESSOAL'];
export const DESTINACOES_CREDITO_IPI = ['INDUSTRIALIZACAO'];
/** IBS/CBS: não-cumulatividade plena; bloqueia apenas o uso e consumo pessoal. */
export const DESTINACOES_SEM_CREDITO_IBS_CBS = ['USO_CONSUMO_PESSOAL'];

export interface CreditoIbsCbsApuravel {
  tributo: 'CBS' | 'IBS';
  /** Crédito total da nota. */
  valor: Decimal;
  /** Parcela liberada pela liquidação financeira (art. 47). */
  valorApropriavel: Decimal;
  status: 'PENDENTE' | 'PARCIAL' | 'APROPRIAVEL' | 'APROPRIADO' | 'BLOQUEADO';
}

export interface OpcoesConsumo {
  /** Lucro Real: PIS/COFINS não cumulativos (com crédito). Presumido: cumulativo (sem crédito). */
  creditaPisCofins: boolean;
  creditaIcms: boolean;
  /** Créditos de IBS/CBS já classificados pelo Art. 47 (módulo de créditos). */
  creditosIbsCbs: CreditoIbsCbsApuravel[];
  /** IBS/CBS já retido via Split Payment no período. */
  splitRetido: { CBS: Decimal; IBS: Decimal };
  /** Saldo credor disponível nas carteiras (CBS e IBS) para compensar. */
  saldoCarteira: { CBS: Decimal; IBS: Decimal };
  /** Retenções sofridas na fonte (prestador) por tributo, a compensar. */
  retencoes: Partial<Record<'PIS' | 'COFINS' | 'ISS', Decimal>>;
  ibsCbsAtivo: boolean;
}


function somaDebitos(docs: DocumentoApuravel[], chave: string): Decimal {
  // Saída soma; devolução de venda (entrada marcada) subtrai.
  const saidas = docs.filter((d) => d.direcao === 'SAIDA' && !ehDevolucao(d)).flatMap((d) => d.itens).map((i) => valorTributo(i, chave));
  const devolVenda = docs.filter((d) => d.direcao === 'ENTRADA' && ehDevolucao(d)).flatMap((d) => d.itens).map((i) => valorTributo(i, chave));
  return somar(saidas).minus(somar(devolVenda));
}

function somaCreditos(docs: DocumentoApuravel[], chave: string, permite: (i: ItemApuravel) => boolean): Decimal {
  const entradas = docs.filter((d) => d.direcao === 'ENTRADA' && !ehDevolucao(d)).flatMap((d) => d.itens).filter(permite).map((i) => valorTributo(i, chave));
  const devolCompra = docs.filter((d) => d.direcao === 'SAIDA' && ehDevolucao(d)).flatMap((d) => d.itens).filter(permite).map((i) => valorTributo(i, chave));
  return somar(entradas).minus(somar(devolCompra));
}

const fechar = (l: LinhaApuracao): LinhaApuracao => {
  const liquido = l.debitos.minus(l.creditos).minus(l.retencoesCompensadas).minus(l.splitRetido).minus(l.saldoCredorUtilizado);
  l.saldoAPagar = liquido.gt(ZERO) ? liquido : ZERO;
  l.saldoCredor = liquido.lt(ZERO) ? liquido.negated() : ZERO;
  return l;
};

/**
 * Apuração mensal dos tributos de CONSUMO a partir dos documentos calculados:
 * legislação atual (ICMS, IPI, PIS/COFINS, ISS, ST, DIFAL) e Reforma (CBS, IBS, IS) em linhas paralelas.
 */
export function apurarConsumo(docs: DocumentoApuravel[], opts: OpcoesConsumo): LinhaApuracao[] {
  const linhas: LinhaApuracao[] = [];

  // ── Legislação atual ─────────────────────────────────────────────────────
  const atual = (codigo: string, rotulo: string, chave: string, permiteCredito: ((i: ItemApuravel) => boolean) | null, retencao?: Decimal): void => {
    const l = linhaVazia(codigo, rotulo, 'ATUAL');
    l.debitos = somaDebitos(docs, chave);
    l.memoria.push({ descricao: `Débitos: soma do ${codigo} das notas de saída (− devoluções de venda)`, valor: l.debitos });
    if (permiteCredito) {
      l.creditos = somaCreditos(docs, chave, permiteCredito);
      l.memoria.push({ descricao: `Créditos: ${codigo} das notas de entrada com direito a crédito (− devoluções de compra)`, valor: l.creditos });
    }
    if (retencao && retencao.gt(ZERO)) {
      l.retencoesCompensadas = retencao;
      l.memoria.push({ descricao: 'Retenções na fonte sofridas, compensadas', valor: retencao });
    }
    if (l.debitos.isZero() && l.creditos.isZero() && l.retencoesCompensadas.isZero()) return;
    linhas.push(fechar(l));
  };

  atual('ICMS', 'ICMS', 'ATUAL:ICMS', opts.creditaIcms ? (i) => !DESTINACOES_SEM_CREDITO_ICMS.includes(i.destinacao ?? '') : null);
  atual('FCP', 'FCP', 'ATUAL:FCP', null);
  atual('ICMS_ST', 'ICMS-ST (a recolher)', 'ATUAL:ICMS_ST', null);
  // DIFAL é devido nas saídas a não contribuintes e nas ENTRADAS de uso/consumo/ativo.
  {
    const l = linhaVazia('DIFAL', 'DIFAL (+ FCP do DIFAL)', 'ATUAL');
    const ch = ['ATUAL:ICMS_DIFAL', 'ATUAL:FCP_DIFAL'];
    const saidas = somar(docs.filter((d) => d.direcao === 'SAIDA').flatMap((d) => d.itens).flatMap((i) => ch.map((c) => valorTributo(i, c))));
    const entradas = somar(docs.filter((d) => d.direcao === 'ENTRADA').flatMap((d) => d.itens).filter((i) => i.destinacao === 'USO_CONSUMO' || i.destinacao === 'ATIVO_IMOBILIZADO').flatMap((i) => ch.map((c) => valorTributo(i, c))));
    l.debitos = saidas.plus(entradas);
    l.memoria.push({ descricao: 'DIFAL devido nas saídas a não contribuintes', valor: saidas, baseLegal: 'EC 87/2015; LC 190/2022' });
    l.memoria.push({ descricao: 'DIFAL devido nas entradas de uso/consumo/ativo', valor: entradas, baseLegal: 'EC 87/2015; LC 190/2022' });
    if (!l.debitos.isZero()) linhas.push(fechar(l));
  }
  atual('IPI', 'IPI', 'ATUAL:IPI', (i) => DESTINACOES_CREDITO_IPI.includes(i.destinacao ?? ''));
  atual('PIS', 'PIS', 'ATUAL:PIS', opts.creditaPisCofins ? (i) => DESTINACOES_CREDITO_PIS_COFINS.includes(i.destinacao ?? '') : null, opts.retencoes.PIS);
  atual('COFINS', 'COFINS', 'ATUAL:COFINS', opts.creditaPisCofins ? (i) => DESTINACOES_CREDITO_PIS_COFINS.includes(i.destinacao ?? '') : null, opts.retencoes.COFINS);
  atual('ISS', 'ISS', 'ATUAL:ISS', null, opts.retencoes.ISS);

  if (!opts.ibsCbsAtivo) return linhas;

  // ── Reforma: CBS e IBS ───────────────────────────────────────────────────
  const reforma = (codigo: 'CBS' | 'IBS', chaves: string[]): void => {
    const l = linhaVazia(codigo, codigo === 'CBS' ? 'CBS' : 'IBS (UF + Município)', 'REFORMA');
    l.debitos = somar(chaves.map((c) => somaDebitos(docs, c)));
    l.memoria.push({ descricao: `Débitos: ${codigo} das notas de saída (− devoluções)`, valor: l.debitos, baseLegal: 'LC 214/2025' });

    const doTributo = opts.creditosIbsCbs.filter((c) => c.tributo === codigo && c.status !== 'BLOQUEADO');
    l.creditos = somar(doTributo.map((c) => c.valorApropriavel));
    l.creditosAguardandoLiquidacao = somar(doTributo.map((c) => c.valor.minus(c.valorApropriavel)));
    l.memoria.push({ descricao: 'Créditos apropriáveis (liquidação financeira confirmada)', valor: l.creditos, baseLegal: 'LC 214/2025, art. 47' });
    l.memoria.push({ descricao: 'Créditos aguardando liquidação (não utilizáveis nesta apuração)', valor: l.creditosAguardandoLiquidacao, baseLegal: 'LC 214/2025, art. 47' });

    l.splitRetido = opts.splitRetido[codigo];
    l.memoria.push({ descricao: 'Valor já retido via Split Payment no recebimento', valor: l.splitRetido });

    // Carteira de saldo credor (só o que sobra a pagar pode ser compensado)
    const antes = l.debitos.minus(l.creditos).minus(l.splitRetido);
    if (antes.gt(ZERO) && opts.saldoCarteira[codigo].gt(ZERO)) {
      l.saldoCredorUtilizado = antes.lt(opts.saldoCarteira[codigo]) ? antes : opts.saldoCarteira[codigo];
      l.memoria.push({ descricao: `Saldo credor de ${codigo} (carteira) utilizado`, valor: l.saldoCredorUtilizado });
    }
    if (l.debitos.isZero() && l.creditos.isZero() && l.creditosAguardandoLiquidacao.isZero() && l.splitRetido.isZero()) return;
    linhas.push(fechar(l));
  };
  reforma('CBS', ['REFORMA:CBS']);
  reforma('IBS', ['REFORMA:IBS_UF', 'REFORMA:IBS_MUNICIPIO']);

  const is = linhaVazia('IS', 'Imposto Seletivo', 'REFORMA');
  is.debitos = somaDebitos(docs, 'REFORMA:IS');
  is.memoria.push({ descricao: 'Débitos: Imposto Seletivo das notas de saída (sem direito a crédito)', valor: is.debitos, baseLegal: 'LC 214/2025' });
  if (!is.debitos.isZero()) linhas.push(fechar(is));

  return linhas;
}
