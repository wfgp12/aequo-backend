import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { CalendarMonth } from '../../common/validators.js';

export class ListSavingGoalsQueryDto {
  @ApiPropertyOptional({
    type: String,
    example: '2026-09',
    description:
      'Primer mes del rango, YYYY-MM, incluido. Sin él no hay límite inferior. No puede ser posterior a `to`.',
  })
  @IsOptional()
  @CalendarMonth('from')
  from?: string;

  @ApiPropertyOptional({
    type: String,
    example: '2026-11',
    description:
      'Último mes del rango, YYYY-MM, incluido. Sin él no hay límite superior.',
  })
  @IsOptional()
  @CalendarMonth('to')
  to?: string;
}
