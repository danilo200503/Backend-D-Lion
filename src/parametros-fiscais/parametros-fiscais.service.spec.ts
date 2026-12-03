import { fimDaCompetencia, selecionarVigente, ParametrosFiscaisService } from './parametros-fiscais.service';

const d = (s: string) => new Date(`${s}T00:00:00Z`);

describe('selecionarVigente', () => {
  const v1 = { id: 1, vigenciaInicio: d('2018-01-01'), vigenciaFim: new Date('2026-12-31T23:59:59Z') };
  const v2 = { id: 2, vigenciaInicio: d('2027-01-01'), vigenciaFim: null };

  it('escolhe a versão que cobre a data', () => {
    expect(selecionarVigente([v1, v2], fimDaCompetencia('2026-12'))?.id).toBe(1);
    expect(selecionarVigente([v1, v2], fimDaCompetencia('2027-01'))?.id).toBe(2);
  });

  it('retorna undefined antes da primeira vigência', () => {
    expect(selecionarVigente([v1, v2], fimDaCompetencia('2017-12'))).toBeUndefined();
  });
});

describe('fimDaCompetencia', () => {
  it('trata fevereiro de ano bissexto', () => {
    expect(fimDaCompetencia('2028-02').getUTCDate()).toBe(29);
    expect(fimDaCompetencia('2027-02').getUTCDate()).toBe(28);
  });
});

describe('ParametrosFiscaisService.obterVigente', () => {
  it('usa o banco quando há versão vigente', async () => {
    const prisma = {
      parametroFiscal: {
        findMany: jest.fn().mockResolvedValue([
          { chave: 'X', vigenciaInicio: d('2026-01-01'), vigenciaFim: null, dados: { a: 1 }, fonte: 'f', statusConferencia: 'CONFERIDO' },
        ]),
      },
    };
    const r = await new ParametrosFiscaisService(prisma as never).obterVigente('X', '2026-07');
    expect(r.origem).toBe('BANCO');
    expect(r.statusConferencia).toBe('CONFERIDO');
  });

  it('cai no padrão do código, marcado como PENDENTE, quando o banco não tem a chave', async () => {
    const prisma = { parametroFiscal: { findMany: jest.fn().mockResolvedValue([]) } };
    const r = await new ParametrosFiscaisService(prisma as never).obterVigente('SIMPLES_ANEXO_I', '2026-07');
    expect(r.origem).toBe('PADRAO_DO_CODIGO');
    expect(r.statusConferencia).toBe('PENDENTE');
  });

  it('erro claro quando não existe parâmetro algum', async () => {
    const prisma = { parametroFiscal: { findMany: jest.fn().mockResolvedValue([]) } };
    await expect(new ParametrosFiscaisService(prisma as never).obterVigente('NAO_EXISTE', '2026-07')).rejects.toThrow(/NAO_EXISTE/);
  });
});
