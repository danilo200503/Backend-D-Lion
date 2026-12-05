import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { AnthropicService } from '../ai/services/anthropic.service';
import { IaUsoService } from '../ai/services/ia-uso.service';
import { ClientesService } from '../clientes/clientes.service';
import { Prisma } from '@prisma/client';
import { AnexoSimples } from '../apuracao/utils/simples-nacional.util';
import { GerarPlanoTributarioDto, SimularRegimesDto } from './dto/gerar-plano-tributario.dto';
import { simularRegimes } from './utils/simulador-regimes.util';
import { montarPlanoPorRegras } from './utils/plano-por-regras.util';

@Injectable()
export class PlanoTributarioService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly anthropicService: AnthropicService,
    private readonly iaUsoService: IaUsoService,
    private readonly clientesService: ClientesService,
  ) {}

  /** Reúne os dados do cliente e roda a simulação dos três regimes (sem IA, sem gravar nada). */
  async simular(companyId: string, dto: SimularRegimesDto) {
    const cliente = await this.clientesService.buscarPorId(companyId, dto.clienteId);
    const perfil = await this.prisma.perfilFiscalEmpresa.findUnique({ where: { clienteId: dto.clienteId } });
    const apuracoes = await this.prisma.apuracao.findMany({
      where: { companyId, clienteId: dto.clienteId },
      orderBy: { competencia: 'desc' },
      take: 12,
    });
    const lancamentos = await this.prisma.lancamentoFiscal.findMany({
      where: { companyId, clienteId: dto.clienteId },
      include: { documentoFiscal: true },
      orderBy: { dataCompetencia: 'desc' },
      take: 30,
    });
    const documentosEmpresa = await this.contarDocumentos(companyId, cliente.cpfCnpj);

    const comReceita = apuracoes.filter((a) => (a.receitaBrutaPeriodo ?? 0) > 0);
    const receitaApuracoes = comReceita.length ? (comReceita.reduce((s, a) => s + (a.receitaBrutaPeriodo ?? 0), 0) / comReceita.length) * 12 : undefined;

    let origemReceita = 'informada manualmente';
    let receitaAnual = dto.receitaAnual;
    if (receitaAnual === undefined && receitaApuracoes) {
      receitaAnual = receitaApuracoes;
      origemReceita = `média das ${comReceita.length} apuração(ões) registrada(s) × 12`;
    }
    if (receitaAnual === undefined && documentosEmpresa.valorEmitido > 0) {
      receitaAnual = documentosEmpresa.valorEmitido;
      origemReceita = `soma das ${documentosEmpresa.quantidade} nota(s) emitidas enviadas (pode não cobrir 12 meses)`;
    }

    const folhaAnual = dto.folhaAnual ?? (perfil?.folhaMensalMedia ? perfil.folhaMensalMedia * 12 : undefined);
    const tipoAtividade = perfil?.tipoAtividade ?? 'SERVICOS';

    const simulacao = simularRegimes({
      tipoAtividade,
      receitaAnual: receitaAnual ?? 0,
      folhaAnual,
      anexoSimples: (perfil?.anexoSimples ?? cliente.anexoSimples ?? undefined) as AnexoSimples | undefined,
      margemLucroPercentual: dto.margemLucroPercentual,
      margemInformada: dto.margemLucroPercentual !== undefined,
      creditoPisCofinsPercentual: dto.creditoPisCofinsPercentual,
      issPercentual: perfil?.aliquotaIssPercentual ?? undefined,
      issInformado: perfil?.aliquotaIssPercentual != null,
      regimeAtual: perfil?.regimeTributario ?? cliente.regimeTributario,
      contribuinteIbsCbs: perfil?.contribuinteIbsCbs ?? false,
      aliquotaCbsPercentual: perfil?.aliquotaCbsPercentual ?? undefined,
      aliquotaIbsPercentual: perfil?.aliquotaIbsPercentual ?? undefined,
    });

    const avisosDados: string[] = [];
    if (!perfil) avisosDados.push('Empresa sem parametrização: usei atividade "Serviços" por padrão. Cadastre em Parametrização para um plano mais fiel.');
    if (receitaAnual !== undefined) simulacao.premissas.unshift(`Receita anual de R$ ${receitaAnual.toLocaleString('pt-BR')} (${origemReceita}).`);

    return { cliente, perfil, apuracoes, lancamentos, documentosEmpresa, simulacao, avisosDados, receitaAnual, folhaAnual, tipoAtividade };
  }

  private async contarDocumentos(companyId: string, cpfCnpj?: string | null) {
    const digitos = (cpfCnpj ?? '').replace(/\D/g, '');
    if (!digitos) return { quantidade: 0, valorEmitido: 0 };
    const docs = await this.prisma.fiscalDocument.findMany({
      where: { companyId, status: 'CONCLUIDO' },
      select: { cnpj: true, valorTotal: true },
    });
    const emitidos = docs.filter((d) => (d.cnpj ?? '').replace(/\D/g, '') === digitos);
    return { quantidade: emitidos.length, valorEmitido: emitidos.reduce((s, d) => s + (d.valorTotal ?? 0), 0) };
  }

  async gerarPlano(companyId: string, criadoPorId: string, dto: GerarPlanoTributarioDto) {
    const dados = await this.simular(companyId, dto);
    const { cliente, apuracoes, lancamentos, simulacao } = dados;

    if (!simulacao.cenarios.length) {
      throw new BadRequestException(
        'Não encontrei a receita deste cliente. Informe a receita anual na tela do planejamento, registre apurações ou envie notas emitidas por ele.',
      );
    }

    const resumoDados = {
      ...this.montarResumoDados(apuracoes, lancamentos),
      simulacao: JSON.parse(JSON.stringify(simulacao)),
      tipoAtividade: dados.tipoAtividade,
      receitaAnualUsada: dados.receitaAnual,
      folhaAnualUsada: dados.folhaAnual ?? null,
      documentosDaEmpresa: dados.documentosEmpresa,
      avisosDados: dados.avisosDados,
    };

    let conteudo = montarPlanoPorRegras(cliente.empresa || cliente.nome, simulacao, dados.avisosDados);
    let usouIA = false;
    if (dto.incluirIA) {
      try {
        await this.iaUsoService.verificarEIncrementarUso(companyId);
        const texto = await this.gerarConteudoComIA(cliente.nome, cliente.empresa, this.montarResumoDados(apuracoes, lancamentos));
        conteudo += `\n\n## Análise complementar (IA)\n${texto}`;
        usouIA = true;
      } catch {
        conteudo += '\n\n> A análise complementar por IA não pôde ser gerada agora (limite de uso ou serviço indisponível). O plano acima foi calculado pelas regras do sistema.';
      }
    }

    return this.prisma.planoTributario.create({
      data: {
        companyId,
        criadoPorId,
        clienteId: dto.clienteId,
        conteudo,
        resumoDados: { ...resumoDados, usouIA } as unknown as Prisma.InputJsonObject,
      },
      include: { cliente: true },
    });
  }

  async listar(companyId: string, clienteId?: string) {
    return this.prisma.planoTributario.findMany({
      where: { companyId, ...(clienteId ? { clienteId } : {}) },
      include: { cliente: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  async buscarPorId(companyId: string, id: string) {
    const plano = await this.prisma.planoTributario.findFirst({
      where: { id, companyId },
      include: { cliente: true },
    });

    if (!plano) {
      throw new NotFoundException('Plano tributário não encontrado.');
    }

    return plano;
  }

  async remover(companyId: string, id: string): Promise<void> {
    await this.buscarPorId(companyId, id);
    await this.prisma.planoTributario.delete({ where: { id } });
  }

  private montarResumoDados(
    apuracoes: Array<{
      competencia: string;
      regimeTributario: string;
      totalDebitos: number;
      totalCreditos: number;
      valorApurado: number;
      receitaBrutaPeriodo: number | null;
    }>,
    lancamentos: Array<{
      tipo: string;
      naturezaOperacao: string;
      valor: number;
      documentoFiscal: { tipoDocumento: string | null; scoreFiscal: number | null; classificacao: string | null } | null;
    }>,
  ) {
    const regimesUsados = [...new Set(apuracoes.map((a) => a.regimeTributario))];
    const valorMedioApurado = apuracoes.length
      ? apuracoes.reduce((soma, a) => soma + a.valorApurado, 0) / apuracoes.length
      : 0;
    const receitaMediaPeriodo = apuracoes.filter((a) => a.receitaBrutaPeriodo).length
      ? apuracoes.reduce((soma, a) => soma + (a.receitaBrutaPeriodo ?? 0), 0) /
        apuracoes.filter((a) => a.receitaBrutaPeriodo).length
      : undefined;

    const scoresFiscais = lancamentos
      .map((l) => l.documentoFiscal?.scoreFiscal)
      .filter((score): score is number => typeof score === 'number');
    const scoreMedioDocumentos = scoresFiscais.length
      ? scoresFiscais.reduce((soma, s) => soma + s, 0) / scoresFiscais.length
      : undefined;

    const totalEntradas = lancamentos
      .filter((l) => l.naturezaOperacao === 'ENTRADA')
      .reduce((soma, l) => soma + l.valor, 0);
    const totalSaidas = lancamentos
      .filter((l) => l.naturezaOperacao === 'SAIDA')
      .reduce((soma, l) => soma + l.valor, 0);

    return {
      quantidadeApuracoes: apuracoes.length,
      regimesUsados,
      valorMedioApurado: Number(valorMedioApurado.toFixed(2)),
      receitaMediaPeriodo: receitaMediaPeriodo ? Number(receitaMediaPeriodo.toFixed(2)) : undefined,
      quantidadeLancamentos: lancamentos.length,
      totalEntradas: Number(totalEntradas.toFixed(2)),
      totalSaidas: Number(totalSaidas.toFixed(2)),
      scoreMedioDocumentosFiscais: scoreMedioDocumentos ? Number(scoreMedioDocumentos.toFixed(1)) : undefined,
      ultimasApuracoes: apuracoes.slice(0, 6).map((a) => ({
        competencia: a.competencia,
        regime: a.regimeTributario,
        valorApurado: a.valorApurado,
      })),
    };
  }

  private async gerarConteudoComIA(
    nomeCliente: string,
    empresaCliente: string | null | undefined,
    resumo: ReturnType<PlanoTributarioService['montarResumoDados']>,
  ): Promise<string> {
    const userPrompt = `Trace um plano tributário estratégico para o seguinte cliente, com base exclusivamente nos dados informados abaixo:

Cliente: ${nomeCliente}${empresaCliente ? ` (${empresaCliente})` : ''}

Dados extraídos do sistema:
- Quantidade de apurações registradas: ${resumo.quantidadeApuracoes}
- Regime(s) tributário(s) já utilizado(s): ${resumo.regimesUsados.join(', ') || 'não informado'}
- Valor médio apurado a recolher por período: R$ ${resumo.valorMedioApurado.toFixed(2)}
${resumo.receitaMediaPeriodo ? `- Receita bruta média do período: R$ ${resumo.receitaMediaPeriodo.toFixed(2)}` : ''}
- Quantidade de lançamentos fiscais registrados: ${resumo.quantidadeLancamentos}
- Total de entradas registradas: R$ ${resumo.totalEntradas.toFixed(2)}
- Total de saídas registradas: R$ ${resumo.totalSaidas.toFixed(2)}
${resumo.scoreMedioDocumentosFiscais ? `- Score fiscal médio dos documentos analisados: ${resumo.scoreMedioDocumentosFiscais}/100` : ''}
- Últimas apurações: ${JSON.stringify(resumo.ultimasApuracoes)}

Com base nesses dados, sugira:
1. Se o regime tributário atual parece ser o mais vantajoso, ou se vale avaliar mudança (explique o porquê, sem garantir números exatos)
2. Oportunidades legais de redução de carga tributária plausíveis para esse perfil
3. Pontos de atenção identificados nos dados (ex: score fiscal baixo, inconsistência entre entradas e saídas)
4. Próximos passos recomendados

Seja específico com os números fornecidos, mas deixe claro que são recomendações estratégicas gerais, não um parecer tributário definitivo.`;

    const systemPrompt =
      'Você é um assistente de planejamento tributário para contadores brasileiros. ' +
      'Use apenas os dados fornecidos, sem inventar números ou presumir informações que não foram dadas. ' +
      'Nunca garanta economia exata nem prometa resultado específico — fale em termos de "pode ser vantajoso avaliar", ' +
      '"vale considerar", etc. Termine sempre deixando claro que o plano é uma sugestão estratégica de apoio, ' +
      'e que a decisão final deve ser validada por um contador com registro profissional (CRC), considerando a ' +
      'legislação vigente e as particularidades do cliente. Responda em português, organizado em tópicos, no máximo 8 parágrafos.';

    return this.anthropicService.gerarTexto(systemPrompt, userPrompt);
  }
}
