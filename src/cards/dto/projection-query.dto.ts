import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

/** Query de `GET /cards/:cardId/projection`. */
export class ProjectionQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-12',
    description:
      'Mes de referencia, `YYYY-MM` (pasado, actual o futuro, sin tope). Sin él se usa el mes actual según el header `X-Time-Zone` (UTC si no se envía). No se acepta repetido ni con otro formato (`2026-1`, `202612`, `2026-12-01`).',
  })
  @IsOptional()
  @CalendarMonth('month')
  month?: string;
}
