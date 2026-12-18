import { ApiProperty } from '@nestjs/swagger';

export class IndicatorsResponseDto {
  @ApiProperty({ type: String, example: '2026-12', description: 'El mes calculado, siempre `YYYY-MM`.' })
  period: string;

  @ApiProperty({
    type: Number,
    example: 3500000,
    description:
      'Ingreso propio bruto del mes en pesos: el `income` de `GET /reports/period`. Nunca incluye préstamos, avances ni otro dinero recibido (`BORROWED_MONEY`).',
  })
  ownIncome: number;

  @ApiProperty({
    type: Number,
    example: 170440,
    description:
      'Lo que los aportes de seguridad social descuentan del ingreso propio: el `deducted` de `GET /contributions/summary`. 0 si la configuración está desactivada o nunca se guardó.',
  })
  deductedContributions: number;

  @ApiProperty({
    type: Number,
    example: 3329560,
    description: 'Ingreso propio neto: `ownIncome − deductedContributions`. Es la base de los dos porcentajes y nunca es negativo.',
  })
  netOwnIncome: number;

  @ApiProperty({
    type: Number,
    example: 1000000,
    description:
      'Dinero recibido en el mes por préstamos, avances en efectivo o cualquier transacción `BORROWED_MONEY`: se informa aparte y no entra en el ingreso propio, el ahorro ni los porcentajes.',
  })
  borrowedMoney: number;

  @ApiProperty({
    type: Number,
    example: 1664780,
    description:
      'Dinero que realmente salió en el mes: egresos ordinarios + pagos de tarjeta + abonos a deudas (el `expenses` de `GET /savings/progress`, no el de `GET /reports/period`). Una compra con tarjeta no cuenta el día de la compra, sino con el pago de la tarjeta.',
  })
  expenses: number;

  @ApiProperty({
    type: Number,
    example: 1664780,
    description: 'Ahorro del mes: `netOwnIncome − expenses`, sin redondear. Puede ser negativo.',
  })
  savings: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 50,
    description:
      'Porcentaje del ingreso propio neto comprometido en egresos: `expenses / netOwnIncome × 100`, sin redondear y sin tope (125 = se gastó 25 % más). `null` si `netOwnIncome` es 0.',
  })
  committedPercentage: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 50,
    description:
      'Porcentaje del ingreso propio neto ahorrado: `savings / netOwnIncome × 100`, sin redondear; negativo si se gastó más que el ingreso. Con `committedPercentage` suma 100. `null` si `netOwnIncome` es 0.',
  })
  savedPercentage: number | null;
}
