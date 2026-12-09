import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, Matches } from 'class-validator';
import { CalendarDate } from '../../common/validators.js';

export class PeriodQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-10',
    description:
      'Mes completo a consultar, `YYYY-MM` (RF-14). No se combina con `from` ni `to`: se elige un mes o un rango. Si no se envía ningún parámetro, se usa el mes actual (RF-13).',
  })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, {
    message: 'month debe tener el formato YYYY-MM con un mes del 01 al 12',
  })
  month?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-10',
    description:
      'Primer día del rango, `YYYY-MM-DD`, incluido. Va siempre junto con `to` y no puede ser posterior a él. No se combina con `month`.',
  })
  @IsOptional()
  @CalendarDate('from')
  from?: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-10-20',
    description:
      'Último día del rango, `YYYY-MM-DD`, incluido. Va siempre junto con `from`. No se combina con `month`.',
  })
  @IsOptional()
  @CalendarDate('to')
  to?: string;
}
