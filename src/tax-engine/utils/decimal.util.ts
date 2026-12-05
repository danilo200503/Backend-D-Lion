import DecimalBase from 'decimal.js';
import { CASAS_INTERMEDIARIAS, CASAS_VALOR_FINAL, PRECISAO_DECIMAL } from '../constants/tax-engine.constants';
import { ModoArredondamento, ValorEntrada } from '../contracts/tipos-comuns';

/**
 * Construtor Decimal isolado (clone): não altera a configuração global do decimal.js,
 * que o Prisma também usa para campos Decimal.
 */
export const Decimal = DecimalBase.clone({
  precision: PRECISAO_DECIMAL,
  rounding: DecimalBase.ROUND_HALF_EVEN,
  toExpNeg: -30,
  toExpPos: 30,
});
export type Decimal = DecimalBase;

export const ZERO = new Decimal(0);
export const CEM = new Decimal(100);

export class ValorDecimalInvalidoError extends Error {
  constructor(valor: unknown, campo?: string) {
    super(`Valor decimal inválido${campo ? ` em "${campo}"` : ''}: ${String(valor)}`);
    this.name = 'ValorDecimalInvalidoError';
  }
}

/**
 * Converte entrada (texto, número ou Decimal) em Decimal. Vazio/nulo vira o padrão.
 * Rejeita NaN/Infinity: um valor fiscal inválido deve parar o cálculo, não virar zero em silêncio.
 */
export function dec(valor: ValorEntrada | DecimalBase | { toString(): string } | null | undefined, padrao: ValorEntrada = 0, campo?: string): DecimalBase {
  const bruto = valor === null || valor === undefined || valor === '' ? padrao : valor;
  try {
    const d = new Decimal(typeof bruto === 'number' || typeof bruto === 'string' ? bruto : bruto.toString());
    if (!d.isFinite()) throw new ValorDecimalInvalidoError(bruto, campo);
    return d;
  } catch (e) {
    if (e instanceof ValorDecimalInvalidoError) throw e;
    throw new ValorDecimalInvalidoError(bruto, campo);
  }
}

function modoDecimal(modo: ModoArredondamento): DecimalBase.Rounding {
  return modo === 'MEIO_ACIMA' ? DecimalBase.ROUND_HALF_UP : DecimalBase.ROUND_HALF_EVEN;
}

/** Arredonda um cálculo intermediário (6 casas, bancário). */
export function intermediario(valor: DecimalBase, casas: number = CASAS_INTERMEDIARIAS): DecimalBase {
  return valor.toDecimalPlaces(casas, DecimalBase.ROUND_HALF_EVEN);
}

/**
 * Arredondamento do valor final de um tributo.
 * BANCARIO_ABNT = meio para o par (NBR 5891): 0,125 → 0,12; 0,135 → 0,14.
 */
export function arredondarFinal(valor: DecimalBase, casas: number = CASAS_VALOR_FINAL, modo: ModoArredondamento = 'BANCARIO_ABNT'): DecimalBase {
  return valor.toDecimalPlaces(casas, modoDecimal(modo));
}

/** base × alíquota(%) ÷ 100, com 6 casas. */
export function aplicarAliquota(base: DecimalBase, aliquotaPercentual: DecimalBase): DecimalBase {
  return intermediario(base.times(aliquotaPercentual).div(CEM));
}

/** base × (1 − redução%/100), com 6 casas. Redução limitada a 0–100. */
export function aplicarReducao(valor: DecimalBase, reducaoPercentual: DecimalBase): DecimalBase {
  const r = limitar(reducaoPercentual, ZERO, CEM);
  return intermediario(valor.times(CEM.minus(r)).div(CEM));
}

export function limitar(valor: DecimalBase, minimo: DecimalBase, maximo: DecimalBase): DecimalBase {
  return Decimal.min(Decimal.max(valor, minimo), maximo);
}

export function somar(valores: DecimalBase[]): DecimalBase {
  return valores.reduce((acc, v) => acc.plus(v), ZERO);
}

/**
 * Rateia um valor total entre pesos garantindo que a soma das partes seja EXATAMENTE o total
 * (método do maior resto): evita "sobra de centavo" ao ratear frete/seguro/desconto por item.
 */
export function ratear(total: DecimalBase, pesos: DecimalBase[], casas: number = CASAS_VALOR_FINAL): DecimalBase[] {
  if (pesos.length === 0) return [];
  const somaPesos = somar(pesos);
  const unidade = new Decimal(10).pow(-casas);
  const totalArred = total.toDecimalPlaces(casas, DecimalBase.ROUND_HALF_EVEN);

  if (somaPesos.isZero()) {
    // Sem pesos úteis: divide igualmente.
    pesos = pesos.map(() => new Decimal(1));
  }
  const soma = somar(pesos);

  const brutos = pesos.map((p) => totalArred.times(p).div(soma));
  const pisos = brutos.map((b) => b.toDecimalPlaces(casas, DecimalBase.ROUND_DOWN));
  let restante = totalArred.minus(somar(pisos));

  const ordem = brutos
    .map((b, i) => ({ i, resto: b.minus(pisos[i]) }))
    .sort((a, b) => b.resto.comparedTo(a.resto) || a.i - b.i);

  const partes = [...pisos];
  for (const { i } of ordem) {
    if (restante.lte(0)) break;
    partes[i] = partes[i].plus(unidade);
    restante = restante.minus(unidade);
  }
  return partes;
}

/** Texto decimal com escala fixa (ex.: "1234.50"), para JSON e relatórios. */
export function paraTexto(valor: DecimalBase, casas: number): string {
  return valor.toFixed(casas, DecimalBase.ROUND_HALF_EVEN);
}
