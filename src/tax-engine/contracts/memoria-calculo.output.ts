import type Decimal from 'decimal.js';
import { ModoArredondamento, ModoCalculo, RegimeDeCalculo, StatusConferencia, Tributo } from './tipos-comuns';

/**
 * Memória de cálculo: mostra, por item e consolidada, COMO cada valor foi obtido,
 * para o contador conferir passo a passo. Valores são Decimal de alta precisão;
 * use `serializarMemoria` para transformá-los em texto (JSON) com a escala certa.
 */

/** Referência à linha de regra (tabela versionada) que sustentou o cálculo. */
export interface RegraAplicada {
  tabela: string;
  id: string;
  vigenciaInicio: string;
  vigenciaFim: string | null;
  statusConferencia: StatusConferencia;
}

/** Ajuste somado ou subtraído da base original. */
export interface AjusteBase {
  descricao: string;
  valor: Decimal;
  baseLegal?: string;
}

export type OrigemRedutor = 'REDUCAO_BASE' | 'CCLASSTRIB' | 'REGIME_ESPECIAL' | 'TRANSICAO' | 'SIMPLES_NACIONAL' | 'OUTRA';

export interface RedutorAplicado {
  origem: OrigemRedutor;
  /** Percentual de redução (0 a 100) aplicado à base ou à alíquota. */
  percentual: Decimal;
  descricao: string;
  baseLegal?: string;
}

export interface LinhaCalculoTributo {
  tributo: Tributo;
  regime: RegimeDeCalculo;
  /** Base antes de qualquer ajuste (ex.: valor dos produtos). */
  baseOriginal: Decimal;
  adicoes: AjusteBase[];
  exclusoes: AjusteBase[];
  /** baseOriginal + adições − exclusões, após redutor de base (se houver). */
  baseFinal: Decimal;
  /** Alíquota da tabela, em percentual (ex.: 18). */
  aliquotaNominal: Decimal;
  redutor: RedutorAplicado | null;
  /** Demais redutores além do principal (ex.: redução de base + redução da transição). */
  redutoresAdicionais?: RedutorAplicado[];
  /** Alíquota após o redutor e o escalonamento da transição, em percentual. */
  aliquotaEfetiva: Decimal;
  /** Valor com 6 casas (intermediário). */
  valorIntermediario: Decimal;
  /** Valor final arredondado (2 casas, bancário/ABNT por padrão). */
  valorCalculado: Decimal;
  /** Normas que sustentam a linha (artigos, convênios, resoluções). */
  baseLegal: string[];
  regrasAplicadas: RegraAplicada[];
  /** Observações/avisos específicos da linha (ex.: regra PENDENTE, cashback elegível). */
  observacoes: string[];
}

/** Marcadores de segregação de receita (Simples Nacional) derivados dos dados do item. */
export interface MarcadoresItem {
  substituicaoTributaria: boolean;
  monofasico: boolean;
  exportacao: boolean;
  devolucao: boolean;
}

export interface MemoriaItem {
  numeroItem: number;
  valorBruto: Decimal;
  desconto: Decimal;
  freteRateado: Decimal;
  seguroRateado: Decimal;
  outrasDespesasRateadas: Decimal;
  /** Valor total do item (bruto − desconto + frete + seguro + outras despesas). */
  valorTotalItem: Decimal;
  linhas: LinhaCalculoTributo[];
  marcadores: MarcadoresItem;
  destinacao?: string;
  /** Elegível ao cashback pela cClassTrib do item. */
  elegivelCashback: boolean;
  alertas: string[];
}

export interface ConsolidadoTributo {
  tributo: Tributo;
  regime: RegimeDeCalculo;
  baseFinal: Decimal;
  valorCalculado: Decimal;
}

export interface ConsolidadoCalculo {
  totalProdutosServicos: Decimal;
  totalDescontos: Decimal;
  totalFrete: Decimal;
  totalSeguro: Decimal;
  totalOutrasDespesas: Decimal;
  porTributo: ConsolidadoTributo[];
  totalTributosAtuais: Decimal;
  totalTributosReforma: Decimal;
  totalTributos: Decimal;
  /** Valor total do documento (itens + frete + seguro + outras despesas − desconto). */
  valorTotalDocumento: Decimal;
}

export interface ResumoSplitPayment {
  aplicavel: boolean;
  /** IBS + CBS devidos no documento (base do split). */
  valorIbsCbs: Decimal;
  /** Parcela a recolher na liquidação financeira informada. */
  valorARecolherNaLiquidacao: Decimal;
  statusLiquidacao: string;
}

export interface MemoriaCalculo {
  versaoMotor: string;
  calculadoEm: string;
  dataReferencia: string;
  modoCalculo: ModoCalculo;
  anoTransicao: number | null;
  arredondamento: ModoArredondamento;
  casasValorFinal: number;
  itens: MemoriaItem[];
  consolidado: ConsolidadoCalculo;
  splitPayment: ResumoSplitPayment | null;
  /** Regras usadas com status PENDENTE, regras ausentes e demais avisos do documento. */
  alertas: string[];
  avisoLegal: string;
}
