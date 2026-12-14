import { ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsMongoId, IsObject, ValidateIf, ValidateNested } from 'class-validator';
import { CreateTransactionDto } from '../../transactions/dto/create-transaction.dto.js';

/** El egreso en dinero que se crea al pagar: los mismos campos y reglas que una transacción, sin tipo ni categoría. */
export class ObligationExpenseDto extends PickType(CreateTransactionDto, [
  'amount',
  'date',
  'paymentMethod',
  'description',
] as const) {}

// Un campo enviado como null también se valida (y falla): solo el que no llega se omite.
const defined = (_dto: unknown, value: unknown) => value !== undefined;

export class PayObligationDto {
  @ApiPropertyOptional({
    type: String,
    example: '66a0b3c4d5e6f70012ab34ce',
    description:
      'Id de un egreso ordinario del usuario (`EXPENSE` de flujo `REGULAR`) que ya pagó esta obligación. No se exige que sea del mismo mes, categoría ni monto. No sirven ingresos, pagos de tarjeta ni abonos a deudas.',
  })
  @ValidateIf(defined)
  @IsMongoId({ message: 'transactionId debe ser un id de transacción válido' })
  transactionId?: string;

  @ApiPropertyOptional({
    type: String,
    example: '66a0b3c4d5e6f70012ab34cf',
    description:
      'Id de una compra con tarjeta del usuario (de tipo `PURCHASE`, registrada antes en `POST /cards/:cardId/purchases`) que pagó esta obligación. No sirven los avances.',
  })
  @ValidateIf(defined)
  @IsMongoId({ message: 'purchaseId debe ser un id de compra válido' })
  purchaseId?: string;

  @ApiPropertyOptional({
    type: ObligationExpenseDto,
    description:
      'Datos del pago en dinero (efectivo, débito o transferencia) que se registra ahora: se crea un egreso con la categoría de la obligación y se asocia. Sin `description`, el egreso lleva la de la obligación.',
  })
  @ValidateIf(defined)
  @IsObject({ message: 'expense debe ser un objeto' })
  @ValidateNested()
  @Type(() => ObligationExpenseDto)
  expense?: ObligationExpenseDto;
}
