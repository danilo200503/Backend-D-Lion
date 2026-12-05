import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthenticatedUser } from '../common/interfaces/authenticated-request.interface';
import { buildResponse } from '../common/utils/response.util';
import { ControllerResponse } from '../common/interceptors/response-transform.interceptor';
import { UsersService } from '../users/users.service';
import { SalvarEmissorDto } from './dto/emissor.dto';
import { SalvarNotaRascunhoDto } from './dto/nota-rascunho.dto';
import { PreEmissaoService } from './pre-emissao.service';

@ApiTags('Pré-emissão de notas')
@ApiBearerAuth()
@Controller('pre-emissao')
export class PreEmissaoController {
  constructor(private readonly service: PreEmissaoService, private readonly usersService: UsersService) {}

  private async companyId(u: AuthenticatedUser) {
    return (await this.usersService.findById(u.id)).companyId;
  }

  @Get('emissor')
  @ApiOperation({ summary: 'Parametrização fiscal da empresa emissora' })
  async obterEmissor(@CurrentUser() u: AuthenticatedUser): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.obterEmissor(await this.companyId(u)));
  }

  @Put('emissor')
  @ApiOperation({ summary: 'Salva a parametrização fiscal da empresa emissora' })
  async salvarEmissor(@CurrentUser() u: AuthenticatedUser, @Body() dto: SalvarEmissorDto): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.salvarEmissor(await this.companyId(u), dto), 'Parametrização salva.');
  }

  @Post('rascunhos')
  @ApiOperation({ summary: 'Cria um rascunho de nota (sem validade fiscal)' })
  async criar(@CurrentUser() u: AuthenticatedUser, @Body() dto: SalvarNotaRascunhoDto): Promise<ControllerResponse<unknown>> {
    const usuario = await this.usersService.findById(u.id);
    return buildResponse(await this.service.criar(usuario.companyId, usuario.id, dto), 'Rascunho criado.');
  }

  @Get('rascunhos')
  async listar(@CurrentUser() u: AuthenticatedUser): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.listar(await this.companyId(u)), 'Rascunhos listados.');
  }

  @Get('rascunhos/:id')
  async buscar(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.buscar(await this.companyId(u), id));
  }

  @Put('rascunhos/:id')
  @ApiOperation({ summary: 'Edita o rascunho (zera a validação anterior)' })
  async atualizar(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string, @Body() dto: SalvarNotaRascunhoDto): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.atualizar(await this.companyId(u), id, dto), 'Rascunho atualizado.');
  }

  @Delete('rascunhos/:id')
  async remover(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string): Promise<ControllerResponse<unknown>> {
    await this.service.remover(await this.companyId(u), id);
    return buildResponse(null, 'Rascunho removido.');
  }

  @Post('rascunhos/:id/validar')
  @ApiOperation({ summary: 'Confere o rascunho por regras fixas e gera o score' })
  async validar(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.validar(await this.companyId(u), id), 'Rascunho validado.');
  }

  @Post('rascunhos/:id/analise-ia')
  @ApiOperation({ summary: 'Segunda leitura da IA sobre o rascunho (consome o limite de uso da IA)' })
  async analisarIA(@CurrentUser() u: AuthenticatedUser, @Param('id') id: string): Promise<ControllerResponse<unknown>> {
    return buildResponse(await this.service.analisarComIA(await this.companyId(u), id), 'Análise da IA concluída.');
  }
}
