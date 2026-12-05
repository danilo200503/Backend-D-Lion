import { dec } from '../utils/decimal.util';
import { documento, item, parte } from '../testing/documentos';
import { classe, cronograma, icmsInterna, ipiRegra, pisCofinsRegra, reformaAliq, RegrasEmMemoria, seletivoRegra } from '../testing/regras-memoria';
import { MotorCalculoFiscal } from './motor-calculo';

const linhaDe = (m: Awaited<ReturnType<MotorCalculoFiscal['calcular']>>, tributo: string) => m.itens[0].linhas.find((l) => l.tributo === tributo);
const v = (l?: { valorCalculado: { toString(): string } }) => l?.valorCalculado.toString();

describe('Motor — Reforma Tributária (Etapa 3)', () => {
  let repo: RegrasEmMemoria;
  let motor: MotorCalculoFiscal;

  const dest = parte({ uf: 'MG', municipioIbge: '3106200' });

  beforeEach(() => {
    repo = new RegrasEmMemoria();
    motor = new MotorCalculoFiscal(repo, { agora: () => new Date('2027-03-01T12:00:00Z') });
    // Alíquotas de TESTE (fictícias): CBS 10%, IBS-UF 5%, IBS-município 3%
    repo.reformaRegras.push(reformaAliq('CBS', 'BR', '10'), reformaAliq('IBS_UF', 'MG', '5'), reformaAliq('IBS_MUNICIPIO', '3106200', '3'));
    repo.cronogramas.push(cronograma(2027, { escalonamentoCbs: dec(1), escalonamentoIbs: dec('0.5'), escalonamentoIs: dec(1) }));
  });

  const doc2027 = (extra = {}) => documento({ dataEmissao: '2027-03-01', destinatario: dest, opcoes: { modo: 'REFORMA' }, ...extra });

  it('base única "por fora" com alíquotas do DESTINO (CBS da União, IBS da UF e do município de destino)', async () => {
    const m = await motor.calcular(doc2027({ itens: [item({ cClassTrib: '000001' })], operacao: { ...documento().operacao, frete: { modalidade: 'CIF', valor: 50 } } }));
    repo.classes = []; // sem classe cadastrada: calcula sem redutor e avisa
    expect(m.itens[0].linhas.map((l) => l.tributo)).toEqual(['CBS', 'IBS_UF', 'IBS_MUNICIPIO']);
    const cbs = linhaDe(m, 'CBS')!;
    expect(cbs.baseFinal.toString()).toBe('1050'); // 1000 + frete 50
    expect(v(cbs)).toBe('105'); // 10%
    expect(v(linhaDe(m, 'IBS_UF'))).toBe('26.25'); // 1050 × 5% × 50% (escalonamento)
    expect(v(linhaDe(m, 'IBS_MUNICIPIO'))).toBe('15.75'); // 1050 × 3% × 50%
    expect(m.itens[0].alertas.some((a) => a.includes('cClassTrib 000001 sem cadastro'))).toBe(true);
  });

  it('IS "por fora": não integra a própria base, mas integra a base de CBS e IBS', async () => {
    repo.seletivo.push(seletivoRegra('2402', '20'));
    const m = await motor.calcular(doc2027({ itens: [item({ ncm: '24022000', cClassTrib: undefined, fatoGeradorIs: 'PRODUCAO' })] }));
    const is = linhaDe(m, 'IS')!;
    expect(is.baseFinal.toString()).toBe('1000'); // base do IS não inclui o próprio IS
    expect(v(is)).toBe('200');
    const cbs = linhaDe(m, 'CBS')!;
    expect(cbs.baseFinal.toString()).toBe('1200'); // 1000 + IS
    expect(cbs.adicoes.some((a) => a.descricao.startsWith('Imposto Seletivo'))).toBe(true);
    expect(v(cbs)).toBe('120');
  });

  it('IS exige o fato gerador informado; sem ele avisa e não calcula', async () => {
    repo.seletivo.push(seletivoRegra('2402', '20'));
    const m = await motor.calcular(doc2027({ itens: [item({ ncm: '24022000' })] }));
    expect(linhaDe(m, 'IS')).toBeUndefined();
    expect(m.itens[0].alertas.some((a) => a.includes('informe o fato gerador'))).toBe(true);
  });

  it('IS na importação usa o fato gerador da operação; parcela específica por unidade', async () => {
    repo.seletivo.push(seletivoRegra('2402', '10', { aliquotaEspecifica: dec('2.5'), unidadeMedida: 'UN' }));
    const m = await motor.calcular(doc2027({ operacao: { ...documento().operacao, exterior: 'IMPORTACAO' }, itens: [item({ ncm: '24022000', quantidade: 4, valorUnitario: 250 })] }));
    expect(v(linhaDe(m, 'IS'))).toBe('110'); // 1000 × 10% + 4 × 2,5
  });

  it('cClassTrib com redução de 60% reduz CBS e IBS; Cashback sinalizado', async () => {
    repo.classes.push(classe('200001', { percentualReducaoCbs: dec(60), percentualReducaoIbs: dec(60), permiteCashback: true }));
    const m = await motor.calcular(doc2027({ itens: [item({ cClassTrib: '200001' })] }));
    const cbs = linhaDe(m, 'CBS')!;
    expect(cbs.redutor?.origem).toBe('CCLASSTRIB');
    expect(cbs.redutor?.percentual.toString()).toBe('60');
    expect(cbs.aliquotaEfetiva.toString()).toBe('4'); // 10% × (1 − 60%)
    expect(v(cbs)).toBe('40');
    expect(m.itens[0].elegivelCashback).toBe(true);
    expect(cbs.observacoes.some((o) => o.includes('Cashback'))).toBe(true);
  });

  it('redução de 30% e de 100% (cesta básica/alíquota zero)', async () => {
    repo.classes.push(classe('200002', { percentualReducaoCbs: dec(30), percentualReducaoIbs: dec(30) }), classe('200003', { tipoTratamento: 'ALIQUOTA_ZERO' }));
    const m30 = await motor.calcular(doc2027({ itens: [item({ cClassTrib: '200002' })] }));
    expect(v(linhaDe(m30, 'CBS'))).toBe('70');
    const m100 = await motor.calcular(doc2027({ itens: [item({ cClassTrib: '200003' })] }));
    expect(v(linhaDe(m100, 'CBS'))).toBe('0');
    expect(m100.itens[0].elegivelCashback).toBe(false);
  });

  it('regime específico fica registrado como origem do redutor', async () => {
    repo.classes.push(classe('300001', { tipoTratamento: 'REGIME_ESPECIFICO', regimeEspecifico: 'Combustíveis', percentualReducaoCbs: dec(100), percentualReducaoIbs: dec(100) }));
    const m = await motor.calcular(doc2027({ itens: [item({ cClassTrib: '300001' })] }));
    expect(linhaDe(m, 'CBS')!.redutor?.origem).toBe('REGIME_ESPECIAL');
    expect(linhaDe(m, 'CBS')!.redutor?.descricao).toContain('Combustíveis');
  });

  it('transição: escalonamento do ano reduz o IBS; escalonamento zero = não cobrado', async () => {
    repo.cronogramas = [cronograma(2027, { escalonamentoCbs: dec(1), escalonamentoIbs: dec(0) })];
    const m = await motor.calcular(doc2027());
    expect(v(linhaDe(m, 'CBS'))).toBe('100');
    expect(v(linhaDe(m, 'IBS_UF'))).toBe('0');
    expect(linhaDe(m, 'IBS_UF')!.observacoes.join(' ')).toContain('não cobrado');
  });

  it('2026 (ano de teste): usa a alíquota de TESTE e sinaliza o período de teste', async () => {
    repo.cronogramas = [cronograma(2026, { escalonamentoCbs: dec(1), escalonamentoIbs: dec(1), periodoTeste: true, compensavelComTributosAntigos: true })];
    repo.reformaRegras = [
      reformaAliq('CBS', 'BR', '10'),
      reformaAliq('CBS', 'BR', '0.9', { tipoAliquota: 'TESTE' }),
      reformaAliq('IBS_UF', 'MG', '0.1', { tipoAliquota: 'TESTE' }),
      reformaAliq('IBS_MUNICIPIO', '3106200', '0', { tipoAliquota: 'TESTE' }),
    ];
    const m = await motor.calcular(documento({ dataEmissao: '2026-05-10', destinatario: dest, opcoes: { modo: 'REFORMA' }, itens: [item({ cClassTrib: undefined })] }));
    expect(linhaDe(m, 'CBS')!.aliquotaNominal.toString()).toBe('0.9');
    expect(v(linhaDe(m, 'CBS'))).toBe('9');
    expect(linhaDe(m, 'CBS')!.observacoes.join(' ')).toContain('Ano de teste (2026)');
  });

  it('sem cronograma para o ano: não calcula IBS/CBS e avisa', async () => {
    repo.cronogramas = [];
    const m = await motor.calcular(doc2027());
    expect(m.itens[0].linhas).toHaveLength(0);
    expect(m.itens[0].alertas.some((a) => a.includes('cronograma de transição ausente'))).toBe(true);
  });

  it('emitente não contribuinte do IBS/CBS ou Simples no DAS: sem cálculo por item', async () => {
    const a = await motor.calcular(doc2027({ emitente: parte({ contribuinteIbsCbs: false }) }));
    expect(a.itens[0].linhas).toHaveLength(0);
    const b = await motor.calcular(doc2027({ emitente: parte({ regimeIbsCbs: 'SIMPLES_NO_DAS' }) }));
    expect(b.itens[0].linhas).toHaveLength(0);
    const c = await motor.calcular(doc2027({ emitente: parte({ regimeIbsCbs: 'SIMPLES_POR_FORA' }) }));
    expect(c.itens[0].linhas.length).toBeGreaterThan(0);
  });

  it('usa o local de entrega como destino do IBS', async () => {
    repo.reformaRegras.push(reformaAliq('IBS_UF', 'RJ', '7'), reformaAliq('IBS_MUNICIPIO', '3304557', '2'));
    const m = await motor.calcular(doc2027({ operacao: { ...documento().operacao, localEntrega: { uf: 'RJ', municipioIbge: '3304557' } } }));
    expect(linhaDe(m, 'IBS_UF')!.aliquotaNominal.toString()).toBe('7');
    expect(linhaDe(m, 'IBS_MUNICIPIO')!.aliquotaNominal.toString()).toBe('2');
  });

  describe('modo híbrido (paralelo atual + reforma)', () => {
    it('calcula os dois conjuntos para o mesmo item e consolida separadamente', async () => {
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      repo.ipiRegras.push(ipiRegra('39231090', '10'));
      repo.pisCofinsRegras.push(pisCofinsRegra('CUMULATIVO', '0.65', '3'));
      const m = await motor.calcular(documento({ dataEmissao: '2027-03-01', destinatario: parte({ uf: 'SP' }) }));
      expect(m.modoCalculo).toBe('HIBRIDO');
      const regimes = new Set(m.itens[0].linhas.map((l) => l.regime));
      expect(regimes).toEqual(new Set(['ATUAL', 'REFORMA']));
      expect(m.consolidado.totalTributosReforma.gt(0)).toBe(true);
      expect(m.consolidado.totalTributos.toString()).toBe(m.consolidado.totalTributosAtuais.plus(m.consolidado.totalTributosReforma).toString());
    });

    it('documento anterior a 2026 usa só a legislação atual', async () => {
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      const m = await motor.calcular(documento({ dataEmissao: '2025-12-31' }));
      expect(m.modoCalculo).toBe('ATUAL');
      expect(m.itens[0].linhas.every((l) => l.regime === 'ATUAL')).toBe(true);
    });
  });

  describe('Split Payment no documento', () => {
    const base = () => doc2027({ itens: [item({ cClassTrib: undefined })] });
    it('liquidado: todo o IBS/CBS vai ao split; parcial: proporcional; não liquidado: zero', async () => {
      const total = await motor.calcular({ ...base(), financeiro: { condicaoPagamento: 'A_VISTA', statusLiquidacao: 'LIQUIDADO', splitPayment: { aplicavel: true, statusLiquidacao: 'LIQUIDADO' } } });
      expect(total.splitPayment?.valorIbsCbs.toString()).toBe('140'); // CBS 100 + IBS-UF 25 + IBS-município 15
      expect(total.splitPayment?.valorARecolherNaLiquidacao.toString()).toBe(total.splitPayment?.valorIbsCbs.toString());

      const parcial = await motor.calcular({ ...base(), financeiro: { condicaoPagamento: 'A_PRAZO', statusLiquidacao: 'PARCIAL', splitPayment: { aplicavel: true, statusLiquidacao: 'PARCIAL', valorLiquidado: 500 } } });
      expect(parcial.splitPayment?.valorARecolherNaLiquidacao.toString()).toBe(parcial.splitPayment!.valorIbsCbs.div(2).toString());

      const nao = await motor.calcular({ ...base(), financeiro: { condicaoPagamento: 'A_PRAZO', statusLiquidacao: 'NAO_LIQUIDADO', splitPayment: { aplicavel: true, statusLiquidacao: 'NAO_LIQUIDADO' } } });
      expect(nao.splitPayment?.valorARecolherNaLiquidacao.toString()).toBe('0');
    });
  });
});
