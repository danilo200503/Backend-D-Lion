import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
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
import { StatusConferencia } from '../contracts/tipos-comuns';
import { dec } from '../utils/decimal.util';
import { apenasDigitos, escolherMaisEspecifica, normalizarCodigoServico } from '../utils/especificidade.util';
import { filtroVigencia, maisRecenteVigente } from '../utils/vigencia.util';

type Vig = { vigenciaInicio: Date; vigenciaFim: Date | null };

const status = (s: string): StatusConferencia => (s === 'CONFERIDO' ? 'CONFERIDO' : 'PENDENTE');

/**
 * Lê as tabelas `tx_*` e devolve a regra vigente na data do fato gerador.
 * Somente leitura: carga e conferência das tabelas ficam fora do motor.
 */
@Injectable()
export class RegrasFiscaisPrismaRepository implements RegrasFiscaisRepositorio {
  constructor(private readonly prisma: PrismaService) {}

  async icms(data: Date, p: { tipoOperacao: 'INTERNA' | 'INTERESTADUAL'; ufOrigem: string; ufDestino?: string; ncm?: string; cest?: string }): Promise<RegraIcmsRegistro | null> {
    const linhas = await this.prisma.regraIcms.findMany({
      where: {
        tipoOperacao: p.tipoOperacao,
        ufOrigem: p.ufOrigem,
        ufDestino: p.tipoOperacao === 'INTERNA' ? '' : (p.ufDestino ?? ''),
        ...filtroVigencia(data),
      },
    });
    const r = escolherMaisEspecifica(linhas, p.ncm, p.cest);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      tipoOperacao: r.tipoOperacao === 'INTERESTADUAL' ? 'INTERESTADUAL' : 'INTERNA',
      ufOrigem: r.ufOrigem,
      ufDestino: r.ufDestino,
      ncmPrefixo: r.ncmPrefixo,
      cest: r.cest,
      aliquotaNominal: dec(r.aliquotaNominal),
      aliquotaFcp: dec(r.aliquotaFcp),
      percentualReducaoBase: dec(r.percentualReducaoBase),
      observacoes: r.observacoes,
    };
  }

  async st(data: Date, p: { ufOrigem?: string; ufDestino: string; ncm: string; cest?: string }): Promise<RegraStRegistro | null> {
    const linhas = await this.prisma.regraSubstituicaoTributaria.findMany({
      where: { ufDestino: p.ufDestino, ufOrigem: { in: ['', p.ufOrigem ?? ''] }, ...filtroVigencia(data) },
    });
    const r = escolherMaisEspecifica(linhas, p.ncm, p.cest);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      ufOrigem: r.ufOrigem,
      ufDestino: r.ufDestino,
      ncmPrefixo: r.ncmPrefixo,
      cest: r.cest,
      mvaOriginal: dec(r.mvaOriginal),
      mvaAjustadoInter: r.mvaAjustadoInter === null ? null : dec(r.mvaAjustadoInter),
      aliquotaIcmsSt: r.aliquotaIcmsSt === null ? null : dec(r.aliquotaIcmsSt),
      percentualReducaoBaseSt: dec(r.percentualReducaoBaseSt),
      protocolo: r.protocolo,
    };
  }

  async ipi(data: Date, p: { ncm: string; ex?: string }): Promise<AliquotaIpiRegistro | null> {
    const ncm = apenasDigitos(p.ncm);
    const linhas = await this.prisma.aliquotaIpi.findMany({ where: { ncm, ...filtroVigencia(data) } });
    const doEx = p.ex ? linhas.filter((l) => l.ex === p.ex) : [];
    const r = maisRecenteVigente(doEx.length > 0 ? doEx : linhas.filter((l) => l.ex === ''), data);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      ncm: r.ncm,
      ex: r.ex,
      descricao: r.descricao,
      naoTributado: r.naoTributado,
      aliquota: dec(r.aliquota),
    };
  }

  async pisCofins(data: Date, p: { regime: 'CUMULATIVO' | 'NAO_CUMULATIVO'; ncm?: string; cstPis?: string; cstCofins?: string }): Promise<RegraPisCofinsRegistro | null> {
    const linhas = await this.prisma.regraPisCofins.findMany({ where: { regime: p.regime, ...filtroVigencia(data) } });
    // CST informado: as regras com CST preenchido só valem se casarem; regras sem CST valem para qualquer.
    const compativeis = linhas.filter(
      (l) => (l.cstPis === '' || l.cstPis === (p.cstPis ?? '')) && (l.cstCofins === '' || l.cstCofins === (p.cstCofins ?? '')),
    );
    const r = escolherMaisEspecifica(compativeis, p.ncm);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      regime: r.regime === 'CUMULATIVO' ? 'CUMULATIVO' : 'NAO_CUMULATIVO',
      ncmPrefixo: r.ncmPrefixo,
      cstPis: r.cstPis,
      cstCofins: r.cstCofins,
      aliquotaPis: dec(r.aliquotaPis),
      aliquotaCofins: dec(r.aliquotaCofins),
      monofasico: r.monofasico,
      aliquotaPorUnidadePis: r.aliquotaPorUnidadePis === null ? null : dec(r.aliquotaPorUnidadePis),
      aliquotaPorUnidadeCofins: r.aliquotaPorUnidadeCofins === null ? null : dec(r.aliquotaPorUnidadeCofins),
    };
  }

  async iss(data: Date, p: { municipioIbge: string; codigoServico: string }): Promise<AliquotaIssRegistro | null> {
    const codigo = normalizarCodigoServico(p.codigoServico);
    const linhas = await this.prisma.aliquotaIss.findMany({
      where: { municipioIbge: apenasDigitos(p.municipioIbge), ...filtroVigencia(data) },
    });
    const r = maisRecenteVigente(
      linhas.filter((l) => normalizarCodigoServico(l.codigoServico) === codigo),
      data,
    );
    if (!r) return null;
    const local = r.localIncidencia === 'TOMADOR' || r.localIncidencia === 'EXECUCAO' ? r.localIncidencia : 'PRESTADOR';
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      municipioIbge: r.municipioIbge,
      codigoServico: r.codigoServico,
      aliquota: dec(r.aliquota),
      retencaoObrigatoria: r.retencaoObrigatoria,
      localIncidencia: local,
      percentualReducaoBase: dec(r.percentualReducaoBase),
    };
  }

  async aliquotaReforma(data: Date, p: { esfera: EsferaReforma; ente: string }): Promise<AliquotaReformaRegistro | null> {
    const linhas = await this.prisma.aliquotaReferenciaReforma.findMany({
      where: { esfera: p.esfera, ente: p.ente, ...filtroVigencia(data) },
    });
    // Alíquota fixada pelo ente prevalece sobre teste e referência.
    const peso = (t: string): number => (t === 'FIXADA_ENTE' ? 3 : t === 'TESTE' ? 2 : 1);
    const ordenadas = [...linhas].sort((a, b) => peso(b.tipoAliquota) - peso(a.tipoAliquota) || b.vigenciaInicio.getTime() - a.vigenciaInicio.getTime());
    const r = ordenadas[0];
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      esfera: p.esfera,
      ente: r.ente,
      aliquota: dec(r.aliquota),
      tipoAliquota: r.tipoAliquota === 'FIXADA_ENTE' ? 'FIXADA_ENTE' : r.tipoAliquota === 'TESTE' ? 'TESTE' : 'REFERENCIA',
    };
  }

  async classificacaoTributaria(data: Date, codigo: string): Promise<ClassificacaoTributariaRegistro | null> {
    const linhas = await this.prisma.classificacaoTributaria.findMany({ where: { codigo: apenasDigitos(codigo), ...filtroVigencia(data) } });
    const r = maisRecenteVigente<(typeof linhas)[number] & Vig>(linhas, data);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      codigo: r.codigo,
      cst: r.cst,
      descricao: r.descricao,
      tipoTratamento: r.tipoTratamento,
      percentualReducaoIbs: dec(r.percentualReducaoIbs),
      percentualReducaoCbs: dec(r.percentualReducaoCbs),
      regimeEspecifico: r.regimeEspecifico,
      permiteCashback: r.permiteCashback,
      permiteCreditoPresumido: r.permiteCreditoPresumido,
      mantemCredito: r.mantemCredito,
      exigeInformacaoAdicional: r.exigeInformacaoAdicional,
    };
  }

  async impostoSeletivo(data: Date, p: { ncm?: string; nbs?: string }): Promise<ImpostoSeletivoRegistro | null> {
    const linhas = await this.prisma.regraImpostoSeletivo.findMany({ where: { ...filtroVigencia(data) } });
    const nbs = apenasDigitos(p.nbs);
    const porNbs = nbs === '' ? [] : linhas.filter((l) => l.nbsPrefixo !== '' && nbs.startsWith(apenasDigitos(l.nbsPrefixo)));
    const porNcm = escolherMaisEspecifica(
      linhas.filter((l) => l.nbsPrefixo === '' && l.ncmPrefixo !== ''),
      p.ncm,
    );
    const r = porNcm ?? maisRecenteVigente(porNbs, data);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      ncmPrefixo: r.ncmPrefixo,
      nbsPrefixo: r.nbsPrefixo,
      descricao: r.descricao,
      aliquotaAdValorem: dec(r.aliquotaAdValorem),
      aliquotaEspecifica: r.aliquotaEspecifica === null ? null : dec(r.aliquotaEspecifica),
      unidadeMedida: r.unidadeMedida,
      incideNaImportacao: r.incideNaImportacao,
      incideNaExportacao: r.incideNaExportacao,
    };
  }

  async cronogramaTransicao(data: Date): Promise<CronogramaTransicaoRegistro | null> {
    const linhas = await this.prisma.cronogramaTransicao.findMany({ where: { ...filtroVigencia(data) } });
    const r = maisRecenteVigente<(typeof linhas)[number] & Vig>(linhas, data);
    if (!r) return null;
    return {
      id: r.id,
      vigenciaInicio: r.vigenciaInicio,
      vigenciaFim: r.vigenciaFim,
      baseLegal: r.baseLegal,
      statusConferencia: status(r.statusConferencia),
      ano: r.ano,
      fatorReducaoIcms: dec(r.fatorReducaoIcms),
      fatorReducaoIss: dec(r.fatorReducaoIss),
      fatorReducaoPis: dec(r.fatorReducaoPis),
      fatorReducaoCofins: dec(r.fatorReducaoCofins),
      fatorReducaoIpi: dec(r.fatorReducaoIpi),
      escalonamentoCbs: dec(r.escalonamentoCbs),
      escalonamentoIbs: dec(r.escalonamentoIbs),
      escalonamentoIs: dec(r.escalonamentoIs),
      periodoTeste: r.periodoTeste,
      compensavelComTributosAntigos: r.compensavelComTributosAntigos,
      observacoes: r.observacoes,
    };
  }
}
