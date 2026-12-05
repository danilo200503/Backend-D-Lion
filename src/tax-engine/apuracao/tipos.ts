import { MarcadoresItem, MemoriaCalculo } from '../contracts/memoria-calculo.output';
import { DirecaoDocumento } from '../contracts/tipos-comuns';
import { Decimal, ZERO, dec, somar } from '../utils/decimal.util';

/** Um passo da memória de cálculo da apuração (mostrado no detalhe de cada tributo). */
export interface PassoMemoria {
  descricao: string;
  valor?: Decimal;
  baseLegal?: string;
}

export type RegimeApuracao = 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO' | 'LUCRO_REAL';

export interface LinhaApuracao {
  /** Código do tributo: ICMS, PIS, COFINS, IPI, ISS, ICMS_ST, DIFAL, CBS, IBS, IS, DAS, IRPJ, CSLL... */
  codigo: string;
  rotulo: string;
  regime: 'ATUAL' | 'REFORMA';
  base: Decimal | null;
  debitos: Decimal;
  /** Créditos já utilizáveis (apropriáveis). */
  creditos: Decimal;
  /** IBS/CBS: créditos que aguardam a liquidação financeira (art. 47 da LC 214/2025). */
  creditosAguardandoLiquidacao: Decimal;
  /** Retenções na fonte compensadas (prestador). */
  retencoesCompensadas: Decimal;
  /** IBS/CBS já retido via Split Payment. */
  splitRetido: Decimal;
  /** Saldo credor de carteira utilizado nesta apuração. */
  saldoCredorUtilizado: Decimal;
  saldoAPagar: Decimal;
  /** Resultado credor a transportar. */
  saldoCredor: Decimal;
  memoria: PassoMemoria[];
  alertas: string[];
}

export const linhaVazia = (codigo: string, rotulo: string, regime: 'ATUAL' | 'REFORMA'): LinhaApuracao => ({
  codigo,
  rotulo,
  regime,
  base: null,
  debitos: ZERO,
  creditos: ZERO,
  creditosAguardandoLiquidacao: ZERO,
  retencoesCompensadas: ZERO,
  splitRetido: ZERO,
  saldoCredorUtilizado: ZERO,
  saldoAPagar: ZERO,
  saldoCredor: ZERO,
  memoria: [],
  alertas: [],
});

// ── Documentos calculados, em forma própria para apuração ───────────────────

export interface ItemApuravel {
  destinacao?: string;
  valorTotalItem: Decimal;
  marcadores: MarcadoresItem;
  /** Valor final por tributo, chave "ATUAL:ICMS", "REFORMA:CBS"... */
  tributos: Record<string, Decimal>;
}

export interface DocumentoApuravel {
  id: string;
  direcao: DirecaoDocumento;
  competencia: string;
  dataFatoGerador: string;
  statusLiquidacao: string;
  itens: ItemApuravel[];
}

export interface ResumoApuracaoJson {
  id?: string;
  itens: { destinacao?: string; valorTotalItem: string; marcadores: MarcadoresItem; tributos: Record<string, string> }[];
}

/** Extrai da memória de cálculo o que a apuração precisa (sem reler o documento inteiro). */
export function resumirParaApuracao(m: MemoriaCalculo): ResumoApuracaoJson {
  return {
    itens: m.itens.map((i) => {
      const tributos: Record<string, Decimal> = {};
      for (const l of i.linhas) {
        const chave = `${l.regime}:${l.tributo}`;
        tributos[chave] = (tributos[chave] ?? ZERO).plus(l.valorCalculado);
      }
      return {
        destinacao: i.destinacao,
        valorTotalItem: i.valorTotalItem.toString(),
        marcadores: i.marcadores,
        tributos: Object.fromEntries(Object.entries(tributos).map(([k, v]) => [k, v.toString()])),
      };
    }),
  };
}

export function documentoApuravel(p: { id: string; direcao: DirecaoDocumento; competencia: string; dataFatoGerador: string; statusLiquidacao: string; resumo: ResumoApuracaoJson }): DocumentoApuravel {
  return {
    id: p.id,
    direcao: p.direcao,
    competencia: p.competencia,
    dataFatoGerador: p.dataFatoGerador,
    statusLiquidacao: p.statusLiquidacao,
    itens: p.resumo.itens.map((i) => ({
      destinacao: i.destinacao,
      valorTotalItem: dec(i.valorTotalItem),
      marcadores: i.marcadores,
      tributos: Object.fromEntries(Object.entries(i.tributos).map(([k, v]) => [k, dec(v)])),
    })),
  };
}

export const valorTributo = (i: ItemApuravel, chave: string): Decimal => i.tributos[chave] ?? ZERO;

/** Receita do documento (soma do valor total dos itens). */
export const receitaDoDocumento = (d: DocumentoApuravel): Decimal => somar(d.itens.map((i) => i.valorTotalItem));

/** Documento é devolução? (todos os itens marcados). */
export const ehDevolucao = (d: DocumentoApuravel): boolean => d.itens.length > 0 && d.itens.every((i) => i.marcadores.devolucao);

/** Período de apuração (competência ou trimestre). */
export interface PeriodoApuracao {
  tipo: 'MENSAL' | 'TRIMESTRAL';
  /** Competências AAAA-MM cobertas. */
  competencias: string[];
  inicio: string;
  fim: string;
}

export function periodoDe(competencia: string, tipo: 'MENSAL' | 'TRIMESTRAL'): PeriodoApuracao {
  const m = /^(\d{4})-(\d{2})$/.exec(competencia);
  if (!m) throw new Error(`Competência inválida (esperado AAAA-MM): ${competencia}`);
  const ano = Number(m[1]);
  const mes = Number(m[2]);
  if (mes < 1 || mes > 12) throw new Error(`Mês inválido na competência: ${competencia}`);
  if (tipo === 'MENSAL') return { tipo, competencias: [competencia], inicio: competencia, fim: competencia };
  const primeiro = Math.floor((mes - 1) / 3) * 3 + 1;
  const competencias = [0, 1, 2].map((d) => `${ano}-${String(primeiro + d).padStart(2, '0')}`);
  return { tipo, competencias, inicio: competencias[0], fim: competencias[2] };
}

/** As 12 competências ANTERIORES à informada (base do RBT12). */
export function dozeMesesAnteriores(competencia: string): string[] {
  const [a, m] = competencia.split('-').map(Number);
  const lista: string[] = [];
  for (let i = 12; i >= 1; i--) {
    const idx = a * 12 + (m - 1) - i;
    lista.push(`${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`);
  }
  return lista;
}
