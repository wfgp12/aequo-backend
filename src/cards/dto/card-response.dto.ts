import { ApiProperty } from '@nestjs/swagger';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';
import { TimestampsResponseDto } from './timestamps-response.dto.js';

/** El próximo pago de una tarjeta con día de pago: cuánto falta pagar y en qué fecha. */
export class NextPaymentDto {
  @ApiProperty({
    type: Number,
    minimum: 0,
    example: 346270.05016469,
    description:
      'Lo que falta pagar en esa fecha, en pesos y sin redondear: lo estimado del mes de `date` (cuotas vigentes con sus intereses más los cargos fijos activos, igual que `total` en `GET /cards/:cardId/projection`) menos los pagos de la tarjeta fechados en ese mes. Nunca es negativo: si ya se pagó de más vale 0. Se calcula al consultar y no se guarda.',
  })
  amount: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-12-20',
    description:
      'Próxima fecha de pago (`YYYY-MM-DD`): el primer día con el `paymentDay` de la tarjeta que sea hoy o posterior, según la zona del header `X-Time-Zone`. En un mes más corto cae el último día del mes (31 en abril es el 30; 30 o 31 en febrero es el 28 o el 29).',
  })
  date: string;
}

export class CardResponseDto extends TimestampsResponseDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cd',
    description: 'Identificador de la tarjeta (ObjectId de MongoDB).',
  })
  id: string;

  @ApiProperty({
    type: String,
    example: 'Visa Bancolombia',
    description: 'Nombre de la tarjeta, sin espacios sobrantes.',
  })
  name: string;

  @ApiProperty({
    type: Number,
    example: 0.2921,
    description: 'Tasa efectiva anual vigente como fracción de 0 a 1 (0.2921 = 29,21 % E.A.). Sin redondear.',
  })
  effectiveAnnualRate: number;

  @ApiProperty({
    type: Boolean,
    example: false,
    description: 'Si es true, una compra a una sola cuota en esta tarjeta no paga interés.',
  })
  interestFreeSingleInstallment: boolean;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: MAX_AMOUNT,
    example: 5000000,
    description:
      'Cupo de la tarjeta en pesos, tal como lo registró el usuario; `null` si no lo registró. El 0 es un cupo válido y no es `null`.',
  })
  creditLimit: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: 31,
    example: 25,
    description:
      'Día de corte: el día del mes (1 a 31) en que la tarjeta corta la cuenta; `null` si no se registró. Es solo informativo: no cambia en qué mes cae una compra ni las cuotas, y no se usa en ningún cálculo.',
  })
  cutoffDay: number | null;

  @ApiProperty({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: 31,
    example: 10,
    description:
      'Día del mes en que se paga la tarjeta (1 a 31); `null` si no se registró. Sin él, `nextPayment` es `null`.',
  })
  paymentDay: number | null;

  @ApiProperty({
    type: Number,
    minimum: 0,
    example: 2057798.94036569,
    description:
      'Deuda pendiente de la tarjeta en pesos, sin redondear y nunca negativa; vale 0 si no debe nada. Se calcula al consultar con el mes de hoy según `X-Time-Zone` y no se guarda: `O + max(0, I − max(0, P − F))`, donde `O` es la suma de las cuotas, con sus intereses, de los meses posteriores al de hoy, `I` las cuotas de este mes, `F` los cargos fijos activos y `P` los pagos de la tarjeta fechados en este mes. Por eso cuenta los intereses de las cuotas futuras. Los cargos fijos no son deuda (una tarjeta con solo una suscripción debe 0); los pagos del mes cubren primero los cargos y luego las cuotas del mes, y un pago de más no baja las cuotas futuras. Las cuotas de meses anteriores no se cuentan: un pago atrasado de un mes anterior deja de verse al cambiar de mes.',
  })
  totalDebt: number;

  @ApiProperty({
    type: Number,
    nullable: true,
    example: 942201.05963431,
    description:
      '`creditLimit − totalDebt`, en pesos y sin redondear; `null` si la tarjeta no tiene cupo. Puede ser negativo (la deuda supera el cupo) y no se limita a 0. Es un estimado: NO es el cupo real del banco, porque `totalDebt` cuenta los intereses de las cuotas futuras, que el banco todavía no cobra. Se calcula al consultar y no se guarda.',
  })
  availableCredit: number | null;

  @ApiProperty({
    type: NextPaymentDto,
    nullable: true,
    description:
      'El próximo pago de la tarjeta (cuánto y cuándo); `null` si la tarjeta no tiene `paymentDay`. Una tarjeta con día de pago y sin nada por pagar no es `null`: trae `amount` 0. Se calcula al consultar y no se guarda.',
  })
  nextPayment: NextPaymentDto | null;
}
