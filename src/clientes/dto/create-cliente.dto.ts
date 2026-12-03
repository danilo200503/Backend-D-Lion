import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsEmail, IsIn, IsNotEmpty, IsOptional, IsString, Length } from 'class-validator';

export class CreateClienteDto {
  @ApiProperty({ example: 'Maria Silva' })
  @IsString()
  @IsNotEmpty({ message: 'O nome do cliente é obrigatório.' })
  nome: string;

  @ApiProperty({ example: 'Plastfoam Ind. e Com. de Plásticos Ltda', required: false })
  @IsOptional()
  @IsString()
  empresa?: string;

  @ApiProperty({ example: '12345678000199', required: false })
  @IsOptional()
  @IsString()
  cpfCnpj?: string;

  @ApiProperty({ example: 'maria@empresa.com.br', required: false })
  @IsOptional()
  @IsEmail({}, { message: 'Informe um e-mail válido.' })
  email?: string;

  @ApiProperty({ example: '11987654321', required: false })
  @IsOptional()
  @IsString()
  telefone?: string;

  @ApiProperty({ required: false, enum: ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] })
  @IsOptional()
  @IsIn(['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'])
  regimeTributario?: string;

  @ApiProperty({ required: false, example: '6201-5/00' })
  @IsOptional()
  @IsString()
  cnae?: string;

  @ApiProperty({ required: false, enum: ['I', 'II', 'III', 'IV', 'V'] })
  @IsOptional()
  @IsIn(['I', 'II', 'III', 'IV', 'V'])
  anexoSimples?: string;

  @ApiProperty({ required: false, example: 'BA' })
  @IsOptional()
  @IsString()
  @Length(2, 2, { message: 'Informe a UF com 2 letras.' })
  uf?: string;

  @ApiProperty({ required: false, example: 'Salvador' })
  @IsOptional()
  @IsString()
  municipio?: string;

  @ApiProperty({ required: false, description: 'Optante pelo Simples híbrido (IBS/CBS por fora do DAS)' })
  @IsOptional()
  @IsBoolean()
  optanteSimplesHibrido?: boolean;
}
