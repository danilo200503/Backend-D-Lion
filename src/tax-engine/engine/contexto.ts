import { DocumentoFiscalInput, ItemFiscal } from '../contracts/documento-fiscal.input';
import { CronogramaTransicaoRegistro, RegrasFiscaisRepositorio } from '../contracts/regras-fiscais.contratos';
import { ModoArredondamento } from '../contracts/tipos-comuns';
import { Decimal } from '../utils/decimal.util';

/** Valores do item já com frete/seguro/outras despesas rateados. */
export interface ValoresItem {
  produto: Decimal;
  desconto: Decimal;
  frete: Decimal;
  seguro: Decimal;
  outras: Decimal;
}

export interface ContextoItem {
  doc: DocumentoFiscalInput;
  item: ItemFiscal;
  valores: ValoresItem;
  /** Data do fato gerador (UTC, meia-noite). */
  data: Date;
  ano: number;
  repo: RegrasFiscaisRepositorio;
  cronograma: CronogramaTransicaoRegistro | null;
  casasValorFinal: number;
  arredondamento: ModoArredondamento;
  /** UF/município de destino para fins de ICMS e IBS (local de entrega prevalece sobre o endereço do destinatário). */
  ufDestino: string;
  municipioDestino: string;
  /** Operação entre UFs diferentes. */
  interestadual: boolean;
  /** Avisos do item; o motor copia para a memória. */
  alertas: string[];
}

export const emitenteSimples = (doc: DocumentoFiscalInput): boolean =>
  doc.emitente.regimeTributario === 'SIMPLES_NACIONAL' || doc.emitente.regimeTributario === 'MEI';
