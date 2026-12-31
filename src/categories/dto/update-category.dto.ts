import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsIn, IsNotEmpty, IsString, MaxLength, ValidateIf } from 'class-validator';
import { CATEGORY_ICONS, CATEGORY_NAME_MAX_LENGTH, type CategoryIcon } from '../category.schema.js';
import { trim } from './create-category.dto.js';

/** Se valida el campo si llega, o si no llega ninguno de los dos: así `{}` responde 400 nombrando ambos. */
const sentOrEmptyBody = (dto: UpdateCategoryDto, value: unknown) =>
  value !== undefined || (dto.name === undefined && dto.icon === undefined);

export class UpdateCategoryDto {
  @ApiProperty({
    type: String,
    required: false,
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    example: 'Mascotas y veterinario',
    description: `Nuevo nombre, de 1 a ${CATEGORY_NAME_MAX_LENGTH} caracteres (se recortan los espacios de los extremos). No puede coincidir con otra categoría del mismo tipo, sin distinguir mayúsculas ni tildes. Debe llegar \`name\`, \`icon\` o ambos.`,
  })
  @Transform(trim)
  @ValidateIf(sentOrEmptyBody)
  @IsString({ message: 'name debe ser texto' })
  @IsNotEmpty({ message: 'name no puede estar vacío' })
  @MaxLength(CATEGORY_NAME_MAX_LENGTH, { message: `name no puede superar ${CATEGORY_NAME_MAX_LENGTH} caracteres` })
  name?: string;

  @ApiProperty({
    enum: [...CATEGORY_ICONS],
    required: false,
    example: 'PET',
    description: 'Nueva clave del icono. Debe llegar `name`, `icon` o ambos.',
  })
  @ValidateIf(sentOrEmptyBody)
  @IsIn(CATEGORY_ICONS, { message: `icon debe ser una de: ${CATEGORY_ICONS.join(', ')}` })
  icon?: CategoryIcon;
}
