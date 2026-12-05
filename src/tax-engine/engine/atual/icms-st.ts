import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { CEM, Decimal, intermediario, ZERO } from '../../utils/decimal.util';
import { ContextoItem } from '../contexto';
import { ajuste, avisoPendente, montarLinha, redutor, regraAplicada } from '../linha';
import { temSt, ResultadoIcms } from './icms';
import { redutorTransicao } from './transicao';

/**
 * MVA ajustada (operações interestaduais): [(1 + MVA) × (1 − ALQ inter) ÷ (1 − ALQ intra)] − 1, em percentual.
 * Fórmula usada quando a tabela de ST não traz a MVA ajustada pronta.
 */
export function calcularMvaAjustada(mvaOriginalPct: Decimal, aliquotaInterPct: Decimal, aliquotaIntraPct: Decimal): Decimal {
  const um = new Decimal(1);
  const fator = um
    .plus(mvaOriginalPct.div(CEM))
    .times(um.minus(aliquotaInterPct.div(CEM)))
    .div(um.minus(aliquotaIntraPct.div(CEM)));
  return intermediario(fator.minus(um).times(CEM));
}

/**
 * 3. ICMS-ST — Base ST = (base do ICMS próprio + IPI) × (1 + MVA ajustada);
 *    Valor ST = Base ST × alíquota interna do destino − ICMS próprio.
 */
export async function calcularIcmsSt(ctx: ContextoItem, icms: ResultadoIcms, valorIpi: Decimal): Promise<LinhaCalculoTributo | null> {
  const { item, doc } = ctx;
  if (!icms.aplicavel || !temSt(item.cstIcms, item.csosn)) return null;
  if (!item.ncm) {
    ctx.alertas.push('ICMS-ST: item sem NCM; MVA não pôde ser consultada.');
    return null;
  }

  const regraSt = await ctx.repo.st(ctx.data, { ufOrigem: doc.emitente.uf, ufDestino: ctx.ufDestino, ncm: item.ncm, cest: item.cest });
  if (!regraSt) {
    ctx.alertas.push(`ICMS-ST: sem MVA/regra de ST vigente para NCM ${item.ncm} em ${ctx.ufDestino}.`);
    return null;
  }

  const interna = await ctx.repo.icms(ctx.data, { tipoOperacao: 'INTERNA', ufOrigem: ctx.ufDestino, ncm: item.ncm, cest: item.cest });
  const redTransicao = redutorTransicao('ICMS', ctx.cronograma);
  const reduz = (a: Decimal): Decimal => a.times(CEM.minus(redTransicao?.percentual ?? ZERO)).div(CEM);

  const aliquotaStNominal = regraSt.aliquotaIcmsSt ?? interna?.aliquotaNominal ?? null;
  if (aliquotaStNominal === null) {
    ctx.alertas.push(`ICMS-ST: sem alíquota interna vigente do destino (${ctx.ufDestino}).`);
    return null;
  }
  const aliquotaSt = reduz(aliquotaStNominal);

  let mva = regraSt.mvaOriginal;
  const observacoes = avisoPendente('ST', regraSt);
  if (ctx.interestadual) {
    if (regraSt.mvaAjustadoInter) {
      mva = regraSt.mvaAjustadoInter;
    } else {
      mva = calcularMvaAjustada(regraSt.mvaOriginal, icms.aliquotaEfetiva, reduz(interna?.aliquotaNominal ?? aliquotaStNominal));
      observacoes.push(`MVA ajustada calculada: [(1+MVA) × (1−${icms.aliquotaEfetiva.toString()}%) ÷ (1−alíquota interna)] − 1 = ${mva.toString()}%.`);
    }
  }

  const baseMaisIpi = icms.baseFinal.plus(valorIpi);
  const baseStBruta = intermediario(baseMaisIpi.times(new Decimal(1).plus(mva.div(CEM))));
  const reducaoSt = intermediario(baseStBruta.times(regraSt.percentualReducaoBaseSt).div(CEM));
  const baseSt = baseStBruta.minus(reducaoSt);
  const bruto = intermediario(baseSt.times(aliquotaSt).div(CEM).minus(icms.valor));
  const valor = bruto.lessThan(0) ? ZERO : bruto;
  if (bruto.lessThan(0)) observacoes.push('ICMS-ST negativo (ICMS próprio maior que o ICMS sobre a base ST): valor zerado.');

  const redutores = [
    ...(regraSt.percentualReducaoBaseSt.gt(ZERO) ? [redutor('REDUCAO_BASE', regraSt.percentualReducaoBaseSt, 'Redução da base de ST', regraSt.baseLegal)] : []),
    ...(redTransicao ? [redTransicao] : []),
  ];

  return montarLinha({
    tributo: 'ICMS_ST',
    regime: 'ATUAL',
    baseOriginal: icms.baseFinal,
    adicoes: [
      ajuste('IPI', valorIpi),
      ajuste(`Margem de valor agregado${ctx.interestadual ? ' ajustada' : ''} (${mva.toString()}%)`, baseStBruta.minus(baseMaisIpi)),
    ],
    exclusoes: reducaoSt.gt(ZERO) ? [ajuste(`Redução da base de ST (${regraSt.percentualReducaoBaseSt.toString()}%)`, reducaoSt, regraSt.baseLegal)] : [],
    aliquotaNominal: aliquotaStNominal,
    redutores,
    valorIntermediario: valor,
    baseLegal: [regraSt.baseLegal, ...(regraSt.protocolo ? [`Protocolo/Convênio ICMS ${regraSt.protocolo}`] : [])],
    regras: [regraAplicada('tx_regras_st', regraSt), ...(interna ? [regraAplicada('tx_regras_icms', interna)] : [])],
    observacoes: [...observacoes, 'Valor ST = Base ST × alíquota interna do destino − ICMS próprio.'],
    casasValorFinal: ctx.casasValorFinal,
    arredondamento: ctx.arredondamento,
  });
}
