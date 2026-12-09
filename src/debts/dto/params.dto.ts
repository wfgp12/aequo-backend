import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';

/** Ruta `/debts/:debtId/loans/:loanId`. */
export class LoanIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3601',
    description: 'Id de la deuda, tal como lo devuelven POST /debts/loans y GET /debts.',
  })
  @IsMongoId({ message: 'debtId debe ser un id de deuda válido' })
  debtId: string;

  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3602',
    description: 'Id del préstamo de esa deuda, tal como lo devuelven POST /debts/loans y GET /debts.',
  })
  @IsMongoId({ message: 'loanId debe ser un id de préstamo válido' })
  loanId: string;
}

/** Ruta `/debts/:debtId/payments`. */
export class DebtIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3601',
    description: 'Id de la deuda, tal como lo devuelven POST /debts/loans y GET /debts.',
  })
  @IsMongoId({ message: 'debtId debe ser un id de deuda válido' })
  debtId: string;
}

/** Ruta `/debts/:debtId/payments/:paymentId`. */
export class PaymentIdParamDto extends DebtIdParamDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3610',
    description: 'Id del abono de esa deuda, tal como lo devuelven POST y GET /debts/:debtId/payments.',
  })
  @IsMongoId({ message: 'paymentId debe ser un id de abono válido' })
  paymentId: string;
}
