import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

export class TrendQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-07',
    description:
      'Primer mes de la serie, `YYYY-MM`, incluido. Sin él, la serie empieza en el primer mes con movimientos del usuario. No puede ser posterior a `to`.',
  })
  @IsOptional()
  @CalendarMonth('from')
  from?: string;

  @ApiPropertyOptional({
    type: String,
    example: '2026-10',
    description:
      'Último mes de la serie, `YYYY-MM`, incluido. Sin él, la serie termina en el último mes con movimientos del usuario.',
  })
  @IsOptional()
  @CalendarMonth('to')
  to?: string;
}
