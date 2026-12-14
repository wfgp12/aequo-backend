import { PartialType } from '@nestjs/swagger';
import { CreateObligationDto } from './create-obligation.dto.js';

/**
 * Los mismos campos y reglas que al crear, todos opcionales. Que llegue al menos uno y que ninguno sea null lo
 * comprueba el servicio. `paid`, `transactionId` y `purchaseId` no se editan: solo cambian con `…/payment`.
 */
export class UpdateObligationDto extends PartialType(CreateObligationDto) {}
