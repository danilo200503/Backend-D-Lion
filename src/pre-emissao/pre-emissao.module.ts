import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { AiModule } from '../ai/ai.module';
import { PreEmissaoController } from './pre-emissao.controller';
import { PreEmissaoService } from './pre-emissao.service';

@Module({
  imports: [UsersModule, AiModule],
  controllers: [PreEmissaoController],
  providers: [PreEmissaoService],
})
export class PreEmissaoModule {}
