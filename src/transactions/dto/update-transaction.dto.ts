import { PartialType } from '@nestjs/swagger';
import { CreateTransactionDto } from './create-transaction.dto.js';

/**
 * Los mismos campos y reglas que al crear, todos opcionales (RF-08: se puede editar cualquier campo, incluido el
 * tipo). Que llegue al menos uno lo comprueba el servicio.
 */
export class UpdateTransactionDto extends PartialType(CreateTransactionDto) {}
