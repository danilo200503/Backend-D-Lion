import { DocumentoFiscalInput, ItemFiscal, ParteFiscal } from '../contracts/documento-fiscal.input';

export const parte = (extra: Partial<ParteFiscal> = {}): ParteFiscal => ({
  documento: '11222333000181',
  tipoPessoa: 'JURIDICA',
  uf: 'SP',
  municipioIbge: '3550308',
  regimeTributario: 'LUCRO_PRESUMIDO',
  indicadorContribuinteIcms: '1',
  contribuinteIbsCbs: true,
  ...extra,
});

export const item = (extra: Partial<ItemFiscal> = {}): ItemFiscal => ({
  numero: 1,
  tipo: 'MERCADORIA',
  descricao: 'Item de teste',
  ncm: '39231090',
  cfop: '5102',
  cstIcms: '00',
  cstPis: '01',
  cstCofins: '01',
  unidade: 'UN',
  quantidade: 1,
  valorUnitario: 1000,
  destinacao: 'REVENDA',
  ...extra,
});

export const documento = (extra: Partial<DocumentoFiscalInput> = {}): DocumentoFiscalInput => ({
  modelo: 'NFE',
  dataEmissao: '2025-06-10',
  emitente: parte(),
  destinatario: parte({ documento: '99888777000166' }),
  operacao: {
    tipo: 'VENDA',
    finalidade: 'NORMAL',
    naturezaOperacao: 'Venda de mercadoria',
    consumidorFinal: false,
    frete: { modalidade: 'SEM_FRETE', valor: 0 },
  },
  itens: [item()],
  financeiro: { condicaoPagamento: 'A_VISTA', statusLiquidacao: 'NAO_LIQUIDADO' },
  ...extra,
});
