import { Decimal } from './decimal.util';

/** Converte, recursivamente, Decimal em texto e Date em ISO, para gravar/enviar como JSON sem perder precisão. */
export function paraJson<T>(valor: T): unknown {
  if (Decimal.isDecimal(valor)) return (valor as unknown as Decimal).toString();
  if (valor instanceof Date) return valor.toISOString();
  if (Array.isArray(valor)) return valor.map((v) => paraJson(v));
  if (valor !== null && typeof valor === 'object') {
    const saida: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(valor as Record<string, unknown>)) {
      if (v !== undefined) saida[k] = paraJson(v);
    }
    return saida;
  }
  return valor;
}
