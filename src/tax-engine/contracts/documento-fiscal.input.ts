import {
  DestinacaoItem,
  FatoGeradorIs,
  IndicadorContribuinteIcms,
  ModoArredondamento,
  ModoCalculo,
  RegimeIbsCbs,
  RegimeTributarioEmpresa,
  TipoItem,
  TipoPessoa,
  ValorEntrada,
} from './tipos-comuns';

/** Data civil "AAAA-MM-DD" (sem fuso). */
export type DataCivil = string;

// ── Partes ──────────────────────────────────────────────────────────────────

export interface ParteFiscal {
  /** CNPJ ou CPF, somente dígitos. Vazio para estrangeiro/consumidor não identificado. */
  documento?: string;
  tipoPessoa: TipoPessoa;
  uf: string;
  /** Código IBGE do município (7 dígitos). */
  municipioIbge: string;
  regimeTributario: RegimeTributarioEmpresa;
  indicadorContribuinteIcms: IndicadorContribuinteIcms;
  inscricaoEstadual?: string;
  /** Contribuinte do IBS/CBS (reforma). */
  contribuinteIbsCbs: boolean;
  regimeIbsCbs?: RegimeIbsCbs;
  /** Localizado na Zona Franca de Manaus. */
  zonaFrancaManaus?: boolean;
  /** Localizado em Área de Livre Comércio. */
  areaLivreComercio?: boolean;
}

// ── Operação ────────────────────────────────────────────────────────────────

export type TipoOperacao =
  | 'VENDA'
  | 'COMPRA'
  | 'DEVOLUCAO_VENDA'
  | 'DEVOLUCAO_COMPRA'
  | 'TRANSFERENCIA'
  | 'REMESSA'
  | 'RETORNO'
  | 'BONIFICACAO'
  | 'PRESTACAO_SERVICO'
  | 'IMPORTACAO'
  | 'EXPORTACAO'
  | 'OUTRA';

export type FinalidadeDocumento = 'NORMAL' | 'COMPLEMENTAR' | 'AJUSTE' | 'DEVOLUCAO';

export type PresencaComprador = 'PRESENCIAL' | 'INTERNET' | 'TELEATENDIMENTO' | 'DOMICILIO' | 'OUTRA' | 'NAO_APLICA';

/** modFrete da NF-e. */
export type ModalidadeFrete = 'SEM_FRETE' | 'CIF' | 'FOB' | 'TERCEIROS' | 'PROPRIO_REMETENTE' | 'PROPRIO_DESTINATARIO';

export interface FreteDocumento {
  modalidade: ModalidadeFrete;
  /** Valor total do frete cobrado no documento. */
  valor: ValorEntrada;
  /** Frete destacado pelo emitente integra a base de cálculo (regra geral: sim). */
  integraBase?: boolean;
}

export interface LocalEntrega {
  uf: string;
  municipioIbge: string;
}

export interface OperacaoFiscal {
  tipo: TipoOperacao;
  finalidade: FinalidadeDocumento;
  naturezaOperacao: string;
  consumidorFinal: boolean;
  presencaComprador?: PresencaComprador;
  /** Operação com o exterior altera incidência (exportação/importação). */
  exterior?: 'NAO' | 'IMPORTACAO' | 'EXPORTACAO';
  frete: FreteDocumento;
  seguro?: ValorEntrada;
  outrasDespesas?: ValorEntrada;
  /** Local de entrega, quando diferente do endereço do destinatário (define destino do IBS/CBS). */
  localEntrega?: LocalEntrega;
}

// ── Itens ───────────────────────────────────────────────────────────────────

export interface ItemFiscal {
  numero: number;
  tipo: TipoItem;
  descricao: string;
  /** NCM (8 dígitos) — mercadorias. */
  ncm?: string;
  /** NBS — serviços e intangíveis. */
  nbs?: string;
  cest?: string;
  /** Item da lista de serviços (LC 116), ex.: "4.01" — serviços sujeitos a ISS. */
  codigoServicoLc116?: string;
  cfop: string;
  /** Origem da mercadoria (0 a 8). */
  origemMercadoria?: string;
  /** CST do ICMS (regime normal) ou CSOSN (Simples). Informe um dos dois. */
  cstIcms?: string;
  csosn?: string;
  cstPis?: string;
  cstCofins?: string;
  cstIpi?: string;
  /** CST do IBS/CBS (3 dígitos). */
  cstIbsCbs?: string;
  /** Classificação tributária do IBS/CBS (cClassTrib, 6 dígitos). */
  cClassTrib?: string;
  /** "Ex" da TIPI, quando houver. */
  exTipi?: string;
  /** Destinação do item (define DIFAL de uso/consumo/ativo e direito a crédito). */
  destinacao?: DestinacaoItem;
  /** ISS: dedução de materiais/subempreitada permitida (parametrizável por item). */
  deducaoMateriaisIss?: ValorEntrada;
  /** Imposto Seletivo: fato gerador do item (o motor não presume que o emitente é produtor/importador). */
  fatoGeradorIs?: FatoGeradorIs;
  unidade: string;
  quantidade: ValorEntrada;
  valorUnitario: ValorEntrada;
  /** Se omitido, o motor usa quantidade × valorUnitario. */
  valorBruto?: ValorEntrada;
  desconto?: ValorEntrada;
  /** Frete/seguro/outras despesas já rateados ao item. Se omitidos, o motor ratea os do documento. */
  frete?: ValorEntrada;
  seguro?: ValorEntrada;
  outrasDespesas?: ValorEntrada;
}

// ── Financeiro ──────────────────────────────────────────────────────────────

export type CondicaoPagamento = 'A_VISTA' | 'A_PRAZO';
export type StatusLiquidacao = 'NAO_LIQUIDADO' | 'PARCIAL' | 'LIQUIDADO';

export interface ParcelaFinanceira {
  vencimento: DataCivil;
  valor: ValorEntrada;
}

/** Split Payment (reforma): recolhimento do IBS/CBS no momento da liquidação financeira. */
export interface SplitPayment {
  aplicavel: boolean;
  /** Meio de pagamento que dispara o split (PIX, cartão, boleto...). */
  meioPagamento?: string;
  statusLiquidacao: StatusLiquidacao;
  dataLiquidacao?: DataCivil;
  valorLiquidado?: ValorEntrada;
}

export interface StatusFinanceiro {
  condicaoPagamento: CondicaoPagamento;
  /** Código de forma de pagamento (tPag da NF-e). */
  formaPagamento?: string;
  statusLiquidacao: StatusLiquidacao;
  parcelas?: ParcelaFinanceira[];
  splitPayment?: SplitPayment;
}

// ── Opções do cálculo ───────────────────────────────────────────────────────

export interface OpcoesCalculo {
  /** Padrão: o motor decide pela data do fato gerador (antes de 2026 = ATUAL; de 2026 em diante = HIBRIDO). */
  modo?: ModoCalculo;
  /** Padrão: BANCARIO_ABNT. */
  arredondamento?: ModoArredondamento;
  /** Casas do valor final. Padrão: 2. */
  casasValorFinal?: number;
}

// ── Documento ───────────────────────────────────────────────────────────────

export type ModeloDocumento = 'NFE' | 'NFCE' | 'NFSE' | 'CTE' | 'OUTRO';

export interface DocumentoFiscalInput {
  modelo: ModeloDocumento;
  dataEmissao: DataCivil;
  /** Data do fato gerador; define quais regras estão vigentes. Padrão: dataEmissao. */
  dataFatoGerador?: DataCivil;
  emitente: ParteFiscal;
  destinatario: ParteFiscal;
  operacao: OperacaoFiscal;
  itens: ItemFiscal[];
  financeiro: StatusFinanceiro;
  opcoes?: OpcoesCalculo;
}
