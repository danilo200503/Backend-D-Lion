import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { Decimal, ZERO, dec, intermediario } from '../../utils/decimal.util';
import { ContextoItem, emitenteSimples } from '../contexto';
import { ajuste, avisoPendente, montarLinha, regraAplicada } from '../linha';
import { redutorTransicao } from './transicao';

/** CST de PIS/COFINS sem incidência a calcular (alíquota zero, monofásica na revenda, isenta, sem incidência, suspensa). */
const CST_SEM_CALCULO = ['04', '05', '06', '07', '08', '09'];

export const pisCofinsMonofasico = (cstPis?: string): boolean => cstPis !== undefined && ['02', '03', '04'].includes(cstPis);

/**
 * 5. PIS e COFINS — base = produto + frete + seguro + outras − desconto − ICMS destacado (Tema 69 do STF) − ISS.
 * Regime cumulativo (Lucro Presumido) ou não cumulativo (Lucro Real); alíquotas e monofásicos vêm da tabela.
 */
export async function calcularPisCofins(ctx: ContextoItem, valorIcms: Decimal, valorIss: Decimal): Promise<LinhaCalculoTributo[]> {
  const { item, doc, valores } = ctx;
  if (emitenteSimples(doc)) {
    ctx.alertas.push('PIS/COFINS: emitente do Simples Nacional; recolhidos no DAS e não calculados por item.');
    return [];
  }
  const regime = doc.emitente.regimeTributario === 'LUCRO_REAL' ? 'NAO_CUMULATIVO' : doc.emitente.regimeTributario === 'LUCRO_PRESUMIDO' ? 'CUMULATIVO' : null;
  if (!regime) {
    ctx.alertas.push('PIS/COFINS: regime do emitente não permite definir cumulativo/não cumulativo.');
    return [];
  }

  const regra = await ctx.repo.pisCofins(ctx.data, { regime, ncm: item.ncm, cstPis: item.cstPis, cstCofins: item.cstCofins });
  const semCalculo = (item.cstPis !== undefined && CST_SEM_CALCULO.includes(item.cstPis)) || (item.cstCofins !== undefined && CST_SEM_CALCULO.includes(item.cstCofins));
  if (!regra && !semCalculo) {
    ctx.alertas.push(`PIS/COFINS: sem regra vigente (${regime}) para o item ${item.numero}.`);
    return [];
  }

  const baseOriginal = valores.produto;
  const adicoes = [ajuste('Frete', valores.frete), ajuste('Seguro', valores.seguro), ajuste('Outras despesas acessórias', valores.outras)];
  const exclusoes = [
    ajuste('Desconto incondicional', valores.desconto),
    ajuste('ICMS destacado (Tema 69 STF)', valorIcms, 'STF, RE 574.706 (Tema 69)'),
    ajuste('ISS', valorIss),
  ];

  const montar = (tributo: 'PIS' | 'COFINS', aliquota: Decimal, porUnidade: Decimal | null): LinhaCalculoTributo => {
    const redT = redutorTransicao(tributo, ctx.cronograma);
    const obs: string[] = regra ? avisoPendente('PIS/COFINS', regra) : [];
    const zero = semCalculo || (aliquota.isZero() && porUnidade === null);
    if (semCalculo) obs.push(`CST ${tributo === 'PIS' ? item.cstPis : item.cstCofins}: sem cálculo (alíquota zero, monofásico na revenda, isento, sem incidência ou suspenso).`);
    if (regra?.monofasico) obs.push('Produto de tributação monofásica.');
    const unidade = porUnidade !== null && !zero ? intermediario(dec(item.quantidade, 0, 'quantidade').times(porUnidade)) : undefined;
    if (unidade !== undefined) obs.push('Alíquota em reais por unidade (valor = quantidade × alíquota por unidade).');
    return montarLinha({
      tributo,
      regime: 'ATUAL',
      baseOriginal,
      adicoes,
      exclusoes,
      aliquotaNominal: zero ? ZERO : aliquota,
      redutores: redT ? [redT] : [],
      valorIntermediario: zero ? ZERO : unidade !== undefined ? (redT ? intermediario(unidade.times(new Decimal(1).minus(redT.percentual.div(100)))) : unidade) : undefined,
      baseLegal: regra ? [regra.baseLegal, 'STF, RE 574.706 (Tema 69)'] : ['CST sem incidência'],
      regras: regra ? [regraAplicada('tx_regras_pis_cofins', regra)] : [],
      observacoes: obs,
      casasValorFinal: ctx.casasValorFinal,
      arredondamento: ctx.arredondamento,
    });
  };

  return [
    montar('PIS', regra?.aliquotaPis ?? ZERO, regra?.aliquotaPorUnidadePis ?? null),
    montar('COFINS', regra?.aliquotaCofins ?? ZERO, regra?.aliquotaPorUnidadeCofins ?? null),
  ];
}
