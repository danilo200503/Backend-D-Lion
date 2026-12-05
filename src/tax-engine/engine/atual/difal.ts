import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { CEM, Decimal, intermediario, ZERO } from '../../utils/decimal.util';
import { ContextoItem } from '../contexto';
import { ajuste, avisoPendente, montarLinha, regraAplicada } from '../linha';
import { ResultadoIcms } from './icms';
import { redutorTransicao } from './transicao';

export type MetodoDifal = 'BASE_UNICA' | 'BASE_DUPLA';

/** Qual método de base se aplica (null = não há DIFAL). */
export function metodoDifal(ctx: ContextoItem): MetodoDifal | null {
  if (!ctx.interestadual) return null;
  const d = ctx.item.destinacao;
  if (d === 'USO_CONSUMO' || d === 'ATIVO_IMOBILIZADO') return 'BASE_DUPLA';
  if (ctx.doc.destinatario.indicadorContribuinteIcms === '9' && ctx.doc.operacao.consumidorFinal) return 'BASE_UNICA';
  return null;
}

/**
 * 4. DIFAL (EC 87/2015, LC 190/2022).
 *  - Não contribuinte (base única): DIFAL = base do ICMS × (alíquota interna destino − alíquota interestadual).
 *  - Uso/consumo/ativo (base dupla): DIFAL = base destino × alíquota interna − base origem × alíquota interestadual,
 *    com base destino = (base origem × (1 − alíq. inter)) ÷ (1 − alíq. interna).
 *  FCP do destino em linha própria, sobre a base do destino.
 */
export async function calcularDifal(ctx: ContextoItem, icms: ResultadoIcms): Promise<LinhaCalculoTributo[]> {
  const metodo = metodoDifal(ctx);
  if (!metodo || !icms.aplicavel || !icms.regra) return [];

  const interna = await ctx.repo.icms(ctx.data, { tipoOperacao: 'INTERNA', ufOrigem: ctx.ufDestino, ncm: ctx.item.ncm, cest: ctx.item.cest });
  if (!interna) {
    ctx.alertas.push(`DIFAL: sem alíquota interna vigente do destino (${ctx.ufDestino}).`);
    return [];
  }

  const redT = redutorTransicao('ICMS', ctx.cronograma);
  const reduz = (a: Decimal): Decimal => a.times(CEM.minus(redT?.percentual ?? ZERO)).div(CEM);
  const intra = reduz(interna.aliquotaNominal);
  const inter = icms.aliquotaEfetiva;

  const um = new Decimal(1);
  let baseDestino = icms.baseFinal;
  let valor: Decimal;
  const adicoes = [];
  if (metodo === 'BASE_UNICA') {
    valor = intermediario(icms.baseFinal.times(intra.minus(inter)).div(CEM));
  } else {
    baseDestino = intermediario(icms.baseFinal.times(um.minus(inter.div(CEM))).div(um.minus(intra.div(CEM))));
    valor = intermediario(baseDestino.times(intra).div(CEM).minus(icms.baseFinal.times(inter).div(CEM)));
    adicoes.push(ajuste('Base dupla: base do destino recalculada "por dentro" com a alíquota interna', baseDestino.minus(icms.baseFinal)));
  }
  if (valor.lessThan(0)) valor = ZERO;

  const obs = [
    ...avisoPendente('ICMS interno do destino', interna),
    metodo === 'BASE_UNICA' ? 'Base única (consumidor final não contribuinte).' : 'Base dupla (aquisição de uso/consumo/ativo).',
  ];

  const linhas: LinhaCalculoTributo[] = [
    montarLinha({
      tributo: 'ICMS_DIFAL',
      regime: 'ATUAL',
      baseOriginal: icms.baseFinal,
      adicoes,
      aliquotaNominal: interna.aliquotaNominal.minus(icms.regra.aliquotaNominal),
      redutores: redT ? [redT] : [],
      valorIntermediario: valor,
      baseLegal: ['EC 87/2015', 'LC 190/2022', interna.baseLegal],
      regras: [regraAplicada('tx_regras_icms', icms.regra), regraAplicada('tx_regras_icms', interna)],
      observacoes: obs,
      casasValorFinal: ctx.casasValorFinal,
      arredondamento: ctx.arredondamento,
    }),
  ];

  if (interna.aliquotaFcp.gt(ZERO)) {
    linhas.push(
      montarLinha({
        tributo: 'FCP_DIFAL',
        regime: 'ATUAL',
        baseOriginal: baseDestino,
        aliquotaNominal: interna.aliquotaFcp,
        baseLegal: [interna.baseLegal],
        regras: [regraAplicada('tx_regras_icms', interna)],
        observacoes: ['FCP do estado de destino sobre a base do DIFAL.'],
        casasValorFinal: ctx.casasValorFinal,
        arredondamento: ctx.arredondamento,
      }),
    );
  }
  return linhas;
}
