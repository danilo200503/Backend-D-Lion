import { dataCivilParaUtc, encontrarSobreposicoes, filtroVigencia, maisRecenteVigente, vigenteEm } from './vigencia.util';

const d = (s: string) => dataCivilParaUtc(s);

describe('vigencia.util', () => {
  it('vigência com fim é inclusiva nas duas pontas', () => {
    const v = { vigenciaInicio: d('2026-01-01'), vigenciaFim: d('2026-12-31') };
    expect(vigenteEm(v, d('2025-12-31'))).toBe(false);
    expect(vigenteEm(v, d('2026-01-01'))).toBe(true);
    expect(vigenteEm(v, d('2026-12-31'))).toBe(true);
    expect(vigenteEm(v, d('2027-01-01'))).toBe(false);
  });

  it('fim nulo = em aberto', () => {
    expect(vigenteEm({ vigenciaInicio: d('2027-01-01'), vigenciaFim: null }, d('2040-06-01'))).toBe(true);
  });

  it('escolhe a de início mais recente entre as vigentes', () => {
    const a = { id: 'a', vigenciaInicio: d('2020-01-01'), vigenciaFim: null };
    const b = { id: 'b', vigenciaInicio: d('2026-01-01'), vigenciaFim: null };
    expect(maisRecenteVigente([a, b], d('2026-05-01'))?.id).toBe('b');
    expect(maisRecenteVigente([a, b], d('2025-05-01'))?.id).toBe('a');
    expect(maisRecenteVigente([b], d('2025-05-01'))).toBeNull();
  });

  it('detecta sobreposição de vigências da mesma chave', () => {
    const a = { id: 'a', vigenciaInicio: d('2026-01-01'), vigenciaFim: d('2026-12-31') };
    const b = { id: 'b', vigenciaInicio: d('2026-12-31'), vigenciaFim: null };
    const c = { id: 'c', vigenciaInicio: d('2027-01-01'), vigenciaFim: null };
    expect(encontrarSobreposicoes([a, b]).length).toBe(1);
    expect(encontrarSobreposicoes([a, c]).length).toBe(0);
    expect(encontrarSobreposicoes([a, { ...b, vigenciaInicio: d('2027-01-01') }]).length).toBe(0);
  });

  it('rejeita data inválida ou inexistente', () => {
    expect(() => dataCivilParaUtc('01/02/2026')).toThrow();
    expect(() => dataCivilParaUtc('2026-02-30')).toThrow();
  });

  it('filtro Prisma espelha a regra de vigência', () => {
    const data = d('2026-03-01');
    expect(filtroVigencia(data)).toEqual({ vigenciaInicio: { lte: data }, OR: [{ vigenciaFim: null }, { vigenciaFim: { gte: data } }] });
  });
});
