import type { FaixaSimplesNacional } from '../apuracao/utils/simples-nacional.util';

/**
 * Valores PADRÃO usados quando não há versão cadastrada no banco para a competência.
 * Origem: tabelas do Simples Nacional da LC 123/2006 com a redação da LC 155/2016 (vigentes desde 01/01/2018).
 * ATENÇÃO: são valores de referência com status PENDENTE de conferência por contador.
 * A repartição por tributo (IRPJ, CSLL, COFINS, PIS, CPP, ICMS, ISS) NÃO está incluída de propósito,
 * para não entrar no sistema sem conferência na fonte oficial.
 */
export interface ParametroPadrao<T = unknown> {
  chave: string;
  vigenciaInicio: string; // AAAA-MM-DD
  fonte: string;
  dados: T;
}

const FONTE_SIMPLES = 'LC 123/2006, Anexos I a V, redação da LC 155/2016 (conferir no texto oficial)';

const f = (ate: number, aliquotaNominal: number, parcelaDeduzir: number): FaixaSimplesNacional => ({
  ate,
  aliquotaNominal,
  parcelaDeduzir,
});

export const TABELAS_SIMPLES_PADRAO: Record<'I' | 'II' | 'III' | 'IV' | 'V', FaixaSimplesNacional[]> = {
  I: [f(180000, 0.04, 0), f(360000, 0.073, 5940), f(720000, 0.095, 13860), f(1800000, 0.107, 22500), f(3600000, 0.143, 87300), f(4800000, 0.19, 378000)],
  II: [f(180000, 0.045, 0), f(360000, 0.078, 5940), f(720000, 0.1, 13860), f(1800000, 0.112, 22500), f(3600000, 0.147, 85500), f(4800000, 0.3, 720000)],
  III: [f(180000, 0.06, 0), f(360000, 0.112, 9360), f(720000, 0.135, 17640), f(1800000, 0.16, 35640), f(3600000, 0.21, 125640), f(4800000, 0.33, 648000)],
  IV: [f(180000, 0.045, 0), f(360000, 0.09, 8100), f(720000, 0.102, 12420), f(1800000, 0.14, 39780), f(3600000, 0.22, 183780), f(4800000, 0.33, 828000)],
  V: [f(180000, 0.155, 0), f(360000, 0.18, 4500), f(720000, 0.195, 9900), f(1800000, 0.205, 17100), f(3600000, 0.23, 62100), f(4800000, 0.305, 540000)],
};

export const LIMITE_SIMPLES_ANUAL = 4800000;
export const LIMIAR_FATOR_R = 0.28;

export const PARAMETROS_PADRAO: ParametroPadrao[] = [
  ...(Object.keys(TABELAS_SIMPLES_PADRAO) as Array<keyof typeof TABELAS_SIMPLES_PADRAO>).map((anexo) => ({
    chave: `SIMPLES_ANEXO_${anexo}`,
    vigenciaInicio: '2018-01-01',
    fonte: FONTE_SIMPLES,
    dados: { faixas: TABELAS_SIMPLES_PADRAO[anexo], limiteAnual: LIMITE_SIMPLES_ANUAL },
  })),
  {
    chave: 'SIMPLES_FATOR_R',
    vigenciaInicio: '2018-01-01',
    fonte: 'LC 123/2006, art. 18, §5º-J a §5º-M (conferir no texto oficial)',
    dados: { limiar: LIMIAR_FATOR_R },
  },
];
