import { dec } from '../utils/decimal.util';
import { documento, item, parte } from '../testing/documentos';
import { classe, cronograma, icmsInter, icmsInterna, ipiRegra, issRegra, pisCofinsRegra, RegrasEmMemoria, stRegra } from '../testing/regras-memoria';
import { EntradaInvalidaError, MotorCalculoFiscal } from './motor-calculo';

const linhaDe = (m: Awaited<ReturnType<MotorCalculoFiscal['calcular']>>, tributo: string, idx = 0) => m.itens[idx].linhas.find((l) => l.tributo === tributo);
const v = (l?: { valorCalculado: { toString(): string } }) => l?.valorCalculado.toString();

describe('Motor — legislação atual (Etapa 2)', () => {
  let repo: RegrasEmMemoria;
  let motor: MotorCalculoFiscal;

  beforeEach(() => {
    repo = new RegrasEmMemoria();
    motor = new MotorCalculoFiscal(repo, { agora: () => new Date('2025-06-10T12:00:00Z') });
  });

  describe('venda interna (SP→SP) a contribuinte', () => {
    beforeEach(() => {
      repo.ipiRegras.push(ipiRegra('39231090', '10'));
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      repo.pisCofinsRegras.push(pisCofinsRegra('CUMULATIVO', '0.65', '3'));
    });

    it('IPI → ICMS "por dentro" → PIS/COFINS sem o ICMS, nesta ordem', async () => {
      const m = await motor.calcular(documento());
      expect(m.itens[0].linhas.map((l) => l.tributo)).toEqual(['IPI', 'ICMS', 'PIS', 'COFINS']);

      expect(v(linhaDe(m, 'IPI'))).toBe('100');
      const icms = linhaDe(m, 'ICMS')!;
      expect(icms.baseFinal.toString()).toBe('1219.512195'); // 1000 ÷ (1 − 18%)
      expect(icms.valorIntermediario.toString()).toBe('219.512195');
      expect(v(icms)).toBe('219.51');
      // PIS/COFINS: base = 1000 − ICMS destacado (Tema 69)
      expect(linhaDe(m, 'PIS')!.baseFinal.toString()).toBe('780.487805');
      expect(v(linhaDe(m, 'PIS'))).toBe('5.07');
      expect(v(linhaDe(m, 'COFINS'))).toBe('23.41');
    });

    it('IPI não integra a base do ICMS quando o destinatário é contribuinte e a compra é para revenda', async () => {
      const m = await motor.calcular(documento());
      expect(linhaDe(m, 'ICMS')!.adicoes.some((a) => a.descricao.startsWith('IPI'))).toBe(false);
    });

    it('IPI integra a base do ICMS para destinatário não contribuinte', async () => {
      repo.icmsRegras = [icmsInterna('SP', '18')];
      const m = await motor.calcular(documento({ destinatario: parte({ indicadorContribuinteIcms: '9' }), operacao: { ...documento().operacao, consumidorFinal: true } }));
      const icms = linhaDe(m, 'ICMS')!;
      expect(icms.adicoes.some((a) => a.descricao.startsWith('IPI integra'))).toBe(true);
      expect(icms.baseFinal.toString()).toBe('1341.463415'); // (1000 + 100) ÷ 0,82
    });

    it('IPI integra a base do ICMS em compra de uso/consumo', async () => {
      const m = await motor.calcular(documento({ itens: [item({ destinacao: 'USO_CONSUMO' })] }));
      expect(linhaDe(m, 'ICMS')!.baseFinal.toString()).toBe('1341.463415');
    });

    it('frete, seguro e outras despesas entram nas bases e são rateados entre itens sem sobra de centavo', async () => {
      const m = await motor.calcular(
        documento({
          operacao: { ...documento().operacao, frete: { modalidade: 'CIF', valor: '100' } },
          itens: [item({ numero: 1, valorUnitario: 100 }), item({ numero: 2, valorUnitario: 100 }), item({ numero: 3, valorUnitario: 100 })],
        }),
      );
      const fretes = m.itens.map((i) => i.freteRateado.toString());
      expect(fretes).toEqual(['33.34', '33.33', '33.33']);
      expect(m.consolidado.totalFrete.toString()).toBe('100');
      expect(linhaDe(m, 'IPI', 0)!.baseFinal.toString()).toBe('133.34');
    });

    it('desconto incondicional reduz as bases', async () => {
      const m = await motor.calcular(documento({ itens: [item({ desconto: 100 })] }));
      expect(linhaDe(m, 'IPI')!.baseFinal.toString()).toBe('900');
    });

    it('redução de base de cálculo (CONFAZ) aparece como exclusão e redutor', async () => {
      repo.icmsRegras = [icmsInterna('SP', '18', { percentualReducaoBase: dec(33.33) })];
      const m = await motor.calcular(documento());
      const icms = linhaDe(m, 'ICMS')!;
      expect(icms.redutor?.origem).toBe('REDUCAO_BASE');
      expect(icms.exclusoes.some((e) => e.descricao.startsWith('Redução de base'))).toBe(true);
      expect(icms.baseFinal.toString()).toBe('813.04878'); // 1219,512195 × (1 − 33,33%)
      // base = original + adições − exclusões
      const soma = icms.baseOriginal.plus(icms.adicoes.reduce((a, x) => a.plus(x.valor), dec(0))).minus(icms.exclusoes.reduce((a, x) => a.plus(x.valor), dec(0)));
      expect(soma.toDecimalPlaces(6).toString()).toBe(icms.baseFinal.toString());
    });

    it('FCP em linha própria sobre a base do ICMS', async () => {
      repo.icmsRegras = [icmsInterna('SP', '18', { aliquotaFcp: dec(2) })];
      const m = await motor.calcular(documento());
      expect(v(linhaDe(m, 'FCP'))).toBe('24.39'); // 1219,512195 × 2%
    });

    it('CST sem tributação (ex.: 40) não gera ICMS', async () => {
      const m = await motor.calcular(documento({ itens: [item({ cstIcms: '40' })] }));
      expect(linhaDe(m, 'ICMS')).toBeUndefined();
      expect(m.itens[0].alertas.some((a) => a.includes('CST 40'))).toBe(true);
    });

    it('exportação: sem ICMS; marcador de exportação ligado', async () => {
      const m = await motor.calcular(documento({ operacao: { ...documento().operacao, exterior: 'EXPORTACAO' } }));
      expect(linhaDe(m, 'ICMS')).toBeUndefined();
      expect(m.itens[0].marcadores.exportacao).toBe(true);
    });
  });

  describe('venda interestadual SP→MG', () => {
    beforeEach(() => {
      repo.icmsRegras.push(icmsInterna('SP', '18'), icmsInter('SP', 'MG', '12'), icmsInterna('MG', '18', { aliquotaFcp: dec(2) }));
      repo.pisCofinsRegras.push(pisCofinsRegra('CUMULATIVO', '0.65', '3'));
    });
    const dest = (extra = {}) => parte({ uf: 'MG', municipioIbge: '3106200', ...extra });

    it('DIFAL base única para consumidor final não contribuinte (+ FCP do destino)', async () => {
      const m = await motor.calcular(
        documento({ destinatario: dest({ indicadorContribuinteIcms: '9' }), operacao: { ...documento().operacao, consumidorFinal: true }, itens: [item({ ncm: '84713012' })] }),
      );
      expect(linhaDe(m, 'ICMS')!.baseFinal.toString()).toBe('1136.363636'); // 1000 ÷ (1 − 12%)
      const difal = linhaDe(m, 'ICMS_DIFAL')!;
      expect(difal.valorIntermediario.toString()).toBe('68.181818'); // base × (18% − 12%)
      expect(v(difal)).toBe('68.18');
      expect(v(linhaDe(m, 'FCP_DIFAL'))).toBe('22.73'); // base × 2%
      expect(difal.baseLegal).toEqual(expect.arrayContaining(['EC 87/2015', 'LC 190/2022']));
    });

    it('DIFAL base dupla para uso/consumo de contribuinte', async () => {
      const m = await motor.calcular(documento({ destinatario: dest(), itens: [item({ ncm: '84713012', destinacao: 'USO_CONSUMO' })] }));
      const difal = linhaDe(m, 'ICMS_DIFAL')!;
      // base destino = 1136,363636 × 0,88 ÷ 0,82 = 1219,512195; DIFAL = 1219,512195 × 18% − 1136,363636 × 12%
      expect(difal.valorIntermediario.toString()).toBe('83.148559');
      expect(difal.adicoes[0].descricao).toContain('Base dupla');
    });

    it('sem DIFAL quando o destinatário contribuinte compra para revenda', async () => {
      const m = await motor.calcular(documento({ destinatario: dest(), itens: [item({ ncm: '84713012' })] }));
      expect(linhaDe(m, 'ICMS_DIFAL')).toBeUndefined();
    });

    it('ICMS-ST: MVA ajustada, base ST e valor = base ST × alíquota interna − ICMS próprio', async () => {
      repo.stRegras.push(stRegra('MG', '8471', '40'));
      const m = await motor.calcular(documento({ destinatario: dest(), itens: [item({ ncm: '84713012', cstIcms: '10' })] }));
      const st = linhaDe(m, 'ICMS_ST')!;
      expect(st.observacoes.join(' ')).toContain('50.243902');
      expect(st.baseLegal).toBeDefined();
      expect(st.valorIntermediario.toString()).toBe('170.953436');
      expect(v(st)).toBe('170.95');
      expect(m.itens[0].marcadores.substituicaoTributaria).toBe(true);
    });

    it('ICMS-ST usa a MVA ajustada da tabela quando ela existir', async () => {
      repo.stRegras.push(stRegra('MG', '8471', '40', { mvaAjustadoInter: dec(50) }));
      const m = await motor.calcular(documento({ destinatario: dest(), itens: [item({ ncm: '84713012', cstIcms: '10' })] }));
      // baseST = 1136,363636 × 1,5 = 1704,545454; × 18% = 306,818182; − 136,363636 = 170,454546
      expect(linhaDe(m, 'ICMS_ST')!.valorIntermediario.toString()).toBe('170.454546');
    });

    it('sem regra de ST cadastrada: não inventa, avisa', async () => {
      const m = await motor.calcular(documento({ destinatario: dest(), itens: [item({ ncm: '84713012', cstIcms: '10' })] }));
      expect(linhaDe(m, 'ICMS_ST')).toBeUndefined();
      expect(m.itens[0].alertas.some((a) => a.includes('ICMS-ST: sem MVA'))).toBe(true);
    });
  });

  describe('PIS/COFINS', () => {
    it('não cumulativo (Lucro Real) com as alíquotas da tabela', async () => {
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      repo.pisCofinsRegras.push(pisCofinsRegra('NAO_CUMULATIVO', '1.65', '7.6'));
      const m = await motor.calcular(documento({ emitente: parte({ regimeTributario: 'LUCRO_REAL' }) }));
      expect(linhaDe(m, 'PIS')!.aliquotaNominal.toString()).toBe('1.65');
      expect(linhaDe(m, 'COFINS')!.aliquotaNominal.toString()).toBe('7.6');
      expect(v(linhaDe(m, 'PIS'))).toBe('12.88'); // 780,487805 × 1,65% = 12,878049
    });

    it('monofásico (CST 04): linhas com valor zero e marcador', async () => {
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      const m = await motor.calcular(documento({ itens: [item({ cstPis: '04', cstCofins: '04' })] }));
      expect(v(linhaDe(m, 'PIS'))).toBe('0');
      expect(linhaDe(m, 'PIS')!.observacoes.join(' ')).toContain('CST 04');
      expect(m.itens[0].marcadores.monofasico).toBe(true);
    });

    it('alíquota em reais por unidade (quantidade × valor por unidade)', async () => {
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      repo.pisCofinsRegras.push(pisCofinsRegra('CUMULATIVO', '0', '0', { monofasico: true, aliquotaPorUnidadePis: dec('0.25'), aliquotaPorUnidadeCofins: dec('1.10') }));
      const m = await motor.calcular(documento({ itens: [item({ quantidade: 10, valorUnitario: 100, cstPis: '03', cstCofins: '03' })] }));
      expect(v(linhaDe(m, 'PIS'))).toBe('2.5');
      expect(v(linhaDe(m, 'COFINS'))).toBe('11');
    });

    it('Simples Nacional: não calcula ICMS/PIS/COFINS por item (DAS) e avisa', async () => {
      const m = await motor.calcular(documento({ emitente: parte({ regimeTributario: 'SIMPLES_NACIONAL' }) }));
      expect(m.itens[0].linhas.filter((l) => ['ICMS', 'PIS', 'COFINS'].includes(l.tributo))).toHaveLength(0);
      expect(m.itens[0].alertas.some((a) => a.includes('Simples'))).toBe(true);
    });
  });

  describe('ISS', () => {
    const servico = (extra = {}) => item({ tipo: 'SERVICO', ncm: undefined, cstIcms: undefined, cstPis: '01', cstCofins: '01', codigoServicoLc116: '4.01', valorUnitario: 1000, ...extra });
    beforeEach(() => {
      repo.issRegras.push(issRegra('3550308', '4.01', '5'));
      repo.pisCofinsRegras.push(pisCofinsRegra('CUMULATIVO', '0.65', '3'));
    });

    it('base = serviço − dedução de materiais; PIS/COFINS excluem o ISS; ISS é a última linha', async () => {
      const m = await motor.calcular(documento({ itens: [servico({ deducaoMateriaisIss: 200 })] }));
      const iss = linhaDe(m, 'ISS')!;
      expect(iss.baseFinal.toString()).toBe('800');
      expect(v(iss)).toBe('40');
      expect(linhaDe(m, 'PIS')!.baseFinal.toString()).toBe('960'); // 1000 − ISS
      expect(v(linhaDe(m, 'PIS'))).toBe('6.24');
      expect(v(linhaDe(m, 'COFINS'))).toBe('28.8');
      expect(m.itens[0].linhas.map((l) => l.tributo)).toEqual(['PIS', 'COFINS', 'ISS']);
    });

    it('município competente: tomador quando a regra do serviço assim definir (LC 116, art. 3º)', async () => {
      repo.issRegras = [
        issRegra('3550308', '7.02', '2', { localIncidencia: 'EXECUCAO' }),
        issRegra('3106200', '7.02', '3'), // município do local de execução/tomador
      ];
      const m = await motor.calcular(documento({ destinatario: parte({ uf: 'MG', municipioIbge: '3106200' }), itens: [servico({ codigoServicoLc116: '7.02' })] }));
      const iss = linhaDe(m, 'ISS')!;
      expect(iss.aliquotaNominal.toString()).toBe('3');
      expect(iss.observacoes.join(' ')).toContain('3106200');
    });

    it('sem código de serviço: avisa e não calcula', async () => {
      const m = await motor.calcular(documento({ itens: [servico({ codigoServicoLc116: undefined })] }));
      expect(linhaDe(m, 'ISS')).toBeUndefined();
      expect(m.itens[0].alertas.some((a) => a.includes('LC 116'))).toBe(true);
    });
  });

  describe('transição 2029–2032 (redutor anual do cronograma)', () => {
    beforeEach(() => {
      repo.ipiRegras.push(ipiRegra('39231090', '10'));
      repo.icmsRegras.push(icmsInterna('SP', '18'));
      repo.pisCofinsRegras.push(pisCofinsRegra('CUMULATIVO', '0.65', '3'));
    });

    it('aplica automaticamente o fator do ano à alíquota de ICMS (valores de teste)', async () => {
      repo.cronogramas.push(cronograma(2029, { fatorReducaoIcms: dec('0.1') }));
      const m = await motor.calcular(documento({ dataEmissao: '2029-03-15', opcoes: { modo: 'ATUAL' } }));
      const icms = linhaDe(m, 'ICMS')!;
      expect(icms.redutor?.origem).toBe('TRANSICAO');
      expect(icms.redutor?.percentual.toString()).toBe('10');
      expect(icms.aliquotaEfetiva.toString()).toBe('16.2'); // 18% × (1 − 10%)
      expect(icms.baseFinal.toString()).toBe('1193.317422'); // 1000 ÷ (1 − 16,2%)
      expect(m.anoTransicao).toBe(2029);
    });

    it('fora dos anos com fator, nada é reduzido', async () => {
      repo.cronogramas.push(cronograma(2028));
      const m = await motor.calcular(documento({ dataEmissao: '2028-03-15', opcoes: { modo: 'ATUAL' } }));
      expect(linhaDe(m, 'ICMS')!.redutor).toBeNull();
      expect(linhaDe(m, 'ICMS')!.aliquotaEfetiva.toString()).toBe('18');
    });

    it('fator 100% extingue PIS/COFINS (valor zero)', async () => {
      repo.cronogramas.push(cronograma(2027, { fatorReducaoPis: dec(1), fatorReducaoCofins: dec(1) }));
      const m = await motor.calcular(documento({ dataEmissao: '2027-02-01', opcoes: { modo: 'ATUAL' } }));
      expect(v(linhaDe(m, 'PIS'))).toBe('0');
      expect(v(linhaDe(m, 'COFINS'))).toBe('0');
    });

    it('avisa quando o ano da transição não tem cronograma cadastrado', async () => {
      const m = await motor.calcular(documento({ dataEmissao: '2030-03-15', opcoes: { modo: 'ATUAL' } }));
      expect(m.alertas.some((a) => a.includes('Cronograma de transição'))).toBe(true);
    });
  });

  describe('memória de cálculo e arredondamento', () => {
    beforeEach(() => {
      repo.icmsRegras.push(icmsInterna('SP', '18'));
    });

    it('registra base original, adições, exclusões, redutor, alíquotas, valor e base legal', async () => {
      const m = await motor.calcular(documento());
      const l = linhaDe(m, 'ICMS')!;
      expect(l.baseOriginal.toString()).toBe('1000');
      expect(l.aliquotaNominal.toString()).toBe('18');
      expect(l.baseLegal).toContain('NORMA-TESTE-icms-int-SP');
      expect(l.regrasAplicadas[0]).toMatchObject({ tabela: 'tx_regras_icms', statusConferencia: 'PENDENTE' });
      expect(m.alertas.some((a) => a.includes('PENDENTE'))).toBe(true);
      expect(m.avisoLegal).toContain('sem validade fiscal');
    });

    it('arredondamento final bancário/ABNT: 0,125 → 0,12; MEIO_ACIMA → 0,13', async () => {
      // base 12,5 × 1% = 0,125
      repo.icmsRegras = [icmsInterna('SP', '1')];
      const mk = (a?: 'MEIO_ACIMA') => documento({ itens: [item({ valorUnitario: '12.375' })], opcoes: a ? { arredondamento: a } : {} });
      const bancario = await motor.calcular(mk());
      // 12,375 ÷ 0,99 = 12,5 → 1% = 0,125
      expect(linhaDe(bancario, 'ICMS')!.valorIntermediario.toString()).toBe('0.125');
      expect(v(linhaDe(bancario, 'ICMS'))).toBe('0.12');
      const acima = await motor.calcular(mk('MEIO_ACIMA'));
      expect(v(linhaDe(acima, 'ICMS'))).toBe('0.13');
    });

    it('consolida por tributo e total do documento', async () => {
      repo.ipiRegras.push(ipiRegra('39231090', '10'));
      const m = await motor.calcular(documento({ itens: [item({ numero: 1 }), item({ numero: 2 })] }));
      const ipi = m.consolidado.porTributo.find((t) => t.tributo === 'IPI')!;
      expect(ipi.valorCalculado.toString()).toBe('200');
      expect(m.consolidado.totalTributosAtuais.toString()).toBe(m.consolidado.porTributo.reduce((a, t) => a.plus(t.valorCalculado), dec(0)).toString());
      expect(m.consolidado.valorTotalDocumento.toString()).toBe('2000');
    });

    it('rejeita documento sem itens, data inválida e valor inválido', async () => {
      await expect(motor.calcular(documento({ itens: [] }))).rejects.toThrow(EntradaInvalidaError);
      await expect(motor.calcular(documento({ dataEmissao: '10/06/2025' }))).rejects.toThrow(EntradaInvalidaError);
      await expect(motor.calcular(documento({ itens: [item({ valorUnitario: 'abc' })] }))).rejects.toThrow();
    });
  });
});

void classe;
