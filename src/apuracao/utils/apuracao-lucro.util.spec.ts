import { apurarLucro, EntradaApuracaoLucro, ParametrosApuracaoLucro } from './apuracao-lucro.util';

const params: ParametrosApuracaoLucro = {
  irpjCsll: { irpjAliquota: 15, irpjAdicionalAliquota: 10, irpjAdicionalLimiteTrimestral: 60000, csllAliquota: 9 },
  presuncao: { atividades: { COMERCIO_INDUSTRIA: { irpj: 8, csll: 12 }, SERVICOS_GERAIS: { irpj: 32, csll: 32 } } },
  limiteCompensacaoPercentual: 30,
  pisCofins: { cumulativo: { pis: 0.65, cofins: 3 }, naoCumulativo: { pis: 1.65, cofins: 7.6 } },
};
const base: EntradaApuracaoLucro = {
  regime: 'LUCRO_PRESUMIDO', receitaBrutaMes: 100000, devolucoesCancelamentos: 0, icmsDebitos: 0, icmsCreditos: 0, ipiDebitos: 0, ipiCreditos: 0,
  issDevido: 0, pisCreditos: 0, cofinsCreditos: 0, retencaoIrrf: 0, retencaoCsll: 0, retencaoPis: 0, retencaoCofins: 0, retencaoIss: 0,
  receitasPorAtividade: {}, outrosAcrescimos: 0, modalidadeLucroReal: 'TRIMESTRAL', mesesAcumulados: 3, lucroContabil: 0, adicoes: [], exclusoes: [],
  prejuizoFiscalAnterior: 0, baseNegativaCsllAnterior: 0, estimativaIrpjPaga: 0, estimativaCsllPaga: 0,
};
const v = (r: ReturnType<typeof apurarLucro>, t: string) => r.linhas.find((l) => l.tributo === t)!;

describe('apurarLucro', () => {
  it('Lucro Presumido: comércio R$ 300 mil no trimestre', () => {
    const r = apurarLucro({ ...base, receitasPorAtividade: { COMERCIO_INDUSTRIA: 300000 } }, params);
    expect(v(r, 'IRPJ').aPagar.toString()).toBe('3600'); // 8% = 24.000 × 15%, sem adicional
    expect(v(r, 'CSLL').aPagar.toString()).toBe('3240'); // 12% = 36.000 × 9%
    expect(v(r, 'PIS').aPagar.toString()).toBe('650');
    expect(v(r, 'COFINS').aPagar.toString()).toBe('3000');
    expect(r.valorApurado.toString()).toBe('10490');
  });

  it('Lucro Presumido: adicional de 10% e retenções compensadas', () => {
    const r = apurarLucro({ ...base, receitasPorAtividade: { SERVICOS_GERAIS: 400000 }, retencaoIrrf: 1000 }, params);
    // base IRPJ 128.000: 15% = 19.200 + adicional 10% × (128.000 − 60.000) = 6.800 → 26.000 − 1.000 retido
    expect(v(r, 'IRPJ').aPagar.toString()).toBe('25000');
    expect(v(r, 'CSLL').aPagar.toString()).toBe('11520'); // 128.000 × 9%
  });

  it('Lucro Real: adições, exclusões e trava de 30% na compensação do prejuízo', () => {
    const r = apurarLucro({
      ...base, regime: 'LUCRO_REAL', lucroContabil: 100000, adicoes: [{ descricao: 'Multas', valor: 20000 }], exclusoes: [{ descricao: 'Dividendos', valor: 10000 }],
      prejuizoFiscalAnterior: 50000, baseNegativaCsllAnterior: 20000, receitaBrutaMes: 100000,
    }, params);
    // lucro antes 110.000; compensa 30% = 33.000 → 77.000: IRPJ 11.550 + adicional 1.700
    expect(v(r, 'IRPJ').aPagar.toString()).toBe('13250');
    // CSLL: 110.000 − 20.000 (saldo menor que o teto de 33.000) = 90.000 × 9%
    expect(v(r, 'CSLL').aPagar.toString()).toBe('8100');
    // PIS/COFINS não cumulativos, com crédito zerado
    expect(v(r, 'PIS').aPagar.toString()).toBe('1650');
    expect(v(r, 'COFINS').aPagar.toString()).toBe('7600');
  });

  it('Lucro Real: créditos de PIS/COFINS reduzem o devido; no Presumido são ignorados com alerta', () => {
    const real = apurarLucro({ ...base, regime: 'LUCRO_REAL', pisCreditos: 500, cofinsCreditos: 2000 }, params);
    expect(v(real, 'PIS').aPagar.toString()).toBe('1150');
    const pres = apurarLucro({ ...base, pisCreditos: 500 }, params);
    expect(v(pres, 'PIS').aPagar.toString()).toBe('650');
    expect(pres.alertas.join(' ')).toContain('cumulativo');
  });

  it('prejuízo no período constitui saldo e não gera IRPJ', () => {
    const r = apurarLucro({ ...base, regime: 'LUCRO_REAL', lucroContabil: -40000 }, params);
    expect(v(r, 'IRPJ').aPagar.toString()).toBe('0');
    expect(v(r, 'CSLL').aPagar.toString()).toBe('0');
  });
});
