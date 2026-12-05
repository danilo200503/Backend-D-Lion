import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { Decimal, ZERO } from '../../utils/decimal.util';
import { apenasDigitos } from '../../utils/especificidade.util';
import { ContextoItem } from '../contexto';
import { ajuste, avisoPendente, montarLinha, regraAplicada } from '../linha';
import { redutorTransicao } from './transicao';

export interface ResultadoIpi {
  linha: LinhaCalculoTributo | null;
  valor: Decimal;
}

/**
 * 1. IPI — base = produto + frete + seguro + outras despesas − desconto incondicional; alíquota da TIPI vigente.
 * Sem NCM ou sem linha da TIPI vigente: não calcula e avisa. NT (não tributado): sem linha.
 */
export async function calcularIpi(ctx: ContextoItem): Promise<ResultadoIpi> {
  const { item, valores } = ctx;
  if (item.tipo !== 'MERCADORIA') return { linha: null, valor: ZERO };
  if (!apenasDigitos(item.ncm)) {
    ctx.alertas.push('IPI: item sem NCM; alíquota da TIPI não pôde ser consultada.');
    return { linha: null, valor: ZERO };
  }

  const regra = await ctx.repo.ipi(ctx.data, { ncm: item.ncm as string, ex: item.exTipi });
  if (!regra) {
    ctx.alertas.push(`IPI: sem linha vigente na TIPI para o NCM ${item.ncm} em ${ctx.data.toISOString().slice(0, 10)}.`);
    return { linha: null, valor: ZERO };
  }
  if (regra.naoTributado) return { linha: null, valor: ZERO };

  const linha = montarLinha({
    tributo: 'IPI',
    regime: 'ATUAL',
    baseOriginal: valores.produto,
    adicoes: [
      ajuste('Frete', valores.frete),
      ajuste('Seguro', valores.seguro),
      ajuste('Outras despesas acessórias', valores.outras),
    ],
    exclusoes: [ajuste('Desconto incondicional', valores.desconto)],
    aliquotaNominal: regra.aliquota,
    redutores: [redutorTransicao('IPI', ctx.cronograma)].filter((r) => r !== null),
    baseLegal: [regra.baseLegal],
    regras: [regraAplicada('tx_aliquotas_ipi', regra)],
    observacoes: avisoPendente('TIPI', regra),
    casasValorFinal: ctx.casasValorFinal,
    arredondamento: ctx.arredondamento,
  });
  return { linha, valor: linha.valorIntermediario };
}
