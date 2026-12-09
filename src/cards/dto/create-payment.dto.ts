import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsNumber, IsPositive, Max, ValidateIf } from 'class-validator';
import { CalendarDate } from '../../common/validators.js';
import { TRANSACTION_PAYMENT_METHODS, PaymentMethod } from '../../transactions/transaction.enums.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { PURCHASE_DESCRIPTION_MAX, PurchaseDescription } from './create-purchase.dto.js';

export const PAYMENT_DESCRIPTION = 'Pago de tarjeta';
export const DEFAULT_PAYMENT_METHOD = PaymentMethod.TRANSFER;

/** Cuerpo de `POST /cards/:cardId/payments`. El tipo, la clasificación y la tarjeta los fija el servidor. */
export class CreatePaymentDto {
  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    example: 300000,
    description: `Lo que el usuario pagó, en pesos colombianos: mayor que cero, con máximo 2 decimales (es dinero que salió de verdad) y como mucho ${MAX_AMOUNT}. Puede ser menor o mayor que el total estimado del mes. El cliente suele proponer el estimado redondeado y el usuario lo confirma o lo ajusta; el servidor no ajusta el valor al estimado.`,
  })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'value debe ser un número con máximo 2 decimales' })
  @IsPositive({ message: 'value debe ser mayor que cero' })
  @Max(MAX_AMOUNT, { message: `value no puede superar ${MAX_AMOUNT}` })
  value: number;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-12-05',
    description:
      'Día del pago en formato YYYY-MM-DD, sin hora ni zona horaria; pasado o futuro. Opcional: sin ella es hoy en la zona del header `X-Time-Zone` (UTC sin el header). El pago afecta el balance del mes de esta fecha y se compara con el total estimado de ese mismo mes.',
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @CalendarDate('date')
  date?: string;

  @ApiPropertyOptional({
    enum: TRANSACTION_PAYMENT_METHODS,
    default: DEFAULT_PAYMENT_METHOD,
    example: 'TRANSFER',
    description: `Con qué se pagó la tarjeta: \`CASH\`, \`DEBIT\` o \`TRANSFER\`. Opcional: sin él es \`${DEFAULT_PAYMENT_METHOD}\`. \`CREDIT_CARD\` no se acepta: no se paga una tarjeta con otra tarjeta de crédito.`,
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsIn(TRANSACTION_PAYMENT_METHODS, {
    message: 'paymentMethod debe ser CASH, DEBIT o TRANSFER',
  })
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional({
    type: String,
    maxLength: PURCHASE_DESCRIPTION_MAX,
    example: 'Pago de diciembre',
    description: `Nota del pago, de 1 a ${PURCHASE_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Opcional: sin ella es "${PAYMENT_DESCRIPTION}".`,
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @PurchaseDescription()
  description?: string;
}
