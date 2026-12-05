import { cnpjValido, documentoValido } from './documentos.util';

/**
 * Regras de apoio para conferir uma nota ANTES de emitir.
 * ATENÇÃO: listas e limites abaixo são valores de referência com status PENDENTE de conferência por contador.
 * Não substituem a validação oficial da SEFAZ/prefeitura.
 */
export const CSOSN_VALIDOS = ['101', '102', '103', '201', '202', '203', '300', '400', '500', '900'];
export const CST_ICMS_VALIDOS = ['00', '10', '20', '30', '40', '41', '50', '51', '60', '70', '90'];
/** CSOSN em que normalmente não há destaque de ICMS na nota (conferir). */
export const CSOSN_SEM_DESTAQUE = ['102', '103', '300', '400'];
export const ISS_MINIMO = 2;
export const ISS_MAXIMO = 5;

export type RegimeEmissor = 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO' | 'LUCRO_REAL';
export type TipoNota = 'NFE' | 'NFSE';

export interface EmissorEntrada {
  cnpj: string;
  regimeTributario: RegimeEmissor;
  uf: string;
  municipio: string;
  inscricaoEstadual?: string | null;
  inscricaoMunicipal?: string | null;
  /** Quando verdadeiro, a conferência exige/avisa sobre IBS e CBS nos itens (reforma tributária). */
  contribuinteIbsCbs?: boolean;
}

export interface ItemNotaEntrada {
  descricao: string;
  /** NCM (8 dígitos) para NF-e ou código do serviço para NFS-e */
  codigo?: string;
  cfop?: string;
  /** CST (2 dígitos) ou CSOSN (3 dígitos, Simples Nacional) */
  cst?: string;
  quantidade: number;
  valorUnitario: number;
  desconto?: number;
  valorTotal: number;
  aliquotaIcms?: number;
  aliquotaIss?: number;
  aliquotaCbs?: number;
  aliquotaIbs?: number;
}

export interface NotaEntrada {
  tipo: TipoNota;
  naturezaOperacao: string;
  dataEmissao: string; // AAAA-MM-DD
  ufDestino?: string | null;
  destinatarioNome: string;
  destinatarioDocumento?: string | null;
  itens: ItemNotaEntrada[];
  totalNota: number;
}

export interface Problema {
  severidade: 'ERRO' | 'ALERTA';
  codigo: string;
  campo: string;
  mensagem: string;
}

export interface ResultadoValidacao {
  score: number;
  resultado: 'PRONTA' | 'ATENCAO' | 'CORRIGIR';
  problemas: Problema[];
  avisoLegal: string;
}

const TOLERANCIA = 0.01;
const AVISO =
  'Conferência de apoio, sem validade fiscal. A nota só é válida quando emitida e autorizada pela SEFAZ/prefeitura. Regras com status PENDENTE de conferência por contador.';

export function validarNota(emissor: EmissorEntrada, nota: NotaEntrada, hoje: Date = new Date()): ResultadoValidacao {
  const p: Problema[] = [];
  const erro = (codigo: string, campo: string, mensagem: string) => p.push({ severidade: 'ERRO', codigo, campo, mensagem });
  const alerta = (codigo: string, campo: string, mensagem: string) => p.push({ severidade: 'ALERTA', codigo, campo, mensagem });

  if (!cnpjValido(emissor.cnpj)) erro('EMISSOR_CNPJ', 'emissor.cnpj', 'O CNPJ do emissor é inválido. Revise a parametrização da empresa.');
  if (nota.tipo === 'NFE' && !emissor.inscricaoEstadual) {
    alerta('EMISSOR_IE', 'emissor.inscricaoEstadual', 'Inscrição estadual do emissor não informada (normalmente exigida na NF-e).');
  }
  if (nota.tipo === 'NFSE' && !emissor.inscricaoMunicipal) {
    alerta('EMISSOR_IM', 'emissor.inscricaoMunicipal', 'Inscrição municipal do emissor não informada (normalmente exigida na NFS-e).');
  }

  if (!nota.naturezaOperacao?.trim()) erro('NATUREZA', 'naturezaOperacao', 'Informe a natureza da operação.');
  if (!nota.destinatarioNome?.trim()) erro('DEST_NOME', 'destinatarioNome', 'Informe o nome do destinatário.');
  if (!nota.destinatarioDocumento) {
    alerta('DEST_DOC_AUSENTE', 'destinatarioDocumento', 'CPF/CNPJ do destinatário não informado.');
  } else if (!documentoValido(nota.destinatarioDocumento)) {
    erro('DEST_DOC', 'destinatarioDocumento', 'CPF/CNPJ do destinatário é inválido (dígitos verificadores não conferem).');
  }

  const data = new Date(`${nota.dataEmissao}T12:00:00Z`);
  if (Number.isNaN(data.getTime())) erro('DATA', 'dataEmissao', 'Data de emissão inválida.');
  else if (data.getTime() > hoje.getTime() + 24 * 3600 * 1000) erro('DATA_FUTURA', 'dataEmissao', 'A data de emissão não pode ser futura.');

  if (!nota.itens?.length) {
    erro('ITENS', 'itens', 'A nota precisa ter pelo menos um item.');
  }

  const simples = emissor.regimeTributario === 'SIMPLES_NACIONAL';
  let soma = 0;

  (nota.itens ?? []).forEach((item, i) => {
    const c = (campo: string) => `itens[${i + 1}].${campo}`;
    const rotulo = `Item ${i + 1}`;
    soma += item.valorTotal;

    // Reforma tributária (IBS/CBS). 2026 é ano de teste; valores de referência PENDENTES de conferência.
    if (emissor.contribuinteIbsCbs) {
      const faltaCbs = item.aliquotaCbs === undefined || item.aliquotaCbs === null;
      const faltaIbs = item.aliquotaIbs === undefined || item.aliquotaIbs === null;
      if (faltaCbs || faltaIbs) {
        alerta('IBS_CBS_AUSENTE', c('aliquotaCbs'), `${rotulo}: IBS/CBS não informados. A empresa está marcada como contribuinte de IBS/CBS; confira com o contador os campos exigidos no período de transição.`);
      }
      for (const [nome, v] of [['CBS', item.aliquotaCbs], ['IBS', item.aliquotaIbs]] as const) {
        if (v !== undefined && v !== null && (v < 0 || v > 100)) erro('IBS_CBS_ALIQ', c(nome === 'CBS' ? 'aliquotaCbs' : 'aliquotaIbs'), `${rotulo}: alíquota de ${nome} fora do intervalo de 0 a 100%.`);
      }
    }

    if (!item.descricao?.trim()) erro('ITEM_DESC', c('descricao'), `${rotulo}: informe a descrição.`);
    if (!(item.quantidade > 0)) erro('ITEM_QTD', c('quantidade'), `${rotulo}: a quantidade deve ser maior que zero.`);
    if (item.valorUnitario < 0) erro('ITEM_VALOR', c('valorUnitario'), `${rotulo}: o valor unitário não pode ser negativo.`);

    const esperado = item.quantidade * item.valorUnitario - (item.desconto ?? 0);
    if (Math.abs(esperado - item.valorTotal) > TOLERANCIA) {
      erro('ITEM_TOTAL', c('valorTotal'), `${rotulo}: valor total (${item.valorTotal.toFixed(2)}) difere de quantidade × valor unitário − desconto (${esperado.toFixed(2)}).`);
    }

    if (nota.tipo === 'NFE') {
      if (!/^\d{8}$/.test(item.codigo ?? '')) erro('ITEM_NCM', c('codigo'), `${rotulo}: o NCM deve ter 8 dígitos.`);
      if (!/^\d{4}$/.test(item.cfop ?? '')) {
        erro('ITEM_CFOP', c('cfop'), `${rotulo}: o CFOP deve ter 4 dígitos.`);
      } else {
        const g = item.cfop![0];
        const interna = !!nota.ufDestino && nota.ufDestino.toUpperCase() === emissor.uf.toUpperCase();
        if (!nota.ufDestino) alerta('UF_DESTINO', 'ufDestino', 'UF do destinatário não informada; não foi possível conferir o CFOP.');
        else if (g === '5' && !interna) erro('CFOP_UF', c('cfop'), `${rotulo}: CFOP ${item.cfop} é de operação dentro do estado, mas o destino (${nota.ufDestino}) é outra UF.`);
        else if (g === '6' && interna) erro('CFOP_UF', c('cfop'), `${rotulo}: CFOP ${item.cfop} é de operação interestadual, mas o destino é a mesma UF do emissor.`);
        else if (!['5', '6', '7'].includes(g)) erro('CFOP_SAIDA', c('cfop'), `${rotulo}: CFOP ${item.cfop} não é de saída (deve começar com 5, 6 ou 7).`);
      }
      validarCst(item, simples, c, rotulo, erro, alerta);
      if (!simples && item.cst && ['00', '10', '20', '70'].includes(item.cst) && !(item.aliquotaIcms && item.aliquotaIcms > 0)) {
        erro('ICMS_ALIQ', c('aliquotaIcms'), `${rotulo}: CST ${item.cst} exige alíquota de ICMS.`);
      }
      if (simples && item.cst && CSOSN_SEM_DESTAQUE.includes(item.cst) && item.aliquotaIcms) {
        alerta('ICMS_DESTAQUE', c('aliquotaIcms'), `${rotulo}: CSOSN ${item.cst} normalmente não destaca ICMS; revise a alíquota informada.`);
      }
    } else {
      if (!item.codigo?.trim()) erro('ITEM_SERVICO', c('codigo'), `${rotulo}: informe o código do serviço (lista da LC 116/2003).`);
      if (item.aliquotaIss === undefined || item.aliquotaIss === null) {
        if (!simples) erro('ISS_ALIQ', c('aliquotaIss'), `${rotulo}: informe a alíquota de ISS.`);
        else alerta('ISS_ALIQ', c('aliquotaIss'), `${rotulo}: alíquota de ISS não informada (no Simples, confira a alíquota do Anexo).`);
      } else if (item.aliquotaIss < ISS_MINIMO || item.aliquotaIss > ISS_MAXIMO) {
        if (!(simples && item.aliquotaIss === 0)) {
          alerta('ISS_FAIXA', c('aliquotaIss'), `${rotulo}: ISS de ${item.aliquotaIss}% fora da faixa de ${ISS_MINIMO}% a ${ISS_MAXIMO}% (confirme com a legislação do município).`);
        }
      }
    }
  });

  if (nota.itens?.length && Math.abs(soma - nota.totalNota) > TOLERANCIA) {
    erro('TOTAL_NOTA', 'totalNota', `O total da nota (${nota.totalNota.toFixed(2)}) difere da soma dos itens (${soma.toFixed(2)}).`);
  }

  const erros = p.filter((x) => x.severidade === 'ERRO').length;
  const alertas = p.length - erros;
  const score = Math.max(0, 100 - erros * 25 - alertas * 8);
  const resultado = erros > 0 ? 'CORRIGIR' : alertas > 0 ? 'ATENCAO' : 'PRONTA';
  return { score, resultado, problemas: p, avisoLegal: AVISO };
}

function validarCst(
  item: ItemNotaEntrada,
  simples: boolean,
  c: (campo: string) => string,
  rotulo: string,
  erro: (codigo: string, campo: string, mensagem: string) => number,
  _alerta: (codigo: string, campo: string, mensagem: string) => number,
) {
  const cst = item.cst ?? '';
  if (simples) {
    if (!CSOSN_VALIDOS.includes(cst)) erro('CSOSN', c('cst'), `${rotulo}: emitente do Simples Nacional deve usar CSOSN (ex.: 102, 101, 500). Valor informado: "${cst || 'vazio'}".`);
  } else if (!CST_ICMS_VALIDOS.includes(cst)) {
    erro('CST', c('cst'), `${rotulo}: emitente fora do Simples deve usar CST de 2 dígitos (ex.: 00, 40, 60). Valor informado: "${cst || 'vazio'}".`);
  }
}
