import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { readFile, unlink } from 'fs/promises';
import { PrismaService } from '../database/prisma.service';
import { DadosNfeExtraidos, extrairDadosNfe } from './utils/nfe-xml-parser';
import { analisarCsv, decodificarTexto, extrairDadosCsv, OpcoesCsv } from './utils/nfe-csv-parser';
import { identificarEmpresa, sugerirCadastro } from './utils/identificar-empresa.util';

@Injectable()
export class FiscalService {
  private readonly logger = new Logger(FiscalService.name);

  constructor(private readonly prisma: PrismaService) {}

  async processarUpload(companyId: string, uploadedById: string, file: Express.Multer.File, clienteId?: string) {
    const clienteValido = await this.validarCliente(companyId, clienteId, file);
    try {
      const conteudo = await readFile(file.path, 'utf-8');
      const listaDeDados = extrairDadosNfe(conteudo);

      const documentos = [];
      for (const [indice, dados] of listaDeDados.entries()) {
        const nomeArquivo =
          listaDeDados.length > 1 ? `${file.originalname} (nota ${indice + 1} de ${listaDeDados.length})` : file.originalname;

        const documento = await this.criarDocumento(companyId, uploadedById, nomeArquivo, file.path, dados, clienteValido);

        documentos.push(documento);
      }

      return this.enriquecer(companyId, documentos);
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
          clienteId: clienteValido,
          erros: [mensagem] as unknown as object,
        },
      });

      return this.enriquecer(companyId, [documento]);
    }
  }


  private criarDocumento(companyId: string, uploadedById: string, nomeArquivo: string, caminhoArquivo: string, dados: DadosNfeExtraidos, clienteId?: string) {
    return this.prisma.fiscalDocument.create({
      data: {
        companyId,
        uploadedById,
        nomeArquivo,
        caminhoArquivo,
        status: 'CONCLUIDO',
        clienteId,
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
  async processarCsv(companyId: string, uploadedById: string, file: Express.Multer.File, clienteId?: string, opcoes: OpcoesCsv = {}) {
    const clienteValido = await this.validarCliente(companyId, clienteId, file);
    const conteudo = decodificarTexto(await readFile(file.path));
    let resultado;
    try {
      resultado = extrairDadosCsv(conteudo, opcoes);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Não foi possível ler o CSV.');
    }
    const documentos = [];
    for (const [indice, dados] of resultado.notas.entries()) {
      const nomeArquivo = resultado.notas.length > 1 ? `${file.originalname} (nota ${indice + 1} de ${resultado.notas.length})` : file.originalname;
      documentos.push(await this.criarDocumento(companyId, uploadedById, nomeArquivo, file.path, dados, clienteValido));
    }
    return { documentos: await this.enriquecer(companyId, documentos), avisos: resultado.avisos };
  }

  /** Lê o CSV só para o usuário mapear as colunas; não grava nada e apaga o arquivo temporário. */
  async analisarCsvParaMapeamento(file: Express.Multer.File, linhaCabecalho?: number) {
    try {
      return analisarCsv(decodificarTexto(await readFile(file.path)), linhaCabecalho);
    } catch (error) {
      throw new BadRequestException(error instanceof Error ? error.message : 'Não foi possível ler o arquivo.');
    } finally {
      await unlink(file.path).catch(() => undefined);
    }
  }

  async listarPorEmpresa(companyId: string) {
    const documentos = await this.prisma.fiscalDocument.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
    });
    return this.enriquecer(companyId, documentos);
  }

  /** Garante que o cliente escolhido no envio pertence à empresa do usuário. */
  private async validarCliente(companyId: string, clienteId: string | undefined, file: Express.Multer.File): Promise<string> {
    const cliente = clienteId ? await this.prisma.cliente.findFirst({ where: { id: clienteId, companyId }, select: { id: true } }) : null;
    if (!cliente) {
      await unlink(file.path).catch(() => undefined); // não deixa arquivo órfão no disco
      throw new BadRequestException(clienteId ? 'A empresa selecionada não foi encontrada.' : 'Selecione a empresa a que o arquivo se refere antes de enviar.');
    }
    return cliente.id;
  }

  /** Acrescenta a cada documento a empresa (cliente) a que ele se refere — vale também para envios antigos. */
  private async enriquecer<T extends { cnpj?: string | null; destinatarioCnpj?: string | null; empresa?: string | null; destinatario?: string | null; clienteId?: string | null }>(
    companyId: string,
    documentos: T[],
  ) {
    const clientes = await this.prisma.cliente.findMany({
      where: { companyId },
      select: { id: true, nome: true, empresa: true, cpfCnpj: true },
    });
    return documentos.map((doc) => {
      const empresaIdentificada = identificarEmpresa(doc, clientes);
      return {
        ...doc,
        empresaIdentificada,
        sugestaoCadastro: empresaIdentificada ? null : sugerirCadastro(doc),
      };
    });
  }

  async buscarPorId(companyId: string, id: string) {
    const documento = await this.prisma.fiscalDocument.findFirst({
      where: { id, companyId },
    });

    if (!documento) {
      throw new NotFoundException('Documento fiscal não encontrado.');
    }

    const [enriquecido] = await this.enriquecer(companyId, [documento]);
    return enriquecido;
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
    const analises = await this.prisma.fiscalAnalysis.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      include: { document: true },
    });
    // Enriquece o documento de cada análise com a empresa identificada (para filtrar por empresa).
    const documentos = await this.enriquecer(companyId, analises.map((a) => a.document));
    return analises.map((a, i) => ({ ...a, document: documentos[i] }));
  }

  /** Exclui o documento, suas análises e, se nenhum outro documento usa o mesmo arquivo, o arquivo enviado. */
  async excluir(companyId: string, id: string): Promise<void> {
    const doc = await this.prisma.fiscalDocument.findFirst({ where: { id, companyId } });
    if (!doc) throw new NotFoundException('Documento fiscal não encontrado.');

    await this.prisma.$transaction([
      // Lançamentos continuam existindo, só perdem o vínculo com o documento excluído.
      this.prisma.lancamentoFiscal.updateMany({ where: { documentoFiscalId: id }, data: { documentoFiscalId: null } }),
      this.prisma.fiscalAnalysis.deleteMany({ where: { documentId: id } }),
      this.prisma.fiscalDocument.delete({ where: { id } }),
    ]);

    const aindaUsado = await this.prisma.fiscalDocument.count({ where: { caminhoArquivo: doc.caminhoArquivo } });
    if (aindaUsado === 0) {
      await unlink(doc.caminhoArquivo).catch((e) => this.logger.warn(`Arquivo não removido (${doc.caminhoArquivo}): ${e?.message ?? e}`));
    }
  }
}
