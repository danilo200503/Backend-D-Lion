/**
 * Vigência das tabelas de regras: uma linha vale de vigenciaInicio até vigenciaFim (inclusive).
 * vigenciaFim nulo = em aberto.
 */
export interface Vigencia {
  vigenciaInicio: Date;
  vigenciaFim: Date | null;
}

/** Converte "AAAA-MM-DD" (ou ISO completo) em Date UTC à meia-noite. */
export function dataCivilParaUtc(data: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(data);
  if (!m) throw new Error(`Data inválida (esperado AAAA-MM-DD): ${data}`);
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  if (d.getUTCMonth() !== Number(m[2]) - 1) throw new Error(`Data inexistente: ${data}`);
  return d;
}

export function vigenteEm(v: Vigencia, data: Date): boolean {
  if (data.getTime() < v.vigenciaInicio.getTime()) return false;
  return v.vigenciaFim === null || data.getTime() <= v.vigenciaFim.getTime();
}

/** Filtro Prisma equivalente a `vigenteEm` (para consultas no banco). */
export function filtroVigencia(data: Date): {
  vigenciaInicio: { lte: Date };
  OR: ({ vigenciaFim: null } | { vigenciaFim: { gte: Date } })[];
} {
  return { vigenciaInicio: { lte: data }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: data } }] };
}

/** Entre várias linhas vigentes, a de início mais recente prevalece. */
export function maisRecenteVigente<T extends Vigencia>(linhas: T[], data: Date): T | null {
  const vigentes = linhas.filter((l) => vigenteEm(l, data));
  if (vigentes.length === 0) return null;
  return vigentes.reduce((a, b) => (b.vigenciaInicio.getTime() > a.vigenciaInicio.getTime() ? b : a));
}

/**
 * Detecta sobreposição entre vigências de uma MESMA chave de regra
 * (ex.: duas alíquotas de ICMS SP→MG valendo no mesmo dia). Usar ao carregar/importar tabelas.
 */
export function encontrarSobreposicoes<T extends Vigencia>(linhas: T[]): [T, T][] {
  const ordenadas = [...linhas].sort((a, b) => a.vigenciaInicio.getTime() - b.vigenciaInicio.getTime());
  const pares: [T, T][] = [];
  for (let i = 0; i < ordenadas.length; i++) {
    for (let j = i + 1; j < ordenadas.length; j++) {
      const a = ordenadas[i];
      const b = ordenadas[j];
      const fimA = a.vigenciaFim ? a.vigenciaFim.getTime() : Number.POSITIVE_INFINITY;
      if (b.vigenciaInicio.getTime() <= fimA) pares.push([a, b]);
    }
  }
  return pares;
}
