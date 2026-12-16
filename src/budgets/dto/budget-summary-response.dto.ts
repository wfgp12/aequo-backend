import { ApiProperty } from '@nestjs/swagger';

export class PendingCardDto {
  @ApiProperty({ type: String, example: '66a0b3c4d5e6f70012ab3801', description: 'Id de la tarjeta.' })
  cardId: string;

  @ApiProperty({ type: String, example: 'Visa', description: 'Nombre de la tarjeta.' })
  name: string;

  @ApiProperty({
    type: Number,
    example: 149802.13317,
    description:
      'Pago estimado del mes, sin redondear: el `total` de la proyección de la tarjeta (cuotas vigentes más cargos fijos activos).',
  })
  estimated: number;

  @ApiProperty({
    type: Number,
    example: 50000,
    description: 'Suma de los pagos de la tarjeta con fecha en el mes consultado.',
  })
  paid: number;

  @ApiProperty({
    type: Number,
    example: 99802.13317,
    description: 'Lo que falta: `estimated − paid`, sin redondear; `0` si falta menos de medio peso o se pagó de más.',
  })
  pending: number;
}

export class PendingSummaryDto {
  @ApiProperty({
    type: Number,
    example: 180000,
    description: 'Suma de `budgetedAmount` de las obligaciones fijas del mes sin pagar.',
  })
  obligations: number;

  @ApiProperty({ type: Number, example: 99802.13317, description: 'Suma de `byCard[].pending`.' })
  cards: number;

  @ApiProperty({ type: Number, example: 279802.13317, description: '`obligations` más `cards`.' })
  total: number;

  @ApiProperty({
    type: [PendingCardDto],
    description:
      'Una entrada por tarjeta con estimado o pagos en el mes, por nombre sin distinguir mayúsculas ni tildes.',
  })
  byCard: PendingCardDto[];
}

export class CategoryComparisonDto {
  @ApiProperty({
    type: String,
    nullable: true,
    example: '665f1c2e9b1d4a0012ab34cd',
    description: 'Id de la categoría; `null` en la entrada «Sin categoría».',
  })
  categoryId: string | null;

  @ApiProperty({ type: String, example: 'Alimentación', description: 'Nombre de la categoría o «Sin categoría».' })
  name: string;

  @ApiProperty({
    type: String,
    nullable: true,
    example: 'FOOD',
    description: 'Clave estable de las categorías generales, para traducirlas; `null` en las personales.',
  })
  systemKey: string | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 600000,
    description:
      'El presupuesto de la categoría o, si no tiene, la suma de sus obligaciones del mes (pagadas y pendientes); `null` si no hay ninguno.',
  })
  budgeted: number | null;

  @ApiProperty({
    type: Number,
    example: 300000.5,
    description: 'Gasto del mes en la categoría: el mismo de GET /reports/categories.',
  })
  actual: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: -299999.5,
    description: '`actual − budgeted` (positivo: se excedió); `null` si no hay presupuestado.',
  })
  difference: number | null;

  @ApiProperty({
    type: Number,
    example: 300000.5,
    description:
      'Con gasto, `actual` más las obligaciones pendientes; sin gasto, el mayor entre el presupuesto y las pendientes.',
  })
  projected: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 50.000083,
    description:
      'Porcentaje usado: `actual / budgeted × 100`, sin redondear y sin tope (puede pasar de 100); `null` si no hay presupuestado.',
  })
  percentage: number | null;
}

export class SummaryTotalsDto {
  @ApiProperty({ type: Number, example: 2200000, description: 'Suma de `budgeted` (los `null` cuentan como 0).' })
  budgeted: number;

  @ApiProperty({ type: Number, example: 2804700.5, description: 'Suma de `actual`.' })
  actual: number;

  @ApiProperty({ type: Number, example: 3204700.5, description: 'Suma de `projected`.' })
  projected: number;
}

export class BudgetSummaryResponseDto {
  @ApiProperty({ type: String, example: '2026-12', description: 'Mes consultado, `YYYY-MM`.' })
  period: string;

  @ApiProperty({ type: PendingSummaryDto, description: 'Lo que falta por pagar en el mes (RF-41).' })
  pending: PendingSummaryDto;

  @ApiProperty({
    type: [CategoryComparisonDto],
    description:
      'Presupuesto frente a real de las categorías con presupuesto, obligación o gasto en el mes (RF-42), por nombre y «Sin categoría» al final.',
  })
  categories: CategoryComparisonDto[];

  @ApiProperty({ type: SummaryTotalsDto, description: 'Sumas de todas las entradas de `categories`.' })
  totals: SummaryTotalsDto;
}
