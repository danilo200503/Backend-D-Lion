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


/** Campos que o D-LION entende; usados na tela de mapeamento de colunas. */
export const CAMPOS_CSV: { id: string; rotulo: string; grupo: string; recomendado?: boolean }[] = [
  { id: 'numero', rotulo: 'Número da nota', grupo: 'Nota', recomendado: true },
  { id: 'serie', rotulo: 'Série', grupo: 'Nota' },
  { id: 'chave', rotulo: 'Chave de acesso (44 dígitos)', grupo: 'Nota' },
  { id: 'data', rotulo: 'Data de emissão', grupo: 'Nota', recomendado: true },
  { id: 'tipo', rotulo: 'Tipo (NFE, NFCE, NFSE)', grupo: 'Nota' },
  { id: 'valorTotal', rotulo: 'Valor total da nota', grupo: 'Nota', recomendado: true },
  { id: 'emitente', rotulo: 'Emitente (nome)', grupo: 'Emitente' },
  { id: 'emitenteCnpj', rotulo: 'Emitente (CNPJ)', grupo: 'Emitente', recomendado: true },
  { id: 'emitenteUf', rotulo: 'Emitente (UF)', grupo: 'Emitente' },
  { id: 'municipio', rotulo: 'Município do emitente', grupo: 'Emitente' },
  { id: 'destinatario', rotulo: 'Destinatário (nome)', grupo: 'Destinatário' },
  { id: 'destinatarioDoc', rotulo: 'Destinatário (CPF/CNPJ)', grupo: 'Destinatário' },
  { id: 'destinatarioUf', rotulo: 'Destinatário (UF)', grupo: 'Destinatário' },
  { id: 'itemDescricao', rotulo: 'Item: descrição', grupo: 'Itens' },
  { id: 'itemCodigo', rotulo: 'Item: código', grupo: 'Itens' },
  { id: 'ncm', rotulo: 'Item: NCM', grupo: 'Itens' },
  { id: 'cfop', rotulo: 'Item: CFOP', grupo: 'Itens' },
  { id: 'cstIcms', rotulo: 'Item: CST/CSOSN', grupo: 'Itens' },
  { id: 'itemQuantidade', rotulo: 'Item: quantidade', grupo: 'Itens' },
  { id: 'itemValor', rotulo: 'Item: valor', grupo: 'Itens' },
  { id: 'icms', rotulo: 'ICMS', grupo: 'Impostos' },
  { id: 'pis', rotulo: 'PIS', grupo: 'Impostos' },
  { id: 'cofins', rotulo: 'COFINS', grupo: 'Impostos' },
  { id: 'ipi', rotulo: 'IPI', grupo: 'Impostos' },
  { id: 'iss', rotulo: 'ISS', grupo: 'Impostos' },
];

/** Decodifica o arquivo: UTF-8; se vier com caracteres inválidos, tenta Latin-1 (comum em exportações antigas). */
export function decodificarTexto(buffer: Buffer): string {
  const utf8 = buffer.toString('utf-8');
  return utf8.includes('\uFFFD') ? buffer.toString('latin1') : utf8;
}

export interface OpcoesCsv {
  /** campo do D-LION -> nome da coluna do arquivo (como aparece no cabeçalho). */
  mapeamento?: Record<string, string>;
  /** Linha (1 = primeira) em que está o cabeçalho. Sem isso, o sistema detecta. */
  linhaCabecalho?: number;
}

export interface AnaliseCsv {
  delimitador: string;
  linhaCabecalho: number;
  colunas: string[];
  amostra: string[][];
  totalLinhas: number;
  sugestao: Record<string, string>;
  campos: typeof CAMPOS_CSV;
}

function pontuarCabecalho(linha: string[]): number {
  const h = linha.map(normalizar);
  let n = 0;
  for (const nomes of Object.values(ALIASES)) if (h.some((x) => nomes.includes(x))) n++;
  return n;
}

/** Procura, nas primeiras linhas, a que mais parece um cabeçalho (arquivos com títulos acima da tabela). */
function detectarCabecalho(linhas: string[][]): number {
  let melhor = 0, pontos = -1;
  linhas.slice(0, 15).forEach((l, i) => {
    const p = pontuarCabecalho(l);
    if (p > pontos) { pontos = p; melhor = i; }
  });
  return melhor;
}

function sugerirPorConteudo(colunas: string[], dados: string[][], jaUsadas: Set<string>, sugestao: Record<string, string>): void {
  const amostraCol = (i: number) => dados.slice(0, 30).map((l) => (l[i] ?? '').trim()).filter(Boolean);
  const livre = (campo: string) => sugestao[campo] === undefined;
  colunas.forEach((nome, i) => {
    if (jaUsadas.has(nome)) return;
    const v = amostraCol(i);
    if (v.length === 0) return;
    const todos = (f: (x: string) => boolean) => v.every(f);
    const dig = (x: string) => x.replace(/\D/g, '');
    if (livre('chave') && todos((x) => dig(x).length === 44)) { sugestao['chave'] = nome; jaUsadas.add(nome); }
    else if (livre('data') && todos((x) => lerData(x) !== undefined)) { sugestao['data'] = nome; jaUsadas.add(nome); }
    else if (todos((x) => dig(x).length === 14 && cnpjValido(dig(x)))) {
      const campo = livre('emitenteCnpj') ? 'emitenteCnpj' : livre('destinatarioDoc') ? 'destinatarioDoc' : null;
      if (campo) { sugestao[campo] = nome; jaUsadas.add(nome); }
    }
    else if (livre('ncm') && todos((x) => /^\d{8}$/.test(dig(x)) && dig(x) === x.replace(/\./g, ''))) { sugestao['ncm'] = nome; jaUsadas.add(nome); }
    else if (livre('cfop') && todos((x) => /^[1-7]\d{3}$/.test(x.replace(/\./g, '')))) { sugestao['cfop'] = nome; jaUsadas.add(nome); }
  });
}

/** Lê o arquivo e devolve colunas, amostra e uma sugestão de mapeamento (por nome e por conteúdo). */
export function analisarCsv(conteudo: string, linhaCabecalhoManual?: number): AnaliseCsv {
  const texto = conteudo.replace(/^\uFEFF/, '');
  const primeira = texto.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const delimitador = detectarDelimitador(primeira);
  const linhas = dividirCsv(texto, delimitador);
  if (linhas.length < 2) throw new Error('O arquivo precisa ter uma linha de cabeçalho e pelo menos uma linha de dados.');

  const idxCab = linhaCabecalhoManual ? Math.min(Math.max(linhaCabecalhoManual - 1, 0), linhas.length - 2) : detectarCabecalho(linhas);
  const colunas = linhas[idxCab].map((c) => c.trim());
  const dados = linhas.slice(idxCab + 1);

  const sugestao: Record<string, string> = {};
  const usadas = new Set<string>();
  const normCols = colunas.map(normalizar);
  for (const [campo, nomes] of Object.entries(ALIASES)) {
    const i = normCols.findIndex((h, k) => nomes.includes(h) && !usadas.has(colunas[k]));
    if (i >= 0) { sugestao[campo] = colunas[i]; usadas.add(colunas[i]); }
  }
  sugerirPorConteudo(colunas, dados, usadas, sugestao);

  return { delimitador, linhaCabecalho: idxCab + 1, colunas, amostra: dados.slice(0, 5), totalLinhas: dados.length, sugestao, campos: CAMPOS_CSV };
}

export function extrairDadosCsv(conteudo: string, opcoes: OpcoesCsv = {}): ResultadoCsv {
  const texto = conteudo.replace(/^\uFEFF/, '');
  const primeira = texto.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
  const todas = dividirCsv(texto, detectarDelimitador(primeira));
  if (todas.length < 2) throw new Error('O CSV precisa ter uma linha de cabeçalho e pelo menos uma linha de dados.');

  // Sem mapeamento manual, mantém o comportamento anterior (cabeçalho na primeira linha).
  const usaDeteccao = !!opcoes.mapeamento || opcoes.linhaCabecalho !== undefined;
  const idxCab = opcoes.linhaCabecalho !== undefined ? Math.min(Math.max(opcoes.linhaCabecalho - 1, 0), todas.length - 2) : usaDeteccao ? detectarCabecalho(todas) : 0;
  const linhas = todas.slice(idxCab);

  const nomesOriginais = linhas[0].map((c) => c.trim());
  const cabecalho = nomesOriginais.map(normalizar);
  const indice: Record<string, number> = {};
  // 1) escolhas do usuário (nome exato da coluna)
  for (const [campo, nomeColuna] of Object.entries(opcoes.mapeamento ?? {})) {
    const i = nomesOriginais.indexOf((nomeColuna ?? '').trim());
    if (i >= 0) indice[campo] = i;
  }
  // 2) o que sobrou, por nome parecido
  for (const [canonico, nomes] of Object.entries(ALIASES)) {
    if (indice[canonico] !== undefined) continue;
    const i = cabecalho.findIndex((h) => nomes.includes(h));
    if (i >= 0) indice[canonico] = i;
  }
  if (indice['numero'] === undefined && indice['chave'] === undefined) {
    throw new Error('Não encontrei a coluna do número da nota (ex.: "numero") nem da chave de acesso (ex.: "chave_acesso"). Confira o cabeçalho do CSV.');
  }

  const avisos: string[] = [];
  const grupos = new Map<string, string[][]>();
  linhas.slice(1).forEach((l, i) => {
    const n = i + 2 + idxCab; // número da linha no arquivo
    const g = (c: string) => (indice[c] !== undefined ? (l[indice[c]] ?? '').trim() : '');
    const chave = so(g('chave'));
    const numero = g('numero');
    if (!chave && !numero) {
      avisos.push(`Linha ${n}: ignorada (sem número da nota e sem chave de acesso).`);
      return;
    }
    const k = chave || `${so(g('emitenteCnpj'))}|${g('serie')}|${numero}`;
    const grupo = grupos.get(k) ?? [];
    grupo.push(l);
    grupos.set(k, grupo);
  });

  const notas: DadosNfeExtraidos[] = [];
  for (const linhasNota of grupos.values()) {
    const primeiraLinha = linhasNota[0];
    const g = (l: string[], c: string) => (indice[c] !== undefined ? (l[indice[c]] ?? '').trim() : '');
    const alertas: string[] = ['Nota importada de CSV: os dados refletem apenas o que foi informado na planilha.'];

    const itens: ItemFiscalExtraido[] = [];
    const soma = { icms: 0, pis: 0, cofins: 0, ipi: 0, iss: 0 };
    let somaItens = 0;
    for (const l of linhasNota) {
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
