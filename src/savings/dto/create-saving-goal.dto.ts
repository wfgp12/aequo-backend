import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsNumber, IsPositive, ValidateIf } from 'class-validator';
import { MonthOrCalendarDate } from '../../common/validators.js';
import { GoalType } from '../saving-goal.enums.js';

export const MAX_PERCENTAGE = 100;

export class CreateSavingGoalDto {
  @ApiProperty({
    enum: Object.values(GoalType),
    example: 'PERCENTAGE',
    description:
      'Cómo se expresa la meta: PERCENTAGE (del ingreso propio del mes) o FIXED_AMOUNT (una cantidad en pesos).',
  })
  @IsEnum(GoalType, { message: 'goalType debe ser PERCENTAGE o FIXED_AMOUNT' })
  goalType: GoalType;

  @ApiProperty({
    type: Number,
    example: 20,
    description: `Valor de la meta, mayor que cero. Con PERCENTAGE va de 0 (sin incluir) a ${MAX_PERCENTAGE} (20 significa 20 %); con FIXED_AMOUNT son pesos colombianos y no tiene tope. No se redondea.`,
  })
  @IsNumber({}, { message: 'targetValue debe ser un número' })
  @IsPositive({ message: 'targetValue debe ser mayor que cero' })
  targetValue: number;

  @ApiProperty({
    type: String,
    example: '2026-11',
    description:
      'Mes de la meta: YYYY-MM, o una fecha real YYYY-MM-DD sin hora (se toma solo el mes). Solo puede haber una meta por usuario y mes.',
  })
  @MonthOrCalendarDate('period')
  period: string;

  @ApiPropertyOptional({
    type: Number,
    example: 150000,
    description:
      'Ahorro efectivo del mes en pesos. Opcional: vale 0 si no se envía. Puede ser negativo (se gastó más de lo ingresado).',
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsNumber({}, { message: 'actualSavings debe ser un número' })
  actualSavings?: number;
}
