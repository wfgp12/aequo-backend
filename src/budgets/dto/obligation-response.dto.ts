import { ApiProperty } from '@nestjs/swagger';

export class ObligationPaymentDto {
  @ApiProperty({
    type: Number,
    example: 1250000,
    description:
      'Valor del egreso que la pagó, en pesos colombianos. Con una compra con tarjeta es su valor total, no la cuota.',
  })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-05',
    description: 'Fecha del egreso o de la compra, `YYYY-MM-DD`.',
  })
  date: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'Id de la tarjeta si la pagó una compra con tarjeta; `null` si fue un egreso en dinero.',
  })
  cardId: string | null;
}

export class ObligationResponseDto {
  @ApiProperty({ type: String, example: '66a0b3c4d5e6f70012ab3701', description: 'Identificador de la obligación.' })
  id: string;

  @ApiProperty({ type: String, example: '665f1c2e9b1d4a0012ab34cd', description: 'Id de la categoría de egresos.' })
  categoryId: string;

  @ApiProperty({ type: String, example: '2026-12', description: 'Mes de la obligación, `YYYY-MM`.' })
  period: string;

  @ApiProperty({ type: String, example: 'Arriendo', description: 'Qué se debe pagar.' })
  description: string;

  @ApiProperty({
    type: Number,
    example: 1200000,
    description: 'Monto esperado en pesos colombianos. No cambia al pagar: lo realmente pagado está en `payment`.',
  })
  budgetedAmount: number;

  @ApiProperty({
    type: Boolean,
    example: false,
    description: '`true` si ya tiene un egreso asociado que la pagó; `false` si está pendiente.',
  })
  paid: boolean;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'Id del egreso en dinero que la pagó; `null` si está pendiente o la pagó una compra con tarjeta.',
  })
  transactionId: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: 'Id de la compra con tarjeta que la pagó; `null` si está pendiente o la pagó un egreso en dinero.',
  })
  purchaseId: string | null;

  @ApiProperty({
    type: ObligationPaymentDto,
    nullable: true,
    description:
      'Resumen del egreso que la pagó, leído al responder (no se guarda): `null` si está pendiente. Se actualiza si se edita ese egreso.',
  })
  payment: ObligationPaymentDto | null;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-01T15:04:05.000Z',
    description: 'Cuándo se creó, ISO 8601 en UTC.',
  })
  createdAt: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-12-03T09:30:00.000Z',
    description: 'Cuándo se modificó por última vez, ISO 8601 en UTC.',
  })
  updatedAt: string;
}
