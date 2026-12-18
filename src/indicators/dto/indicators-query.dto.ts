import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

/** Query de `GET /indicators`: solo `month`, opcional. */
export class IndicatorsQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-12',
    description: 'Mes a calcular, `YYYY-MM`. Sin él, el mes actual según el header `X-Time-Zone` (UTC si no se envía).',
  })
  @IsOptional()
  @CalendarMonth('month')
  month?: string;
}
