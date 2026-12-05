import {
  AliquotaIpiRegistro,
  AliquotaIssRegistro,
  AliquotaReformaRegistro,
  ClassificacaoTributariaRegistro,
  CronogramaTransicaoRegistro,
  EsferaReforma,
  ImpostoSeletivoRegistro,
  RegraIcmsRegistro,
  RegraPisCofinsRegistro,
  RegraStRegistro,
  RegrasFiscaisRepositorio,
} from '../contracts/regras-fiscais.contratos';
import { Decimal, dec } from '../utils/decimal.util';
import { apenasDigitos, escolherMaisEspecifica, normalizarCodigoServico } from '../utils/especificidade.util';
import { dataCivilParaUtc, maisRecenteVigente, vigenteEm } from '../utils/vigencia.util';

/** Repositório em memória para testes: mesmas regras de vigência/especificidade do repositório Prisma. */
export class RegrasEmMemoria implements RegrasFiscaisRepositorio {
  icmsRegras: RegraIcmsRegistro[] = [];
  stRegras: RegraStRegistro[] = [];
  ipiRegras: AliquotaIpiRegistro[] = [];
  pisCofinsRegras: RegraPisCofinsRegistro[] = [];
  issRegras: AliquotaIssRegistro[] = [];
  reformaRegras: AliquotaReformaRegistro[] = [];
  classes: ClassificacaoTributariaRegistro[] = [];
  seletivo: ImpostoSeletivoRegistro[] = [];
  cronogramas: CronogramaTransicaoRegistro[] = [];

  async icms(data: Date, p: { tipoOperacao: 'INTERNA' | 'INTERESTADUAL'; ufOrigem: string; ufDestino?: string; ncm?: string; cest?: string }) {
    const c = this.icmsRegras.filter((r) => r.tipoOperacao === p.tipoOperacao && r.ufOrigem === p.ufOrigem && r.ufDestino === (p.tipoOperacao === 'INTERNA' ? '' : (p.ufDestino ?? '')) && vigenteEm(r, data));
    return escolherMaisEspecifica(c, p.ncm, p.cest);
  }
  async st(data: Date, p: { ufOrigem?: string; ufDestino: string; ncm: string; cest?: string }) {
    const c = this.stRegras.filter((r) => r.ufDestino === p.ufDestino && ['', p.ufOrigem ?? ''].includes(r.ufOrigem) && vigenteEm(r, data));
    return escolherMaisEspecifica(c, p.ncm, p.cest);
  }
  async ipi(data: Date, p: { ncm: string; ex?: string }) {
    const c = this.ipiRegras.filter((r) => r.ncm === apenasDigitos(p.ncm) && vigenteEm(r, data));
    const doEx = p.ex ? c.filter((r) => r.ex === p.ex) : [];
    return maisRecenteVigente(doEx.length ? doEx : c.filter((r) => r.ex === ''), data);
  }
  async pisCofins(data: Date, p: { regime: 'CUMULATIVO' | 'NAO_CUMULATIVO'; ncm?: string; cstPis?: string; cstCofins?: string }) {
    const c = this.pisCofinsRegras.filter(
      (r) => r.regime === p.regime && vigenteEm(r, data) && (r.cstPis === '' || r.cstPis === (p.cstPis ?? '')) && (r.cstCofins === '' || r.cstCofins === (p.cstCofins ?? '')),
    );
    return escolherMaisEspecifica(c, p.ncm);
  }
  async iss(data: Date, p: { municipioIbge: string; codigoServico: string }) {
    const cod = normalizarCodigoServico(p.codigoServico);
    return maisRecenteVigente(this.issRegras.filter((r) => r.municipioIbge === p.municipioIbge && normalizarCodigoServico(r.codigoServico) === cod), data);
  }
  async aliquotaReforma(data: Date, p: { esfera: EsferaReforma; ente: string }) {
    const peso = (t: string): number => (t === 'FIXADA_ENTE' ? 3 : t === 'TESTE' ? 2 : 1);
    const c = this.reformaRegras.filter((r) => r.esfera === p.esfera && r.ente === p.ente && vigenteEm(r, data)).sort((a, b) => peso(b.tipoAliquota) - peso(a.tipoAliquota));
    return c[0] ?? null;
  }
  async classificacaoTributaria(data: Date, codigo: string) {
    return maisRecenteVigente(this.classes.filter((r) => r.codigo === codigo && vigenteEm(r, data)), data);
  }
  async impostoSeletivo(data: Date, p: { ncm?: string; nbs?: string }) {
    const v = this.seletivo.filter((r) => vigenteEm(r, data));
    const porNcm = escolherMaisEspecifica(v.filter((r) => r.nbsPrefixo === '' && r.ncmPrefixo !== ''), p.ncm);
    if (porNcm) return porNcm;
    const nbs = apenasDigitos(p.nbs);
    return nbs ? maisRecenteVigente(v.filter((r) => r.nbsPrefixo !== '' && nbs.startsWith(r.nbsPrefixo)), data) : null;
  }
  async cronogramaTransicao(data: Date) {
    return maisRecenteVigente(this.cronogramas.filter((r) => vigenteEm(r, data)), data);
  }
}

// ── Fábricas de linhas de regra (valores de TESTE, fictícios) ───────────────

const base = (id: string, ini = '2020-01-01', fim: string | null = null) => ({
  id,
  vigenciaInicio: dataCivilParaUtc(ini),
  vigenciaFim: fim ? dataCivilParaUtc(fim) : null,
  baseLegal: `NORMA-TESTE-${id}`,
  statusConferencia: 'PENDENTE' as const,
});

export const icmsInterna = (uf: string, aliq: string, extra: Partial<RegraIcmsRegistro> = {}): RegraIcmsRegistro => ({
  ...base(`icms-int-${uf}`),
  tipoOperacao: 'INTERNA', ufOrigem: uf, ufDestino: '', ncmPrefixo: '', cest: '',
  aliquotaNominal: dec(aliq), aliquotaFcp: dec(0), percentualReducaoBase: dec(0), observacoes: null,
  ...extra,
});
export const icmsInter = (o: string, d: string, aliq: string, extra: Partial<RegraIcmsRegistro> = {}): RegraIcmsRegistro => ({
  ...base(`icms-inter-${o}-${d}`),
  tipoOperacao: 'INTERESTADUAL', ufOrigem: o, ufDestino: d, ncmPrefixo: '', cest: '',
  aliquotaNominal: dec(aliq), aliquotaFcp: dec(0), percentualReducaoBase: dec(0), observacoes: null,
  ...extra,
});
export const ipiRegra = (ncm: string, aliq: string, extra: Partial<AliquotaIpiRegistro> = {}): AliquotaIpiRegistro => ({
  ...base(`ipi-${ncm}`), ncm, ex: '', descricao: null, naoTributado: false, aliquota: dec(aliq), ...extra,
});
export const pisCofinsRegra = (regime: 'CUMULATIVO' | 'NAO_CUMULATIVO', pis: string, cofins: string, extra: Partial<RegraPisCofinsRegistro> = {}): RegraPisCofinsRegistro => ({
  ...base(`pc-${regime}`), regime, ncmPrefixo: '', cstPis: '', cstCofins: '',
  aliquotaPis: dec(pis), aliquotaCofins: dec(cofins), monofasico: false, aliquotaPorUnidadePis: null, aliquotaPorUnidadeCofins: null,
  ...extra,
});
export const issRegra = (mun: string, cod: string, aliq: string, extra: Partial<AliquotaIssRegistro> = {}): AliquotaIssRegistro => ({
  ...base(`iss-${mun}-${cod}`), municipioIbge: mun, codigoServico: cod, aliquota: dec(aliq), retencaoObrigatoria: false, localIncidencia: 'PRESTADOR', percentualReducaoBase: dec(0),
  ...extra,
});
export const stRegra = (ufDestino: string, ncmPrefixo: string, mva: string, extra: Partial<RegraStRegistro> = {}): RegraStRegistro => ({
  ...base(`st-${ufDestino}-${ncmPrefixo}`), ufOrigem: '', ufDestino, ncmPrefixo, cest: '',
  mvaOriginal: dec(mva), mvaAjustadoInter: null, aliquotaIcmsSt: null, percentualReducaoBaseSt: dec(0), protocolo: null,
  ...extra,
});
export const reformaAliq = (esfera: EsferaReforma, ente: string, aliq: string, extra: Partial<AliquotaReformaRegistro> = {}): AliquotaReformaRegistro => ({
  ...base(`ref-${esfera}-${ente}`, '2026-01-01'), esfera, ente, aliquota: dec(aliq), tipoAliquota: 'REFERENCIA',
  ...extra,
});
export const classe = (codigo: string, extra: Partial<ClassificacaoTributariaRegistro> = {}): ClassificacaoTributariaRegistro => ({
  ...base(`cc-${codigo}`, '2026-01-01'), codigo, cst: '000', descricao: `Classe ${codigo}`, tipoTratamento: 'PADRAO',
  percentualReducaoIbs: dec(0), percentualReducaoCbs: dec(0), regimeEspecifico: null,
  permiteCashback: false, permiteCreditoPresumido: false, mantemCredito: true, exigeInformacaoAdicional: false,
  ...extra,
});
export const seletivoRegra = (ncmPrefixo: string, adValorem: string, extra: Partial<ImpostoSeletivoRegistro> = {}): ImpostoSeletivoRegistro => ({
  ...base(`is-${ncmPrefixo}`, '2027-01-01'), ncmPrefixo, nbsPrefixo: '', descricao: 'Bem sujeito ao IS (teste)',
  aliquotaAdValorem: dec(adValorem), aliquotaEspecifica: null, unidadeMedida: null, incideNaImportacao: true, incideNaExportacao: false,
  ...extra,
});
export const cronograma = (ano: number, extra: Partial<CronogramaTransicaoRegistro> = {}): CronogramaTransicaoRegistro => {
  const z = new Decimal(0);
  return {
    ...base(`cron-${ano}`, `${ano}-01-01`, `${ano}-12-31`), ano,
    fatorReducaoIcms: z, fatorReducaoIss: z, fatorReducaoPis: z, fatorReducaoCofins: z, fatorReducaoIpi: z,
    escalonamentoCbs: z, escalonamentoIbs: z, escalonamentoIs: z, periodoTeste: false, compensavelComTributosAntigos: false, observacoes: null,
    ...extra,
  };
};
