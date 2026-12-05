import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

export const STATUS_RECEBIMENTO = ['A_RECONHECER', 'RECONHECIDO', 'CANCELADO'] as const;

export class AtualizarStatusRecebimentoDto {
  @ApiProperty({ enum: STATUS_RECEBIMENTO })
  @IsIn(STATUS_RECEBIMENTO)
  status: string;
}
