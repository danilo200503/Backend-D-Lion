export type RegimeReconhecimento = 'COMPETENCIA' | 'CAIXA';

export interface RecebimentoParaAjuste {
  id: string;
  descricao: string;
  valor: number;
  dataRecebimento: Date;
  competenciaReconhecimento: string; // AAAA-MM
  status: string;
}

export interface ItemAjuste {
  id: string;
  descricao: string;
  valor: number;
  efeito: 'RETIRA_DO_MES' | 'INCLUI_NO_MES';
}

export interface AjusteRecebimentosAntecipados {
  regime: RegimeReconhecimento;
  receitaInformada: number;
  totalRetirado: number;
  totalIncluido: number;
  ajuste: number;
  receitaAjustada: number;
  itens: ItemAjuste[];
  avisos: string[];
}

const competenciaDe = (d: Date): string => d.toISOString().slice(0, 7);
const arredonda = (v: number): number => Math.round(v * 100) / 100;

/**
 * Ajusta a receita do mês por adiantamentos de clientes.
 * Premissa: a "receita informada" é o que entrou/foi lançado no mês, incluindo os adiantamentos recebidos nele.
 *
 * Regime de competência: a receita só conta quando reconhecida (entrega/faturamento).
 *   - retira os adiantamentos recebidos no mês cujo reconhecimento é em competência posterior;
 *   - inclui os adiantamentos recebidos em meses anteriores cujo reconhecimento é neste mês.
 * Regime de caixa: a receita conta quando recebida, então não há ajuste (os adiantamentos já estão no caixa do mês).
 *
 * Regra de apoio: o tratamento depende do regime adotado e da natureza do adiantamento; validar com o contador.
 */
export function calcularAjusteRecebimentosAntecipados(params: {
  competencia: string;
  regime: RegimeReconhecimento;
  receitaInformada: number;
  recebimentos: RecebimentoParaAjuste[];
}): AjusteRecebimentosAntecipados {
  const { competencia, regime, receitaInformada } = params;
  const validos = params.recebimentos.filter((r) => r.status !== 'CANCELADO');
  const itens: ItemAjuste[] = [];
  const avisos: string[] = [];

  if (regime === 'COMPETENCIA') {
    for (const r of validos) {
      const recebidoEm = competenciaDe(r.dataRecebimento);
      if (recebidoEm === competencia && r.competenciaReconhecimento > competencia) {
        itens.push({ id: r.id, descricao: r.descricao, valor: r.valor, efeito: 'RETIRA_DO_MES' });
      } else if (recebidoEm < competencia && r.competenciaReconhecimento === competencia) {
        itens.push({ id: r.id, descricao: r.descricao, valor: r.valor, efeito: 'INCLUI_NO_MES' });
      }
    }
  } else {
    avisos.push('Regime de caixa: os adiantamentos já compõem a receita do mês em que foram recebidos; nenhum ajuste aplicado.');
  }

  const totalRetirado = arredonda(itens.filter((i) => i.efeito === 'RETIRA_DO_MES').reduce((t, i) => t + i.valor, 0));
  const totalIncluido = arredonda(itens.filter((i) => i.efeito === 'INCLUI_NO_MES').reduce((t, i) => t + i.valor, 0));
  const ajuste = arredonda(totalIncluido - totalRetirado);
  let receitaAjustada = arredonda(receitaInformada + ajuste);

  if (receitaAjustada < 0) {
    avisos.push('O ajuste deixaria a receita negativa; foi considerada receita zero. Revise os lançamentos.');
    receitaAjustada = 0;
  }

  return { regime, receitaInformada, totalRetirado, totalIncluido, ajuste, receitaAjustada, itens, avisos };
}
