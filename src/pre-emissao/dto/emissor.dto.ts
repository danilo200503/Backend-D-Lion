import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString, Length } from 'class-validator';

export const REGIMES_EMISSOR = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] as const;

export class SalvarEmissorDto {
  @ApiProperty() @IsString() @IsNotEmpty({ message: 'Informe a razão social.' }) razaoSocial: string;
  @ApiProperty({ example: '11222333000181' }) @IsString() @IsNotEmpty({ message: 'Informe o CNPJ.' }) cnpj: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() inscricaoEstadual?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() inscricaoMunicipal?: string;
  @ApiProperty({ enum: REGIMES_EMISSOR }) @IsIn(REGIMES_EMISSOR as unknown as string[], { message: 'Regime tributário inválido.' }) regimeTributario: (typeof REGIMES_EMISSOR)[number];
  @ApiProperty({ required: false }) @IsOptional() @IsString() cnae?: string;
  @ApiProperty({ example: 'SP' }) @IsString() @Length(2, 2, { message: 'Informe a UF com 2 letras.' }) uf: string;
  @ApiProperty() @IsString() @IsNotEmpty({ message: 'Informe o município.' }) municipio: string;
  @ApiProperty({ required: false, description: 'Reforma tributária: exigir conferência de IBS/CBS nas notas' }) @IsOptional() @IsBoolean() contribuinteIbsCbs?: boolean;
  @ApiProperty({ required: false, example: '1' }) @IsOptional() @IsString() serie?: string;
}
