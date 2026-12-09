import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsNotEmpty, IsNumber, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { trim } from '../../categories/dto/create-category.dto.js';

export const CARD_NAME_MAX = 50;

export class CreateCardDto {
  @ApiProperty({
    type: String,
    maxLength: CARD_NAME_MAX,
    example: 'Visa Bancolombia',
    description: `Nombre de la tarjeta, de 1 a ${CARD_NAME_MAX} caracteres (se recortan los espacios de los extremos). Único por usuario sin distinguir mayúsculas: "Visa" y "visa" son la misma tarjeta. Las tildes cuentan como letras distintas.`,
  })
  @Transform(trim)
  @IsString({ message: 'name debe ser texto' })
  @IsNotEmpty({ message: 'name no puede estar vacío' })
  @MaxLength(CARD_NAME_MAX, { message: `name no puede superar ${CARD_NAME_MAX} caracteres` })
  name: string;

  @ApiProperty({
    type: Number,
    minimum: 0,
    maximum: 1,
    example: 0.2921,
    description:
      'Tasa efectiva anual como FRACCIÓN, no como porcentaje: 29,21 % E.A. se envía como 0.2921. Va de 0 a 1 (0 = tarjeta sin interés; 29.21 se rechaza). Se guarda sin redondear. Es la tasa vigente: cada compra copia la suya al registrarse.',
  })
  @IsNumber({}, { message: 'effectiveAnnualRate debe ser un número' })
  @Min(0, { message: 'effectiveAnnualRate no puede ser negativa' })
  @Max(1, { message: 'effectiveAnnualRate debe ser una fracción entre 0 y 1 (29,21 % se envía como 0.2921)' })
  effectiveAnnualRate: number;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    example: false,
    description:
      'Si es true, una compra a una sola cuota en esta tarjeta no paga interés (la cuota es el valor de la compra). Opcional: vale false si no se envía.',
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @IsBoolean({ message: 'interestFreeSingleInstallment debe ser verdadero o falso' })
  interestFreeSingleInstallment?: boolean;
}
