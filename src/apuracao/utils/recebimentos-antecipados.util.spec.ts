import { calcularAjusteRecebimentosAntecipados, RecebimentoParaAjuste } from './recebimentos-antecipados.util';

const rec = (id: string, valor: number, recebido: string, reconhece: string, status = 'A_RECONHECER'): RecebimentoParaAjuste => ({
  id,
  descricao: `Adiantamento ${id}`,
  valor,
  dataRecebimento: new Date(`${recebido}T12:00:00Z`),
  competenciaReconhecimento: reconhece,
  status,
});

describe('calcularAjusteRecebimentosAntecipados', () => {
  it('competência: retira do mês o adiantamento recebido agora e reconhecido depois', () => {
    const r = calcularAjusteRecebimentosAntecipados({
      competencia: '2026-11',
      regime: 'COMPETENCIA',
      receitaInformada: 50000,
      recebimentos: [rec('a', 12000, '2026-11-18', '2027-01')],
    });
    expect(r.totalRetirado).toBe(12000);
    expect(r.ajuste).toBe(-12000);
    expect(r.receitaAjustada).toBe(38000);
  });

  it('competência: inclui no mês o adiantamento recebido antes e reconhecido agora', () => {
    const r = calcularAjusteRecebimentosAntecipados({
      competencia: '2027-01',
      regime: 'COMPETENCIA',
      receitaInformada: 20000,
      recebimentos: [rec('a', 12000, '2026-11-18', '2027-01')],
    });
    expect(r.totalIncluido).toBe(12000);
    expect(r.receitaAjustada).toBe(32000);
  });

  it('competência: soma retiradas e inclusões no mesmo mês', () => {
    const r = calcularAjusteRecebimentosAntecipados({
      competencia: '2026-12',
      regime: 'COMPETENCIA',
      receitaInformada: 30000,
      recebimentos: [rec('a', 5000, '2026-12-02', '2027-02'), rec('b', 8000, '2026-10-10', '2026-12')],
    });
    expect(r.ajuste).toBe(3000);
    expect(r.receitaAjustada).toBe(33000);
    expect(r.itens).toHaveLength(2);
  });

  it('ignora cancelados e adiantamentos reconhecidos no próprio mês do recebimento', () => {
    const r = calcularAjusteRecebimentosAntecipados({
      competencia: '2026-11',
      regime: 'COMPETENCIA',
      receitaInformada: 10000,
      recebimentos: [rec('a', 4000, '2026-11-05', '2027-01', 'CANCELADO'), rec('b', 3000, '2026-11-06', '2026-11')],
    });
    expect(r.ajuste).toBe(0);
    expect(r.receitaAjustada).toBe(10000);
  });

  it('caixa: não ajusta e informa o motivo', () => {
    const r = calcularAjusteRecebimentosAntecipados({
      competencia: '2026-11',
      regime: 'CAIXA',
      receitaInformada: 50000,
      recebimentos: [rec('a', 12000, '2026-11-18', '2027-01')],
    });
    expect(r.ajuste).toBe(0);
    expect(r.receitaAjustada).toBe(50000);
    expect(r.avisos[0]).toMatch(/caixa/i);
  });

  it('nunca devolve receita negativa', () => {
    const r = calcularAjusteRecebimentosAntecipados({
      competencia: '2026-11',
      regime: 'COMPETENCIA',
      receitaInformada: 1000,
      recebimentos: [rec('a', 5000, '2026-11-18', '2027-01')],
    });
    expect(r.receitaAjustada).toBe(0);
    expect(r.avisos.length).toBeGreaterThan(0);
  });
});
