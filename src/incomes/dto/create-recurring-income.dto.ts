import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsMongoId, IsNotEmpty, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { PositiveAmount } from '../../budgets/dto/amount.js';
import { trim } from '../../categories/dto/create-category.dto.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { TRANSACTION_PAYMENT_METHODS } from '../../transactions/transaction.enums.js';

export const RECURRING_DESCRIPTION_MAX = 100;

export class CreateRecurringIncomeDto {
  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34cd',
    description:
      'Id de la categoría de ingresos, tal como lo devuelve GET /categories. Debe ser general o del propio usuario (si no, responde 404 `CATEGORY_NOT_FOUND`) y de ingresos (una de egresos responde 400). Si el usuario elimina la categoría, el ingreso pasa a «Otros ingresos».',
  })
  @IsMongoId({ message: 'categoryId debe ser un id de categoría válido' })
  categoryId: string;

  @ApiProperty({
    type: String,
    maxLength: RECURRING_DESCRIPTION_MAX,
    example: 'Salario',
    description: `Nombre del ingreso, de 1 a ${RECURRING_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Es la descripción de cada transacción que se genere. Puede repetirse: dos ingresos iguales son legítimos.`,
  })
  @Transform(trim)
  @IsString({ message: 'description debe ser texto' })
  @IsNotEmpty({ message: 'description no puede estar vacía' })
  @MaxLength(RECURRING_DESCRIPTION_MAX, {
    message: `description no puede superar ${RECURRING_DESCRIPTION_MAX} caracteres`,
  })
  description: string;

  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    example: 3500000,
    description:
      'Monto de cada mes, en pesos colombianos: mayor que cero, máximo 999.999.999.999 y con 2 decimales como mucho.',
  })
  @PositiveAmount('amount')
  amount: number;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: 31,
    example: 15,
    description:
      'Día del mes en que llega el dinero, entero de 1 a 31. En un mes más corto (por ejemplo 31 en febrero) cae en el último día de ese mes.',
  })
  @IsInt({ message: 'dayOfMonth debe ser un número entero' })
  @Min(1, { message: 'dayOfMonth debe ser como mínimo 1' })
  @Max(31, { message: 'dayOfMonth no puede superar 31' })
  dayOfMonth: number;

  @ApiPropertyOptional({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'TRANSFER',
    description:
      'Método con que llega el dinero, también el de las transacciones que se generen. `CASH`, `DEBIT` o `TRANSFER`; sin enviarlo es `TRANSFER`. `CREDIT_CARD` no se acepta.',
  })
  // `null` no se trata como «no enviado»: responde 400.
  @ValidateIf((_dto, value) => value !== undefined)
  @IsIn(TRANSACTION_PAYMENT_METHODS, { message: 'paymentMethod debe ser CASH, DEBIT o TRANSFER' })
  paymentMethod?: (typeof TRANSACTION_PAYMENT_METHODS)[number];
}
