/**
 * Vocabulário comum do motor. Usamos objetos `as const` + união de literais (e não `enum`)
 * para os valores trafegarem como texto simples em JSON e no banco.
 */

export const TRIBUTOS = ['ICMS', 'ICMS_ST', 'FCP', 'ICMS_DIFAL', 'FCP_DIFAL', 'IPI', 'PIS', 'COFINS', 'ISS', 'CBS', 'IBS_UF', 'IBS_MUNICIPIO', 'IS'] as const;
export type Tributo = (typeof TRIBUTOS)[number];

/** Qual "mundo" de regras gerou a linha: legislação atual ou Reforma Tributária. */
export type RegimeDeCalculo = 'ATUAL' | 'REFORMA';

/** Como o motor escolhe o mundo de regras. HIBRIDO calcula os dois e escalona pelo cronograma de transição. */
export type ModoCalculo = 'ATUAL' | 'REFORMA' | 'HIBRIDO';

export type RegimeTributarioEmpresa =
  | 'MEI'
  | 'SIMPLES_NACIONAL'
  | 'SIMPLES_EXCESSO_SUBLIMITE'
  | 'LUCRO_PRESUMIDO'
  | 'LUCRO_REAL'
  | 'NAO_CONTRIBUINTE';

/** Regime de apuração do IBS/CBS da parte. */
export type RegimeIbsCbs = 'REGULAR' | 'SIMPLES_NO_DAS' | 'SIMPLES_POR_FORA' | 'NAO_CONTRIBUINTE';

/** indIEDest da NF-e: 1 contribuinte ICMS, 2 isento, 9 não contribuinte. */
export type IndicadorContribuinteIcms = '1' | '2' | '9';

export type TipoPessoa = 'JURIDICA' | 'FISICA' | 'ESTRANGEIRO';

export type TipoItem = 'MERCADORIA' | 'SERVICO';

export type ModoArredondamento =
  /** Arredondamento bancário (meio para o par), equivalente à NBR 5891 da ABNT. Padrão do motor. */
  | 'BANCARIO_ABNT'
  /** Meio para cima, quando a norma do tributo/UF exigir. */
  | 'MEIO_ACIMA';

/** Situação de conferência de uma regra/tabela. Só CONFERIDO foi validado por contador. */
export type StatusConferencia = 'PENDENTE' | 'CONFERIDO';

/** Tipo de entrada em `Valor`: texto decimal ("1234.56") é o formato preferido; number é aceito. */
export type ValorEntrada = string | number;

/** Destinação da mercadoria/serviço adquirido: define direito a crédito e a incidência do DIFAL. */
export type DestinacaoItem =
  | 'REVENDA'
  | 'INDUSTRIALIZACAO'
  | 'INSUMO_SERVICO'
  | 'USO_CONSUMO'
  | 'ATIVO_IMOBILIZADO'
  | 'USO_CONSUMO_PESSOAL'
  | 'OUTRA';

/** Fato gerador do Imposto Seletivo informado para o item. */
export type FatoGeradorIs = 'PRODUCAO' | 'EXTRACAO' | 'IMPORTACAO' | 'NAO_APLICA';

export type DirecaoDocumento = 'SAIDA' | 'ENTRADA';
