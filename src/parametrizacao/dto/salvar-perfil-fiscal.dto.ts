import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, Length, Matches, Max, MaxLength, Min } from 'class-validator';

export const PORTES = ['MEI', 'ME', 'EPP', 'MEDIO', 'GRANDE'] as const;
export const TIPOS_ATIVIDADE = ['COMERCIO', 'INDUSTRIA', 'SERVICOS', 'SERVICOS_HOSPITALARES', 'TRANSPORTE_CARGAS', 'TRANSPORTE_PASSAGEIROS', 'MISTA'] as const;
export const REGIMES = ['SIMPLES_NACIONAL', 'LUCRO_PRESUMIDO', 'LUCRO_REAL'] as const;
export const ANEXOS = ['I', 'II', 'III', 'IV', 'V'] as const;
const DATA = /^\d{4}-\d{2}-\d{2}$/;
/** Campo vazio vira null, para que limpar um campo no formulário também limpe o valor salvo. */
const vazioParaUndefined = ({ value }: { value: unknown }) => (value === '' ? null : value);

export class SalvarPerfilFiscalDto {
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(200) razaoSocial?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(200) nomeFantasia?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(20) cnpj?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(120) naturezaJuridica?: string;
  @ApiPropertyOptional({ enum: PORTES }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(PORTES as unknown as string[]) porte?: string;
  @ApiPropertyOptional({ example: '2020-03-15' }) @IsOptional() @Transform(vazioParaUndefined) @Matches(DATA, { message: 'Data de abertura no formato AAAA-MM-DD.' }) dataAbertura?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(30) inscricaoEstadual?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(30) inscricaoMunicipal?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(10) cep?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(200) logradouro?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(20) numero?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(100) complemento?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(100) bairro?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(100) municipio?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @Length(2, 2, { message: 'UF com 2 letras.' }) uf?: string;

  @ApiPropertyOptional({ enum: TIPOS_ATIVIDADE }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(TIPOS_ATIVIDADE as unknown as string[]) tipoAtividade?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(15) cnaePrincipal?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) cnaesSecundarios?: string[];
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(500) descricaoAtividade?: string;

  @ApiPropertyOptional({ enum: REGIMES }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(REGIMES as unknown as string[]) regimeTributario?: string;
  @ApiPropertyOptional({ enum: ANEXOS }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(ANEXOS as unknown as string[]) anexoSimples?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @Matches(DATA, { message: 'Data de opção no formato AAAA-MM-DD.' }) optanteSimplesDesde?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() optanteSimplesHibrido?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() contribuinteIbsCbs?: boolean;
  @ApiPropertyOptional({ enum: ['REGULAR', 'SIMPLES_NO_DAS', 'SIMPLES_POR_FORA'] }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(['REGULAR', 'SIMPLES_NO_DAS', 'SIMPLES_POR_FORA']) regimeIbsCbs?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsNumber() @Min(0) @Max(100) aliquotaCbsPercentual?: number;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsNumber() @Min(0) @Max(100) aliquotaIbsPercentual?: number;
  @ApiPropertyOptional({ enum: ['MENSAL', 'TRIMESTRAL'] }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(['MENSAL', 'TRIMESTRAL']) periodicidadeApuracao?: string;
  @ApiPropertyOptional({ enum: ['COMPETENCIA', 'CAIXA'] }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(['COMPETENCIA', 'CAIXA']) regimeReconhecimento?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() ajustaRecebimentosAntecipados?: boolean;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() contribuinteIcms?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() contribuinteIss?: boolean;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100) aliquotaIssPercentual?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() retemIss?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() substituicaoTributaria?: boolean;
  @ApiPropertyOptional({ enum: ['CUMULATIVO', 'NAO_CUMULATIVO'] }) @IsOptional() @Transform(vazioParaUndefined) @IsIn(['CUMULATIVO', 'NAO_CUMULATIVO']) pisCofinsRegime?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() desoneracaoFolha?: boolean;

  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) numeroFuncionarios?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) folhaMensalMedia?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsNumber() @Min(0) @Max(100) aliquotaRatPercentual?: number;

  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(150) contadorNome?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(30) contadorCrc?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(150) contadorEmail?: string;

  @ApiPropertyOptional() @IsOptional() @Transform(vazioParaUndefined) @IsString() @MaxLength(2000) observacoes?: string;
}
