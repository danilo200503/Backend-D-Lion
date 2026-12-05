import { simularRegimes } from './simulador-regimes.util';

describe('simularRegimes', () => {
  it('sem receita, não simula e avisa', () => {
    const r = simularRegimes({ tipoAtividade: 'SERVICOS', receitaAnual: 0 });
    expect(r.cenarios).toHaveLength(0);
    expect(r.alertas[0]).toMatch(/Receita anual/);
  });

  it('serviços de R$ 600 mil: gera três cenários e escolhe o menor total', () => {
    const r = simularRegimes({ tipoAtividade: 'SERVICOS', receitaAnual: 600000, folhaAnual: 180000, regimeAtual: 'LUCRO_PRESUMIDO' });
    expect(r.cenarios.map((c) => c.regime)).toEqual(['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL']);
    const menor = Math.min(...r.cenarios.filter((c) => c.viavel).map((c) => c.totalAnual));
    expect(r.cenarios.find((c) => c.regime === r.melhorRegime)!.totalAnual).toBe(menor);
    expect(r.status).toBe('PENDENTE_CONFERENCIA');
  });

  it('Presumido de serviços: IRPJ = 15% da base de 32% da receita', () => {
    const r = simularRegimes({ tipoAtividade: 'SERVICOS', receitaAnual: 500000 });
    const irpj = r.cenarios[1].tributos[0].valor;
    expect(irpj).toBeCloseTo(500000 * 0.32 * 0.15, 2);
  });

  it('acima do limite do Simples: cenário inviável', () => {
    const r = simularRegimes({ tipoAtividade: 'COMERCIO', receitaAnual: 6_000_000 });
    expect(r.cenarios[0].viavel).toBe(false);
    expect(r.melhorRegime).not.toBe('SIMPLES_NACIONAL');
  });

  it('lista hipóteses quando faltam dados e sinaliza economia frente ao regime atual', () => {
    const r = simularRegimes({ tipoAtividade: 'COMERCIO', receitaAnual: 1_000_000, regimeAtual: 'LUCRO_REAL' });
    expect(r.hipoteses.length).toBeGreaterThan(0);
    expect(r.economiaAnualFrenteAoAtual).not.toBeNull();
  });
});

import { montarPlanoPorRegras } from './plano-por-regras.util';
describe('montarPlanoPorRegras', () => {
  it('inclui comparativo, hipóteses e aviso de conferência', () => {
    const sim = simularRegimes({ tipoAtividade: 'SERVICOS', receitaAnual: 400000, regimeAtual: 'LUCRO_PRESUMIDO' });
    const t = montarPlanoPorRegras('Clínica X', sim, ['Sem parametrização']);
    expect(t).toContain('Clínica X');
    expect(t).toContain('Comparativo anual');
    expect(t).toContain('PENDENTE');
    expect(t).toContain('Sem parametrização');
  });
});

describe('IBS/CBS informativo', () => {
  it('só aparece para contribuinte e não altera os totais', () => {
    const base = simularRegimes({ tipoAtividade: 'SERVICOS', receitaAnual: 1_000_000 });
    const com = simularRegimes({ tipoAtividade: 'SERVICOS', receitaAnual: 1_000_000, contribuinteIbsCbs: true });
    expect(base.ibsCbs).toBeNull();
    expect(com.ibsCbs?.valorEstimadoAnual).toBeCloseTo(10000, 2);
    expect(com.cenarios.map((c) => c.totalAnual)).toEqual(base.cenarios.map((c) => c.totalAnual));
  });
});
