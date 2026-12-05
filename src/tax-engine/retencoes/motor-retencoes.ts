import { RegrasFiscaisRepositorio } from '../contracts/regras-fiscais.contratos';
import { CEM, Decimal, ZERO, arredondarFinal, intermediario } from '../utils/decimal.util';
import { apenasDigitos, normalizarCodigoServico } from '../utils/especificidade.util';
import { vigenteEm } from '../utils/vigencia.util';
import { regraAplicada } from '../engine/linha';
import {
  EntradaRetencao,
  FatoGeradorRetencao,
  ParteRetencao,
  RegraRetencaoRegistro,
  RegrasRetencaoRepositorio,
  ResultadoRetencao,
  TributoRetencao,
} from './retencoes.contratos';

const ehSimples = (p: ParteRetencao): boolean => p.regimeTributario === 'SIMPLES_NACIONAL' || p.regimeTributario === 'MEI';
const competenciaDe = (d: Date): string => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const brl = (v: Decimal): string => `R$ ${v.toFixed(2).replace('.', ',')}`;

/** Escolhe a regra vigente mais específica para o serviço (prefixo do código LC 116 ou da NBS). */
export function escolherRegraRetencao(regras: RegraRetencaoRegistro[], data: Date, codigoServico?: string, nbs?: string): RegraRetencaoRegistro | null {
  const codigo = apenasDigitos(normalizarCodigoServico(codigoServico));
  const nbsLimpo = apenasDigitos(nbs);
  const candidatas = regras.filter((r) => {
    if (!vigenteEm(r, data)) return false;
    const pc = apenasDigitos(r.codigoServicoPrefixo);
    const pn = apenasDigitos(r.nbsPrefixo);
    if (pc === '' && pn === '') return true;
    return (pc !== '' && codigo.startsWith(pc)) || (pn !== '' && nbsLimpo.startsWith(pn));
  });
  if (candidatas.length === 0) return null;
  const pontos = (r: RegraRetencaoRegistro): number => apenasDigitos(r.codigoServicoPrefixo).length + apenasDigitos(r.nbsPrefixo).length;
  return candidatas.reduce((a, b) => (pontos(b) > pontos(a) || (pontos(b) === pontos(a) && b.vigenciaInicio > a.vigenciaInicio) ? b : a));
}

/**
 * Motor de retenções na fonte: IRRF, CSRF (PIS/COFINS/CSLL), INSS e ISS.
 * Alíquotas, dispensas e bloqueios vêm das tabelas versionadas (nada fixo no código);
 * cada resultado traz a justificativa legal.
 */
export class MotorRetencoes {
  constructor(
    private readonly regrasRetencao: RegrasRetencaoRepositorio,
    private readonly regrasFiscais: RegrasFiscaisRepositorio,
  ) {}

  async calcular(e: EntradaRetencao): Promise<ResultadoRetencao[]> {
    const resultados: ResultadoRetencao[] = [];
    for (const tributo of ['IRRF', 'CSRF_PIS', 'CSRF_COFINS', 'CSRF_CSLL', 'INSS'] as const) resultados.push(await this.federal(e, tributo));
    resultados.push(await this.iss(e));
    return resultados;
  }

  private naoAplicavel(tributo: TributoRetencao, e: EntradaRetencao, justificativa: string, baseLegal: string[] = [], regra: RegraRetencaoRegistro | null = null, status: 'NAO_APLICAVEL' | 'DISPENSADA' = 'NAO_APLICAVEL'): ResultadoRetencao {
    return {
      tributo, status, base: ZERO, aliquota: ZERO, valorIntermediario: ZERO, valor: ZERO, justificativa, baseLegal,
      fatoGerador: regra?.fatoGerador ?? null, dataFatoGerador: null, competencia: null, municipioIbge: e.prestador.municipioIbge,
      regra: regra ? regraAplicada('tx_regras_retencao', regra) : null,
      memoria: [{ descricao: justificativa, baseLegal: baseLegal.join('; ') || undefined }],
    };
  }

  private async federal(e: EntradaRetencao, tributo: Exclude<TributoRetencao, 'ISS'>): Promise<ResultadoRetencao> {
    // A vigência da regra segue a data do fato gerador; sem pagamento informado, usa a emissão só para localizar a regra.
    const regrasData = await this.regrasRetencao.regras(e.dataPagamento ?? e.dataEmissao, tributo);
    const regra = escolherRegraRetencao(regrasData, e.dataPagamento ?? e.dataEmissao, e.codigoServicoLc116, e.nbs);
    if (!regra) return this.naoAplicavel(tributo, e, `Sem regra de retenção de ${tributo} vigente para o serviço na data do fato gerador.`);

    const lei = [regra.baseLegal];
    if (regra.bloqueiaSePrestadorSimples && ehSimples(e.prestador)) return this.naoAplicavel(tributo, e, 'Isento - Prestador Simples Nacional', lei, regra);
    if (regra.bloqueiaSeTomadorSimples && ehSimples(e.tomador)) return this.naoAplicavel(tributo, e, 'Isento - Tomador Simples Nacional', lei, regra);
    if (regra.exigeCessaoMaoDeObra && !e.cessaoMaoDeObraOuEmpreitada) return this.naoAplicavel(tributo, e, 'Não se aplica - serviço sem cessão de mão de obra ou empreitada', lei, regra);

    const desconto = e.desconto ?? ZERO;
    const deducao = regra.permiteDeducaoMateriais ? (e.deducaoMateriaisEquipamentos ?? ZERO) : ZERO;
    const base = intermediario(e.valorServico.minus(desconto).minus(deducao));
    const aliquota = tributo === 'INSS' && e.prestador.desoneradoCprb && regra.aliquotaReduzida ? regra.aliquotaReduzida : regra.aliquota;
    const bruto = intermediario(base.times(aliquota).div(CEM));
    const valor = arredondarFinal(bruto);

    const memoria = [
      { descricao: `Base de cálculo: serviço ${e.valorServico.toString()} − desconto ${desconto.toString()}${deducao.gt(ZERO) ? ` − materiais/equipamentos ${deducao.toString()}` : ''}`, valor: base },
      { descricao: `Alíquota ${aliquota.toString()}%${aliquota === regra.aliquotaReduzida ? ' (reduzida: prestador na desoneração da folha/CPRB)' : ''} — ${regra.descricao}`, baseLegal: regra.baseLegal },
    ];

    // Dispensa por valor mínimo (comparado ao valor retido ou ao pagamento, conforme a regra)
    if (regra.valorMinimoDispensa) {
      const comparado = regra.baseDispensa === 'VALOR_PAGAMENTO' ? (e.valorPagamento ?? e.valorServico) : valor;
      if (comparado.lte(regra.valorMinimoDispensa)) {
        const r = this.naoAplicavel(tributo, e, `Dispensado por valor inferior a ${brl(regra.valorMinimoDispensa)}`, lei, regra, 'DISPENSADA');
        return { ...r, base, aliquota, valorIntermediario: bruto, memoria: [...memoria, ...r.memoria] };
      }
    }

    // Fato gerador: emissão (INSS) ou pagamento/liquidação (IRRF, CSRF)
    const fg: FatoGeradorRetencao = regra.fatoGerador;
    const dataFg = fg === 'EMISSAO' ? e.dataEmissao : (e.dataPagamento ?? null);
    const status = fg === 'PAGAMENTO' && !e.dataPagamento ? 'AGUARDANDO_PAGAMENTO' : 'RETIDA';
    memoria.push({
      descricao: fg === 'EMISSAO' ? 'Fato gerador: emissão da nota' : e.dataPagamento ? 'Fato gerador: data do pagamento/liquidação' : 'Fato gerador: pagamento ainda não ocorrido — retenção aguardando pagamento',
      baseLegal: regra.baseLegal,
    });
    memoria.push({ descricao: `Valor ${status === 'RETIDA' ? 'retido' : 'a reter'}`, valor });

    return {
      tributo, status, base, aliquota, valorIntermediario: bruto, valor,
      justificativa: status === 'RETIDA' ? `Retido conforme ${regra.baseLegal}` : 'Aguardando pagamento: o fato gerador da retenção é a data do pagamento',
      baseLegal: lei, fatoGerador: fg, dataFatoGerador: dataFg, competencia: dataFg ? competenciaDe(dataFg) : null,
      municipioIbge: e.prestador.municipioIbge, regra: regraAplicada('tx_regras_retencao', regra), memoria,
    };
  }

  /** ISS retido: obrigatório quando a tabela do município/serviço (LC 116, arts. 3º e 6º) assim indicar. */
  private async iss(e: EntradaRetencao): Promise<ResultadoRetencao> {
    const tributo = 'ISS' as const;
    if (!e.codigoServicoLc116) return this.naoAplicavel(tributo, e, 'Serviço sem código da lista da LC 116: retenção de ISS não pôde ser avaliada.');

    let municipio = e.prestador.municipioIbge;
    let regra = await this.regrasFiscais.iss(e.dataEmissao, { municipioIbge: municipio, codigoServico: e.codigoServicoLc116 });
    if (regra && regra.localIncidencia !== 'PRESTADOR') {
      municipio = e.tomador.municipioIbge;
      regra = await this.regrasFiscais.iss(e.dataEmissao, { municipioIbge: municipio, codigoServico: e.codigoServicoLc116 });
    }
    if (!regra) return this.naoAplicavel(tributo, e, `Sem alíquota de ISS vigente para o serviço ${e.codigoServicoLc116} no município ${municipio}.`);
    const lei = [regra.baseLegal, 'LC 116/2003, arts. 3º e 6º'];
    if (!regra.retencaoObrigatoria) return { ...this.naoAplicavel(tributo, e, 'Retenção de ISS não obrigatória para este serviço/município', lei), municipioIbge: municipio };

    const base = intermediario(e.valorServico.minus(e.desconto ?? ZERO).minus(e.deducaoMateriaisIss ?? ZERO));
    const bruto = intermediario(base.times(regra.aliquota).div(CEM));
    const valor = arredondarFinal(bruto);
    return {
      tributo, status: 'RETIDA', base, aliquota: regra.aliquota, valorIntermediario: bruto, valor,
      justificativa: 'ISS retido pelo tomador (retenção obrigatória para o serviço/município)', baseLegal: lei,
      fatoGerador: 'EMISSAO', dataFatoGerador: e.dataEmissao, competencia: competenciaDe(e.dataEmissao), municipioIbge: municipio,
      regra: regraAplicada('tx_aliquotas_iss', regra),
      memoria: [
        { descricao: `Base de cálculo do ISS: serviço − desconto − dedução de materiais`, valor: base },
        { descricao: `Alíquota ${regra.aliquota.toString()}% do município ${municipio}`, baseLegal: regra.baseLegal },
        { descricao: 'Fato gerador: emissão da nota', baseLegal: 'LC 116/2003' },
        { descricao: 'ISS retido', valor },
      ],
    };
  }
}

export type GrupoGuia = 'DARF_IRRF' | 'DARF_CSRF' | 'DCTFWEB_INSS' | 'GUIA_ISS_MUNICIPAL';

export interface RetencaoParaGuia {
  id: string;
  tributo: TributoRetencao;
  valor: Decimal;
  municipioIbge: string;
}

export interface GuiaAgrupada {
  tipo: GrupoGuia;
  municipioIbge: string;
  valor: Decimal;
  retencaoIds: string[];
}

const TIPO_GUIA: Record<TributoRetencao, GrupoGuia> = {
  IRRF: 'DARF_IRRF',
  CSRF_PIS: 'DARF_CSRF',
  CSRF_COFINS: 'DARF_CSRF',
  CSRF_CSLL: 'DARF_CSRF',
  INSS: 'DCTFWEB_INSS',
  ISS: 'GUIA_ISS_MUNICIPAL',
};

/** Visão do tomador: agrupa as retenções (já com fato gerador ocorrido) nas guias de recolhimento de terceiros. */
export function agruparGuias(retencoes: RetencaoParaGuia[]): GuiaAgrupada[] {
  const mapa = new Map<string, GuiaAgrupada>();
  for (const r of retencoes) {
    if (r.valor.lte(ZERO)) continue;
    const tipo = TIPO_GUIA[r.tributo];
    const municipio = tipo === 'GUIA_ISS_MUNICIPAL' ? r.municipioIbge : '';
    const chave = `${tipo}:${municipio}`;
    const atual = mapa.get(chave) ?? { tipo, municipioIbge: municipio, valor: ZERO, retencaoIds: [] };
    atual.valor = atual.valor.plus(r.valor);
    atual.retencaoIds.push(r.id);
    mapa.set(chave, atual);
  }
  return [...mapa.values()];
}
