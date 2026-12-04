import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { RecebimentosAntecipadosController } from './recebimentos-antecipados.controller';
import { RecebimentosAntecipadosService } from './recebimentos-antecipados.service';

@Module({
  imports: [UsersModule],
  controllers: [RecebimentosAntecipadosController],
  providers: [RecebimentosAntecipadosService],
  exports: [RecebimentosAntecipadosService],
})
export class RecebimentosAntecipadosModule {}
