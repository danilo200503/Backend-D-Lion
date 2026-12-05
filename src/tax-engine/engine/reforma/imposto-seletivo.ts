import { LinhaCalculoTributo } from '../../contracts/memoria-calculo.output';
import { CEM, Decimal, ZERO, dec, intermediario } from '../../utils/decimal.util';
import { ContextoItem } from '../contexto';
import { ajuste, avisoPendente, montarLinha, redutor, regraAplicada } from '../linha';

export interface ResultadoIs {
  linha: LinhaCalculoTributo | null;
  valor: Decimal;
}

/**
 * 1. Imposto Seletivo — incide uma única vez, na produção/extração (ou importação) de bens/serviços sujeitos à tabela.
 * "Por fora": o IS não integra a própria base, mas integra a base de CBS e IBS.
 * O fato gerador é informado no item (o motor não presume que o emitente é produtor/importador).
 */
export async function calcularImpostoSeletivo(ctx: ContextoItem): Promise<ResultadoIs> {
  const { item, doc, valores } = ctx;
  const nada: ResultadoIs = { linha: null, valor: ZERO };

  const regra = await ctx.repo.impostoSeletivo(ctx.data, { ncm: item.ncm, nbs: item.nbs });
  if (!regra) return nada;

  const fato = item.fatoGeradorIs ?? (doc.operacao.exterior === 'IMPORTACAO' ? 'IMPORTACAO' : undefined);
  if (fato === undefined) {
    ctx.alertas.push(`IS: o item ${item.numero} está sujeito ao Imposto Seletivo (${regra.descricao}); informe o fato gerador (produção, extração ou importação).`);
    return nada;
  }
  if (fato === 'NAO_APLICA') return nada;
  if (fato === 'IMPORTACAO' && !regra.incideNaImportacao) return nada;
  if (doc.operacao.exterior === 'EXPORTACAO' && !regra.incideNaExportacao) {
    ctx.alertas.push(`IS: item ${item.numero} em exportação; regra não prevê incidência.`);
    return nada;
  }

  const cron = ctx.cronograma;
  if (!cron) {
    ctx.alertas.push('IS: cronograma de transição ausente para o ano do fato gerador; IS não calculado.');
    return nada;
  }
  const escal = cron.escalonamentoIs;
  if (escal.lte(ZERO)) {
    ctx.alertas.push(`IS: escalonamento do ano ${cron.ano} é zero; IS não cobrado.`);
    return nada;
  }

  const base = intermediario(valores.produto.plus(valores.frete).plus(valores.seguro).plus(valores.outras).minus(valores.desconto));
  const adValorem = intermediario(base.times(regra.aliquotaAdValorem).div(CEM));
  const quantidade = dec(item.quantidade, 0, `item ${item.numero}.quantidade`);
  const especifica = regra.aliquotaEspecifica ? intermediario(quantidade.times(regra.aliquotaEspecifica)) : ZERO;
  const cheio = adValorem.plus(especifica);
  const valor = intermediario(cheio.times(escal));

  const observacoes = [
    ...avisoPendente('Imposto Seletivo', regra),
    'IS calculado "por fora": não integra a própria base, mas integra a base de CBS e IBS.',
  ];
  if (regra.aliquotaEspecifica) observacoes.push(`Parcela específica: ${quantidade.toString()} ${regra.unidadeMedida ?? 'un'} × R$ ${regra.aliquotaEspecifica.toString()}.`);

  const redutores = escal.lt(1) ? [redutor('TRANSICAO', new Decimal(1).minus(escal).times(CEM), `Escalonamento ${cron.ano}: ${escal.times(CEM).toString()}% cobrado`, cron.baseLegal)] : [];

  return {
    linha: montarLinha({
      tributo: 'IS',
      regime: 'REFORMA',
      baseOriginal: valores.produto,
      adicoes: [ajuste('Frete', valores.frete), ajuste('Seguro', valores.seguro), ajuste('Outras despesas acessórias', valores.outras)],
      exclusoes: [ajuste('Desconto incondicional', valores.desconto)],
      aliquotaNominal: regra.aliquotaAdValorem,
      redutores,
      valorIntermediario: valor,
      baseLegal: [regra.baseLegal],
      regras: [regraAplicada('tx_regras_imposto_seletivo', regra), regraAplicada('tx_cronograma_transicao', cron)],
      observacoes,
      casasValorFinal: ctx.casasValorFinal,
      arredondamento: ctx.arredondamento,
    }),
    valor,
  };
}
