import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { REGRAS_FISCAIS_REPOSITORIO } from './contracts/regras-fiscais.contratos';
import { RegrasFiscaisPrismaRepository } from './repository/regras-fiscais.prisma.repository';

/**
 * Núcleo do Motor de Cálculo Fiscal. Etapa 1: fundação de dados e contratos
 * (nenhum endpoint e nenhum cálculo ainda; o motor entra na Etapa 2).
 */
@Module({
  imports: [DatabaseModule],
  providers: [{ provide: REGRAS_FISCAIS_REPOSITORIO, useClass: RegrasFiscaisPrismaRepository }],
  exports: [REGRAS_FISCAIS_REPOSITORIO],
})
export class TaxEngineModule {}
