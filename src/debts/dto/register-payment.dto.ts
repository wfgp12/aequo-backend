import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsPositive, Max, ValidateIf } from 'class-validator';
import { PURCHASE_DESCRIPTION_MAX, PurchaseDescription } from '../../cards/dto/create-purchase.dto.js';
import { CalendarDate } from '../../common/validators.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { PaymentMethod } from '../../transactions/transaction.enums.js';
import { DebtPaymentMethod } from './register-loan.dto.js';

export const DEFAULT_PAYMENT_DESCRIPTION = 'Abono a deuda';

/** Cuerpo de `POST /debts/:debtId/payments`. El tipo, la clasificación y la deuda los fija el servidor. */
export class RegisterPaymentDto {
  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MAX_AMOUNT,
    example: 100000,
    description: `Lo que se paga, en pesos colombianos: mayor que cero, con máximo 2 decimales y como mucho ${MAX_AMOUNT}. No puede dejar el saldo de la deuda por debajo de −0,5 (−0,5 exacto se acepta y salda la deuda).`,
  })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'amount debe ser un número con máximo 2 decimales' })
  @IsPositive({ message: 'amount debe ser mayor que cero' })
  @Max(MAX_AMOUNT, { message: `amount no puede superar ${MAX_AMOUNT}` })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-11-15',
    description:
      'Día en que se hizo el abono, `YYYY-MM-DD` real, sin hora ni zona horaria; pasado o futuro, pero no puede ser anterior a la del préstamo más antiguo de la deuda (el mismo día se permite). Resta del balance del mes de esta fecha y cuenta en el saldo de inmediato, aunque sea futura.',
  })
  @CalendarDate('date')
  date: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: PURCHASE_DESCRIPTION_MAX,
    example: 'Cuota de noviembre',
    description: `Nota del abono, de 1 a ${PURCHASE_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Opcional: sin ella es "${DEFAULT_PAYMENT_DESCRIPTION}".`,
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @PurchaseDescription()
  description?: string;

  @DebtPaymentMethod()
  paymentMethod?: PaymentMethod;
}
