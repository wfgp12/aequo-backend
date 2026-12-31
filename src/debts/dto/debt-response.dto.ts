import type { Type } from '@nestjs/common';
import { ApiExtraModels, ApiProperty, type ApiPropertyOptions, getSchemaPath } from '@nestjs/swagger';
import { PaymentMethod, TRANSACTION_PAYMENT_METHODS } from '../../transactions/transaction.enums.js';
import { InterestType } from '../debt.enums.js';

/**
 * Propiedad que apunta a otro DTO con un `$ref` directo y su descripción. Con `type` y `description` Swagger envuelve
 * el `$ref` en `allOf` y la prueba de las deudas no lo resuelve; los tipos de `ApiProperty` no admiten `$ref`.
 */
export const reference = (dto: Type, description: string) =>
  ({ $ref: getSchemaPath(dto), description }) as unknown as ApiPropertyOptions;

export class DebtResponseDto {
  @ApiProperty({ type: String, example: '66a0b3c4d5e6f70012ab3601', description: 'Id de la deuda.' })
  id: string;

  @ApiProperty({
    type: String,
    example: 'Juan Pérez',
    description: 'A quién se le debe, como se escribió la primera vez.',
  })
  creditor: string;

  @ApiProperty({
    enum: Object.values(InterestType),
    example: 'RATE',
    description: 'Cómo genera intereses la deuda: `NO_INTEREST`, `RATE` o `FIXED_AMOUNT`.',
  })
  interestType: InterestType;

  @ApiProperty({
    type: Number,
    example: 0.02,
    description:
      '0 sin interés; en `RATE`, la tasa mensual simple como fracción (`0.02` = 2 % al mes); en `FIXED_AMOUNT`, el interés total de la deuda en pesos (no por mes).',
  })
  interestValue: number;

  @ApiProperty({
    type: Boolean,
    example: false,
    description:
      'Si la deuda ya está pagada: un abono la marca saldada cuando deja el saldo entre −0,5 (incluido) y medio peso (0,5, sin incluir). Una saldada no recibe préstamos ni abonos nuevos; eliminar el abono que la saldó la reabre.',
  })
  settled: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-27T15:00:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) en que se creó la deuda.',
  })
  createdAt: string;
}

export class LoanResponseDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3602',
    description: 'Id del préstamo: el de su transacción en GET /transactions.',
  })
  id: string;

  @ApiProperty({ type: Number, example: 500000, description: 'Lo recibido, en pesos colombianos, sin intereses.' })
  amount: number;

  @ApiProperty({ type: String, format: 'date', example: '2026-11-10', description: 'Día en que se recibió.' })
  date: string;

  @ApiProperty({ type: String, example: 'Préstamo recibido', description: 'Nota del préstamo.' })
  description: string;

  @ApiProperty({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'CASH',
    description: 'Cómo se movió el dinero: `CASH`, `DEBIT` o `TRANSFER`.',
  })
  paymentMethod: PaymentMethod;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-27T15:00:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) en que se registró.',
  })
  createdAt: string;
}

@ApiExtraModels(LoanResponseDto)
export class LoanRegisteredResponseDto {
  @ApiProperty({
    type: Boolean,
    example: true,
    description: '`true` si se creó la deuda; `false` si el monto se sumó a una que ya existía.',
  })
  debtCreated: boolean;

  @ApiProperty({ type: DebtResponseDto, description: 'La deuda que recibió el préstamo.' })
  debt: DebtResponseDto;

  @ApiProperty(reference(LoanResponseDto, 'El préstamo registrado.'))
  loan: LoanResponseDto;
}

/** La deuda con sus cifras al día de hoy, sin la lista de préstamos (la respuesta de un abono). */
export class DebtWithFiguresResponseDto extends DebtResponseDto {
  @ApiProperty({ type: Number, example: 1500000, description: 'Suma de los préstamos de la deuda, en pesos.' })
  borrowed: number;

  @ApiProperty({
    type: Number,
    example: 70000,
    description:
      'Intereses generados hasta hoy, pagados o no, en pesos y sin redondear. 0 sin interés; en `FIXED_AMOUNT`, el monto pactado; en `RATE`, la tasa mensual por cada mes cumplido sobre el capital pendiente.',
  })
  interest: number;

  @ApiProperty({ type: Number, example: 0, description: 'Suma de los abonos registrados a la deuda, en pesos.' })
  paid: number;

  @ApiProperty({
    type: Number,
    example: 1570000,
    description:
      '`borrowed + interest − paid`, en pesos y sin redondear (se redondea al peso solo al mostrar). Negativo significa que se abonó de más: es saldo a favor del usuario.',
  })
  balance: number;
}

export class ListedDebtResponseDto extends DebtWithFiguresResponseDto {
  @ApiProperty({
    type: [LoanResponseDto],
    description: 'Los préstamos de la deuda, del más reciente al más antiguo.',
  })
  loans: LoanResponseDto[];
}

export class DebtListResponseDto {
  @ApiProperty({
    type: Number,
    example: 1570000,
    description: 'Total adeudado hoy, en pesos: la suma de los saldos positivos. Un saldo a favor no resta.',
  })
  totalOwed: number;

  @ApiProperty({ type: [ListedDebtResponseDto], description: 'Las deudas, ordenadas por acreedor.' })
  items: ListedDebtResponseDto[];
}
