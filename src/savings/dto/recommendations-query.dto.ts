import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

export class RecommendationsQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-11',
    description:
      'Mes a consultar, `YYYY-MM`. Sin él se usa el mes actual según el header `X-Time-Zone` (UTC si no se envía). No acepta rangos `from`/`to`.',
  })
  @IsOptional()
  @CalendarMonth('month')
  month?: string;
}
