import { DadosNfeExtraidos, ImpostoExtraido, ItemFiscalExtraido } from './nfe-xml-parser';
import { cnpjValido, cpfValido } from '../../pre-emissao/utils/documentos.util';

export interface ResultadoCsv {
  notas: DadosNfeExtraidos[];
  avisos: string[];
}

/** Nomes de coluna aceitos (já normalizados: minúsculas, sem acento, separadores viram "_"). */
const ALIASES: Record<string, string[]> = {
  numero: ['numero', 'numero_nota', 'numero_nf', 'n_nf', 'nnf', 'nf', 'num_nota'],
  serie: ['serie'],
  chave: ['chave_acesso', 'chave', 'chnfe', 'chave_nfe'],
  data: ['data_emissao', 'data_de_emissao', 'emissao', 'data', 'dh_emi', 'dhemi', 'dt_emissao'],
  tipo: ['tipo', 'tipo_documento', 'modelo'],
  emitente: ['emitente', 'emitente_nome', 'empresa', 'razao_social_emitente', 'xnome_emit', 'nome_emitente'],
  emitenteCnpj: ['emitente_cnpj', 'cnpj_emitente', 'cnpj', 'cnpj_emit'],
  emitenteUf: ['uf_emitente', 'emitente_uf', 'uf'],
  municipio: ['municipio', 'municipio_emitente', 'cidade'],
  destinatario: ['destinatario', 'destinatario_nome', 'cliente', 'nome_destinatario'],
  destinatarioDoc: ['destinatario_cnpj', 'cnpj_destinatario', 'destinatario_documento', 'destinatario_cpf_cnpj', 'cpf_cnpj_destinatario', 'cnpj_cpf_destinatario', 'destinatario_cpf'],
  destinatarioUf: ['uf_destinatario', 'destinatario_uf'],
  valorTotal: ['valor_total', 'valor_nota', 'valor_total_nota', 'vnf', 'total', 'valor_total_nf'],
  itemDescricao: ['item_descricao', 'descricao', 'produto', 'xprod', 'descricao_item', 'descricao_produto'],
  itemCodigo: ['item_codigo', 'codigo', 'cprod', 'codigo_produto'],
  ncm: ['ncm', 'item_ncm'],
  cfop: ['cfop', 'item_cfop'],
  cstIcms: ['cst_icms', 'cst', 'csosn', 'item_cst', 'cst_csosn'],
  cstPis: ['cst_pis'],
  cstCofins: ['cst_cofins'],
  itemQuantidade: ['item_quantidade', 'quantidade', 'qcom', 'qtd'],
  itemValor: ['item_valor', 'valor_item', 'vprod', 'valor_produto', 'item_valor_total', 'valor_total_item'],
  icms: ['icms', 'valor_icms', 'vicms'],
  pis: ['pis', 'valor_pis', 'vpis'],
  cofins: ['cofins', 'valor_cofins', 'vcofins'],
  ipi: ['ipi', 'valor_ipi', 'vipi'],
  iss: ['iss', 'valor_iss', 'issqn', 'valor_issqn'],
};

const normalizar = (s: string) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

/** Divide o texto em linhas/campos respeitando aspas (RFC 4180) e o delimitador escolhido. */
export function dividirCsv(texto: string, delimitador: string): string[][] {
  const linhas: string[][] = [];
  let campo = '';
  let linha: string[] = [];
  let aspas = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (aspas) {
      if (c === '"' && texto[i + 1] === '"') { campo += '"'; i++; }
      else if (c === '"') aspas = false;
      else campo += c;
    } else if (c === '"') aspas = true;
    else if (c === delimitador) { linha.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++;
      linha.push(campo); campo = '';
      if (linha.some((x) => x.trim() !== '')) linhas.push(linha);
      linha = [];
    } else campo += c;
  }
  linha.push(campo);
  if (linha.some((x) => x.trim() !== '')) linhas.push(linha);
  return linhas;
}

function detectarDelimitador(primeiraLinha: string): string {
  const contagem = [';', ',', '\t'].map((d) => ({ d, n: primeiraLinha.split(d).length }));
  return contagem.sort((a, b) => b.n - a.n)[0].d;
}

/** Aceita "1.234,56", "1234.56", "R$ 1.234,56". Retorna undefined se vazio ou inválido. */
export function lerNumero(bruto: string | undefined): number | undefined {
  if (bruto === undefined) return undefined;
  let s = bruto.replace(/[R$\s]/g, '');
  if (!s) return undefined;
  const v = s.lastIndexOf(','), p = s.lastIndexOf('.');
  if (v >= 0 && p >= 0) s = v > p ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  else if (v >= 0) s = s.replace(',', '.');
  else if ((s.match(/\./g) ?? []).length > 1) s = s.replace(/\./g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
}

/** Aceita AAAA-MM-DD (com ou sem hora) e DD/MM/AAAA. Retorna ISO ao meio-dia UTC. */
export function lerData(bruto: string | undefined): string | undefined {
  if (!bruto) return undefined;
  const t = bruto.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  let a: string, mes: string, d: string;
  if (m) [, a, mes, d] = m;
  else if ((m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(t))) [, d, mes, a] = m;
  else return undefined;
  const data = new Date(`${a}-${mes}-${d}T12:00:00Z`);
  return Number.isNaN(data.getTime()) ? undefined : data.toISOString();
}

const so = (v: string | undefined) => (v ?? '').replace(/\D/g, '');

function tipoDoc(v: string | undefined): DadosNfeExtraidos['tipoDocumento'] {
  const t = normalizar(v ?? '');
  if (t.includes('nfse') || t === 'servico' || t === 'servicos') return 'NFSE';
  if (t.includes('nfce') || t === '65') return 'NFCE';
  if (t.includes('cte') || t === '57') return 'CTE';
  return 'NFE';
}

export function extrairDadosCsv(conteudo: string): ResultadoCsv {
  const texto = conteudo.replace(/^﻿/, '');
  const primeira = texto.split(/\r?\n/, 1)[0] ?? '';
  const linhas = dividirCsv(texto, detectarDelimitador(primeira));
  if (linhas.length < 2) throw new Error('O CSV precisa ter uma linha de cabeçalho e pelo menos uma linha de dados.');

  const cabecalho = linhas[0].map(normalizar);
  const indice: Record<string, number> = {};
  for (const [canonico, nomes] of Object.entries(ALIASES)) {
    const i = cabecalho.findIndex((h) => nomes.includes(h));
    if (i >= 0) indice[canonico] = i;
  }
  if (indice['numero'] === undefined && indice['chave'] === undefined) {
    throw new Error('Não encontrei a coluna do número da nota (ex.: "numero") nem da chave de acesso (ex.: "chave_acesso"). Confira o cabeçalho do CSV.');
  }

  const avisos: string[] = [];
  const grupos = new Map<string, { linha: string[][]; n: number[] }>();
  linhas.slice(1).forEach((l, i) => {
    const n = i + 2; // número da linha no arquivo (cabeçalho = 1)
    const g = (c: string) => (indice[c] !== undefined ? (l[indice[c]] ?? '').trim() : '');
    const chave = so(g('chave'));
    const numero = g('numero');
    if (!chave && !numero) {
      avisos.push(`Linha ${n}: ignorada (sem número da nota e sem chave de acesso).`);
      return;
    }
    const k = chave || `${so(g('emitenteCnpj'))}|${g('serie')}|${numero}`;
    const grupo = grupos.get(k) ?? { linha: [], n: [] };
    grupo.linha.push(l as unknown as string[][]);
    grupo.n.push(n);
    grupos.set(k, grupo);
  });

  const notas: DadosNfeExtraidos[] = [];
  for (const grupo of grupos.values()) {
    const linhasNota = grupo.linha as unknown as string[][];
    const primeiraLinha = linhasNota[0] as unknown as string[];
    const g = (l: string[], c: string) => (indice[c] !== undefined ? (l[indice[c]] ?? '').trim() : '');
    const alertas: string[] = ['Nota importada de CSV: os dados refletem apenas o que foi informado na planilha.'];

    const itens: ItemFiscalExtraido[] = [];
    const soma = { icms: 0, pis: 0, cofins: 0, ipi: 0, iss: 0 };
    let somaItens = 0;
    for (const l of linhasNota as unknown as string[][]) {
      const descricao = g(l, 'itemDescricao');
      const vProd = lerNumero(g(l, 'itemValor'));
      if (!descricao && vProd === undefined && !g(l, 'ncm') && !g(l, 'cfop')) continue;
      const item: ItemFiscalExtraido = {
        cProd: g(l, 'itemCodigo') || undefined,
        xProd: descricao || undefined,
        ncm: so(g(l, 'ncm')) || undefined,
        cfop: so(g(l, 'cfop')) || undefined,
        cstIcms: g(l, 'cstIcms') || undefined,
        cstPis: g(l, 'cstPis') || undefined,
        cstCofins: g(l, 'cstCofins') || undefined,
        vProd,
        vICMS: lerNumero(g(l, 'icms')),
        vIPI: lerNumero(g(l, 'ipi')),
        vPIS: lerNumero(g(l, 'pis')),
        vCOFINS: lerNumero(g(l, 'cofins')),
      };
      itens.push(item);
      somaItens += vProd ?? 0;
      soma.icms += item.vICMS ?? 0; soma.ipi += item.vIPI ?? 0; soma.pis += item.vPIS ?? 0; soma.cofins += item.vCOFINS ?? 0;
      soma.iss += lerNumero(g(l, 'iss')) ?? 0;
    }

    const impostos: ImpostoExtraido[] = [];
    (['icms', 'ipi', 'pis', 'cofins', 'iss'] as const).forEach((t) => {
      if (soma[t] > 0) impostos.push({ tipo: t === 'iss' ? 'ISSQN' : t.toUpperCase(), valor: Math.round(soma[t] * 100) / 100 });
    });

    const doc = so(g(primeiraLinha, 'emitenteCnpj'));
    const dest = so(g(primeiraLinha, 'destinatarioDoc'));
    const chave = so(g(primeiraLinha, 'chave'));
    if (doc && !cnpjValido(doc)) alertas.push('CNPJ do emitente inválido (dígitos verificadores não conferem).');
    if (dest && !(dest.length === 11 ? cpfValido(dest) : cnpjValido(dest))) alertas.push('CPF/CNPJ do destinatário inválido (dígitos verificadores não conferem).');
    if (chave && chave.length !== 44) alertas.push('Chave de acesso com tamanho diferente de 44 dígitos.');

    const valorInformado = lerNumero(g(primeiraLinha, 'valorTotal'));
    const valorTotal = valorInformado ?? (itens.length ? Math.round(somaItens * 100) / 100 : undefined);
    if (valorInformado !== undefined && itens.length && Math.abs(valorInformado - somaItens) > 0.01) {
      alertas.push(`O valor total (${valorInformado.toFixed(2)}) difere da soma dos itens (${somaItens.toFixed(2)}).`);
    }

    notas.push({
      tipoDocumento: tipoDoc(g(primeiraLinha, 'tipo')),
      empresa: g(primeiraLinha, 'emitente') || undefined,
      cnpj: doc || undefined,
      numeroNota: g(primeiraLinha, 'numero') || undefined,
      serie: g(primeiraLinha, 'serie') || undefined,
      chaveAcesso: chave || undefined,
      dataEmissao: lerData(g(primeiraLinha, 'data')),
      destinatario: g(primeiraLinha, 'destinatario') || undefined,
      destinatarioCnpj: dest || undefined,
      destinatarioUf: g(primeiraLinha, 'destinatarioUf').toUpperCase() || undefined,
      municipio: g(primeiraLinha, 'municipio') || undefined,
      uf: g(primeiraLinha, 'emitenteUf').toUpperCase() || undefined,
      valorTotal,
      impostos,
      itens,
      alertas,
    });
  }
  if (notas.length === 0) throw new Error('Nenhuma nota válida encontrada no CSV.');
  return { notas, avisos };
}
