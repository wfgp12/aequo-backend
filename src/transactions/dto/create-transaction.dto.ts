import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsIn, IsMongoId, IsNumber, IsOptional, IsPositive, IsString, Max, MaxLength } from 'class-validator';
import { CalendarDate } from '../../common/validators.js';
import { TRANSACTION_PAYMENT_METHODS, TransactionType } from '../transaction.enums.js';

export const MAX_AMOUNT = 999_999_999_999;
export const MAX_DESCRIPTION_LENGTH = 200;

export class CreateTransactionDto {
  @ApiProperty({
    enum: Object.values(TransactionType),
    example: 'EXPENSE',
    description:
      'Tipo del movimiento. Lo fija el botón con el que el usuario inicia el registro: "Registrar ingreso" envía INCOME y "Registrar egreso" envía EXPENSE.',
  })
  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type: TransactionType;

  @ApiProperty({
    type: Number,
    example: 45000,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    description:
      'Valor del movimiento en pesos colombianos. Debe ser mayor que cero, con máximo 2 decimales. El signo lo da el tipo: nunca se envía negativo.',
  })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'amount debe ser un número con máximo 2 decimales' })
  @IsPositive({ message: 'amount debe ser mayor que cero' })
  @Max(MAX_AMOUNT, { message: `amount no puede superar ${MAX_AMOUNT}` })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-10-20',
    description:
      'Fecha del movimiento en formato YYYY-MM-DD, sin hora ni zona horaria (así no hay desfases entre cliente y servidor). Puede ser pasada o futura. Debe ser una fecha real del calendario.',
  })
  @CalendarDate('date')
  date: string;

  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34cd',
    description:
      'Id de la categoría del movimiento, tal como lo devuelve GET /categories. Debe existir, ser una categoría general o del propio usuario y ser del mismo tipo que el movimiento (una categoría de EXPENSE no sirve para un INCOME); si no, responde 400.',
  })
  @IsMongoId({ message: 'categoryId debe ser un id de categoría válido' })
  categoryId: string;

  @ApiProperty({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'CASH',
    description:
      'Método de pago. CREDIT_CARD no se acepta aquí: una compra con tarjeta de crédito se registra en el módulo de tarjetas, no como transacción.',
  })
  @IsIn(TRANSACTION_PAYMENT_METHODS, {
    message:
      'paymentMethod debe ser CASH, DEBIT o TRANSFER; las compras con tarjeta de crédito se registran en el módulo de tarjetas',
  })
  paymentMethod: (typeof TRANSACTION_PAYMENT_METHODS)[number];

  @ApiPropertyOptional({
    type: String,
    maxLength: MAX_DESCRIPTION_LENGTH,
    example: 'Mercado de la semana',
    description: `Texto libre opcional, máximo ${MAX_DESCRIPTION_LENGTH} caracteres. Se recortan los espacios de los extremos. Si no se envía, la transacción queda con descripción vacía.`,
  })
  @IsOptional()
  @IsString({ message: 'description debe ser texto' })
  @MaxLength(MAX_DESCRIPTION_LENGTH, { message: `description no puede superar ${MAX_DESCRIPTION_LENGTH} caracteres` })
  description?: string;
}
