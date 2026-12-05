import { ResultadoSimulacao } from './simulador-regimes.util';

const ROTULO: Record<string, string> = {
  SIMPLES_NACIONAL: 'Simples Nacional',
  LUCRO_PRESUMIDO: 'Lucro Presumido',
  LUCRO_REAL: 'Lucro Real',
};
const brl = (n: number) => `R$ ${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Plano em texto (markdown simples) montado só com as regras do sistema, sem IA. */
export function montarPlanoPorRegras(nomeEmpresa: string, sim: ResultadoSimulacao, avisosDados: string[] = []): string {
  const l: string[] = [`# Planejamento tributário — ${nomeEmpresa}`, ''];
  l.push('> Estimativa de apoio, PENDENTE de conferência por contador (CRC). Não é parecer tributário.', '');

  l.push('## Comparativo anual entre regimes');
  for (const c of sim.cenarios) {
    l.push(c.viavel ? `- **${ROTULO[c.regime]}**: ${brl(c.totalAnual)} (carga de ${c.cargaEfetivaPercentual.toFixed(2)}% da receita)` : `- **${ROTULO[c.regime]}**: não aplicável — ${c.motivo}`);
  }
  l.push('');

  l.push('## Conclusão da simulação');
  if (sim.melhorRegime) {
    l.push(`Na simulação, o menor custo anual é do **${ROTULO[sim.melhorRegime]}**.`);
    if (sim.economiaAnualFrenteAoAtual !== null && sim.economiaAnualFrenteAoAtual > 0) l.push(`Frente ao regime atual, a diferença estimada é de ${brl(sim.economiaAnualFrenteAoAtual)} por ano.`);
    else if (sim.economiaAnualFrenteAoAtual === 0) l.push('O regime atual já é o de menor custo na simulação.');
  } else l.push('Não foi possível indicar um regime com os dados informados.');
  l.push('');

  if (sim.ibsCbs) {
    l.push('## Reforma tributária (IBS/CBS) — informativo', `- Estimativa anual sobre a receita: ${brl(sim.ibsCbs.valorEstimadoAnual)} (CBS ${sim.ibsCbs.cbsPercentual}% + IBS ${sim.ibsCbs.ibsPercentual}%).`, ...sim.ibsCbs.observacoes.map((o) => `- ${o}`), '');
  }
  if (sim.oportunidades.length) l.push('## Oportunidades a avaliar', ...sim.oportunidades.map((o) => `- ${o}`), '');
  if (sim.alertas.length || avisosDados.length) l.push('## Pontos de atenção', ...[...sim.alertas, ...avisosDados].map((a) => `- ${a}`), '');
  if (sim.hipoteses.length) l.push('## Hipóteses usadas (não vieram de dados reais)', ...sim.hipoteses.map((h) => `- ${h}`), '');
  l.push('## Premissas', ...sim.premissas.map((p) => `- ${p}`), '');
  l.push('## Próximos passos', '- Conferir as alíquotas e presunções com o contador responsável.', '- Completar a parametrização da empresa (atividade, folha, ISS) para refinar a simulação.', '- Validar o regime ideal no começo do ano-calendário, quando a opção é permitida.');
  return l.join('\n');
}
