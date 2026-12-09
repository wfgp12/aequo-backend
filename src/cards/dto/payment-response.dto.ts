import { ApiProperty } from '@nestjs/swagger';
import { TRANSACTION_PAYMENT_METHODS, PaymentMethod } from '../../transactions/transaction.enums.js';

/** Un pago de tarjeta tal como lo ve el cliente: sin usuario, `_id`, `__v`, tipo, monto ni clasificación. */
export class PaymentResponseDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3501',
    description: 'Id del pago (es el de su transacción). Sirve para eliminarlo con `DELETE …/payments/:id`.',
  })
  id: string;

  @ApiProperty({ type: String, example: '66a0b3c4d5e6f70012ab34cd', description: 'Id de la tarjeta que se pagó.' })
  cardId: string;

  @ApiProperty({
    type: Number,
    example: 300000,
    description: 'Lo que se pagó, en pesos colombianos, tal como se guardó (sin redondear).',
  })
  value: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-05',
    description: 'Día del pago, `YYYY-MM-DD`. El pago cuenta en el balance de este mes.',
  })
  date: string;

  @ApiProperty({
    enum: TRANSACTION_PAYMENT_METHODS,
    example: 'TRANSFER',
    description: 'Con qué se pagó: `CASH`, `DEBIT` o `TRANSFER`.',
  })
  paymentMethod: PaymentMethod;

  @ApiProperty({ type: String, example: 'Pago de diciembre', description: 'Nota del pago.' })
  description: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-15T12:00:00.000Z',
    description: 'Cuándo se registró el pago, en ISO 8601 UTC.',
  })
  createdAt: string;
}

/** Lo pagado en un mes frente al total estimado de la tarjeta para ese mes. Todos los montos van sin redondear. */
export class PaymentComparisonDto {
  @ApiProperty({
    type: String,
    example: '2026-12',
    description: 'Mes comparado, `YYYY-MM`: el de la `date` del pago (no el mes actual).',
  })
  month: string;

  @ApiProperty({
    type: Number,
    example: 346270.05016469,
    description:
      'Total estimado a pagar ese mes: cuotas vigentes más cargos fijos activos (el `total` de `GET …/projection` para ese mes).',
  })
  estimated: number;

  @ApiProperty({
    type: Number,
    example: 300000,
    description:
      'Suma de todos los pagos de esta tarjeta cuya fecha cae en ese mes, incluido el que se acaba de registrar. No cuentan avances, compras, abonos ni pagos de otras tarjetas.',
  })
  paid: number;

  @ApiProperty({
    type: Number,
    example: -46270.05016469,
    description:
      '`paid − estimated`. Negativa: falta por pagar. Positiva: se pagó de más. Cero: pago exacto. No se redondea: pagar el estimado redondeado al peso deja una diferencia mínima, no cero.',
  })
  difference: number;
}

/** Respuesta de `POST /cards/:cardId/payments`: el pago y su comparación con el total estimado del mes. */
export class RegisteredPaymentResponseDto extends PaymentResponseDto {
  @ApiProperty({
    type: () => PaymentComparisonDto,
    nullable: true,
    description:
      'Comparación del mes del pago con el total estimado, ya con este pago incluido. La propiedad siempre está; es `null` si el pago se guardó pero no se pudo calcular: no se registra de nuevo y se consulta con `GET /cards/:cardId/projection?month=` del mes del pago.',
    example: { month: '2026-12', estimated: 346270.05016469, paid: 300000, difference: -46270.05016469 },
  })
  comparison: PaymentComparisonDto | null;
}
