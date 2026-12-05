import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { ParametrizacaoController } from './parametrizacao.controller';
import { ParametrizacaoService } from './parametrizacao.service';

@Module({
  imports: [UsersModule],
  controllers: [ParametrizacaoController],
  providers: [ParametrizacaoService],
  exports: [ParametrizacaoService],
})
export class ParametrizacaoModule {}
