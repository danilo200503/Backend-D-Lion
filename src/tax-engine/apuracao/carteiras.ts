import { Decimal, ZERO, dec, ratear } from '../utils/decimal.util';

/**
 * Contas correntes fiscais ISOLADAS de saldo credor: cada tipo é uma carteira própria e incomunicável.
 * Nenhuma função aqui move valor de uma carteira para outra.
 */
export const TIPOS_CARTEIRA = ['ICMS', 'PIS_COFINS', 'CBS', 'IBS'] as const;
export type TipoCarteira = (typeof TIPOS_CARTEIRA)[number];

export type TipoMovimento = 'CREDITO' | 'UTILIZACAO' | 'RESSARCIMENTO' | 'AJUSTE_POSITIVO' | 'AJUSTE_NEGATIVO' | 'ESTORNO';

const ENTRADAS: TipoMovimento[] = ['CREDITO', 'AJUSTE_POSITIVO'];

export class SaldoInsuficienteError extends Error {
  constructor(tipo: TipoCarteira, saldo: Decimal, valor: Decimal) {
    super(`Saldo credor de ${tipo} insuficiente: saldo ${saldo.toString()}, movimento ${valor.toString()}. As carteiras são isoladas; não há transferência entre elas.`);
    this.name = 'SaldoInsuficienteError';
  }
}

export function ehTipoCarteira(v: string): v is TipoCarteira {
  return (TIPOS_CARTEIRA as readonly string[]).includes(v);
}

/** Aplica um movimento à carteira do MESMO tipo. Saídas nunca deixam o saldo negativo. */
export function aplicarMovimento(tipo: TipoCarteira, saldoAtual: Decimal, movimento: TipoMovimento, valor: Decimal): Decimal {
  if (valor.lte(ZERO)) throw new Error('O valor do movimento deve ser maior que zero.');
  if (ENTRADAS.includes(movimento)) return saldoAtual.plus(valor);
  if (valor.gt(saldoAtual)) throw new SaldoInsuficienteError(tipo, saldoAtual, valor);
  return saldoAtual.minus(valor);
}

export interface ParcelaRessarcimento {
  numero: number;
  competencia: string;
  valor: Decimal;
}

/**
 * Cronograma de ressarcimento do saldo credor de ICMS (estoque pré-reforma) em N parcelas mensais iguais.
 * O número de parcelas é parâmetro (a regra de 240 parcelas vem do cadastro, não do código);
 * a soma das parcelas fecha exatamente o saldo.
 */
export function gerarCronogramaRessarcimento(saldo: Decimal, parcelas: number, primeiraCompetencia: string): ParcelaRessarcimento[] {
  if (!Number.isInteger(parcelas) || parcelas < 1) throw new Error('O número de parcelas deve ser um inteiro maior que zero.');
  const m = /^(\d{4})-(\d{2})$/.exec(primeiraCompetencia);
  if (!m) throw new Error(`Competência inválida (esperado AAAA-MM): ${primeiraCompetencia}`);
  const valores = ratear(saldo, Array.from({ length: parcelas }, () => dec(1)));
  const base = Number(m[1]) * 12 + (Number(m[2]) - 1);
  return valores.map((valor, i) => {
    const idx = base + i;
    return { numero: i + 1, competencia: `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`, valor };
  });
}
