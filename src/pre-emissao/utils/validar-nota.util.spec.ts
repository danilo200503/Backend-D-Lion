import { validarNota, EmissorEntrada, NotaEntrada } from './validar-nota.util';
import { cnpjValido, cpfValido } from './documentos.util';

const emissorSimples: EmissorEntrada = { cnpj: '11222333000181', regimeTributario: 'SIMPLES_NACIONAL', uf: 'SP', municipio: 'São Paulo', inscricaoEstadual: '123', inscricaoMunicipal: '456' };
const hoje = new Date('2026-12-05T12:00:00Z');

const notaOk = (): NotaEntrada => ({
  tipo: 'NFE', naturezaOperacao: 'Venda de mercadoria', dataEmissao: '2026-12-04', ufDestino: 'SP',
  destinatarioNome: 'Cliente Teste', destinatarioDocumento: '52998224725',
  itens: [{ descricao: 'Produto', codigo: '12345678', cfop: '5102', cst: '102', quantidade: 2, valorUnitario: 50, valorTotal: 100 }],
  totalNota: 100,
});

describe('documentos', () => {
  it('valida CNPJ e CPF', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true);
    expect(cnpjValido('11222333000180')).toBe(false);
    expect(cpfValido('529.982.247-25')).toBe(true);
    expect(cpfValido('11111111111')).toBe(false);
  });
});

describe('validarNota', () => {
  it('nota correta fica PRONTA com score 100', () => {
    const r = validarNota(emissorSimples, notaOk(), hoje);
    expect(r.problemas).toEqual([]);
    expect(r.resultado).toBe('PRONTA');
    expect(r.score).toBe(100);
  });

  it('CFOP interestadual para destino na mesma UF é erro', () => {
    const n = notaOk(); n.itens[0].cfop = '6102';
    const r = validarNota(emissorSimples, n, hoje);
    expect(r.problemas.map((x) => x.codigo)).toContain('CFOP_UF');
    expect(r.resultado).toBe('CORRIGIR');
  });

  it('CFOP interno para outra UF é erro', () => {
    const n = notaOk(); n.ufDestino = 'RJ';
    expect(validarNota(emissorSimples, n, hoje).problemas.map((x) => x.codigo)).toContain('CFOP_UF');
  });

  it('Simples com CST de 2 dígitos é erro; fora do Simples com CSOSN também', () => {
    const n = notaOk(); n.itens[0].cst = '00';
    expect(validarNota(emissorSimples, n, hoje).problemas.map((x) => x.codigo)).toContain('CSOSN');
    const n2 = notaOk(); n2.itens[0].cst = '102';
    const presumido = { ...emissorSimples, regimeTributario: 'LUCRO_PRESUMIDO' as const };
    expect(validarNota(presumido, n2, hoje).problemas.map((x) => x.codigo)).toContain('CST');
  });

  it('detecta total do item e total da nota divergentes', () => {
    const n = notaOk(); n.itens[0].valorTotal = 90; n.totalNota = 100;
    const cod = validarNota(emissorSimples, n, hoje).problemas.map((x) => x.codigo);
    expect(cod).toContain('ITEM_TOTAL');
    expect(cod).toContain('TOTAL_NOTA');
  });

  it('CPF do destinatário inválido, NCM curto e data futura', () => {
    const n = notaOk(); n.destinatarioDocumento = '12345678900'; n.itens[0].codigo = '1234'; n.dataEmissao = '2027-02-01';
    const cod = validarNota(emissorSimples, n, hoje).problemas.map((x) => x.codigo);
    expect(cod).toEqual(expect.arrayContaining(['DEST_DOC', 'ITEM_NCM', 'DATA_FUTURA']));
  });

  it('NFS-e: ISS fora da faixa gera alerta, sem erro', () => {
    const n: NotaEntrada = {
      tipo: 'NFSE', naturezaOperacao: 'Prestação de serviço', dataEmissao: '2026-12-04',
      destinatarioNome: 'Tomador', destinatarioDocumento: '11222333000181',
      itens: [{ descricao: 'Consultoria', codigo: '17.01', quantidade: 1, valorUnitario: 1000, valorTotal: 1000, aliquotaIss: 7 }],
      totalNota: 1000,
    };
    const r = validarNota(emissorSimples, n, hoje);
    expect(r.problemas.map((x) => x.codigo)).toContain('ISS_FAIXA');
    expect(r.resultado).toBe('ATENCAO');
    expect(r.score).toBe(92);
  });

  it('emissor com CNPJ inválido gera erro', () => {
    expect(validarNota({ ...emissorSimples, cnpj: '11222333000100' }, notaOk(), hoje).problemas.map((x) => x.codigo)).toContain('EMISSOR_CNPJ');
  });
});

describe('validarNota — IBS/CBS', () => {
  const emissor = { cnpj: '11222333000181', regimeTributario: 'LUCRO_PRESUMIDO' as const, uf: 'BA', municipio: 'Salvador', inscricaoEstadual: '1', inscricaoMunicipal: '1', contribuinteIbsCbs: true };
  const nota = { tipo: 'NFSE' as const, naturezaOperacao: 'Serviço', dataEmissao: '2026-01-10', destinatarioNome: 'X', destinatarioDocumento: '52998224725', totalNota: 100,
    itens: [{ descricao: 'Consulta', codigo: '4.01', quantidade: 1, valorUnitario: 100, valorTotal: 100, aliquotaIss: 3 }] };
  it('avisa quando faltam IBS/CBS e a empresa é contribuinte', () => {
    const r = validarNota(emissor, nota, new Date('2026-02-01'));
    expect(r.problemas.some((p) => p.codigo === 'IBS_CBS_AUSENTE')).toBe(true);
  });
  it('não avisa se informados ou se a empresa não é contribuinte', () => {
    const ok = validarNota(emissor, { ...nota, itens: [{ ...nota.itens[0], aliquotaCbs: 0.9, aliquotaIbs: 0.1 }] }, new Date('2026-02-01'));
    expect(ok.problemas.some((p) => p.codigo.startsWith('IBS_CBS'))).toBe(false);
    const nao = validarNota({ ...emissor, contribuinteIbsCbs: false }, nota, new Date('2026-02-01'));
    expect(nao.problemas.some((p) => p.codigo.startsWith('IBS_CBS'))).toBe(false);
  });
});
