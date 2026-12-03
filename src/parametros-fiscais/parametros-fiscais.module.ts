import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { ParametrosFiscaisController } from './parametros-fiscais.controller';
import { ParametrosFiscaisService } from './parametros-fiscais.service';

@Module({
  imports: [UsersModule],
  controllers: [ParametrosFiscaisController],
  providers: [ParametrosFiscaisService],
  exports: [ParametrosFiscaisService],
})
export class ParametrosFiscaisModule {}
