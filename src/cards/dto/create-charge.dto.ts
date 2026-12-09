import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsNumber, IsPositive, IsString, MaxLength, ValidateIf } from 'class-validator';
import { trim } from '../../categories/dto/create-category.dto.js';

export const CHARGE_DESCRIPTION_MAX = 100;

export class CreateChargeDto {
  @ApiProperty({
    type: String,
    maxLength: CHARGE_DESCRIPTION_MAX,
    example: 'Netflix',
    description: `Qué se cobra cada mes, de 1 a ${CHARGE_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos). Se pueden repetir descripciones en una misma tarjeta.`,
  })
  @Transform(trim)
  @IsString({ message: 'description debe ser texto' })
  @IsNotEmpty({ message: 'description no puede estar vacía' })
  @MaxLength(CHARGE_DESCRIPTION_MAX, {
    message: `description no puede superar ${CHARGE_DESCRIPTION_MAX} caracteres`,
  })
  description: string;

  @ApiProperty({
    type: Number,
    example: 38900,
    description:
      'Monto mensual en pesos colombianos, mayor que cero y sin tope. No se redondea. Para dejar de cobrarlo se desactiva el cargo (`active`), no se pone en cero.',
  })
  @IsNumber({}, { message: 'value debe ser un número' })
  @IsPositive({ message: 'value debe ser mayor que cero' })
  value: number;

  @ApiPropertyOptional({
    type: Boolean,
    default: true,
    example: true,
    description:
      'Si el cargo está activo. Un cargo inactivo se conserva pero deja de sumarse al total del mes de la tarjeta. Opcional: vale true si no se envía.',
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsBoolean({ message: 'active debe ser verdadero o falso' })
  active?: boolean;
}
