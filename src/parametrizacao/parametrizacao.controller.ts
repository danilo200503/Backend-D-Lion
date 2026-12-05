import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-request.interface';
import { buildResponse } from '../common/utils/response.util';
import { ControllerResponse } from '../common/interceptors/response-transform.interceptor';
import { UsersService } from '../users/users.service';
import { SalvarPerfilFiscalDto } from './dto/salvar-perfil-fiscal.dto';
import { ParametrizacaoService } from './parametrizacao.service';

@ApiTags('Parametrização das empresas')
@ApiBearerAuth()
@Controller('parametrizacao')
export class ParametrizacaoController {
  constructor(private readonly service: ParametrizacaoService, private readonly usersService: UsersService) {}

  private async companyId(u: AuthenticatedUser) {
    return (await this.usersService.findById(u.id)).companyId;
  }

  @Get()
  @ApiOperation({ summary: 'Lista as empresas e o status da parametrização fiscal de cada uma' })
  async listar(@CurrentUser() u: AuthenticatedUser): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.listar(await this.companyId(u)), 'Empresas listadas.');
  }

  @Get('cliente/:clienteId')
  @ApiOperation({ summary: 'Obtém a parametrização fiscal completa de uma empresa' })
  async obter(@CurrentUser() u: AuthenticatedUser, @Param('clienteId') clienteId: string): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.obter(await this.companyId(u), clienteId));
  }

  @Put('cliente/:clienteId')
  @ApiOperation({ summary: 'Salva a parametrização fiscal completa de uma empresa' })
  async salvar(
    @CurrentUser() u: AuthenticatedUser,
    @Param('clienteId') clienteId: string,
    @Body() dto: SalvarPerfilFiscalDto,
  ): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.salvar(await this.companyId(u), clienteId, dto), 'Parametrização salva.');
  }
}
