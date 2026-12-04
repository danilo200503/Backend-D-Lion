import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsNumber, IsOptional, IsPositive, IsString, IsUUID, Matches } from 'class-validator';

export class CriarRecebimentoAntecipadoDto {
  @ApiProperty({ required: false })
  @IsOptional()
  @IsUUID()
  clienteId?: string;

  @ApiProperty({ example: 'Adiantamento de projeto – 50%' })
  @IsString()
  @IsNotEmpty({ message: 'Informe a descrição do recebimento.' })
  descricao: string;

  @ApiProperty({ example: 12000 })
  @IsNumber()
  @IsPositive({ message: 'O valor deve ser maior que zero.' })
  valor: number;

  @ApiProperty({ example: '2026-11-18', description: 'Data em que o valor foi recebido (AAAA-MM-DD)' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe a data no formato AAAA-MM-DD.' })
  dataRecebimento: string;

  @ApiProperty({ example: '2027-01', description: 'Competência em que a receita será reconhecida (AAAA-MM)' })
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'Informe a competência no formato AAAA-MM.' })
  competenciaReconhecimento: string;

  @ApiProperty({ required: false })
  @IsOptional()
  @IsString()
  observacoes?: string;
}
