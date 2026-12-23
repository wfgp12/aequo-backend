import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarDate, CalendarMonth } from '../../common/validators.js';

/** Query de `GET /indicators`: `month`, o `from` y `to` (un rango), todos opcionales. */
export class IndicatorsQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-12',
    description:
      'Mes a calcular, `YYYY-MM`. No se combina con `from` ni `to`: se elige un mes o un rango. Sin ningún parámetro, el mes actual según el header `X-Time-Zone` (UTC si no se envía).',
  })
  @IsOptional()
  @CalendarMonth('month')
  month?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-01',
    description:
      'Primer día del rango, `YYYY-MM-DD`, incluido. Va siempre junto con `to` y no puede ser posterior a él. No se combina con `month`. El rango no puede abarcar más de 120 meses calendario.',
  })
  @IsOptional()
  @CalendarDate('from')
  from?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-12-31',
    description:
      'Último día del rango, `YYYY-MM-DD`, incluido. Va siempre junto con `from`. No se combina con `month`.',
  })
  @IsOptional()
  @CalendarDate('to')
  to?: string;
}
