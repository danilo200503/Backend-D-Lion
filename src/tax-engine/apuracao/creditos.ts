import { Decimal, ZERO, arredondarFinal, dec, limitar, ratear, somar } from '../utils/decimal.util';
import { DESTINACOES_SEM_CREDITO_IBS_CBS } from './consumo';
import { DocumentoApuravel } from './tipos';

export type StatusCreditoIbsCbs = 'PENDENTE' | 'PARCIAL' | 'APROPRIAVEL' | 'APROPRIADO' | 'BLOQUEADO';

export interface CreditoClassificado {
  tributo: 'CBS' | 'IBS';
  valor: Decimal;
  valorApropriavel: Decimal;
  status: StatusCreditoIbsCbs;
  motivo: string;
  competenciaApropriavel: string | null;
}

export interface EntradaClassificacaoCredito {
  /** Nota de ENTRADA já calculada. */
  documento: DocumentoApuravel;
  valorTotalDocumento: Decimal;
  /** Liquidação financeira confirmada (Split Payment ou recolhimento comprovado). */
  liquidacao: { status: 'NAO_LIQUIDADO' | 'PARCIAL' | 'LIQUIDADO'; valorLiquidado?: Decimal; competencia?: string | null; comprovada: boolean };
}

/**
 * Art. 47 da LC 214/2025 — vinculação ao pagamento:
 * o crédito de IBS/CBS nasce PENDENTE (provisionado) e só vira APROPRIÁVEL com a liquidação financeira
 * confirmada (Split Payment ou recolhimento comprovado). Liquidação parcial libera a parcela proporcional.
 * Itens de uso e consumo pessoal não geram crédito (bloqueados).
 */
export function classificarCreditosIbsCbs(e: EntradaClassificacaoCredito): CreditoClassificado[] {
  const resultado: CreditoClassificado[] = [];
  const grupos: { tributo: 'CBS' | 'IBS'; chaves: string[] }[] = [
    { tributo: 'CBS', chaves: ['REFORMA:CBS'] },
    { tributo: 'IBS', chaves: ['REFORMA:IBS_UF', 'REFORMA:IBS_MUNICIPIO'] },
  ];

  for (const g of grupos) {
    let elegivel = ZERO;
    let bloqueado = ZERO;
    for (const item of e.documento.itens) {
      const v = somar(g.chaves.map((c) => item.tributos[c] ?? ZERO));
      if (DESTINACOES_SEM_CREDITO_IBS_CBS.includes(item.destinacao ?? '')) bloqueado = bloqueado.plus(v);
      else elegivel = elegivel.plus(v);
    }
    if (elegivel.isZero() && bloqueado.isZero()) continue;

    const notaBloqueio = bloqueado.gt(ZERO) ? ` Parcela de ${bloqueado.toString()} bloqueada (uso e consumo pessoal).` : '';
    if (elegivel.isZero()) {
      resultado.push({ tributo: g.tributo, valor: ZERO, valorApropriavel: ZERO, status: 'BLOQUEADO', motivo: `Sem direito a crédito.${notaBloqueio}`, competenciaApropriavel: null });
      continue;
    }

    const { status, comprovada, valorLiquidado, competencia } = e.liquidacao;
    if (status === 'LIQUIDADO' && comprovada) {
      resultado.push({ tributo: g.tributo, valor: elegivel, valorApropriavel: elegivel, status: 'APROPRIAVEL', motivo: `Liquidação financeira confirmada (art. 47 da LC 214/2025).${notaBloqueio}`, competenciaApropriavel: competencia ?? null });
    } else if (status === 'PARCIAL' && comprovada && e.valorTotalDocumento.gt(ZERO)) {
      const prop = limitar(dec(valorLiquidado, 0, 'valorLiquidado').div(e.valorTotalDocumento), ZERO, dec(1));
      const liberado = arredondarFinal(elegivel.times(prop));
      resultado.push({ tributo: g.tributo, valor: elegivel, valorApropriavel: liberado, status: liberado.gte(elegivel) ? 'APROPRIAVEL' : 'PARCIAL', motivo: `Liquidação parcial: ${prop.times(100).toDecimalPlaces(2).toString()}% do crédito liberado.${notaBloqueio}`, competenciaApropriavel: competencia ?? null });
    } else {
      const porque = status === 'NAO_LIQUIDADO' ? 'aguardando liquidação financeira' : 'liquidação sem comprovação (Split Payment ou recolhimento)';
      resultado.push({ tributo: g.tributo, valor: elegivel, valorApropriavel: ZERO, status: 'PENDENTE', motivo: `Crédito provisionado: ${porque} (art. 47 da LC 214/2025).${notaBloqueio}`, competenciaApropriavel: null });
    }
  }
  return resultado;
}

/** Rateia o IBS/CBS a recolher via Split entre CBS e IBS, fechando exatamente no total retido. */
export function dividirSplitPorTributo(totais: { CBS: Decimal; IBS: Decimal }, valorRetido: Decimal): { CBS: Decimal; IBS: Decimal } {
  const [cbs, ibs] = ratear(valorRetido, [totais.CBS, totais.IBS]);
  return { CBS: cbs ?? ZERO, IBS: ibs ?? ZERO };
}
