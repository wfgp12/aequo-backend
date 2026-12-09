import { PartialType } from '@nestjs/swagger';
import { CreateSavingGoalDto } from './create-saving-goal.dto.js';

/**
 * Los mismos campos y reglas que al crear, todos opcionales. Que llegue al menos uno, que ninguno sea null y que un
 * cambio de tipo traiga su valor lo comprueba el servicio.
 */
export class UpdateSavingGoalDto extends PartialType(CreateSavingGoalDto) {}
