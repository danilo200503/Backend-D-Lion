import { dividirCsv, extrairDadosCsv, lerData, lerNumero } from './nfe-csv-parser';

describe('nfe-csv-parser', () => {
  it('lê números em formato brasileiro e internacional', () => {
    expect(lerNumero('1.234,56')).toBe(1234.56);
    expect(lerNumero('R$ 1.234,56')).toBe(1234.56);
    expect(lerNumero('1234.56')).toBe(1234.56);
    expect(lerNumero('1,234.56')).toBe(1234.56);
    expect(lerNumero('1.234.567')).toBe(1234567);
    expect(lerNumero('')).toBeUndefined();
    expect(lerNumero('abc')).toBeUndefined();
  });

  it('lê datas ISO e DD/MM/AAAA', () => {
    expect(lerData('2026-11-12')).toBe('2026-11-12T12:00:00.000Z');
    expect(lerData('12/11/2026 10:30')).toBe('2026-11-12T12:00:00.000Z');
    expect(lerData('lixo')).toBeUndefined();
  });

  it('respeita aspas e delimitador dentro do campo', () => {
    expect(dividirCsv('a;"b;c";d\n1;2;3', ';')).toEqual([['a', 'b;c', 'd'], ['1', '2', '3']]);
  });

  it('importa uma linha por item agrupando por nota (separador ; e acentos no cabeçalho)', () => {
    const csv = [
      'Número;Série;Data de Emissão;Emitente;CNPJ Emitente;UF Emitente;Destinatário;Destinatário CNPJ;UF Destinatário;Descrição;NCM;CFOP;CST;Quantidade;Valor Item;ICMS;PIS;COFINS',
      '1042;1;12/11/2026;Plastfoam Ltda;11.222.333/0001-81;BA;Comercial Paulista;529.982.247-25;SP;Caixa térmica;39231090;6102;00;10;"450,00";"81,00";"7,43";"34,20"',
      '1042;1;12/11/2026;Plastfoam Ltda;11.222.333/0001-81;BA;Comercial Paulista;529.982.247-25;SP;Isopor;39211100;6102;00;4;"120,00";"21,60";"1,98";"9,12"',
      '1043;1;13/11/2026;Plastfoam Ltda;11.222.333/0001-81;BA;Outro;;;Serviço;;;;1;"1.000,00";;;',
    ].join('\n');
    const r = extrairDadosCsv(csv);
    expect(r.notas).toHaveLength(2);
    const n = r.notas[0];
    expect(n.numeroNota).toBe('1042');
    expect(n.itens).toHaveLength(2);
    expect(n.valorTotal).toBe(570);
    expect(n.cnpj).toBe('11222333000181');
    expect(n.destinatarioCnpj).toBe('52998224725');
    expect(n.impostos.find((i) => i.tipo === 'ICMS')?.valor).toBe(102.6);
    expect(n.dataEmissao).toBe('2026-11-12T12:00:00.000Z');
    expect(n.alertas.some((a) => a.includes('inválido'))).toBe(false);
    expect(r.notas[1].valorTotal).toBe(1000);
  });

  it('importa uma linha por nota (sem itens) usando o valor total informado', () => {
    const r = extrairDadosCsv('numero,serie,valor_total,emitente_cnpj,destinatario_nome\n77,2,"1500.50",11222333000180,Fulano');
    expect(r.notas[0].valorTotal).toBe(1500.5);
    expect(r.notas[0].itens).toEqual([]);
    expect(r.notas[0].alertas.join(' ')).toContain('CNPJ do emitente inválido');
  });

  it('avisa sobre linhas sem número e rejeita CSV sem coluna de número', () => {
    const r = extrairDadosCsv('numero;valor_total\n1;10\n;20');
    expect(r.notas).toHaveLength(1);
    expect(r.avisos[0]).toContain('Linha 3');
    expect(() => extrairDadosCsv('a;b\n1;2')).toThrow(/número da nota/);
    expect(() => extrairDadosCsv('numero')).toThrow(/cabeçalho/);
  });
});
