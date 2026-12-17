import { ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsOptional } from 'class-validator';
import { CreateRecurringIncomeDto } from './create-recurring-income.dto.js';

/**
 * Los mismos campos y reglas que al registrar, todos opcionales, más `active`. Que llegue al menos uno y que ninguno
 * sea null lo comprueba el servicio.
 */
export class UpdateRecurringIncomeDto extends PartialType(CreateRecurringIncomeDto) {
  @ApiPropertyOptional({
    type: Boolean,
    example: false,
    description:
      '`false` desactiva el ingreso: deja de generar y se conserva en la lista. `true` lo reactiva: no rellena los meses que estuvo inactivo, el siguiente mes a generar se calcula con la fecha de hoy y nunca queda antes del que ya tenía. Enviar `true` sobre uno activo no cambia nada.',
  })
  @IsOptional()
  @IsBoolean({ message: 'active debe ser verdadero o falso' })
  active?: boolean;
}
