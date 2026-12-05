import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-request.interface';
import { buildResponse } from '../common/utils/response.util';
import { ControllerResponse } from '../common/interceptors/response-transform.interceptor';
import { UsersService } from '../users/users.service';
import { AtualizarStatusRecebimentoDto } from './dto/atualizar-status.dto';
import { CriarRecebimentoAntecipadoDto } from './dto/criar-recebimento-antecipado.dto';
import { RecebimentosAntecipadosService } from './recebimentos-antecipados.service';

@ApiTags('Recebimentos antecipados')
@ApiBearerAuth()
@Controller('recebimentos-antecipados')
export class RecebimentosAntecipadosController {
  constructor(
    private readonly service: RecebimentosAntecipadosService,
    private readonly usersService: UsersService,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Registra um recebimento antecipado (adiantamento de cliente)' })
  async criar(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Body() dto: CriarRecebimentoAntecipadoDto,
  ): Promise<ControllerResponse<unknown>> {
    const usuario = await this.usersService.findById(currentUser.id);
    return buildResponse(await this.service.criar(usuario.companyId, usuario.id, dto), 'Recebimento antecipado registrado.');
  }

  @Get()
  @ApiOperation({ summary: 'Lista os recebimentos antecipados da empresa' })
  async listar(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Query('clienteId') clienteId?: string,
    @Query('status') status?: string,
  ): Promise<ControllerResponse<unknown>> {
    const usuario = await this.usersService.findById(currentUser.id);
    return buildResponse(await this.service.listar(usuario.companyId, { clienteId, status }), 'Recebimentos listados com sucesso.');
  }

  @Patch(':id/status')
  @ApiOperation({ summary: 'Altera o status (a reconhecer, reconhecido, cancelado)' })
  async atualizarStatus(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AtualizarStatusRecebimentoDto,
  ): Promise<ControllerResponse<unknown>> {
    const usuario = await this.usersService.findById(currentUser.id);
    return buildResponse(await this.service.atualizarStatus(usuario.companyId, id, dto.status), 'Status atualizado.');
  }

  @Delete(':id')
  @ApiOperation({ summary: 'Exclui um recebimento antecipado' })
  async remover(
    @CurrentUser() currentUser: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ControllerResponse<unknown>> {
    const usuario = await this.usersService.findById(currentUser.id);
    await this.service.remover(usuario.companyId, id);
    return buildResponse({ removido: true }, 'Recebimento excluído.');
  }
}
