import { identificarEmpresa, sugerirCadastro } from './identificar-empresa.util';

const clientes = [
  { id: 'a', nome: 'Maria', empresa: 'Padaria Alfa', cpfCnpj: '11.222.333/0001-81' },
  { id: 'b', nome: 'João', empresa: null, cpfCnpj: '44555666000199' },
  { id: 'c', nome: 'Sem doc', empresa: null, cpfCnpj: null },
];

describe('identificarEmpresa', () => {
  it('encontra pelo CNPJ do emitente ignorando máscara', () => {
    const r = identificarEmpresa({ cnpj: '11222333000181' }, clientes);
    expect(r).toMatchObject({ clienteId: 'a', nome: 'Padaria Alfa', papel: 'EMITENTE', origem: 'AUTOMATICO' });
  });

  it('usa o destinatário quando o emitente não é cliente', () => {
    const r = identificarEmpresa({ cnpj: '99999999000100', destinatarioCnpj: '44.555.666/0001-99' }, clientes);
    expect(r).toMatchObject({ clienteId: 'b', nome: 'João', papel: 'DESTINATARIO' });
  });

  it('a escolha manual vence o casamento automático', () => {
    const r = identificarEmpresa({ cnpj: '11222333000181', clienteId: 'b' }, clientes);
    expect(r).toMatchObject({ clienteId: 'b', origem: 'MANUAL' });
  });

  it('retorna null quando nada combina e não confunde documento vazio', () => {
    expect(identificarEmpresa({ cnpj: '00000000000000' }, clientes)).toBeNull();
    expect(identificarEmpresa({ cnpj: '', destinatarioCnpj: null }, clientes)).toBeNull();
  });
});

describe('sugerirCadastro', () => {
  it('sugere o emitente, ou o destinatário na falta dele', () => {
    expect(sugerirCadastro({ cnpj: '123', empresa: 'X' })).toEqual({ cpfCnpj: '123', nome: 'X', papel: 'EMITENTE' });
    expect(sugerirCadastro({ destinatarioCnpj: '456', destinatario: 'Y' })?.papel).toBe('DESTINATARIO');
    expect(sugerirCadastro({})).toBeNull();
  });
});
