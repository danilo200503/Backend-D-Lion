import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsObject, IsString, Matches } from 'class-validator';

export class CriarParametroFiscalDto {
  @ApiProperty({ example: 'SIMPLES_ANEXO_I' })
  @IsString()
  @Matches(/^[A-Z0-9_]+$/, { message: 'A chave deve conter apenas letras maiúsculas, números e _.' })
  chave: string;

  @ApiProperty({ example: '2027-01-01', description: 'Início da vigência (AAAA-MM-DD)' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Informe a data no formato AAAA-MM-DD.' })
  vigenciaInicio: string;

  @ApiProperty({ example: { faixas: [], limiteAnual: 4800000 } })
  @IsObject()
  dados: Record<string, unknown>;

  @ApiProperty({ example: 'LC 123/2006, Anexo I (redação vigente)' })
  @IsString()
  @IsNotEmpty({ message: 'Informe a fonte (norma) do parâmetro.' })
  fonte: string;
}
