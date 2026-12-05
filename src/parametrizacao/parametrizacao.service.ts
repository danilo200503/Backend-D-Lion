import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { SalvarPerfilFiscalDto } from './dto/salvar-perfil-fiscal.dto';

@Injectable()
export class ParametrizacaoService {
  constructor(private readonly prisma: PrismaService) {}

  /** Lista as empresas (clientes) com o status da parametrização de cada uma. */
  async listar(companyId: string) {
    const clientes = await this.prisma.cliente.findMany({
      where: { companyId },
      include: { perfilFiscal: true },
      orderBy: { nome: 'asc' },
    });
    return clientes.map((c) => ({
      clienteId: c.id,
      nome: c.nome,
      empresa: c.empresa,
      cpfCnpj: c.cpfCnpj,
      parametrizada: !!c.perfilFiscal,
      regimeTributario: c.perfilFiscal?.regimeTributario ?? c.regimeTributario ?? null,
      tipoAtividade: c.perfilFiscal?.tipoAtividade ?? null,
      atualizadoEm: c.perfilFiscal?.updatedAt ?? null,
    }));
  }

  async obter(companyId: string, clienteId: string) {
    const cliente = await this.exigirCliente(companyId, clienteId);
    const perfil = await this.prisma.perfilFiscalEmpresa.findUnique({ where: { clienteId } });
    return { cliente, perfil };
  }

  async salvar(companyId: string, clienteId: string, dto: SalvarPerfilFiscalDto) {
    await this.exigirCliente(companyId, clienteId);
    const dados = {
      ...dto,
      cnpj: dto.cnpj ? dto.cnpj.replace(/\D/g, '') : null,
      uf: dto.uf ? dto.uf.toUpperCase() : null,
      cnaesSecundarios: dto.cnaesSecundarios ?? [],
    };
    const perfil = await this.prisma.perfilFiscalEmpresa.upsert({
      where: { clienteId },
      create: { ...dados, companyId, clienteId },
      update: dados,
    });

    // Mantém os campos básicos do cadastro do cliente em sincronia (usados no pré-preenchimento antigo).
    await this.prisma.cliente.update({
      where: { id: clienteId },
      data: {
        regimeTributario: dto.regimeTributario ?? null,
        cnae: dto.cnaePrincipal ?? null,
        anexoSimples: dto.anexoSimples ?? null,
        uf: dto.uf ? dto.uf.toUpperCase() : null,
        municipio: dto.municipio ?? null,
        optanteSimplesHibrido: dto.optanteSimplesHibrido ?? false,
      },
    });
    return perfil;
  }

  private async exigirCliente(companyId: string, clienteId: string) {
    const cliente = await this.prisma.cliente.findFirst({ where: { id: clienteId, companyId } });
    if (!cliente) throw new NotFoundException('Empresa (cliente) não encontrada.');
    return cliente;
  }
}
