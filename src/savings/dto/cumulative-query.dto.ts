import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

export class CumulativeQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-09',
    description:
      'Último mes que entra en el acumulado, `YYYY-MM`, incluido. Sin él se acumulan todas las metas del usuario.',
  })
  @IsOptional()
  @CalendarMonth('to')
  to?: string;
}
