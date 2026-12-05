import { RedutorAplicado } from '../../contracts/memoria-calculo.output';
import { CronogramaTransicaoRegistro } from '../../contracts/regras-fiscais.contratos';
import { CEM, Decimal, ZERO } from '../../utils/decimal.util';
import { redutor } from '../linha';

export type TributoAntigo = 'ICMS' | 'ISS' | 'PIS' | 'COFINS' | 'IPI';

/**
 * Redutor anual dos tributos antigos, lido do cronograma de transição (tabela versionada).
 * O fator vem do banco: se o cronograma do ano indica redução (ex.: 2029 a 2032), a alíquota é reduzida
 * automaticamente; se o ano não tem fator, nada é reduzido.
 */
export function redutorTransicao(tributo: TributoAntigo, cronograma: CronogramaTransicaoRegistro | null): RedutorAplicado | null {
  if (!cronograma) return null;
  const fator: Decimal = {
    ICMS: cronograma.fatorReducaoIcms,
    ISS: cronograma.fatorReducaoIss,
    PIS: cronograma.fatorReducaoPis,
    COFINS: cronograma.fatorReducaoCofins,
    IPI: cronograma.fatorReducaoIpi,
  }[tributo];
  if (fator.lte(ZERO)) return null;
  return redutor(
    'TRANSICAO',
    fator.times(CEM),
    `Transição ${cronograma.ano}: redução de ${fator.times(CEM).toString()}% da alíquota de ${tributo}`,
    cronograma.baseLegal,
  );
}
