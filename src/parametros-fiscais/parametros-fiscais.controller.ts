import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { Role } from '../common/enums/role.enum';
import { AuthenticatedUser } from '../common/interfaces/authenticated-request.interface';
import { ControllerResponse } from '../common/interceptors/response-transform.interceptor';
import { buildResponse } from '../common/utils/response.util';
import { UsersService } from '../users/users.service';
import { CriarParametroFiscalDto } from './dto/criar-parametro-fiscal.dto';
import { ParametrosFiscaisService } from './parametros-fiscais.service';

@ApiTags('Parâmetros fiscais')
@ApiBearerAuth()
@Controller('parametros-fiscais')
export class ParametrosFiscaisController {
  constructor(
    private readonly service: ParametrosFiscaisService,
    private readonly usersService: UsersService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Lista as versões das tabelas fiscais (opcionalmente por chave)' })
  async listar(@Query('chave') chave?: string): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.listar(chave), 'Parâmetros listados com sucesso.');
  }

  @Get('vigente/:chave')
  @ApiOperation({ summary: 'Retorna a versão vigente de uma tabela em uma competência (AAAA-MM)' })
  async vigente(
    @Param('chave') chave: string,
    @Query('competencia') competencia: string,
  ): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.obterVigente(chave, competencia), 'Parâmetro vigente encontrado.');
  }

  @Post()
  @Roles(Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Cria uma nova versão de uma tabela fiscal (encerra a anterior)' })
  async criar(@Body() dto: CriarParametroFiscalDto): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.criarVersao(dto), 'Nova versão criada. Aguarda conferência.');
  }

  @Post(':id/conferir')
  @Roles(Role.ADMIN, Role.ACCOUNTANT)
  @ApiOperation({ summary: 'Marca uma versão como conferida pelo usuário logado' })
  async conferir(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ControllerResponse<unknown>> {
    const usuario = await this.usersService.findById(currentUser.id);
    return buildResponse(await this.service.marcarConferido(id, usuario.nome), 'Versão marcada como conferida.');
  }
}
