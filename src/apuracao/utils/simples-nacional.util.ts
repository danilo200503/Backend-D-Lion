import {
  LIMIAR_FATOR_R,
  LIMITE_SIMPLES_ANUAL,
  TABELAS_SIMPLES_PADRAO,
} from '../../parametros-fiscais/parametros-fiscais.defaults';

export interface FaixaSimplesNacional {
  ate: number;
  aliquotaNominal: number;
  parcelaDeduzir: number;
}

export type AnexoSimples = 'I' | 'II' | 'III' | 'IV' | 'V';

// Mantidos por compatibilidade com código existente; a fonte única agora é parametros-fiscais.defaults.
export const TABELA_ANEXO_I_COMERCIO: FaixaSimplesNacional[] = TABELAS_SIMPLES_PADRAO.I;
export const TABELA_ANEXO_III_SERVICOS: FaixaSimplesNacional[] = TABELAS_SIMPLES_PADRAO.III;

export interface ResultadoFatorR {
  anexoEfetivo: AnexoSimples;
  fatorR?: number;
  aplicado: boolean;
}

/**
 * Fator R: atividades do Anexo V migram para o Anexo III quando a folha de salários
 * (12 meses) dividida pela RBT12 é >= ao limiar (28% por padrão).
 * Sem a folha informada, mantém o anexo pedido.
 */
export function resolverAnexoFatorR(params: {
  anexo: AnexoSimples;
  receitaBrutaUltimos12Meses: number;
  folhaSalarios12Meses?: number;
  limiar?: number;
}): ResultadoFatorR {
  if (params.anexo !== 'V' || params.folhaSalarios12Meses === undefined || params.receitaBrutaUltimos12Meses <= 0) {
    return { anexoEfetivo: params.anexo, aplicado: false };
  }
  const fatorR = params.folhaSalarios12Meses / params.receitaBrutaUltimos12Meses;
  const limiar = params.limiar ?? LIMIAR_FATOR_R;
  return { anexoEfetivo: fatorR >= limiar ? 'III' : 'V', fatorR: Number(fatorR.toFixed(6)), aplicado: true };
}

export interface ResultadoSimples {
  aliquotaEfetiva: number;
  valorDevido: number;
  faixaUtilizada: number;
  aliquotaNominal: number;
  parcelaDeduzir: number;
}

export function calcularSimplesNacional(params: {
  anexo: AnexoSimples;
  receitaBrutaUltimos12Meses: number;
  receitaBrutaDoMes: number;
  /** Tabela vigente na competência (vinda dos parâmetros); sem ela usa o padrão do código. */
  faixas?: FaixaSimplesNacional[];
  limiteAnual?: number;
}): ResultadoSimples {
  const tabela = params.faixas ?? TABELAS_SIMPLES_PADRAO[params.anexo];
  const limite = params.limiteAnual ?? LIMITE_SIMPLES_ANUAL;

  if (params.receitaBrutaUltimos12Meses <= 0) {
    throw new Error('A receita bruta dos últimos 12 meses (RBT12) deve ser maior que zero.');
  }

  if (params.receitaBrutaUltimos12Meses > limite) {
    throw new Error(
      `Receita bruta dos últimos 12 meses excede o limite do Simples Nacional (R$ ${limite.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}). Esta empresa deve ser tributada em outro regime.`,
    );
  }

  const indiceFaixa = tabela.findIndex((faixa) => params.receitaBrutaUltimos12Meses <= faixa.ate);
  const indice = indiceFaixa === -1 ? tabela.length - 1 : indiceFaixa;
  const faixa = tabela[indice];

  const aliquotaEfetiva =
    (params.receitaBrutaUltimos12Meses * faixa.aliquotaNominal - faixa.parcelaDeduzir) /
    params.receitaBrutaUltimos12Meses;

  const aliquotaEfetivaFinal = Math.max(0, aliquotaEfetiva);
  const valorDevido = aliquotaEfetivaFinal * params.receitaBrutaDoMes;

  return {
    aliquotaEfetiva: Number((aliquotaEfetivaFinal * 100).toFixed(4)),
    valorDevido: Number(valorDevido.toFixed(2)),
    faixaUtilizada: indice + 1,
    aliquotaNominal: faixa.aliquotaNominal,
    parcelaDeduzir: faixa.parcelaDeduzir,
  };
}
