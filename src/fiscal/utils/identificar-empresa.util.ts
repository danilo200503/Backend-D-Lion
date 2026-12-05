export interface ClienteParaMatch {
  id: string;
  nome: string;
  empresa?: string | null;
  cpfCnpj?: string | null;
}

export interface DocumentoParaMatch {
  cnpj?: string | null;
  destinatarioCnpj?: string | null;
  empresa?: string | null;
  destinatario?: string | null;
  clienteId?: string | null;
}

export type PapelEmpresa = 'EMITENTE' | 'DESTINATARIO';

export interface EmpresaIdentificada {
  clienteId: string;
  nome: string;
  cpfCnpj: string | null;
  papel: PapelEmpresa;
  /** MANUAL = escolhida no envio; AUTOMATICO = encontrada pelo CNPJ/CPF do documento. */
  origem: 'MANUAL' | 'AUTOMATICO';
}

export interface EmpresaNaoCadastrada {
  cpfCnpj: string;
  nome: string | null;
  papel: PapelEmpresa;
}

export const apenasDigitos = (valor?: string | null): string => (valor ?? '').replace(/\D/g, '');

const nomeExibicao = (c: ClienteParaMatch): string => c.empresa?.trim() || c.nome;

/**
 * Descobre a qual cliente (empresa) um documento se refere.
 * Prioridade: escolha manual > CNPJ do emitente > CNPJ do destinatário.
 */
export function identificarEmpresa(doc: DocumentoParaMatch, clientes: ClienteParaMatch[]): EmpresaIdentificada | null {
  if (doc.clienteId) {
    const manual = clientes.find((c) => c.id === doc.clienteId);
    if (manual) {
      const papel: PapelEmpresa =
        apenasDigitos(manual.cpfCnpj) && apenasDigitos(manual.cpfCnpj) === apenasDigitos(doc.destinatarioCnpj) ? 'DESTINATARIO' : 'EMITENTE';
      return { clienteId: manual.id, nome: nomeExibicao(manual), cpfCnpj: manual.cpfCnpj ?? null, papel, origem: 'MANUAL' };
    }
  }

  const porDocumento = new Map<string, ClienteParaMatch>();
  for (const c of clientes) {
    const d = apenasDigitos(c.cpfCnpj);
    if (d && !porDocumento.has(d)) porDocumento.set(d, c);
  }

  const emitente = porDocumento.get(apenasDigitos(doc.cnpj));
  if (apenasDigitos(doc.cnpj) && emitente) {
    return { clienteId: emitente.id, nome: nomeExibicao(emitente), cpfCnpj: emitente.cpfCnpj ?? null, papel: 'EMITENTE', origem: 'AUTOMATICO' };
  }
  const destinatario = porDocumento.get(apenasDigitos(doc.destinatarioCnpj));
  if (apenasDigitos(doc.destinatarioCnpj) && destinatario) {
    return { clienteId: destinatario.id, nome: nomeExibicao(destinatario), cpfCnpj: destinatario.cpfCnpj ?? null, papel: 'DESTINATARIO', origem: 'AUTOMATICO' };
  }
  return null;
}

/** Quando nenhum cliente combina, sugere o CNPJ do emitente para cadastro. */
export function sugerirCadastro(doc: DocumentoParaMatch): EmpresaNaoCadastrada | null {
  const cnpj = apenasDigitos(doc.cnpj);
  if (cnpj) return { cpfCnpj: cnpj, nome: doc.empresa ?? null, papel: 'EMITENTE' };
  const dest = apenasDigitos(doc.destinatarioCnpj);
  if (dest) return { cpfCnpj: dest, nome: doc.destinatario ?? null, papel: 'DESTINATARIO' };
  return null;
}
