import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { TransactionType } from '../../transactions/transaction.enums.js';
import { CATEGORY_ICONS, CATEGORY_NAME_MAX_LENGTH, type CategoryIcon } from '../category.schema.js';

/** Se valida el nombre ya sin los espacios de los extremos: "   " cuenta como vacío. */
export const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class CreateCategoryDto {
  @ApiProperty({
    type: String,
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    example: 'Mascotas',
    description: `Nombre de la categoría, de 1 a ${CATEGORY_NAME_MAX_LENGTH} caracteres (se recortan los espacios de los extremos). No puede repetir el de otra categoría del mismo tipo que el usuario ya tenga o que sea general, sin distinguir mayúsculas ni tildes.`,
  })
  @Transform(trim)
  @IsString({ message: 'name debe ser texto' })
  @IsNotEmpty({ message: 'name no puede estar vacío' })
  @MaxLength(CATEGORY_NAME_MAX_LENGTH, { message: `name no puede superar ${CATEGORY_NAME_MAX_LENGTH} caracteres` })
  name: string;

  @ApiProperty({
    enum: Object.values(TransactionType),
    example: 'EXPENSE',
    description: 'Tipo de movimiento al que aplica la categoría. No se puede cambiar después.',
  })
  @IsEnum(TransactionType, { message: 'type debe ser INCOME o EXPENSE' })
  type: TransactionType;

  @ApiProperty({
    enum: [...CATEGORY_ICONS],
    required: false,
    example: 'PET',
    description: 'Clave del icono. Si se omite queda `TAG`; `null` o una clave fuera de la lista responden 400.',
  })
  // No `IsOptional`: ese dejaría pasar `null`.
  @ValidateIf((_, value) => value !== undefined)
  @IsIn(CATEGORY_ICONS, { message: `icon debe ser una de: ${CATEGORY_ICONS.join(', ')}` })
  icon?: CategoryIcon;
}
