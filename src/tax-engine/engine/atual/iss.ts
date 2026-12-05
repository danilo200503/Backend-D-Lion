import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { AliquotaIssRegistro } from '../../contracts/regras-fiscais.contratos';
import { Decimal, dec, ZERO } from '../../utils/decimal.util';
import { ContextoItem, emitenteSimples } from '../contexto';
import { ajuste, avisoPendente, montarLinha, redutor, regraAplicada } from '../linha';
import { redutorTransicao } from './transicao';

export interface ResultadoIss {
  linha: LinhaCalculoTributo | null;
  valor: Decimal;
  municipioCompetente: string | null;
  regra: AliquotaIssRegistro | null;
}

/**
 * 6. ISS — base = valor do serviço (− desconto incondicional − dedução de materiais parametrizável).
 * Município competente (LC 116/2003, art. 3º): estabelecimento do prestador, salvo quando a regra do serviço
 * fixar o local do tomador ou da execução.
 */
export async function calcularIss(ctx: ContextoItem): Promise<ResultadoIss> {
  const { item, doc, valores } = ctx;
  const nada: ResultadoIss = { linha: null, valor: ZERO, municipioCompetente: null, regra: null };
  if (item.tipo !== 'SERVICO') return nada;
  if (emitenteSimples(doc)) {
    ctx.alertas.push('ISS: emitente do Simples Nacional; o ISS é recolhido no DAS e não é calculado por item.');
    return nada;
  }
  if (!item.codigoServicoLc116) {
    ctx.alertas.push('ISS: serviço sem código da lista da LC 116; alíquota não pôde ser consultada.');
    return nada;
  }

  const municipioPrestador = doc.emitente.municipioIbge;
  const municipioTomador = doc.operacao.localEntrega?.municipioIbge ?? doc.destinatario.municipioIbge;
  let municipio = municipioPrestador;
  let regra = await ctx.repo.iss(ctx.data, { municipioIbge: municipio, codigoServico: item.codigoServicoLc116 });
  if (regra && regra.localIncidencia !== 'PRESTADOR') {
    const outro = regra.localIncidencia === 'TOMADOR' ? doc.destinatario.municipioIbge : municipioTomador;
    municipio = outro;
    regra = await ctx.repo.iss(ctx.data, { municipioIbge: municipio, codigoServico: item.codigoServicoLc116 });
  }
  if (!regra) {
    ctx.alertas.push(`ISS: sem alíquota vigente para o serviço ${item.codigoServicoLc116} no município ${municipio}.`);
    return nada;
  }

  const deducao = dec(item.deducaoMateriaisIss, 0, `item ${item.numero}.deducaoMateriaisIss`);
  const redTransicao = redutorTransicao('ISS', ctx.cronograma);
  const observacoes = avisoPendente('ISS', regra);
  if (regra.retencaoObrigatoria) observacoes.push('ISS com retenção obrigatória pelo tomador (ver módulo de retenções).');

  const reducaoBase = regra.percentualReducaoBase.gt(ZERO) ? valores.produto.minus(valores.desconto).minus(deducao).times(regra.percentualReducaoBase).div(100) : ZERO;

  const linha = montarLinha({
    tributo: 'ISS',
    regime: 'ATUAL',
    baseOriginal: valores.produto,
    adicoes: [],
    exclusoes: [
      ajuste('Desconto incondicional', valores.desconto),
      ...(deducao.gt(ZERO) ? [ajuste('Dedução de materiais/subempreitada', deducao)] : []),
      ...(reducaoBase.gt(ZERO) ? [ajuste(`Redução de base de ${regra.percentualReducaoBase.toString()}%`, reducaoBase, regra.baseLegal)] : []),
    ],
    aliquotaNominal: regra.aliquota,
    redutores: [
      ...(regra.percentualReducaoBase.gt(ZERO) ? [redutor('REDUCAO_BASE', regra.percentualReducaoBase, 'Redução de base do município', regra.baseLegal)] : []),
      ...(redTransicao ? [redTransicao] : []),
    ],
    baseLegal: [regra.baseLegal, 'LC 116/2003, art. 3º'],
    regras: [regraAplicada('tx_aliquotas_iss', regra)],
    observacoes: [...observacoes, `Município competente: ${municipio} (${regra.localIncidencia}).`],
    casasValorFinal: ctx.casasValorFinal,
    arredondamento: ctx.arredondamento,
  });
  return { linha, valor: linha.valorIntermediario, municipioCompetente: municipio, regra };
}
