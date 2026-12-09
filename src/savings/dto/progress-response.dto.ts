import { ApiProperty } from '@nestjs/swagger';
import { GoalType } from '../saving-goal.enums.js';

export class GoalProgressDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Identificador de la meta del mes (ObjectId de MongoDB).',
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
      'Valor guardado de la meta: porcentaje (0 a 100) con PERCENTAGE, o pesos con FIXED_AMOUNT.',
  })
  targetValue: number;

  @ApiProperty({
    type: Number,
    example: 600000,
    description:
      'Meta del mes en pesos: `targetValue` con FIXED_AMOUNT, o `ownIncome × targetValue / 100` con PERCENTAGE. Sin redondear.',
  })
  goalAmount: number;
}

export class ProgressResponseDto {
  @ApiProperty({
    type: String,
    example: '2026-11',
    description: 'Mes calculado, `YYYY-MM`.',
  })
  period: string;

  @ApiProperty({
    type: Number,
    example: 3000000,
    description:
      'Ingreso propio del mes: ingresos ordinarios, sin el dinero recibido (préstamos y avances).',
  })
  ownIncome: number;

  @ApiProperty({
    type: Number,
    example: 2700000,
    description:
      'Dinero que salió en el mes: egresos ordinarios, pagos de tarjeta y abonos a deudas (regla de flujo de caja, ADR-014).',
  })
  expenses: number;

  @ApiProperty({
    type: Number,
    example: 300000,
    description:
      'Ahorro del mes según los movimientos: `ownIncome − expenses`. Coincide con el `balance` de `GET /reports/period`. Puede ser negativo.',
  })
  monthSavings: number;

  @ApiProperty({
    type: () => GoalProgressDto,
    nullable: true,
    description:
      'La meta del mes con su monto en pesos, o `null` si el mes no tiene meta.',
  })
  goal: GoalProgressDto | null;

  @ApiProperty({
    type: Number,
    example: -300000,
    description:
      'Lo que se puede gastar sin faltar a la meta: `ownIncome − expenses − goalAmount`. Sin meta, `goalAmount` cuenta como 0. Negativo si ya se pasó.',
  })
  available: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 50,
    description:
      'Avance hacia la meta: `monthSavings / goalAmount × 100`, sin tope (150 es una meta superada en 50 %) y sin redondear. `null` si no hay meta o su `goalAmount` es 0.',
  })
  progressPercentage: number | null;
}
