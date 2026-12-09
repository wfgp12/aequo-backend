import { ApiProperty } from '@nestjs/swagger';
import { PurchaseType } from '../credit-purchase.enums.js';

/** Las cifras de un mes de la tarjeta. Todos los montos son pesos sin redondear (el cliente redondea al mostrar). */
export class ProjectionMonthDto {
  @ApiProperty({ type: String, example: '2026-12', description: 'Mes de estas cifras, `YYYY-MM`.' })
  month: string;

  @ApiProperty({
    type: Number,
    example: 291270.05016469,
    description:
      'Suma de las cuotas vigentes del mes de todas las compras y avances (cada una con su propia tasa): las que cumplen `firstPayment ≤ month ≤ lastPaymentMonth`. 0 si ninguna está vigente.',
  })
  installments: number;

  @ApiProperty({
    type: Number,
    example: 55000,
    description:
      'Suma de los cargos fijos activos de la tarjeta. Se repite igual en cada mes: el cargo no guarda fechas de inicio ni de fin.',
  })
  fixedCharges: number;

  @ApiProperty({
    type: Number,
    example: 346270.05016469,
    description: 'Total estimado a pagar en el mes: `installments` + `fixedCharges`.',
  })
  total: number;

  @ApiProperty({
    type: Number,
    example: 1766528.890201,
    description:
      'Saldo pendiente después del pago de este mes: suma de las cuotas (con sus intereses) de todos los meses posteriores. No incluye cargos fijos, no descuenta pagos hechos y cuenta completas las compras cuyo primer pago aún no llega. No es el capital adeudado.',
  })
  outstandingBalance: number;
}

/** La cuota que una compra o un avance aporta al mes de referencia. */
export class InstallmentDetailDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34ef',
    description: 'Id de la compra o del avance (el mismo `id` de `GET …/purchases`), para abrirla o editarla.',
  })
  purchaseId: string;

  @ApiProperty({
    type: String,
    example: 'Televisor',
    description: 'Descripción tal como está guardada. Un avance registrado sin descripción lleva `Avance en efectivo`.',
  })
  description: string;

  @ApiProperty({
    enum: Object.values(PurchaseType),
    example: 'PURCHASE',
    description: '`PURCHASE` (compra a cuotas) o `CASH_ADVANCE` (avance en efectivo diferido a cuotas).',
  })
  type: PurchaseType;

  @ApiProperty({
    type: Number,
    example: 1,
    description:
      'Número de la cuota que se paga en el mes de referencia: meses transcurridos desde el mes del primer pago, más 1. Va de 1 a `totalInstallments`.',
  })
  installmentNumber: number;

  @ApiProperty({
    type: Number,
    example: 12,
    description: 'Cuotas en las que se diferió la compra o el avance.',
  })
  totalInstallments: number;

  @ApiProperty({
    type: Number,
    example: 119802.1331718775,
    description:
      'Cuota mensual de esta compra, con su propia tasa (`appliedEffectiveAnnualRate`) y bandera `interestFreeSingleInstallment`, sin redondear. La suma de las cuotas del detalle es `installments` del mes de referencia.',
  })
  installment: number;
}

/** Total del mes de referencia, su saldo pendiente y la proyección de los meses siguientes de una tarjeta. */
export class ProjectionResponseDto extends ProjectionMonthDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Id de la tarjeta consultada.',
  })
  cardId: string;

  @ApiProperty({
    type: () => [InstallmentDetailDto],
    description:
      'Qué compras y avances componen `installments` en el mes de referencia: una fila por cada compra o avance vigente (`firstPayment ≤ month ≤ lastPaymentMonth`), de la más reciente a la más antigua (fecha de la compra, luego creación). Los cargos fijos no aparecen (están en `fixedCharges`). `[]` si ninguna está vigente. Solo se informa en el mes de referencia; las filas de `projection` no lo traen.',
    example: [
      {
        purchaseId: '66a0b3c4d5e6f70012ab34ef',
        description: 'Televisor',
        type: 'PURCHASE',
        installmentNumber: 1,
        totalInstallments: 12,
        installment: 119802.1331718775,
      },
    ],
  })
  details: InstallmentDetailDto[];

  @ApiProperty({
    type: Number,
    example: 300000,
    description:
      'Suma de los pagos de la tarjeta (`POST …/payments`) cuya fecha cae en el mes de referencia. 0 si no hay ninguno. Solo se informa en el mes de referencia; las filas de `projection` no lo traen.',
  })
  paid: number;

  @ApiProperty({
    type: Number,
    example: -46270.05016469,
    description:
      '`paid − total` del mes de referencia. Negativa: falta por pagar; positiva: se pagó de más; cero: pago exacto. Sin pagos es `-total`. Los pagos no cambian `installments`, `fixedCharges`, `total` ni `outstandingBalance`.',
  })
  difference: number;

  @ApiProperty({
    type: () => [ProjectionMonthDto],
    description:
      'Los meses siguientes al de referencia, uno por mes y sin saltos, hasta el último mes con cuotas (el `lastPaymentMonth` más lejano de las compras). Un mes sin cuotas aparece con solo los cargos fijos. `[]` si no queda ninguna cuota posterior; los cargos no la alargan.',
    example: [
      {
        month: '2027-01',
        installments: 209543.21823395,
        fixedCharges: 55000,
        total: 264543.21823395,
        outstandingBalance: 1556985.671967,
      },
    ],
  })
  projection: ProjectionMonthDto[];
}
