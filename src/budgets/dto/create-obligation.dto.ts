import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsMongoId, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { trim } from '../../categories/dto/create-category.dto.js';
import { MonthOrCalendarDate } from '../../common/validators.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { PositiveAmount } from './amount.js';

export const OBLIGATION_DESCRIPTION_MAX = 100;

export class CreateObligationDto {
  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34cd',
    description:
      'Id de la categoría de egresos de la obligación, tal como lo devuelve GET /categories. Debe ser general o del propio usuario (si no, responde 404) y de egresos (una de ingresos responde 400).',
  })
  @IsMongoId({ message: 'categoryId debe ser un id de categoría válido' })
  categoryId: string;

  @ApiProperty({
    type: String,
    example: '2026-12',
    description:
      'Mes de la obligación: `YYYY-MM`, o una fecha real `YYYY-MM-DD` de la que solo se toma el mes. Siempre se devuelve como `YYYY-MM`.',
  })
  @MonthOrCalendarDate('period')
  period: string;

  @ApiProperty({
    type: String,
    maxLength: OBLIGATION_DESCRIPTION_MAX,
    example: 'Arriendo',
    description: `Qué se debe pagar, de 1 a ${OBLIGATION_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Puede repetirse en el mismo mes.`,
  })
  @Transform(trim)
  @IsString({ message: 'description debe ser texto' })
  @IsNotEmpty({ message: 'description no puede estar vacía' })
  @MaxLength(OBLIGATION_DESCRIPTION_MAX, {
    message: `description no puede superar ${OBLIGATION_DESCRIPTION_MAX} caracteres`,
  })
  description: string;

  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    example: 1200000,
    description:
      'Monto que se espera pagar, en pesos colombianos: mayor que cero, máximo 999.999.999.999 y con 2 decimales como mucho. Lo realmente pagado es el valor del egreso que la paga, no este.',
  })
  @PositiveAmount('budgetedAmount')
  budgetedAmount: number;
}
