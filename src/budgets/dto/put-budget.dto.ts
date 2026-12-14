import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';
import { MonthOrCalendarDate } from '../../common/validators.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { PositiveAmount } from './amount.js';

export class PutBudgetDto {
  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34cd',
    description:
      'Id de la categoría de egresos que se presupuesta, tal como lo devuelve GET /categories. Debe ser general o del propio usuario (si no, responde 404) y de egresos (una de ingresos responde 400).',
  })
  @IsMongoId({ message: 'categoryId debe ser un id de categoría válido' })
  categoryId: string;

  @ApiProperty({
    type: String,
    example: '2026-12',
    description:
      'Mes del presupuesto: `YYYY-MM`, o una fecha real `YYYY-MM-DD` de la que solo se toma el mes. Siempre se devuelve como `YYYY-MM`.',
  })
  @MonthOrCalendarDate('period')
  period: string;

  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    example: 600000,
    description:
      'Monto presupuestado para esa categoría en ese mes, en pesos colombianos: mayor que cero, máximo 999.999.999.999 y con 2 decimales como mucho. Se guarda sin redondear.',
  })
  @PositiveAmount('amount')
  amount: number;
}
