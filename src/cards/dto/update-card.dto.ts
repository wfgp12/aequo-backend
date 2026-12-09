import { PartialType } from '@nestjs/swagger';
import { CreateCardDto } from './create-card.dto.js';

/**
 * Los mismos campos y reglas que al crear, todos opcionales. Que llegue al menos uno y que ninguno sea null lo
 * comprueba el servicio.
 */
export class UpdateCardDto extends PartialType(CreateCardDto) {}
