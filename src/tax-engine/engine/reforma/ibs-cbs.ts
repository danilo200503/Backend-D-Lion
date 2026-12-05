import { LinhaCalculoTributo, RedutorAplicado } from '../../contracts/memoria-calculo.output';
import { AliquotaReformaRegistro, ClassificacaoTributariaRegistro, EsferaReforma } from '../../contracts/regras-fiscais.contratos';
import { Tributo } from '../../contracts/tipos-comuns';
import { CEM, Decimal, ZERO, limitar } from '../../utils/decimal.util';
import { ContextoItem } from '../contexto';
import { ajuste, avisoPendente, montarLinha, redutor, regraAplicada } from '../linha';

export interface ResultadoIbsCbs {
  linhas: LinhaCalculoTributo[];
  elegivelCashback: boolean;
}

const TRATAMENTOS_ZERADOS = ['ALIQUOTA_ZERO', 'ISENCAO', 'IMUNIDADE'];
const TRATAMENTOS_SEM_RECOLHIMENTO = ['SUSPENSAO', 'DIFERIMENTO'];

/** Percentual de redução efetivo da classificação para uma esfera (alíquota zero/isenção/imunidade = 100%). */
export function reducaoDaClassificacao(c: ClassificacaoTributariaRegistro, esfera: 'CBS' | 'IBS'): Decimal {
  if (TRATAMENTOS_ZERADOS.includes(c.tipoTratamento) || TRATAMENTOS_SEM_RECOLHIMENTO.includes(c.tipoTratamento)) return new Decimal(100);
  return limitar(esfera === 'CBS' ? c.percentualReducaoCbs : c.percentualReducaoIbs, ZERO, CEM);
}

/**
 * 2 a 4. Base única de CBS e IBS ("por fora"), alíquotas por esfera do DESTINO, redutores do cClassTrib
 * e escalonamento da transição.
 *   Base = item + frete + seguro + outras despesas + IS − descontos incondicionais.
 *   ICMS, ISS, PIS, COFINS e o próprio IBS/CBS não integram a base.
 */
export async function calcularIbsCbs(ctx: ContextoItem, valorIs: Decimal): Promise<ResultadoIbsCbs> {
  const { item, doc, valores } = ctx;
  const vazio: ResultadoIbsCbs = { linhas: [], elegivelCashback: false };

  if (doc.emitente.regimeIbsCbs === 'SIMPLES_NO_DAS') {
    ctx.alertas.push('IBS/CBS: emitente no regime do Simples com recolhimento no DAS; IBS/CBS não são calculados por item.');
    return vazio;
  }
  if (!doc.emitente.contribuinteIbsCbs) {
    ctx.alertas.push('IBS/CBS: emitente não é contribuinte do IBS/CBS; sem cálculo.');
    return vazio;
  }

  const cron = ctx.cronograma;
  if (!cron) {
    ctx.alertas.push(`IBS/CBS: cronograma de transição ausente para ${ctx.ano}; IBS/CBS não calculados.`);
    return vazio;
  }

  // 3. Classificação tributária (redutores / regimes específicos / cashback)
  let classe: ClassificacaoTributariaRegistro | null = null;
  if (item.cClassTrib) {
    classe = await ctx.repo.classificacaoTributaria(ctx.data, item.cClassTrib);
    if (!classe) ctx.alertas.push(`IBS/CBS: cClassTrib ${item.cClassTrib} sem cadastro vigente; calculado sem redutor.`);
  } else {
    ctx.alertas.push(`IBS/CBS: item ${item.numero} sem cClassTrib; calculado pela alíquota padrão, sem redutor.`);
  }

  // 3. Alíquotas por esfera, no destino
  const buscar = (esfera: EsferaReforma, ente: string): Promise<AliquotaReformaRegistro | null> => ctx.repo.aliquotaReforma(ctx.data, { esfera, ente });
  const [cbs, ibsUf, ibsMun] = await Promise.all([buscar('CBS', 'BR'), buscar('IBS_UF', ctx.ufDestino), buscar('IBS_MUNICIPIO', ctx.municipioDestino)]);

  // 2. Base única
  const adicoes = [
    ajuste('Frete', valores.frete),
    ajuste('Seguro', valores.seguro),
    ajuste('Outras despesas acessórias', valores.outras),
    ajuste('Imposto Seletivo (integra a base de CBS e IBS)', valorIs),
  ];
  const exclusoes = [ajuste('Desconto incondicional', valores.desconto)];

  const itens: { tributo: Tributo; esfera: 'CBS' | 'IBS'; reg: AliquotaReformaRegistro | null; escal: Decimal; nome: string }[] = [
    { tributo: 'CBS', esfera: 'CBS', reg: cbs, escal: cron.escalonamentoCbs, nome: 'CBS (União)' },
    { tributo: 'IBS_UF', esfera: 'IBS', reg: ibsUf, escal: cron.escalonamentoIbs, nome: `IBS (UF ${ctx.ufDestino})` },
    { tributo: 'IBS_MUNICIPIO', esfera: 'IBS', reg: ibsMun, escal: cron.escalonamentoIbs, nome: `IBS (município ${ctx.municipioDestino})` },
  ];

  const linhas: LinhaCalculoTributo[] = [];
  for (const it of itens) {
    if (!it.reg) {
      ctx.alertas.push(`IBS/CBS: sem alíquota vigente de ${it.nome} em ${ctx.data.toISOString().slice(0, 10)}.`);
      continue;
    }
    const redutores: RedutorAplicado[] = [];
    const observacoes = [...avisoPendente(it.nome, it.reg), 'Base única "por fora": ICMS, ISS, PIS, COFINS e o próprio IBS/CBS não integram a base.'];

    if (classe) {
      const pct = reducaoDaClassificacao(classe, it.esfera);
      if (pct.gt(ZERO)) {
        redutores.push(
          redutor(classe.regimeEspecifico ? 'REGIME_ESPECIAL' : 'CCLASSTRIB', pct, `cClassTrib ${classe.codigo}: ${classe.descricao}${classe.regimeEspecifico ? ` (${classe.regimeEspecifico})` : ''}`, classe.baseLegal),
        );
      }
      if (TRATAMENTOS_SEM_RECOLHIMENTO.includes(classe.tipoTratamento)) observacoes.push(`${classe.tipoTratamento}: sem recolhimento nesta operação.`);
      observacoes.push(...avisoPendente('cClassTrib', classe));
    }

    // 4. Transição: escalonamento do ano
    if (it.escal.lte(ZERO)) {
      observacoes.push(`Escalonamento ${cron.ano} = 0: tributo não cobrado neste ano.`);
    }
    if (it.escal.lt(1)) {
      redutores.push(redutor('TRANSICAO', new Decimal(1).minus(it.escal).times(CEM), `Transição ${cron.ano}: ${it.escal.times(CEM).toString()}% da alíquota cobrada`, cron.baseLegal));
    }
    if (cron.periodoTeste) {
      observacoes.push(`Ano de teste (${cron.ano}): valor destacado${cron.compensavelComTributosAntigos ? ', compensável com tributos antigos' : ''}; alíquota tipo ${it.reg.tipoAliquota}.`);
    }

    linhas.push(
      montarLinha({
        tributo: it.tributo,
        regime: 'REFORMA',
        baseOriginal: valores.produto,
        adicoes,
        exclusoes,
        aliquotaNominal: it.reg.aliquota,
        redutores,
        baseLegal: [it.reg.baseLegal, ...(classe ? [classe.baseLegal] : []), 'LC 214/2025'],
        regras: [regraAplicada('tx_aliquotas_referencia_reforma', it.reg), regraAplicada('tx_cronograma_transicao', cron), ...(classe ? [regraAplicada('tx_classificacoes_tributarias', classe)] : [])],
        observacoes,
        casasValorFinal: ctx.casasValorFinal,
        arredondamento: ctx.arredondamento,
      }),
    );
  }

  const elegivelCashback = classe?.permiteCashback ?? false;
  if (elegivelCashback) {
    for (const l of linhas) l.observacoes.push('Elegível a Cashback (devolução ao consumidor), conforme cClassTrib.');
  }
  return { linhas, elegivelCashback };
}
