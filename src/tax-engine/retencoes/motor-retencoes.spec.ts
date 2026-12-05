import { RegrasEmMemoria, issRegra } from '../testing/regras-memoria';
import { Decimal } from '../utils/decimal.util';
import { MotorRetencoes, agruparGuias } from './motor-retencoes';
import { EntradaRetencao, RegraRetencaoRegistro, RegrasRetencaoRepositorio } from './retencoes.contratos';

const d = (v: string | number) => new Decimal(v);
const dt = (s: string) => new Date(`${s}T00:00:00Z`);

const regra = (tributo: RegraRetencaoRegistro['tributo'], aliq: string, extra: Partial<RegraRetencaoRegistro> = {}): RegraRetencaoRegistro => ({
  id: `r-${tributo}`, vigenciaInicio: dt('2020-01-01'), vigenciaFim: null, baseLegal: `lei ${tributo}`, statusConferencia: 'PENDENTE',
  tributo, codigoServicoPrefixo: '', nbsPrefixo: '', descricao: tributo, aliquota: d(aliq), aliquotaReduzida: null,
  valorMinimoDispensa: null, baseDispensa: 'VALOR_RETIDO', fatoGerador: 'PAGAMENTO', bloqueiaSePrestadorSimples: false,
  bloqueiaSeTomadorSimples: false, exigeCessaoMaoDeObra: false, permiteDeducaoMateriais: false, ...extra,
});

class RepoRet implements RegrasRetencaoRepositorio {
  constructor(public lista: RegraRetencaoRegistro[]) {}
  async regras(_data: Date, tributo: RegraRetencaoRegistro['tributo']) { return this.lista.filter((r) => r.tributo === tributo); }
}

const entrada = (extra: Partial<EntradaRetencao> = {}): EntradaRetencao => ({
  direcao: 'TOMADOR', codigoServicoLc116: '1.07', valorServico: d(10000), cessaoMaoDeObraOuEmpreitada: false,
  dataEmissao: dt('2026-03-10'), dataPagamento: dt('2026-04-05'),
  prestador: { regimeTributario: 'LUCRO_PRESUMIDO', municipioIbge: '3550308' },
  tomador: { regimeTributario: 'LUCRO_REAL', municipioIbge: '3304557' }, ...extra,
});

const montar = (lista: RegraRetencaoRegistro[], iss: RegrasEmMemoria = new RegrasEmMemoria()) => new MotorRetencoes(new RepoRet(lista), iss);
const por = (rs: Awaited<ReturnType<MotorRetencoes['calcular']>>, t: string) => rs.find((r) => r.tributo === t)!;

describe('MotorRetencoes', () => {
  it('IRRF 1,5% com fato gerador no pagamento', async () => {
    const rs = await montar([regra('IRRF', '1.5', { valorMinimoDispensa: d(10) })]).calcular(entrada());
    const r = por(rs, 'IRRF');
    expect(r.status).toBe('RETIDA');
    expect(r.valor.toString()).toBe('150');
    expect(r.competencia).toBe('2026-04');
  });

  it('aguarda pagamento quando não há data de pagamento', async () => {
    const r = por(await montar([regra('IRRF', '1.5')]).calcular(entrada({ dataPagamento: null })), 'IRRF');
    expect(r.status).toBe('AGUARDANDO_PAGAMENTO');
    expect(r.competencia).toBeNull();
  });

  it('dispensa IRRF de valor retido ≤ R$ 10,00', async () => {
    const r = por(await montar([regra('IRRF', '1.5', { valorMinimoDispensa: d(10) })]).calcular(entrada({ valorServico: d(600) })), 'IRRF');
    expect(r.status).toBe('DISPENSADA');
    expect(r.valor.toString()).toBe('0');
    expect(r.justificativa).toBe('Dispensado por valor inferior a R$ 10,00');
  });

  it('CSRF: isento quando prestador é Simples Nacional', async () => {
    const regras = [regra('CSRF_CSLL', '1', { bloqueiaSePrestadorSimples: true })];
    const r = por(await montar(regras).calcular(entrada({ prestador: { regimeTributario: 'SIMPLES_NACIONAL', municipioIbge: '3550308' } })), 'CSRF_CSLL');
    expect(r.status).toBe('NAO_APLICAVEL');
    expect(r.justificativa).toBe('Isento - Prestador Simples Nacional');
  });

  it('CSRF PIS/COFINS deixa de ser retido quando a vigência da regra termina', async () => {
    const regras = [regra('CSRF_PIS', '0.65', { vigenciaFim: dt('2026-12-31') }), regra('CSRF_CSLL', '1')];
    const rs = await montar(regras).calcular(entrada({ dataPagamento: dt('2027-01-15') }));
    expect(por(rs, 'CSRF_PIS').status).toBe('NAO_APLICAVEL');
    expect(por(rs, 'CSRF_CSLL').status).toBe('RETIDA');
  });

  it('INSS: 11%, fato gerador na emissão, dedução de materiais', async () => {
    const regras = [regra('INSS', '11', { aliquotaReduzida: d('3.5'), fatoGerador: 'EMISSAO', exigeCessaoMaoDeObra: true, permiteDeducaoMateriais: true })];
    const rs = await montar(regras).calcular(entrada({ cessaoMaoDeObraOuEmpreitada: true, deducaoMateriaisEquipamentos: d(2000), dataPagamento: null }));
    const r = por(rs, 'INSS');
    expect(r.base.toString()).toBe('8000');
    expect(r.valor.toString()).toBe('880');
    expect(r.competencia).toBe('2026-03');
  });

  it('INSS: alíquota reduzida para prestador desonerado (CPRB) e não aplicável sem cessão de mão de obra', async () => {
    const regras = [regra('INSS', '11', { aliquotaReduzida: d('3.5'), fatoGerador: 'EMISSAO', exigeCessaoMaoDeObra: true })];
    const m = montar(regras);
    const red = por(await m.calcular(entrada({ cessaoMaoDeObraOuEmpreitada: true, prestador: { regimeTributario: 'LUCRO_REAL', municipioIbge: '3550308', desoneradoCprb: true } })), 'INSS');
    expect(red.valor.toString()).toBe('350');
    const sem = por(await m.calcular(entrada()), 'INSS');
    expect(sem.status).toBe('NAO_APLICAVEL');
  });

  it('ISS retido conforme tabela do município do prestador', async () => {
    const iss = new RegrasEmMemoria();
    iss.issRegras = [issRegra('3550308', '1.07', '5', { retencaoObrigatoria: true })];
    const r = por(await montar([], iss).calcular(entrada()), 'ISS');
    expect(r.status).toBe('RETIDA');
    expect(r.valor.toString()).toBe('500');
    expect(r.competencia).toBe('2026-03');
  });

  it('agrupa guias: federais por tipo e ISS por município', () => {
    const guias = agruparGuias([
      { id: '1', tributo: 'CSRF_PIS', valor: d(65), municipioIbge: '1' },
      { id: '2', tributo: 'CSRF_COFINS', valor: d(300), municipioIbge: '1' },
      { id: '3', tributo: 'IRRF', valor: d(150), municipioIbge: '1' },
      { id: '4', tributo: 'ISS', valor: d(500), municipioIbge: '3550308' },
      { id: '5', tributo: 'ISS', valor: d(100), municipioIbge: '3304557' },
    ]);
    expect(guias.find((g) => g.tipo === 'DARF_CSRF')!.valor.toString()).toBe('365');
    expect(guias.filter((g) => g.tipo === 'GUIA_ISS_MUNICIPAL')).toHaveLength(2);
  });
});
