import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { UsersModule } from '../users/users.module';
import { REGRAS_FISCAIS_REPOSITORIO } from './contracts/regras-fiscais.contratos';
import { RegrasFiscaisPrismaRepository } from './repository/regras-fiscais.prisma.repository';
import { RegrasRetencaoPrismaRepository } from './retencoes/regras-retencao.prisma.repository';
import { REGRAS_RETENCAO_REPOSITORIO } from './retencoes/retencoes.contratos';
import { TaxEngineController } from './tax-engine.controller';
import { TaxEngineService } from './tax-engine.service';

/** Motor de Cálculo Fiscal: regras versionadas, cálculo de documentos, apuração e retenções. */
@Module({
  imports: [DatabaseModule, UsersModule],
  controllers: [TaxEngineController],
  providers: [
    { provide: REGRAS_FISCAIS_REPOSITORIO, useClass: RegrasFiscaisPrismaRepository },
    { provide: REGRAS_RETENCAO_REPOSITORIO, useClass: RegrasRetencaoPrismaRepository },
    TaxEngineService,
  ],
  exports: [REGRAS_FISCAIS_REPOSITORIO, TaxEngineService],
})
export class TaxEngineModule {}
