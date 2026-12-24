import { ApiProperty } from '@nestjs/swagger';
import { IsEnum } from 'class-validator';
import { TransactionType } from '../transaction.enums.js';

export class LastPaymentMethodQueryDto {
  @ApiProperty({
    enum: Object.values(TransactionType),
    description:
      'Tipo de movimiento que se va a registrar: `INCOME` o `EXPENSE`.',
    example: TransactionType.EXPENSE,
  })
  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type: TransactionType;
}
