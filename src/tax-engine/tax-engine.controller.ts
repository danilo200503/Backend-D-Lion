import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-request.interface';
import { ControllerResponse } from '../common/interceptors/response-transform.interceptor';
import { buildResponse } from '../common/utils/response.util';
import { UsersService } from '../users/users.service';
import { DocumentoFiscalInput } from './contracts/documento-fiscal.input';
import { ApuracaoConsumoQueryDto, CalcularDocumentoDto, CalcularRetencaoDto } from './dto/tax-engine.dto';
import { TaxEngineService } from './tax-engine.service';

@ApiTags('Tax Engine')
@ApiBearerAuth()
@Controller('tax-engine')
export class TaxEngineController {
  constructor(
    private readonly service: TaxEngineService,
    private readonly usersService: UsersService,
  ) {}

  @Post('documentos/calcular')
  @ApiOperation({ summary: 'Calcula um documento fiscal (legislação atual + Reforma) e devolve a Memória de Cálculo' })
  async calcularDocumento(@CurrentUser() currentUser: AuthenticatedUser, @Body() dto: CalcularDocumentoDto): Promise<ControllerResponse<unknown>> {
    const u = await this.usersService.findById(currentUser.id);
    const r = await this.service.calcularDocumento(u.companyId, u.id, { clienteId: dto.clienteId, direcao: dto.direcao, documento: dto.documento as unknown as DocumentoFiscalInput, persistir: dto.persistir });
    return buildResponse(r, dto.persistir ? 'Documento calculado e registrado.' : 'Documento calculado (simulação).');
  }

  @Get('apuracao')
  @ApiOperation({ summary: 'Apuração mensal de consumo: Sistema Atual, Reforma (CBS/IBS/IS) e Visão Consolidada' })
  async apuracao(@CurrentUser() currentUser: AuthenticatedUser, @Query() q: ApuracaoConsumoQueryDto): Promise<ControllerResponse<unknown>> {
    const u = await this.usersService.findById(currentUser.id);
    return buildResponse(await this.service.apurarCompetencia(u.companyId, q), 'Apuração calculada.');
  }

  @Post('retencoes/calcular')
  @ApiOperation({ summary: 'Calcula retenções na fonte (IRRF, CSRF, INSS, ISS) para prestador ou tomador' })
  async retencoes(@Body() dto: CalcularRetencaoDto): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.calcularRetencao({ ...dto.entrada, direcao: dto.direcao }), 'Retenções calculadas.');
  }

  @Get('carteiras')
  @ApiOperation({ summary: 'Saldos credores isolados (ICMS, PIS/COFINS, CBS, IBS)' })
  async carteiras(@CurrentUser() currentUser: AuthenticatedUser, @Query('clienteId') clienteId: string): Promise<ControllerResponse<unknown>> {
    const u = await this.usersService.findById(currentUser.id);
    return buildResponse(await this.service.listarCarteiras(u.companyId, clienteId), 'Carteiras listadas.');
  }
}
