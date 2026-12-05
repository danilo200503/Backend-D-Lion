import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsObject, IsOptional, IsString, Matches } from 'class-validator';

export class CalcularDocumentoDto {
  @ApiProperty({ description: 'Cliente (empresa) dono do documento' })
  @IsString()
  clienteId!: string;

  @ApiProperty({ enum: ['SAIDA', 'ENTRADA'] })
  @IsIn(['SAIDA', 'ENTRADA'])
  direcao!: 'SAIDA' | 'ENTRADA';

  @ApiProperty({ description: 'Documento fiscal no formato DocumentoFiscalInput (ver README do tax-engine)' })
  @IsObject()
  documento!: Record<string, unknown>;

  @ApiPropertyOptional({ description: 'Grava o documento calculado (alimenta a apuração). Padrão: false (simulação).' })
  @IsOptional()
  @IsBoolean()
  persistir?: boolean;
}

export class ApuracaoConsumoQueryDto {
  @ApiProperty()
  @IsString()
  clienteId!: string;

  @ApiProperty({ example: '2026-11' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  competencia!: string;

  @ApiPropertyOptional({ enum: ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] })
  @IsOptional()
  @IsIn(['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'])
  regime?: 'SIMPLES_NACIONAL' | 'LUCRO_PRESUMIDO' | 'LUCRO_REAL';
}

export class CalcularRetencaoDto {
  @ApiProperty({ enum: ['PRESTADOR', 'TOMADOR'] })
  @IsIn(['PRESTADOR', 'TOMADOR'])
  direcao!: 'PRESTADOR' | 'TOMADOR';

  @ApiProperty({ description: 'Entrada no formato EntradaRetencao (valores como texto/número; datas AAAA-MM-DD)' })
  @IsObject()
  entrada!: Record<string, unknown>;
}
