import type { Decimal } from '../utils/decimal.util';
import { StatusConferencia } from './tipos-comuns';

/**
 * Contratos das linhas de regras (espelham as tabelas `tx_*`) já com valores em Decimal.
 * O motor trabalha SOMENTE com estes tipos; nunca lê alíquota de constante no código.
 */

export interface RegraBase {
  id: string;
  vigenciaInicio: Date;
  vigenciaFim: Date | null;
  baseLegal: string;
  statusConferencia: StatusConferencia;
}

export interface RegraIcmsRegistro extends RegraBase {
  tipoOperacao: 'INTERNA' | 'INTERESTADUAL';
  ufOrigem: string;
  ufDestino: string;
  ncmPrefixo: string;
  cest: string;
  aliquotaNominal: Decimal;
  aliquotaFcp: Decimal;
  percentualReducaoBase: Decimal;
  observacoes: string | null;
}

export interface RegraStRegistro extends RegraBase {
  ufOrigem: string;
  ufDestino: string;
  ncmPrefixo: string;
  cest: string;
  mvaOriginal: Decimal;
  mvaAjustadoInter: Decimal | null;
  aliquotaIcmsSt: Decimal | null;
  percentualReducaoBaseSt: Decimal;
  protocolo: string | null;
}

export interface AliquotaIpiRegistro extends RegraBase {
  ncm: string;
  ex: string;
  descricao: string | null;
  naoTributado: boolean;
  aliquota: Decimal;
}

export interface RegraPisCofinsRegistro extends RegraBase {
  regime: 'CUMULATIVO' | 'NAO_CUMULATIVO';
  ncmPrefixo: string;
  cstPis: string;
  cstCofins: string;
  aliquotaPis: Decimal;
  aliquotaCofins: Decimal;
  monofasico: boolean;
  aliquotaPorUnidadePis: Decimal | null;
  aliquotaPorUnidadeCofins: Decimal | null;
}

export interface AliquotaIssRegistro extends RegraBase {
  municipioIbge: string;
  codigoServico: string;
  aliquota: Decimal;
  retencaoObrigatoria: boolean;
  localIncidencia: 'PRESTADOR' | 'TOMADOR' | 'EXECUCAO';
  percentualReducaoBase: Decimal;
}

export type EsferaReforma = 'CBS' | 'IBS_UF' | 'IBS_MUNICIPIO';

export interface AliquotaReformaRegistro extends RegraBase {
  esfera: EsferaReforma;
  ente: string;
  aliquota: Decimal;
  tipoAliquota: 'REFERENCIA' | 'TESTE' | 'FIXADA_ENTE';
}

export interface ClassificacaoTributariaRegistro extends RegraBase {
  codigo: string;
  cst: string;
  descricao: string;
  tipoTratamento: string;
  percentualReducaoIbs: Decimal;
  percentualReducaoCbs: Decimal;
  regimeEspecifico: string | null;
  permiteCashback: boolean;
  permiteCreditoPresumido: boolean;
  mantemCredito: boolean;
  exigeInformacaoAdicional: boolean;
}

export interface ImpostoSeletivoRegistro extends RegraBase {
  ncmPrefixo: string;
  nbsPrefixo: string;
  descricao: string;
  aliquotaAdValorem: Decimal;
  aliquotaEspecifica: Decimal | null;
  unidadeMedida: string | null;
  incideNaImportacao: boolean;
  incideNaExportacao: boolean;
}

export interface CronogramaTransicaoRegistro extends RegraBase {
  ano: number;
  fatorReducaoIcms: Decimal;
  fatorReducaoIss: Decimal;
  fatorReducaoPis: Decimal;
  fatorReducaoCofins: Decimal;
  fatorReducaoIpi: Decimal;
  escalonamentoCbs: Decimal;
  escalonamentoIbs: Decimal;
  escalonamentoIs: Decimal;
  periodoTeste: boolean;
  compensavelComTributosAntigos: boolean;
  observacoes: string | null;
}

/**
 * Porta de acesso às regras vigentes. O motor depende desta interface (não do Prisma),
 * o que permite testá-lo com regras em memória.
 * Todos os métodos recebem a data do fato gerador e devolvem a regra vigente nela, ou null.
 */
export interface RegrasFiscaisRepositorio {
  icms(data: Date, p: { tipoOperacao: 'INTERNA' | 'INTERESTADUAL'; ufOrigem: string; ufDestino?: string; ncm?: string; cest?: string }): Promise<RegraIcmsRegistro | null>;
  st(data: Date, p: { ufOrigem?: string; ufDestino: string; ncm: string; cest?: string }): Promise<RegraStRegistro | null>;
  ipi(data: Date, p: { ncm: string; ex?: string }): Promise<AliquotaIpiRegistro | null>;
  pisCofins(data: Date, p: { regime: 'CUMULATIVO' | 'NAO_CUMULATIVO'; ncm?: string; cstPis?: string; cstCofins?: string }): Promise<RegraPisCofinsRegistro | null>;
  iss(data: Date, p: { municipioIbge: string; codigoServico: string }): Promise<AliquotaIssRegistro | null>;
  aliquotaReforma(data: Date, p: { esfera: EsferaReforma; ente: string }): Promise<AliquotaReformaRegistro | null>;
  classificacaoTributaria(data: Date, codigo: string): Promise<ClassificacaoTributariaRegistro | null>;
  impostoSeletivo(data: Date, p: { ncm?: string; nbs?: string }): Promise<ImpostoSeletivoRegistro | null>;
  cronogramaTransicao(data: Date): Promise<CronogramaTransicaoRegistro | null>;
}

export const REGRAS_FISCAIS_REPOSITORIO = Symbol('REGRAS_FISCAIS_REPOSITORIO');
