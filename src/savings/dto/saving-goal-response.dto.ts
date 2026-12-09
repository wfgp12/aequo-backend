import { ApiProperty } from '@nestjs/swagger';
import { GoalType } from '../saving-goal.enums.js';

export class SavingGoalResponseDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Identificador de la meta (ObjectId de MongoDB).',
  })
  id: string;

  @ApiProperty({
    enum: Object.values(GoalType),
    example: 'PERCENTAGE',
    description:
      'Cómo se expresa la meta: porcentaje del ingreso propio o monto fijo.',
  })
  goalType: GoalType;

  @ApiProperty({
    type: Number,
    example: 20,
    description:
      'Valor de la meta: porcentaje (0 a 100) con PERCENTAGE, o pesos colombianos con FIXED_AMOUNT. Sin redondear.',
  })
  targetValue: number;

  @ApiProperty({
    type: String,
    example: '2026-11',
    description: 'Mes de la meta, YYYY-MM.',
  })
  period: string;

  @ApiProperty({
    type: Number,
    example: 150000,
    description:
      'Ahorro efectivo del mes en pesos. Vale 0 mientras no se registre; puede ser negativo.',
  })
  actualSavings: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-02T15:30:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) en que se creó la meta.',
  })
  createdAt: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-20T09:10:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) de la última modificación.',
  })
  updatedAt: string;
}
