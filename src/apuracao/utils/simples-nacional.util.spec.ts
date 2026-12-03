import { calcularSimplesNacional, resolverAnexoFatorR } from './simples-nacional.util';

/**
 * Casos conferíveis à mão. Fórmula: ((RBT12 × alíquota nominal) − parcela a deduzir) ÷ RBT12.
 * Estes testes validam a ARITMÉTICA do motor sobre as tabelas padrão; a conferência das tabelas
 * contra o texto oficial e o PGDAS-D deve ser feita pelos contadores.
 */
describe('calcularSimplesNacional', () => {
  it('Anexo I, RBT12 300.000 (2ª faixa): efetiva 5,32%', () => {
    // (300000 × 0,073 − 5940) / 300000 = 0,0532
    const r = calcularSimplesNacional({ anexo: 'I', receitaBrutaUltimos12Meses: 300000, receitaBrutaDoMes: 25000 });
    expect(r.faixaUtilizada).toBe(2);
    expect(r.aliquotaEfetiva).toBe(5.32);
    expect(r.valorDevido).toBe(1330);
  });

  it('Anexo I, 1ª faixa: efetiva igual à nominal (4%)', () => {
    const r = calcularSimplesNacional({ anexo: 'I', receitaBrutaUltimos12Meses: 100000, receitaBrutaDoMes: 10000 });
    expect(r.aliquotaEfetiva).toBe(4);
    expect(r.valorDevido).toBe(400);
  });

  it('Anexo III, RBT12 480.000 (3ª faixa): efetiva 9,825%', () => {
    // (480000 × 0,135 − 17640) / 480000 = 0,09825
    const r = calcularSimplesNacional({ anexo: 'III', receitaBrutaUltimos12Meses: 480000, receitaBrutaDoMes: 40000 });
    expect(r.faixaUtilizada).toBe(3);
    expect(r.aliquotaEfetiva).toBe(9.825);
    expect(r.valorDevido).toBe(3930);
  });

  it('Anexo V, RBT12 200.000 (2ª faixa): efetiva 15,75%', () => {
    // (200000 × 0,18 − 4500) / 200000 = 0,1575
    const r = calcularSimplesNacional({ anexo: 'V', receitaBrutaUltimos12Meses: 200000, receitaBrutaDoMes: 20000 });
    expect(r.aliquotaEfetiva).toBe(15.75);
    expect(r.valorDevido).toBe(3150);
  });

  it('Anexo II e IV usam suas próprias tabelas', () => {
    const ii = calcularSimplesNacional({ anexo: 'II', receitaBrutaUltimos12Meses: 100000, receitaBrutaDoMes: 10000 });
    const iv = calcularSimplesNacional({ anexo: 'IV', receitaBrutaUltimos12Meses: 100000, receitaBrutaDoMes: 10000 });
    expect(ii.aliquotaEfetiva).toBe(4.5);
    expect(iv.aliquotaEfetiva).toBe(4.5);
  });

  it('usa a tabela informada (parâmetro vigente) em vez do padrão', () => {
    const r = calcularSimplesNacional({
      anexo: 'I',
      receitaBrutaUltimos12Meses: 100000,
      receitaBrutaDoMes: 10000,
      faixas: [{ ate: 180000, aliquotaNominal: 0.05, parcelaDeduzir: 0 }],
    });
    expect(r.aliquotaEfetiva).toBe(5);
    expect(r.valorDevido).toBe(500);
  });

  it('rejeita RBT12 acima do limite e RBT12 zerada', () => {
    expect(() => calcularSimplesNacional({ anexo: 'I', receitaBrutaUltimos12Meses: 4800000.01, receitaBrutaDoMes: 1 })).toThrow(/excede o limite/);
    expect(() => calcularSimplesNacional({ anexo: 'I', receitaBrutaUltimos12Meses: 0, receitaBrutaDoMes: 1 })).toThrow(/maior que zero/);
  });

  it('aceita RBT12 exatamente no teto de uma faixa (180.000 fica na 1ª)', () => {
    const r = calcularSimplesNacional({ anexo: 'I', receitaBrutaUltimos12Meses: 180000, receitaBrutaDoMes: 1000 });
    expect(r.faixaUtilizada).toBe(1);
  });
});

describe('resolverAnexoFatorR', () => {
  it('Anexo V com folha de 28% da RBT12 migra para o Anexo III', () => {
    const r = resolverAnexoFatorR({ anexo: 'V', receitaBrutaUltimos12Meses: 100000, folhaSalarios12Meses: 28000 });
    expect(r).toEqual({ anexoEfetivo: 'III', fatorR: 0.28, aplicado: true });
  });

  it('Anexo V com folha abaixo de 28% permanece no V', () => {
    const r = resolverAnexoFatorR({ anexo: 'V', receitaBrutaUltimos12Meses: 100000, folhaSalarios12Meses: 27999 });
    expect(r.anexoEfetivo).toBe('V');
  });

  it('sem folha informada ou para outros anexos, nada muda', () => {
    expect(resolverAnexoFatorR({ anexo: 'V', receitaBrutaUltimos12Meses: 100000 }).aplicado).toBe(false);
    expect(resolverAnexoFatorR({ anexo: 'III', receitaBrutaUltimos12Meses: 100000, folhaSalarios12Meses: 90000 }).anexoEfetivo).toBe('III');
  });
});
