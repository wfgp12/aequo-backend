import { ApiProperty } from '@nestjs/swagger';
import { TRANSACTION_PAYMENT_METHODS } from '../../transactions/transaction.enums.js';
import { TransactionResponseDto } from '../../transactions/dto/transaction-response.dto.js';

export class RecurringIncomeResponseDto {
  @ApiProperty({ type: String, example: '66a0b3c4d5e6f70012ab3801', description: 'Identificador del ingreso recurrente.' })
  id: string;

  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34cd',
    description: 'Id de la categoría de ingresos. Si la categoría se elimina, pasa a «Otros ingresos».',
  })
  categoryId: string;

  @ApiProperty({ type: String, example: 'Salario', description: 'Nombre del ingreso, que también lleva cada transacción generada.' })
  description: string;

  @ApiProperty({ type: Number, example: 3500000, description: 'Monto de cada mes, en pesos colombianos.' })
  amount: number;

  @ApiProperty({
    type: Number,
    example: 15,
    description: 'Día del mes en que llega el dinero (1 a 31); en un mes más corto cae en su último día.',
  })
  dayOfMonth: number;

  @ApiProperty({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'TRANSFER',
    description: 'Método de pago de las transacciones que se generen.',
  })
  paymentMethod: string;

  @ApiProperty({
    type: Boolean,
    example: true,
    description: '`true` si genera cada mes; `false` si está desactivado (sigue en la lista, sin generar).',
  })
  active: boolean;

  @ApiProperty({ type: String, example: '2026-12-10T15:04:05.000Z', description: 'Cuándo se registró, en ISO 8601 (UTC).' })
  createdAt: string;

  @ApiProperty({
    type: String,
    example: '2026-12-11T09:30:00.000Z',
    description: 'Cuándo se modificó por última vez, en ISO 8601 (UTC).',
  })
  updatedAt: string;
}

export class GenerationResponseDto {
  @ApiProperty({
    type: [TransactionResponseDto],
    description:
      'Las transacciones que creó esta llamada, de la fecha más antigua a la más reciente. Vacío si no había nada pendiente. No incluye las que ya existían.',
  })
  items: TransactionResponseDto[];
}
