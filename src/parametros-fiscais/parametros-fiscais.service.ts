import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { Prisma } from '@prisma/client';
import { PARAMETROS_PADRAO } from './parametros-fiscais.defaults';
import { CriarParametroFiscalDto } from './dto/criar-parametro-fiscal.dto';

export interface VersaoParametro {
  chave: string;
  vigenciaInicio: Date;
  vigenciaFim: Date | null;
  dados: unknown;
  fonte: string;
  statusConferencia: string;
}

export interface ParametroResolvido<T = unknown> {
  dados: T;
  fonte: string;
  vigenciaInicio: Date;
  statusConferencia: string;
  origem: 'BANCO' | 'PADRAO_DO_CODIGO';
}

/** Último dia (UTC) da competência AAAA-MM. */
export function fimDaCompetencia(competencia: string): Date {
  const [ano, mes] = competencia.split('-').map(Number);
  return new Date(Date.UTC(ano, mes, 0, 23, 59, 59));
}

/** Escolhe a versão vigente na data: a de maior início que já começou e ainda não terminou. */
export function selecionarVigente<T extends { vigenciaInicio: Date; vigenciaFim: Date | null }>(
  versoes: T[],
  data: Date,
): T | undefined {
  return versoes
    .filter((v) => v.vigenciaInicio <= data && (v.vigenciaFim === null || v.vigenciaFim >= data))
    .sort((a, b) => b.vigenciaInicio.getTime() - a.vigenciaInicio.getTime())[0];
}

@Injectable()
export class ParametrosFiscaisService {
  constructor(private readonly prisma: PrismaService) {}

  /** Parâmetro vigente na competência (usa a data do último dia do mês). */
  async obterVigente<T = unknown>(chave: string, competencia: string): Promise<ParametroResolvido<T>> {
    const data = fimDaCompetencia(competencia);
    const versoes = await this.prisma.parametroFiscal.findMany({ where: { chave } });
    const doBanco = selecionarVigente(versoes as VersaoParametro[], data);
    if (doBanco) {
      return {
        dados: doBanco.dados as T,
        fonte: doBanco.fonte,
        vigenciaInicio: doBanco.vigenciaInicio,
        statusConferencia: doBanco.statusConferencia,
        origem: 'BANCO',
      };
    }

    const padrao = PARAMETROS_PADRAO.filter((p) => p.chave === chave).map((p) => ({
      vigenciaInicio: new Date(`${p.vigenciaInicio}T00:00:00Z`),
      vigenciaFim: null,
      p,
    }));
    const escolhido = selecionarVigente(padrao, data);
    if (!escolhido) {
      throw new BadRequestException(`Não há parâmetro fiscal "${chave}" vigente na competência ${competencia}.`);
    }
    return {
      dados: escolhido.p.dados as T,
      fonte: escolhido.p.fonte,
      vigenciaInicio: escolhido.vigenciaInicio,
      statusConferencia: 'PENDENTE',
      origem: 'PADRAO_DO_CODIGO',
    };
  }

  /** Versões do banco + padrões do código que ainda não foram gravadas (sem id, status PENDENTE). */
  async listar(chave?: string) {
    const doBanco = await this.prisma.parametroFiscal.findMany({
      where: chave ? { chave } : {},
      orderBy: [{ chave: 'asc' }, { vigenciaInicio: 'desc' }],
    });
    const padroes = PARAMETROS_PADRAO.filter((p) => !chave || p.chave === chave)
      .filter((p) => !doBanco.some((v) => v.chave === p.chave && v.vigenciaInicio.getTime() === new Date(`${p.vigenciaInicio}T00:00:00Z`).getTime()))
      .map((p) => ({
        id: null,
        chave: p.chave,
        vigenciaInicio: new Date(`${p.vigenciaInicio}T00:00:00Z`),
        vigenciaFim: null,
        dados: p.dados,
        fonte: p.fonte,
        statusConferencia: 'PENDENTE',
        origem: 'PADRAO_DO_CODIGO' as const,
      }));
    return [...doBanco.map((v) => ({ ...v, origem: 'BANCO' as const })), ...padroes];
  }

  /** Cria nova versão e encerra a anterior no dia anterior ao novo início. */
  async criarVersao(dto: CriarParametroFiscalDto) {
    const inicio = new Date(`${dto.vigenciaInicio}T00:00:00Z`);
    const existentes = await this.prisma.parametroFiscal.findMany({ where: { chave: dto.chave } });

    if (existentes.some((e) => e.vigenciaInicio.getTime() === inicio.getTime())) {
      throw new BadRequestException('Já existe uma versão dessa tabela com essa data de início.');
    }

    const abertaAnterior = existentes
      .filter((e) => e.vigenciaInicio < inicio && e.vigenciaFim === null)
      .sort((a, b) => b.vigenciaInicio.getTime() - a.vigenciaInicio.getTime())[0];

    const operacoes = [];
    if (abertaAnterior) {
      operacoes.push(
        this.prisma.parametroFiscal.update({
          where: { id: abertaAnterior.id },
          data: { vigenciaFim: new Date(inicio.getTime() - 1000) },
        }),
      );
    }
    operacoes.push(
      this.prisma.parametroFiscal.create({
        data: {
          chave: dto.chave,
          vigenciaInicio: inicio,
          dados: dto.dados as unknown as Prisma.InputJsonObject,
          fonte: dto.fonte,
          statusConferencia: 'PENDENTE',
        },
      }),
    );
    const resultados = await this.prisma.$transaction(operacoes);
    return resultados[resultados.length - 1];
  }

  async marcarConferido(id: string, conferidoPor: string) {
    return this.prisma.parametroFiscal.update({
      where: { id },
      data: { statusConferencia: 'CONFERIDO', conferidoPor, conferidoEm: new Date() },
    });
  }
}
