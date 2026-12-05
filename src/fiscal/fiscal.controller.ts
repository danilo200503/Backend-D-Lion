import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-request.interface';
import { buildResponse } from '../common/utils/response.util';
import { ControllerResponse } from '../common/interceptors/response-transform.interceptor';
import { UsersService } from '../users/users.service';
import { FiscalService } from './fiscal.service';
import { fiscalCsvUploadOptions, fiscalXmlUploadOptions } from './config/fiscal-multer.config';
import { FiscalDocumentResponseDto } from './dto/fiscal-document-response.dto';

@ApiTags('Fiscal')
@ApiBearerAuth()
@Controller('fiscal')
export class FiscalController {
  constructor(
    private readonly fiscalService: FiscalService,
    private readonly usersService: UsersService,
  ) {}

  @Post('upload-xml')
  @UseInterceptors(FileInterceptor('arquivo', fiscalXmlUploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Envia um arquivo XML (pode conter uma ou várias notas agrupadas)' })
  @ApiResponse({ status: 201, description: 'Documento(s) recebido(s) e processado(s).', type: [FiscalDocumentResponseDto] })
  @ApiResponse({ status: 400, description: 'Arquivo ausente ou em formato inválido.' })
  async uploadXml(
    @CurrentUser() currentUser: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
    @Body('clienteId') clienteId?: string,
  ): Promise<ControllerResponse<FiscalDocumentResponseDto[]>> {
    if (!file) {
      throw new BadRequestException('Nenhum arquivo XML foi enviado. Utilize o campo "arquivo".');
    }

    const usuario = await this.usersService.findById(currentUser.id);
    const documentos = await this.fiscalService.processarUpload(usuario.companyId, usuario.id, file, clienteId || undefined);

    const mensagem =
      documentos.length > 1
        ? `${documentos.length} notas encontradas no arquivo e processadas com sucesso.`
        : 'Documento fiscal processado com sucesso.';

    return buildResponse(documentos as unknown as FiscalDocumentResponseDto[], mensagem);
  }

  @Post('upload-csv')
  @UseInterceptors(FileInterceptor('arquivo', fiscalCsvUploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Importa notas fiscais de um arquivo CSV (uma linha por item ou por nota)' })
  @ApiResponse({ status: 201, description: 'Notas importadas. Linhas ignoradas vêm em "avisos".' })
  @ApiResponse({ status: 400, description: 'Arquivo ausente ou CSV inválido.' })
  async uploadCsv(
    @CurrentUser() currentUser: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File,
    @Body('clienteId') clienteId?: string,
    @Body('mapeamento') mapeamentoBruto?: string,
    @Body('linhaCabecalho') linhaCabecalho?: string,
  ): Promise<ControllerResponse<unknown>> {
    if (!file) {
      throw new BadRequestException('Nenhum arquivo CSV foi enviado. Utilize o campo "arquivo".');
    }
    const usuario = await this.usersService.findById(currentUser.id);
    const resultado = await this.fiscalService.processarCsv(usuario.companyId, usuario.id, file, clienteId || undefined, {
      mapeamento: this.lerMapeamento(mapeamentoBruto),
      linhaCabecalho: linhaCabecalho ? Number(linhaCabecalho) || undefined : undefined,
    });
    const n = resultado.documentos.length;
    return buildResponse(resultado, `${n} nota${n === 1 ? '' : 's'} importada${n === 1 ? '' : 's'} do CSV.`);
  }

  @Post('csv/analisar')
  @UseInterceptors(FileInterceptor('arquivo', fiscalCsvUploadOptions))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Lê um CSV fora do padrão e sugere o mapeamento de colunas (não grava nada)' })
  @ApiResponse({ status: 201, description: 'Colunas, amostra e sugestão de mapeamento.' })
  async analisarCsv(
    @UploadedFile() file: Express.Multer.File,
    @Body('linhaCabecalho') linhaCabecalho?: string,
  ): Promise<ControllerResponse<unknown>> {
    if (!file) throw new BadRequestException('Nenhum arquivo foi enviado. Utilize o campo "arquivo".');
    const analise = await this.fiscalService.analisarCsvParaMapeamento(file, linhaCabecalho ? Number(linhaCabecalho) || undefined : undefined);
    return buildResponse(analise, 'Arquivo analisado.');
  }

  private lerMapeamento(bruto?: string): Record<string, string> | undefined {
    if (!bruto) return undefined;
    try {
      const obj = JSON.parse(bruto);
      if (!obj || typeof obj !== 'object' || Array.isArray(obj)) throw new Error();
      return Object.fromEntries(Object.entries(obj).filter(([, v]) => typeof v === 'string' && v)) as Record<string, string>;
    } catch {
      throw new BadRequestException('Mapeamento de colunas inválido.');
    }
  }

  @Get()
  @ApiOperation({ summary: 'Lista os documentos fiscais enviados pela empresa do usuário logado' })
  @ApiResponse({ status: 200, description: 'Lista retornada com sucesso.', type: [FiscalDocumentResponseDto] })
  async listar(
    @CurrentUser() currentUser: AuthenticatedUser,
  ): Promise<ControllerResponse<FiscalDocumentResponseDto[]>> {
    const usuario = await this.usersService.findById(currentUser.id);
    const documentos = await this.fiscalService.listarPorEmpresa(usuario.companyId);
    return buildResponse(documentos as unknown as FiscalDocumentResponseDto[], 'Documentos fiscais listados com sucesso.');
  }

  @Get('historico/analises')
  @ApiOperation({ summary: 'Lista o histórico de análises de IA já executadas pela empresa do usuário logado' })
  @ApiResponse({ status: 200, description: 'Histórico retornado com sucesso.' })
  async listarHistorico(@CurrentUser() currentUser: AuthenticatedUser): Promise<ControllerResponse<unknown[]>> {
    const usuario = await this.usersService.findById(currentUser.id);
    const historico = await this.fiscalService.listarHistoricoAnalises(usuario.companyId);
    return buildResponse(historico, 'Histórico de análises listado com sucesso.');
  }

  @Get(':id')
  @ApiOperation({ summary: 'Retorna a análise fiscal de um documento específico' })
  @ApiResponse({ status: 200, description: 'Documento retornado com sucesso.', type: FiscalDocumentResponseDto })
  @ApiResponse({ status: 404, description: 'Documento não encontrado.' })
  async buscarPorId(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ControllerResponse<FiscalDocumentResponseDto>> {
    const usuario = await this.usersService.findById(currentUser.id);
    const documento = await this.fiscalService.buscarPorId(usuario.companyId, id);
    return buildResponse(documento as unknown as FiscalDocumentResponseDto, 'Documento fiscal obtido com sucesso.');
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Exclui um documento fiscal enviado (XML/CSV), suas análises e o arquivo' })
  @ApiResponse({ status: 200, description: 'Documento excluído.' })
  @ApiResponse({ status: 404, description: 'Documento não encontrado.' })
  async excluir(@CurrentUser() currentUser: AuthenticatedUser, @Param('id') id: string): Promise<ControllerResponse<null>> {
    const usuario = await this.usersService.findById(currentUser.id);
    await this.fiscalService.excluir(usuario.companyId, id);
    return buildResponse(null, 'Documento excluído com sucesso.');
  }
}
