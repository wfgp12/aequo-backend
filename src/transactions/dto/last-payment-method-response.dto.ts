import { ApiProperty } from '@nestjs/swagger';
import { PaymentMethod } from '../transaction.enums.js';

export class LastPaymentMethodResponseDto {
  @ApiProperty({
    type: String,
    enum: Object.values(PaymentMethod),
    nullable: true,
    description:
      'Método de pago del registro más reciente del usuario de ese tipo. `CREDIT_CARD` solo aparece con `type=EXPENSE` (una compra con tarjeta). `null` si no hay ningún registro.',
    example: PaymentMethod.CREDIT_CARD,
  })
  paymentMethod: PaymentMethod | null;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Tarjeta de esa compra, solo cuando `paymentMethod` es `CREDIT_CARD`; en los demás casos `null`.',
    example: '665f0c1e9b1d4a0012345678',
  })
  cardId: string | null;
}
