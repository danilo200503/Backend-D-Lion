/** Versão do contrato/motor gravada em toda memória de cálculo (rastreabilidade). */
export const VERSAO_MOTOR = '0.1.0-etapa1';

/** Casas decimais dos cálculos intermediários (bases, alíquotas efetivas, rateios). */
export const CASAS_INTERMEDIARIAS = 6;

/** Casas decimais do valor final de cada tributo (centavos). */
export const CASAS_VALOR_FINAL = 2;

/** Precisão total (dígitos significativos) do contexto Decimal; folga larga para nunca perder dígitos antes do arredondamento. */
export const PRECISAO_DECIMAL = 40;

export const AVISO_LEGAL_MOTOR =
  'Memória de cálculo de apoio, sem validade fiscal. Regras e alíquotas com statusConferencia PENDENTE ' +
  'não foram validadas por contador; a nota só é válida quando emitida e autorizada pelo fisco.';

/** Ano em que a Reforma Tributária (EC 132/2023, LC 214/2025) começa o período de teste. */
export const ANO_INICIO_TRANSICAO = 2026;
/** Último ano do cronograma de transição. */
export const ANO_FIM_TRANSICAO = 2033;
