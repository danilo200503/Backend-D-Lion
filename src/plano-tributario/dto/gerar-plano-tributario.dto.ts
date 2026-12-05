import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNumber, IsOptional, IsUUID, Max, Min } from 'class-validator';

const numeroOuUndefined = ({ value }: { value: unknown }) => (value === '' || value === null || value === undefined ? undefined : Number(value));

export class SimularRegimesDto {
  @ApiProperty({ description: 'ID do cliente (empresa) analisado' })
  @IsUUID()
  clienteId: string;

  @ApiPropertyOptional({ description: 'Receita bruta anual. Sem ela, usa as apurações/lançamentos do cliente.' })
  @IsOptional() @Transform(numeroOuUndefined) @IsNumber() @Min(0)
  receitaAnual?: number;

  @ApiPropertyOptional({ description: 'Folha de salários anual (para Fator R e CPP). Sem ela, usa a folha mensal do perfil × 12.' })
  @IsOptional() @Transform(numeroOuUndefined) @IsNumber() @Min(0)
  folhaAnual?: number;

  @ApiPropertyOptional({ description: 'Margem de lucro (% da receita) para simular o Lucro Real' })
  @IsOptional() @Transform(numeroOuUndefined) @IsNumber() @Min(0) @Max(100)
  margemLucroPercentual?: number;

  @ApiPropertyOptional({ description: 'Custos que geram crédito de PIS/COFINS (% da receita)' })
  @IsOptional() @Transform(numeroOuUndefined) @IsNumber() @Min(0) @Max(100)
  creditoPisCofinsPercentual?: number;
}

export class GerarPlanoTributarioDto extends SimularRegimesDto {
  @ApiPropertyOptional({ description: 'Pedir também a análise complementar por IA (consome a cota mensal de IA)' })
  @IsOptional() @IsBoolean()
  incluirIA?: boolean;
}
