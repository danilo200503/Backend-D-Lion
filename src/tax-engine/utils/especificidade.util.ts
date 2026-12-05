import { Vigencia } from './vigencia.util';

/** Remove tudo que não é dígito (NCM "3923.10.90" → "39231090"). */
export function apenasDigitos(valor: string | undefined | null): string {
  return (valor ?? '').replace(/\D/g, '');
}

/**
 * Normaliza o item da lista de serviços (LC 116): "4.01", "401" e "04.01" → "4.01".
 * Os dois últimos dígitos são o subitem.
 */
export function normalizarCodigoServico(codigo: string | undefined | null): string {
  const d = apenasDigitos(codigo);
  if (d.length < 3) return d;
  return `${Number(d.slice(0, -2))}.${d.slice(-2)}`;
}

interface ComEspecificidade extends Vigencia {
  ncmPrefixo: string;
  cest?: string;
}

/**
 * Entre regras que casam com o produto, escolhe a mais específica:
 * CEST igual vale mais que qualquer prefixo; depois, prefixo de NCM mais longo; empate: início de vigência mais recente.
 * Regra com ncmPrefixo vazio é a regra geral (menor especificidade).
 */
export function escolherMaisEspecifica<T extends ComEspecificidade>(linhas: T[], ncm: string | undefined, cest?: string): T | null {
  const ncmLimpo = apenasDigitos(ncm);
  const cestLimpo = apenasDigitos(cest);

  const casam = linhas.filter((l) => {
    const prefixoOk = l.ncmPrefixo === '' || (ncmLimpo !== '' && ncmLimpo.startsWith(apenasDigitos(l.ncmPrefixo)));
    const cestOk = !l.cest || l.cest === '' || (cestLimpo !== '' && apenasDigitos(l.cest) === cestLimpo);
    return prefixoOk && cestOk;
  });
  if (casam.length === 0) return null;

  const pontos = (l: T): number =>
    (l.cest && l.cest !== '' ? 1000 : 0) + apenasDigitos(l.ncmPrefixo).length;

  return casam.reduce((a, b) => {
    const diff = pontos(b) - pontos(a);
    if (diff !== 0) return diff > 0 ? b : a;
    return b.vigenciaInicio.getTime() > a.vigenciaInicio.getTime() ? b : a;
  });
}
