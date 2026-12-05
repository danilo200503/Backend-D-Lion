import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Min, ValidateNested } from 'class-validator';

export class ItemNotaDto {
  @ApiProperty() @IsString() descricao: string;
  @ApiProperty({ required: false, description: 'NCM (NF-e) ou código do serviço (NFS-e)' }) @IsOptional() @IsString() codigo?: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() cfop?: string;
  @ApiProperty({ required: false, description: 'CST ou CSOSN' }) @IsOptional() @IsString() cst?: string;
  @ApiProperty() @IsNumber() quantidade: number;
  @ApiProperty() @IsNumber() valorUnitario: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() @Min(0) desconto?: number;
  @ApiProperty() @IsNumber() valorTotal: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() aliquotaIcms?: number;
  @ApiProperty({ required: false }) @IsOptional() @IsNumber() aliquotaIss?: number;
  @ApiProperty({ required: false, description: 'Alíquota de CBS (%) — reforma tributária' }) @IsOptional() @IsNumber() @Min(0) aliquotaCbs?: number;
  @ApiProperty({ required: false, description: 'Alíquota de IBS (%) — reforma tributária' }) @IsOptional() @IsNumber() @Min(0) aliquotaIbs?: number;
}

export class SalvarNotaRascunhoDto {
  @ApiProperty({ required: false }) @IsOptional() @IsUUID() clienteId?: string;
  @ApiProperty({ enum: ['NFE', 'NFSE'] }) @IsIn(['NFE', 'NFSE'], { message: 'Tipo deve ser NFE ou NFSE.' }) tipo: 'NFE' | 'NFSE';
  @ApiProperty() @IsString() @IsNotEmpty({ message: 'Informe a natureza da operação.' }) naturezaOperacao: string;
  @ApiProperty({ example: '2026-12-05' }) @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe a data no formato AAAA-MM-DD.' }) dataEmissao: string;
  @ApiProperty({ required: false, example: 'SP' }) @IsOptional() @IsString() @Length(2, 2) ufDestino?: string;
  @ApiProperty() @IsString() @IsNotEmpty({ message: 'Informe o destinatário.' }) destinatarioNome: string;
  @ApiProperty({ required: false }) @IsOptional() @IsString() destinatarioDocumento?: string;
  @ApiProperty({ type: [ItemNotaDto] }) @IsArray() @ArrayMinSize(1, { message: 'Informe ao menos um item.' }) @ValidateNested({ each: true }) @Type(() => ItemNotaDto) itens: ItemNotaDto[];
  @ApiProperty() @IsNumber() totalNota: number;
}
