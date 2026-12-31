import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsNumber,
  isNumber,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  ValidateBy,
  ValidateIf,
  type ValidationArguments,
} from 'class-validator';
import { PURCHASE_DESCRIPTION_MAX, PurchaseDescription } from '../../cards/dto/create-purchase.dto.js';
import { trim } from '../../categories/dto/create-category.dto.js';
import { CalendarDate } from '../../common/validators.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { PaymentMethod, TRANSACTION_PAYMENT_METHODS } from '../../transactions/transaction.enums.js';
import { InterestType } from '../debt.enums.js';
import { CREDITOR_MAX, VALID_VALUE } from '../debt.schema.js';

export const DEFAULT_LOAN_DESCRIPTION = 'Préstamo recibido';

/** `paymentMethod` de un préstamo o un abono; sin él, el servicio guarda `CASH`. */
export const DebtPaymentMethod = () =>
  applyDecorators(
    ApiPropertyOptional({
      enum: TRANSACTION_PAYMENT_METHODS,
      default: PaymentMethod.CASH,
      example: 'TRANSFER',
      description:
        'Cómo se movió el dinero: `CASH`, `DEBIT` o `TRANSFER`. Opcional: sin él es `CASH`. `CREDIT_CARD` y `null` se rechazan. No cambia ningún cálculo.',
    }),
    ValidateIf((_dto, value) => value !== undefined),
    IsIn(TRANSACTION_PAYMENT_METHODS, { message: 'paymentMethod debe ser CASH, DEBIT o TRANSFER' }),
  );

/**
 * El valor del interés según el tipo, con lo omitido como `NO_INTEREST` y 0. Se valida aquí (y no solo en el esquema)
 * para que sea 400 también al sumar a una deuda existente; el monto fijo, además, es dinero: 2 decimales y con tope.
 */
function isValidInterest(value: unknown, args?: ValidationArguments): boolean {
  const { interestType = InterestType.NO_INTEREST } = args!.object as RegisterLoanDto;
  const number = value === undefined ? 0 : value;
  if (!isNumber(number) || !VALID_VALUE[interestType]?.(number)) return false;
  return (
    interestType !== InterestType.FIXED_AMOUNT || (isNumber(number, { maxDecimalPlaces: 2 }) && number <= MAX_AMOUNT)
  );
}

/** Cuerpo de `POST /debts/loans`. El tipo de movimiento y la clasificación los fija el servidor. */
export class RegisterLoanDto {
  @ApiProperty({
    type: String,
    maxLength: CREDITOR_MAX,
    example: 'Juan Pérez',
    description: `A quién se le debe, de 1 a ${CREDITOR_MAX} caracteres (se recortan los espacios de los extremos). Si ya hay una deuda activa con ese nombre (sin distinguir mayúsculas, sí tildes), el monto se suma a ella.`,
  })
  @Transform(trim)
  @IsString({ message: 'creditor debe ser texto' })
  @IsNotEmpty({ message: 'creditor no puede estar vacío' })
  @MaxLength(CREDITOR_MAX, { message: `creditor no puede superar ${CREDITOR_MAX} caracteres` })
  creditor: string;

  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    example: 500000,
    description: `Lo que se recibió prestado, en pesos colombianos y sin intereses: mayor que cero, con máximo 2 decimales y como mucho ${MAX_AMOUNT}.`,
  })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'amount debe ser un número con máximo 2 decimales' })
  @IsPositive({ message: 'amount debe ser mayor que cero' })
  @Max(MAX_AMOUNT, { message: `amount no puede superar ${MAX_AMOUNT}` })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-11-10',
    description:
      'Día en que se recibió el préstamo, `YYYY-MM-DD` real, sin hora ni zona horaria; pasado o futuro. El dinero cuenta como disponible en el mes de esta fecha.',
  })
  @CalendarDate('date')
  date: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: PURCHASE_DESCRIPTION_MAX,
    example: 'Para el arriendo',
    description: `Nota del préstamo, de 1 a ${PURCHASE_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Opcional: sin ella es "${DEFAULT_LOAN_DESCRIPTION}".`,
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @PurchaseDescription()
  description?: string;

  @ApiPropertyOptional({
    enum: Object.values(InterestType),
    example: 'RATE',
    description:
      'Cómo genera intereses la deuda: `NO_INTEREST`, `RATE` (mensual simple) o `FIXED_AMOUNT` (interés total). Opcional: en una deuda nueva es `NO_INTEREST`; al sumar a una existente, sin `interestType` ni `interestValue` se conserva el suyo.',
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsEnum(InterestType, { message: 'interestType debe ser NO_INTEREST, RATE o FIXED_AMOUNT' })
  interestType?: InterestType;

  @ApiPropertyOptional({
    type: Number,
    example: 0.02,
    description: `Depende de \`interestType\`. \`NO_INTEREST\`: 0 u omitido. \`RATE\`: tasa MENSUAL SIMPLE como fracción, mayor que 0 y hasta 1 (\`0.02\` = 2 % al mes). \`FIXED_AMOUNT\`: interés TOTAL de la deuda en pesos (no por mes), mayor que 0, máximo 2 decimales y hasta ${MAX_AMOUNT}.`,
  })
  // Corre siempre, también sin el campo: `RATE` o `FIXED_AMOUNT` sin valor es un error.
  @ValidateBy({
    name: 'interestValue',
    validator: {
      validate: isValidInterest,
      defaultMessage: () =>
        'interestValue no corresponde al tipo de interés: 0 sin interés, una fracción mayor que 0 y hasta 1 en RATE, o pesos mayores que 0 con máximo 2 decimales en FIXED_AMOUNT',
    },
  })
  interestValue?: number;

  @DebtPaymentMethod()
  paymentMethod?: PaymentMethod;
}
