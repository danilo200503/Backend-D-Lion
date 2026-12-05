import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { CriarRecebimentoAntecipadoDto } from './dto/criar-recebimento-antecipado.dto';

@Injectable()
export class RecebimentosAntecipadosService {
  constructor(private readonly prisma: PrismaService) {}

  async criar(companyId: string, criadoPorId: string, dto: CriarRecebimentoAntecipadoDto) {
    return this.prisma.recebimentoAntecipado.create({
      data: {
        companyId,
        criadoPorId,
        clienteId: dto.clienteId,
        descricao: dto.descricao,
        valor: dto.valor,
        dataRecebimento: new Date(`${dto.dataRecebimento}T12:00:00Z`),
        competenciaReconhecimento: dto.competenciaReconhecimento,
        observacoes: dto.observacoes,
      },
      include: { cliente: true },
    });
  }

  async listar(companyId: string, filtros?: { clienteId?: string; status?: string }) {
    return this.prisma.recebimentoAntecipado.findMany({
      where: {
        companyId,
        ...(filtros?.clienteId ? { clienteId: filtros.clienteId } : {}),
        ...(filtros?.status ? { status: filtros.status } : {}),
      },
      include: { cliente: true },
      orderBy: { dataRecebimento: 'desc' },
    });
  }

  async buscarPorId(companyId: string, id: string) {
    const item = await this.prisma.recebimentoAntecipado.findFirst({ where: { id, companyId }, include: { cliente: true } });
    if (!item) throw new NotFoundException('Recebimento antecipado não encontrado.');
    return item;
  }

  async atualizarStatus(companyId: string, id: string, status: string) {
    await this.buscarPorId(companyId, id);
    return this.prisma.recebimentoAntecipado.update({ where: { id }, data: { status }, include: { cliente: true } });
  }

  async remover(companyId: string, id: string): Promise<void> {
    await this.buscarPorId(companyId, id);
    await this.prisma.recebimentoAntecipado.delete({ where: { id } });
  }

  /** Recebimentos relevantes para uma apuração: da empresa (e do cliente, se informado), não cancelados. */
  async listarParaApuracao(companyId: string, clienteId?: string) {
    return this.prisma.recebimentoAntecipado.findMany({
      where: { companyId, status: { not: 'CANCELADO' }, ...(clienteId ? { clienteId } : {}) },
    });
  }
}
