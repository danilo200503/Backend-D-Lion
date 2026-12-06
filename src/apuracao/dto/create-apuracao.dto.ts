import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsNumber, IsObject, IsOptional, IsPositive, IsString, IsUUID, Matches, Min, ValidateNested } from 'class-validator';

export const REGIMES_TRIBUTARIOS = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] as const;

export const ANEXOS_SIMPLES = ['I', 'II', 'III', 'IV', 'V'] as const;

export class AjusteLalurDto {
  @ApiProperty({ example: 'Multas indedutíveis' })
  @IsString()
  descricao: string;

  @ApiProperty({ example: 1000 })
  @IsNumber()
  @Min(0)
  valor: number;

  @ApiProperty({ required: false, enum: ['PERMANENTE', 'TEMPORARIA'] })
  @IsOptional()
  @IsIn(['PERMANENTE', 'TEMPORARIA'])
  natureza?: 'PERMANENTE' | 'TEMPORARIA';
}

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

  @ApiProperty({ required: false, description: 'Ajusta a receita do mês pelos recebimentos antecipados cadastrados (Simples Nacional)' })
  @IsOptional()
  @IsBoolean()
  ajustarRecebimentosAntecipados?: boolean;

  @ApiProperty({ required: false, enum: ['COMPETENCIA', 'CAIXA'], description: 'Regime de reconhecimento da receita (padrão: COMPETENCIA)' })
  @IsOptional()
  @IsIn(['COMPETENCIA', 'CAIXA'])
  regimeReconhecimento?: 'COMPETENCIA' | 'CAIXA';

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

  @ApiProperty({ required: false, description: 'Devoluções e cancelamentos do mês (reduzem a base de PIS/COFINS)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  devolucoesCancelamentos?: number;

  @ApiProperty({ required: false, description: 'ICMS: total de débitos do período' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  icmsDebitos?: number;

  @ApiProperty({ required: false, description: 'ICMS: total de créditos do período' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  icmsCreditos?: number;

  @ApiProperty({ required: false, description: 'IPI: total de débitos' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  ipiDebitos?: number;

  @ApiProperty({ required: false, description: 'IPI: total de créditos' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  ipiCreditos?: number;

  @ApiProperty({ required: false, description: 'ISS devido no período' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  issDevido?: number;

  @ApiProperty({ required: false, description: 'PIS: créditos (Lucro Real, não cumulativo)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  pisCreditos?: number;

  @ApiProperty({ required: false, description: 'COFINS: créditos (Lucro Real, não cumulativo)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  cofinsCreditos?: number;

  @ApiProperty({ required: false, description: 'IRRF retido na fonte sofrido' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  retencaoIrrf?: number;

  @ApiProperty({ required: false, description: 'CSLL retida na fonte sofrida' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  retencaoCsll?: number;

  @ApiProperty({ required: false, description: 'PIS retido na fonte sofrido' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  retencaoPis?: number;

  @ApiProperty({ required: false, description: 'COFINS retida na fonte sofrida' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  retencaoCofins?: number;

  @ApiProperty({ required: false, description: 'ISS retido na fonte sofrido' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  retencaoIss?: number;

  @ApiProperty({ required: false, description: 'Presumido: ganhos de capital, rendimentos financeiros e outros acréscimos à base (trimestre)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  outrosAcrescimos?: number;

  @ApiProperty({ required: false, description: 'Lucro Real: lucro (ou prejuízo) contábil antes do IRPJ/CSLL no período' })
  @IsOptional()
  @IsNumber()
  lucroContabil?: number;

  @ApiProperty({ required: false, description: 'Lucro Real: saldo de prejuízo fiscal de períodos anteriores' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  prejuizoFiscalAnterior?: number;

  @ApiProperty({ required: false, description: 'Lucro Real: saldo de base negativa de CSLL de períodos anteriores' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  baseNegativaCsllAnterior?: number;

  @ApiProperty({ required: false, description: 'Lucro Real (balancete): estimativas de IRPJ já pagas no ano' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimativaIrpjPaga?: number;

  @ApiProperty({ required: false, description: 'Lucro Real (balancete): estimativas de CSLL já pagas no ano' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimativaCsllPaga?: number;

  @ApiProperty({ required: false, description: 'Presumido: receita bruta do trimestre por tipo de atividade (chave = atividade da tabela de presunção), já líquida de devoluções' })
  @IsOptional()
  @IsObject()
  receitasPorAtividade?: Record<string, number>;

  @ApiProperty({ required: false, enum: ['TRIMESTRAL', 'MENSAL_BALANCETE'], description: 'Lucro Real: forma de apuração' })
  @IsOptional()
  @IsIn(['TRIMESTRAL', 'MENSAL_BALANCETE'])
  modalidadeLucroReal?: 'TRIMESTRAL' | 'MENSAL_BALANCETE';

  @ApiProperty({ required: false, description: 'Lucro Real (balancete): meses acumulados no ano (1 a 12)' })
  @IsOptional()
  @IsNumber()
  @Min(1)
  mesesAcumulados?: number;

  @ApiProperty({ required: false, type: [AjusteLalurDto], description: 'Lucro Real: adições (e-LALUR/e-LACS)' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AjusteLalurDto)
  adicoes?: AjusteLalurDto[];

  @ApiProperty({ required: false, type: [AjusteLalurDto], description: 'Lucro Real: exclusões (e-LALUR/e-LACS)' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AjusteLalurDto)
  exclusoes?: AjusteLalurDto[];
}
