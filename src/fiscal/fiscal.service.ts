import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { readFile } from 'fs/promises';
import { PrismaService } from '../database/prisma.service';
import { DadosNfeExtraidos, extrairDadosNfe } from './utils/nfe-xml-parser';
import { extrairDadosCsv } from './utils/nfe-csv-parser';

@Injectable()
export class FiscalService {
  private readonly logger = new Logger(FiscalService.name);

  constructor(private readonly prisma: PrismaService) {}

  async processarUpload(companyId: string, uploadedById: string, file: Express.Multer.File) {
    try {
      const conteudo = await readFile(file.path, 'utf-8');
      const listaDeDados = extrairDadosNfe(conteudo);

      const documentos = [];
      for (const [indice, dados] of listaDeDados.entries()) {
        const nomeArquivo =
          listaDeDados.length > 1 ? `${file.originalname} (nota ${indice + 1} de ${listaDeDados.length})` : file.originalname;

        const documento = await this.criarDocumento(companyId, uploadedById, nomeArquivo, file.path, dados);

        documentos.push(documento);
      }

      return documentos;
    } catch (error) {
      const mensagem = error instanceof Error ? error.message : 'Falha desconhecida ao processar o XML.';
      this.logger.warn(`Falha ao processar XML fiscal ${file.originalname}: ${mensagem}`);

      const documento = await this.prisma.fiscalDocument.create({
        data: {
          companyId,
          uploadedById,
          nomeArquivo: file.originalname,
          caminhoArquivo: file.path,
          status: 'ERRO',
          mensagemErro: mensagem,
          erros: [mensagem] as unknown as object,
        },
      });

      return [documento];
    }
  }


  private criarDocumento(companyId: string, uploadedById: string, nomeArquivo: string, caminhoArquivo: string, dados: DadosNfeExtraidos) {
    return this.prisma.fiscalDocument.create({
      data: {
        companyId,
        uploadedById,
        nomeArquivo,
        caminhoArquivo,
        status: 'CONCLUIDO',
        tipoDocumento: dados.tipoDocumento,
        empresa: dados.empresa,
        cnpj: dados.cnpj,
        numeroNota: dados.numeroNota,
        serie: dados.serie,
        chaveAcesso: dados.chaveAcesso,
        dataEmissao: dados.dataEmissao ? new Date(dados.dataEmissao) : undefined,
        destinatario: dados.destinatario,
        destinatarioCnpj: dados.destinatarioCnpj,
        destinatarioUf: dados.destinatarioUf,
        municipio: dados.municipio,
        uf: dados.uf,
        indicadorIE: dados.indicadorIE,
        valorTotal: dados.valorTotal,
        impostos: dados.impostos as unknown as object,
        itens: dados.itens as unknown as object,
        alertas: dados.alertas as unknown as object,
        erros: [],
        recomendacoes: [],
      },
    });
  }

  /** Importa notas de um CSV (uma linha por item ou uma linha por nota). Linhas problemáticas viram avisos. */
  async processarCsv(companyId: string, uploadedById: string, file: Express.Multer.File) {
    const conteudo = await readFile(file.path, 'utf-8');
    let resultado;
    try {
      resultado = extrairDadosCsv(conteudo);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Não foi possível ler o CSV.');
    }
    const documentos = [];
    for (const [indice, dados] of resultado.notas.entries()) {
      const nomeArquivo = resultado.notas.length > 1 ? `${file.originalname} (nota ${indice + 1} de ${resultado.notas.length})` : file.originalname;
      documentos.push(await this.criarDocumento(companyId, uploadedById, nomeArquivo, file.path, dados));
    }
    return { documentos, avisos: resultado.avisos };
  }

  async listarPorEmpresa(companyId: string) {
    return this.prisma.fiscalDocument.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async buscarPorId(companyId: string, id: string) {
    const documento = await this.prisma.fiscalDocument.findFirst({
      where: { id, companyId },
    });

    if (!documento) {
      throw new NotFoundException('Documento fiscal não encontrado.');
    }

    return documento;
  }

    async salvarResultadoAnalise(
    companyId: string,
    documentoId: string,
    resultado: { score: number; classificacao: string; erros: unknown[]; totalErros: number }
  ) {
    await this.buscarPorId(companyId, documentoId); 

    await this.prisma.fiscalDocument.update({
      where: { id: documentoId },
      data: {
        scoreFiscal: resultado.score,
        classificacao: resultado.classificacao,
        erros: resultado.erros as unknown as object,
      },
    });

    return this.prisma.fiscalAnalysis.create({
      data: {
        documentId: documentoId,
        companyId,
        scoreFiscal: resultado.score,
        classificacao: resultado.classificacao,
        erros: resultado.erros as unknown as object,
        totalErros: resultado.totalErros,
      },
    });
  }

    async listarHistoricoAnalises(companyId: string) {
    return this.prisma.fiscalAnalysis.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      include: { document: true },
    });
  }
}
