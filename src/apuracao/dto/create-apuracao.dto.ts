import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches, Min } from 'class-validator';

export const REGIMES_TRIBUTARIOS = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] as const;

export const ANEXOS_SIMPLES = ['I', 'II', 'III', 'IV', 'V'] as const;

export class CreateApuracaoDto {
  @ApiProperty({ required: false, description: 'ID do cliente ao qual esta apuração se refere' })
  @IsOptional()
  @IsUUID()
  clienteId?: string;

  @ApiProperty({ example: '2026-07', description: 'Competência no formato AAAA-MM' })
  @IsString()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Informe a competência no formato AAAA-MM.' })
  competencia: string;

  @ApiProperty({ enum: REGIMES_TRIBUTARIOS })
  @IsIn(REGIMES_TRIBUTARIOS)
  regimeTributario: string;

  @ApiProperty({ required: false, enum: ANEXOS_SIMPLES, description: 'Obrigatório apenas para Simples Nacional' })
  @IsOptional()
  @IsIn(ANEXOS_SIMPLES)
  anexoSimples?: 'I' | 'II' | 'III' | 'IV' | 'V';

  @ApiProperty({
    required: false,
    example: 150000,
    description: 'Folha de salários dos últimos 12 meses (inclui pró-labore e encargos). Usada no fator R do Anexo V.',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  folhaSalarios12Meses?: number;

  @ApiProperty({ example: 45000, description: 'Receita bruta do mês da competência' })
  @IsNumber()
  @IsPositive()
  receitaBrutaPeriodo: number;

  @ApiProperty({
    required: false,
    example: 480000,
    description: 'Receita bruta acumulada dos últimos 12 meses (RBT12), obrigatória para Simples Nacional',
  })
  @IsOptional()
  @IsNumber()
  receitaBrutaUltimos12Meses?: number;

  @ApiProperty({ required: false, description: 'Soma dos débitos do período (obrigatório para Lucro Presumido/Real)' })
  @IsOptional()
  @IsNumber()
  totalDebitos?: number;

  @ApiProperty({ required: false, description: 'Soma dos créditos do período (obrigatório para Lucro Presumido/Real)' })
  @IsOptional()
  @IsNumber()
  totalCreditos?: number;
}
