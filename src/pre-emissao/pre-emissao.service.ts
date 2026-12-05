import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { AnthropicService } from '../ai/services/anthropic.service';
import { IaUsoService } from '../ai/services/ia-uso.service';
import { SalvarEmissorDto } from './dto/emissor.dto';
import { SalvarNotaRascunhoDto } from './dto/nota-rascunho.dto';
import { EmissorEntrada, NotaEntrada, RegimeEmissor, validarNota } from './utils/validar-nota.util';

@Injectable()
export class PreEmissaoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly anthropicService: AnthropicService,
    private readonly iaUsoService: IaUsoService,
  ) {}

  obterEmissor(companyId: string) {
    return this.prisma.configuracaoEmissor.findUnique({ where: { companyId } });
  }

  salvarEmissor(companyId: string, dto: SalvarEmissorDto) {
    const data = { ...dto, uf: dto.uf.toUpperCase(), cnpj: dto.cnpj.replace(/\D/g, '') };
    return this.prisma.configuracaoEmissor.upsert({ where: { companyId }, create: { companyId, ...data }, update: data });
  }

  async criar(companyId: string, criadoPorId: string, dto: SalvarNotaRascunhoDto) {
    return this.prisma.notaRascunho.create({ data: { ...this.montarDados(dto), companyId, criadoPorId } });
  }

  async atualizar(companyId: string, id: string, dto: SalvarNotaRascunhoDto) {
    await this.buscar(companyId, id);
    // Ao editar, o resultado anterior deixa de valer.
    return this.prisma.notaRascunho.update({
      where: { id },
      data: { ...this.montarDados(dto), status: 'RASCUNHO', scoreValidacao: null, resultadoValidacao: Prisma.DbNull, analiseIA: null },
    });
  }

  listar(companyId: string) {
    return this.prisma.notaRascunho.findMany({ where: { companyId }, orderBy: { createdAt: 'desc' } });
  }

  async buscar(companyId: string, id: string) {
    const nota = await this.prisma.notaRascunho.findFirst({ where: { id, companyId } });
    if (!nota) throw new NotFoundException('Rascunho de nota não encontrado.');
    return nota;
  }

  async remover(companyId: string, id: string): Promise<void> {
    await this.buscar(companyId, id);
    await this.prisma.notaRascunho.delete({ where: { id } });
  }

  async validar(companyId: string, id: string) {
    const nota = await this.buscar(companyId, id);
    const emissor = await this.exigirEmissor(companyId);
    const resultado = validarNota(this.paraEmissor(emissor), this.paraEntrada(nota));
    return this.prisma.notaRascunho.update({
      where: { id },
      data: { status: resultado.resultado, scoreValidacao: resultado.score, resultadoValidacao: JSON.parse(JSON.stringify(resultado)) as Prisma.InputJsonObject },
    });
  }

  async analisarComIA(companyId: string, id: string) {
    let nota = await this.buscar(companyId, id);
    const emissor = await this.exigirEmissor(companyId);
    if (!nota.resultadoValidacao) nota = await this.validar(companyId, id);
    await this.iaUsoService.verificarEIncrementarUso(companyId);

    const entrada = this.paraEntrada(nota);
    const userPrompt = `Revise este rascunho de ${nota.tipo === 'NFE' ? 'NF-e' : 'NFS-e'} ANTES da emissão e diga, de forma objetiva, se há algo incoerente que as regras automáticas podem não ter pegado.

Emissor: regime ${emissor.regimeTributario}, UF ${emissor.uf}, município ${emissor.municipio}, CNAE ${emissor.cnae ?? 'não informado'}.
Nota: ${JSON.stringify(entrada)}
Resultado das regras automáticas: ${JSON.stringify(nota.resultadoValidacao)}`;

    const systemPrompt =
      'Você é um assistente que ajuda contadores brasileiros a conferir notas fiscais antes da emissão. ' +
      'Use apenas os dados fornecidos, sem inventar valores, alíquotas ou artigos de lei. ' +
      'Quando não tiver certeza sobre uma regra, diga que é preciso confirmar com o contador responsável. ' +
      'Deixe claro que é uma conferência de apoio e não valida a nota. Liste os pontos de atenção em tópicos curtos, em português, no máximo 8 itens.';

    const analise = await this.anthropicService.gerarTexto(systemPrompt, userPrompt);
    return this.prisma.notaRascunho.update({ where: { id }, data: { analiseIA: analise } });
  }

  private async exigirEmissor(companyId: string) {
    const emissor = await this.obterEmissor(companyId);
    if (!emissor) throw new BadRequestException('Parametrize a empresa emissora antes de validar notas.');
    return emissor;
  }

  private paraEmissor(e: NonNullable<Awaited<ReturnType<PreEmissaoService['obterEmissor']>>>): EmissorEntrada {
    return { cnpj: e.cnpj, regimeTributario: e.regimeTributario as RegimeEmissor, uf: e.uf, municipio: e.municipio, inscricaoEstadual: e.inscricaoEstadual, inscricaoMunicipal: e.inscricaoMunicipal, contribuinteIbsCbs: e.contribuinteIbsCbs };
  }

  private paraEntrada(n: Awaited<ReturnType<PreEmissaoService['buscar']>>): NotaEntrada {
    return {
      tipo: n.tipo as NotaEntrada['tipo'],
      naturezaOperacao: n.naturezaOperacao,
      dataEmissao: n.dataEmissao.toISOString().slice(0, 10),
      ufDestino: n.ufDestino,
      destinatarioNome: n.destinatarioNome,
      destinatarioDocumento: n.destinatarioDocumento,
      itens: n.itens as unknown as NotaEntrada['itens'],
      totalNota: n.totalNota,
    };
  }

  private montarDados(dto: SalvarNotaRascunhoDto) {
    return {
      clienteId: dto.clienteId,
      tipo: dto.tipo,
      naturezaOperacao: dto.naturezaOperacao,
      dataEmissao: new Date(`${dto.dataEmissao}T12:00:00Z`),
      ufDestino: dto.ufDestino?.toUpperCase(),
      destinatarioNome: dto.destinatarioNome,
      destinatarioDocumento: dto.destinatarioDocumento?.replace(/\D/g, ''),
      itens: JSON.parse(JSON.stringify(dto.itens)) as Prisma.InputJsonArray,
      totalNota: dto.totalNota,
    };
  }
}
