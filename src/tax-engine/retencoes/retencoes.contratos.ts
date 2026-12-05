import { RegraAplicada } from '../contracts/memoria-calculo.output';
import { RegraBase } from '../contracts/regras-fiscais.contratos';
import { RegimeTributarioEmpresa } from '../contracts/tipos-comuns';
import { Decimal } from '../utils/decimal.util';
import { PassoMemoria } from '../apuracao/tipos';

export const TRIBUTOS_RETENCAO = ['IRRF', 'CSRF_PIS', 'CSRF_COFINS', 'CSRF_CSLL', 'INSS', 'ISS'] as const;
export type TributoRetencao = (typeof TRIBUTOS_RETENCAO)[number];
export type DirecaoRetencao = 'PRESTADOR' | 'TOMADOR';
export type StatusRetencao = 'RETIDA' | 'DISPENSADA' | 'NAO_APLICAVEL' | 'AGUARDANDO_PAGAMENTO' | 'RECOLHIDA';
export type FatoGeradorRetencao = 'EMISSAO' | 'PAGAMENTO';

export interface RegraRetencaoRegistro extends RegraBase {
  tributo: Exclude<TributoRetencao, 'ISS'>;
  codigoServicoPrefixo: string;
  nbsPrefixo: string;
  descricao: string;
  aliquota: Decimal;
  aliquotaReduzida: Decimal | null;
  valorMinimoDispensa: Decimal | null;
  baseDispensa: 'VALOR_RETIDO' | 'VALOR_PAGAMENTO';
  fatoGerador: FatoGeradorRetencao;
  bloqueiaSePrestadorSimples: boolean;
  bloqueiaSeTomadorSimples: boolean;
  exigeCessaoMaoDeObra: boolean;
  permiteDeducaoMateriais: boolean;
}

/** Porta de leitura das regras de retenção vigentes (tabela `tx_regras_retencao`). */
export interface RegrasRetencaoRepositorio {
  regras(data: Date, tributo: Exclude<TributoRetencao, 'ISS'>): Promise<RegraRetencaoRegistro[]>;
}

export const REGRAS_RETENCAO_REPOSITORIO = Symbol('REGRAS_RETENCAO_REPOSITORIO');

export interface ParteRetencao {
  regimeTributario: RegimeTributarioEmpresa;
  municipioIbge: string;
  uf?: string;
  /** Prestador sujeito à desoneração da folha (CPRB): INSS retido com alíquota reduzida, se a regra a prever. */
  desoneradoCprb?: boolean;
}

export interface EntradaRetencao {
  /** PRESTADOR: nota de saída (retenção sofrida, a compensar). TOMADOR: nota de entrada (retenção a recolher). */
  direcao: DirecaoRetencao;
  codigoServicoLc116?: string;
  nbs?: string;
  valorServico: Decimal;
  desconto?: Decimal;
  /** Materiais/equipamentos fornecidos, previstos em contrato (dedução parametrizável da base do INSS). */
  deducaoMateriaisEquipamentos?: Decimal;
  /** Dedução de materiais para o ISS (se permitida). */
  deducaoMateriaisIss?: Decimal;
  /** Serviço executado mediante cessão de mão de obra ou empreitada (INSS). */
  cessaoMaoDeObraOuEmpreitada: boolean;
  dataEmissao: Date;
  /** Data do pagamento/liquidação; ausente = ainda não pago. */
  dataPagamento?: Date | null;
  /** Valor pago (para a dispensa que compara o pagamento). Padrão: valor do serviço. */
  valorPagamento?: Decimal;
  prestador: ParteRetencao;
  tomador: ParteRetencao;
}

export interface ResultadoRetencao {
  tributo: TributoRetencao;
  status: StatusRetencao;
  base: Decimal;
  aliquota: Decimal;
  valorIntermediario: Decimal;
  valor: Decimal;
  /** Justificativa legal gravada na memória (ex.: "Dispensado por valor inferior a R$ 10,00"). */
  justificativa: string;
  baseLegal: string[];
  fatoGerador: FatoGeradorRetencao | null;
  dataFatoGerador: Date | null;
  /** AAAA-MM em que a retenção é devida/compensável. */
  competencia: string | null;
  municipioIbge: string;
  regra: RegraAplicada | null;
  memoria: PassoMemoria[];
}
