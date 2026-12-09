import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CATEGORY_NAME_MAX_LENGTH } from '../category.schema.js';
import { trim } from './create-category.dto.js';

export class RenameCategoryDto {
  @ApiProperty({
    type: String,
    maxLength: CATEGORY_NAME_MAX_LENGTH,
    example: 'Mascotas y veterinario',
    description: `Nuevo nombre, de 1 a ${CATEGORY_NAME_MAX_LENGTH} caracteres (se recortan los espacios de los extremos). Solo se puede cambiar el nombre: el tipo es fijo. No puede coincidir con otra categoría del mismo tipo, sin distinguir mayúsculas ni tildes.`,
  })
  @Transform(trim)
  @IsString({ message: 'name debe ser texto' })
  @IsNotEmpty({ message: 'name no puede estar vacío' })
  @MaxLength(CATEGORY_NAME_MAX_LENGTH, { message: `name no puede superar ${CATEGORY_NAME_MAX_LENGTH} caracteres` })
  name: string;
}
