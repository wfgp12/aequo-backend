import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CategorySpendingDto } from './categories-response.dto.js';
import { ComparisonType } from './comparison-query.dto.js';

/**
 * Un mes de la comparación. Las propiedades que trae dependen del `type` pedido: `balance` trae `balance`;
 * `income-expenses` trae `income` y `expenses`; `category` trae `total` y `categories`.
 */
export class ComparisonPeriodDto {
  @ApiProperty({
    type: String,
    example: '2026-09',
    description:
      'Mes comparado, `YYYY-MM`. Es el mes de la `date` de los movimientos (día calendario, UTC).',
  })
  period: string;

  @ApiPropertyOptional({
    type: Number,
    example: 1780197.87,
    description:
      'Solo con `type=balance`. Balance del mes con la regla de flujo de caja (ADR-014): income − expenses − cardPayments − debtPayments; el dinero recibido no suma. Es igual al `balance` de `GET /reports/period?month=`. Puede ser negativo. Sin redondear.',
  })
  balance?: number;

  @ApiPropertyOptional({
    type: Number,
    example: 3000000,
    description:
      'Solo con `type=income-expenses`. Ingreso propio del mes: ingresos ordinarios, sin el dinero recibido. Es igual al `income` de `GET /reports/period?month=`. Sin redondear.',
  })
  income?: number;

  @ApiPropertyOptional({
    type: Number,
    example: 900000,
    description:
      'Solo con `type=income-expenses`. Gasto propio del mes: egresos ordinarios, sin pagos de tarjeta ni abonos a deudas. Es igual al `expenses` de `GET /reports/period?month=`. Sin redondear.',
  })
  expenses?: number;

  @ApiPropertyOptional({
    type: Number,
    example: 900000,
    description:
      'Solo con `type=category`. Gasto propio del mes: los egresos ordinarios más las compras con tarjeta (por su valor completo, en el mes de la compra); es la suma de los `total` de `categories`. Vale 0 en un mes con movimientos pero sin gastos. Es igual al `total` de `GET /reports/categories?month=`.',
  })
  total?: number;

  @ApiPropertyOptional({
    type: [CategorySpendingDto],
    description:
      'Solo con `type=category`. La distribución del gasto del mes, con egresos ordinarios y compras con tarjeta juntos, con la misma forma, orden y entrada "Sin categoría" de `GET /reports/categories`: de mayor a menor `total` y, en empate, por `name` de la A a la Z. Vacío en un mes sin gastos.',
  })
  categories?: CategorySpendingDto[];
}

export class ComparisonResponseDto {
  @ApiProperty({
    enum: ComparisonType,
    example: ComparisonType.BALANCE,
    description: 'El tipo de comparación pedido.',
  })
  type: ComparisonType;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-07',
    description:
      'Primer mes del rango efectivo, `YYYY-MM`: el enviado o, si se omitió, el primer mes con movimientos. `null` si se omitió y no hay movimientos que lo definan.',
  })
  from: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2026-10',
    description:
      'Último mes del rango efectivo, `YYYY-MM`: el enviado o, si se omitió, el último mes con movimientos. `null` si se omitió y no hay movimientos que lo definan.',
  })
  to: string | null;

  @ApiProperty({
    type: [ComparisonPeriodDto],
    description:
      'Un elemento por cada mes del rango que tiene al menos un movimiento (de cualquier clase; con `type=category`, también uno que solo tenga compras con tarjeta), de más antiguo a más reciente; los meses sin movimientos no aparecen. Vacío si el rango no tiene movimientos.',
  })
  periods: ComparisonPeriodDto[];
}
