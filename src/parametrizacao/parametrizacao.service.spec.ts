import { NotFoundException } from '@nestjs/common';
import { ParametrizacaoService } from './parametrizacao.service';

function criar(clienteExiste = true) {
  const prisma = {
    cliente: {
      findFirst: jest.fn().mockResolvedValue(clienteExiste ? { id: 'c1' } : null),
      update: jest.fn().mockResolvedValue({}),
      findMany: jest.fn().mockResolvedValue([
        { id: 'c1', nome: 'A', empresa: 'A Ltda', cpfCnpj: '1', regimeTributario: 'LUCRO_REAL', perfilFiscal: null },
        { id: 'c2', nome: 'B', empresa: null, cpfCnpj: null, regimeTributario: null, perfilFiscal: { regimeTributario: 'SIMPLES_NACIONAL', tipoAtividade: 'SERVICOS', updatedAt: new Date() } },
      ]),
    },
    perfilFiscalEmpresa: { upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve(create)), findUnique: jest.fn() },
  };
  return { prisma, service: new ParametrizacaoService(prisma as never) };
}

describe('ParametrizacaoService', () => {
  it('salva o perfil, normaliza CNPJ/UF e sincroniza o cadastro do cliente', async () => {
    const { prisma, service } = criar();
    await service.salvar('co1', 'c1', { cnpj: '11.222.333/0001-81', uf: 'ba', regimeTributario: 'SIMPLES_NACIONAL', anexoSimples: 'III', cnaePrincipal: '6201-5/01', municipio: 'Salvador' });
    const arg = prisma.perfilFiscalEmpresa.upsert.mock.calls[0][0];
    expect(arg.create).toMatchObject({ companyId: 'co1', clienteId: 'c1', cnpj: '11222333000181', uf: 'BA', cnaesSecundarios: [] });
    expect(prisma.cliente.update.mock.calls[0][0].data).toMatchObject({ regimeTributario: 'SIMPLES_NACIONAL', anexoSimples: 'III', cnae: '6201-5/01', uf: 'BA', municipio: 'Salvador' });
  });

  it('não permite parametrizar empresa de outro escritório', async () => {
    const { service } = criar(false);
    await expect(service.salvar('co1', 'x', {})).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lista indicando quais empresas já foram parametrizadas', async () => {
    const { service } = criar();
    const l = await service.listar('co1');
    expect(l.map((x) => x.parametrizada)).toEqual([false, true]);
    expect(l[0].regimeTributario).toBe('LUCRO_REAL');
    expect(l[1].tipoAtividade).toBe('SERVICOS');
  });
});
