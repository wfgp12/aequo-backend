import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsNumber, IsString, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { trim } from '../../categories/dto/create-category.dto.js';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';

export const CARD_NAME_MAX = 50;

/** Un dato opcional que también puede llegar `null` (al editar lo borra): solo se valida si trae un valor. */
const OptionalValue = () => ValidateIf((_dto, value) => value !== undefined && value !== null);

/** Día del mes de 1 a 31, entero y opcional (`cutoffDay` y `paymentDay`). */
const DayOfMonth = (field: string) =>
  applyDecorators(
    OptionalValue(),
    IsInt({ message: `${field} debe ser un número entero` }),
    Min(1, { message: `${field} debe ser un día del mes entre 1 y 31` }),
    Max(31, { message: `${field} debe ser un día del mes entre 1 y 31` }),
  );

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

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 0,
    maximum: MAX_AMOUNT,
    example: 5000000,
    description: `Cupo de la tarjeta en pesos colombianos: de 0 a ${MAX_AMOUNT} y con máximo 2 decimales. El 0 es un cupo válido (no significa «sin cupo»). Opcional: sin él la tarjeta no calcula \`availableCredit\`. Al crear, \`null\` es lo mismo que no enviarlo; al editar, \`null\` borra el cupo guardado. Lo calculado a partir de él (\`availableCredit\`) no se acepta en el cuerpo.`,
  })
  @OptionalValue()
  @IsNumber(
    { allowNaN: false, allowInfinity: false, maxDecimalPlaces: 2 },
    { message: 'creditLimit debe ser un número finito con máximo 2 decimales' },
  )
  @Min(0, { message: 'creditLimit no puede ser negativo' })
  @Max(MAX_AMOUNT, { message: `creditLimit no puede superar ${MAX_AMOUNT}` })
  creditLimit?: number | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: 31,
    example: 25,
    description:
      'Día del mes (entero de 1 a 31) en que la tarjeta corta la cuenta. Es solo informativo: no cambia en qué mes cae una compra ni las cuotas. No se valida contra `paymentDay`. Opcional; al crear, `null` es lo mismo que no enviarlo y al editar, `null` lo borra.',
  })
  @DayOfMonth('cutoffDay')
  cutoffDay?: number | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 1,
    maximum: 31,
    example: 10,
    description:
      'Día del mes (entero de 1 a 31) en que se paga la tarjeta. Con él se calcula `nextPayment`; en un mes más corto (31 en abril, 30 o 31 en febrero) el pago cae el último día del mes. No se valida contra `cutoffDay`. Opcional; al crear, `null` es lo mismo que no enviarlo y al editar, `null` lo borra.',
  })
  @DayOfMonth('paymentDay')
  paymentDay?: number | null;
}
