import { apenasDigitos, escolherMaisEspecifica, normalizarCodigoServico } from './especificidade.util';
import { dataCivilParaUtc } from './vigencia.util';

const linha = (id: string, ncmPrefixo: string, cest = '', inicio = '2026-01-01') => ({
  id,
  ncmPrefixo,
  cest,
  vigenciaInicio: dataCivilParaUtc(inicio),
  vigenciaFim: null,
});

describe('especificidade.util', () => {
  it('normaliza NCM e código de serviço', () => {
    expect(apenasDigitos('3923.10.90')).toBe('39231090');
    expect(normalizarCodigoServico('4.01')).toBe('4.01');
    expect(normalizarCodigoServico('401')).toBe('4.01');
    expect(normalizarCodigoServico('04.01')).toBe('4.01');
    expect(normalizarCodigoServico('17.19')).toBe('17.19');
    expect(normalizarCodigoServico('1705')).toBe('17.05');
  });

  it('prefere o prefixo de NCM mais longo; regra geral é o último recurso', () => {
    const geral = linha('geral', '');
    const cap = linha('cap39', '39');
    const pos = linha('pos3923', '3923');
    expect(escolherMaisEspecifica([geral, cap, pos], '39231090')?.id).toBe('pos3923');
    expect(escolherMaisEspecifica([geral, cap, pos], '39100000')?.id).toBe('cap39');
    expect(escolherMaisEspecifica([geral, cap, pos], '84000000')?.id).toBe('geral');
  });

  it('CEST igual vale mais que prefixo de NCM', () => {
    const porNcm = linha('ncm', '39231090');
    const porCest = linha('cest', '39', '1234567');
    expect(escolherMaisEspecifica([porNcm, porCest], '39231090', '1234567')?.id).toBe('cest');
    expect(escolherMaisEspecifica([porNcm, porCest], '39231090')?.id).toBe('ncm');
  });

  it('sem NCM só casa a regra geral', () => {
    expect(escolherMaisEspecifica([linha('cap39', '39'), linha('geral', '')], undefined)?.id).toBe('geral');
    expect(escolherMaisEspecifica([linha('cap39', '39')], undefined)).toBeNull();
  });

  it('empate de especificidade: vigência mais recente', () => {
    const velha = linha('velha', '39', '', '2020-01-01');
    const nova = linha('nova', '39', '', '2026-01-01');
    expect(escolherMaisEspecifica([velha, nova], '39231090')?.id).toBe('nova');
  });
});
