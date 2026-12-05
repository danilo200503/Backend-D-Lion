import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { RegraIcmsRegistro } from '../../contracts/regras-fiscais.contratos';
import { CEM, Decimal, intermediario, ZERO } from '../../utils/decimal.util';
import { ContextoItem, emitenteSimples } from '../contexto';
import { ajuste, avisoPendente, montarLinha, redutor, regraAplicada } from '../linha';
import { redutorTransicao } from './transicao';

/** CST do ICMS em que há ICMS próprio a calcular (tributada integral/reduzida/com ST/outras). */
const CST_ICMS_PROPRIO = ['00', '10', '20', '70', '90'];
/** CST/CSOSN em que há substituição tributária a calcular. */
export const CST_ICMS_ST = ['10', '30', '70', '90'];
export const CSOSN_ICMS_ST = ['201', '202', '203', '900'];

export const temSt = (cst?: string, csosn?: string): boolean =>
  (cst !== undefined && CST_ICMS_ST.includes(cst)) || (csosn !== undefined && CSOSN_ICMS_ST.includes(csosn));

export interface ResultadoIcms {
  linhas: LinhaCalculoTributo[];
  aplicavel: boolean;
  /** Base final (já reduzida) e valor (6 casas) do ICMS próprio, para ST, DIFAL e PIS/COFINS. */
  baseFinal: Decimal;
  valor: Decimal;
  aliquotaEfetiva: Decimal;
  regra: RegraIcmsRegistro | null;
  fator: Decimal;
}

const vazio = (): ResultadoIcms => ({ linhas: [], aplicavel: false, baseFinal: ZERO, valor: ZERO, aliquotaEfetiva: ZERO, regra: null, fator: ZERO });

/** IPI integra a base do ICMS quando o destinatário não é contribuinte ou a aquisição é de uso/consumo/ativo. */
export function ipiIntegraBaseIcms(ctx: ContextoItem): boolean {
  const d = ctx.item.destinacao;
  return ctx.doc.destinatario.indicadorContribuinteIcms === '9' || d === 'USO_CONSUMO' || d === 'ATIVO_IMOBILIZADO';
}

/**
 * 2. ICMS próprio "por dentro":
 *    base = (produto + frete + seguro + outras − desconto incondicional [+ IPI]) ÷ (1 − alíquota);
 *    redução de base (CONFAZ) aplicada sobre a base; FCP em linha própria.
 */
export async function calcularIcmsProprio(ctx: ContextoItem, valorIpi: Decimal): Promise<ResultadoIcms> {
  const { item, doc, valores } = ctx;
  if (item.tipo !== 'MERCADORIA') return vazio();

  if (doc.operacao.exterior === 'EXPORTACAO') {
    ctx.alertas.push('ICMS: exportação (imunidade); sem cálculo.');
    return vazio();
  }
  if (emitenteSimples(doc)) {
    ctx.alertas.push('ICMS: emitente do Simples Nacional; o ICMS próprio é recolhido no DAS e não é calculado por item.');
    return vazio();
  }
  if (item.cstIcms !== undefined && !CST_ICMS_PROPRIO.includes(item.cstIcms)) {
    ctx.alertas.push(`ICMS: CST ${item.cstIcms} não gera ICMS próprio a calcular.`);
    return vazio();
  }
  if (item.cstIcms === undefined) ctx.alertas.push('ICMS: item sem CST; considerado tributado.');

  const ufOrigem = doc.emitente.uf;
  const regra = await ctx.repo.icms(ctx.data, {
    tipoOperacao: ctx.interestadual ? 'INTERESTADUAL' : 'INTERNA',
    ufOrigem,
    ufDestino: ctx.interestadual ? ctx.ufDestino : undefined,
    ncm: item.ncm,
    cest: item.cest,
  });
  if (!regra) {
    ctx.alertas.push(
      `ICMS: sem alíquota ${ctx.interestadual ? `interestadual ${ufOrigem}→${ctx.ufDestino}` : `interna de ${ufOrigem}`} vigente em ${ctx.data.toISOString().slice(0, 10)}.`,
    );
    return vazio();
  }

  const redTransicao = redutorTransicao('ICMS', ctx.cronograma);
  const fator = redTransicao ? redTransicao.percentual.div(CEM) : ZERO;
  const aliquotaEf = regra.aliquotaNominal.times(CEM.minus(redTransicao?.percentual ?? ZERO)).div(CEM);
  const a = aliquotaEf.div(CEM);
  if (a.gte(1)) {
    ctx.alertas.push('ICMS: alíquota igual ou superior a 100%; cálculo "por dentro" impossível.');
    return vazio();
  }

  const integraIpi = ipiIntegraBaseIcms(ctx) && valorIpi.gt(ZERO);
  const pre = valores.produto
    .plus(valores.frete)
    .plus(valores.seguro)
    .plus(valores.outras)
    .minus(valores.desconto)
    .plus(integraIpi ? valorIpi : ZERO);
  const baseBruta = intermediario(pre.div(CEM.minus(aliquotaEf).div(CEM)));
  const porDentro = baseBruta.minus(pre);
  const reducao = intermediario(baseBruta.times(regra.percentualReducaoBase).div(CEM));

  const redutores = [];
  if (regra.percentualReducaoBase.gt(ZERO)) {
    redutores.push(redutor('REDUCAO_BASE', regra.percentualReducaoBase, 'Redução de base de cálculo (CONFAZ)', regra.baseLegal));
  }
  if (redTransicao) redutores.push(redTransicao);

  const linhaIcms = montarLinha({
    tributo: 'ICMS',
    regime: 'ATUAL',
    baseOriginal: valores.produto,
    adicoes: [
      ajuste('Frete', valores.frete),
      ajuste('Seguro', valores.seguro),
      ajuste('Outras despesas acessórias', valores.outras),
      ...(integraIpi ? [ajuste('IPI integra a base (destinatário não contribuinte ou uso/consumo/ativo)', valorIpi)] : []),
      ajuste('ICMS integrante da própria base ("por dentro")', porDentro),
    ],
    exclusoes: [
      ajuste('Desconto incondicional', valores.desconto),
      ...(reducao.gt(ZERO) ? [ajuste(`Redução de base de ${regra.percentualReducaoBase.toString()}%`, reducao, regra.baseLegal)] : []),
    ],
    aliquotaNominal: regra.aliquotaNominal,
    // A redução de base já está na base (exclusão); só o redutor da transição reduz a alíquota.
    redutores,
    baseLegal: [regra.baseLegal],
    regras: [regraAplicada('tx_regras_icms', regra)],
    observacoes: avisoPendente('ICMS', regra),
    casasValorFinal: ctx.casasValorFinal,
    arredondamento: ctx.arredondamento,
  });

  const linhas = [linhaIcms];

  if (regra.aliquotaFcp.gt(ZERO)) {
    linhas.push(
      montarLinha({
        tributo: 'FCP',
        regime: 'ATUAL',
        baseOriginal: linhaIcms.baseFinal,
        aliquotaNominal: regra.aliquotaFcp,
        baseLegal: [regra.baseLegal],
        regras: [regraAplicada('tx_regras_icms', regra)],
        observacoes: ['FCP (Fundo de Combate à Pobreza) calculado sobre a mesma base do ICMS.'],
        casasValorFinal: ctx.casasValorFinal,
        arredondamento: ctx.arredondamento,
      }),
    );
  }

  return { linhas, aplicavel: true, baseFinal: linhaIcms.baseFinal, valor: linhaIcms.valorIntermediario, aliquotaEfetiva: linhaIcms.aliquotaEfetiva, regra, fator };
}
