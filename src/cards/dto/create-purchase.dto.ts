import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsMongoId,
  IsNotEmpty,
  IsNumber,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import { trim } from '../../categories/dto/create-category.dto.js';
import { CalendarDate, MonthOrCalendarDate } from '../../common/validators.js';

export const PURCHASE_DESCRIPTION_MAX = 200;
export const MAX_INSTALLMENTS = 60;

/** Reglas de `description` de una compra o un avance: texto de 1 a 200 caracteres, sin los espacios de los extremos. */
export const PurchaseDescription = () =>
  applyDecorators(
    Transform(trim),
    IsString({ message: 'description debe ser texto' }),
    IsNotEmpty({ message: 'description no puede estar vacía' }),
    MaxLength(PURCHASE_DESCRIPTION_MAX, {
      message: `description no puede superar ${PURCHASE_DESCRIPTION_MAX} caracteres`,
    }),
  );

export class CreatePurchaseDto {
  @ApiProperty({
    type: String,
    maxLength: PURCHASE_DESCRIPTION_MAX,
    example: 'Televisor',
    description: `Qué se compró, de 1 a ${PURCHASE_DESCRIPTION_MAX} caracteres (se recortan los espacios de los extremos).`,
  })
  @PurchaseDescription()
  description: string;

  @ApiProperty({
    type: String,
    example: '665f1c2e9b1d4a0012ab34ce',
    description:
      'Id de la categoría de gasto, tal como lo devuelve GET /categories. Debe existir y ser general o del propio usuario (si no, responde 404) y ser de egresos (una categoría de ingresos responde 400).',
  })
  @IsMongoId({ message: 'categoryId debe ser un id de categoría válido' })
  categoryId: string;

  @ApiProperty({
    type: Number,
    example: 1254700,
    description:
      'Valor total de la compra en pesos colombianos, mayor que cero y con decimales permitidos. Se guarda sin redondear.',
  })
  @IsNumber({}, { message: 'value debe ser un número' })
  @IsPositive({ message: 'value debe ser mayor que cero' })
  value: number;

  @ApiProperty({
    type: Number,
    minimum: 1,
    maximum: MAX_INSTALLMENTS,
    example: 12,
    description: `Número de cuotas: un entero de 1 a ${MAX_INSTALLMENTS}.`,
  })
  @IsInt({ message: 'installments debe ser un número entero' })
  @Min(1, { message: 'installments debe ser al menos 1' })
  @Max(MAX_INSTALLMENTS, { message: `installments no puede superar ${MAX_INSTALLMENTS}` })
  installments: number;

  @ApiProperty({
    type: String,
    example: '2026-12',
    description:
      'Mes del primer pago: YYYY-MM, o una fecha real YYYY-MM-DD sin hora (se toma solo el mes). Puede ser anterior, igual o posterior al mes de la compra. Siempre se devuelve como YYYY-MM.',
  })
  @MonthOrCalendarDate('firstPayment')
  firstPayment: string;

  @ApiPropertyOptional({
    type: String,
    format: 'date',
    example: '2026-11-10',
    description:
      'Día de la compra en formato YYYY-MM-DD, sin hora ni zona horaria. Opcional: sin ella es hoy en la zona del header `X-Time-Zone` (UTC sin el header). La compra cuenta en el mes de esta fecha.',
  })
  @ValidateIf((_dto, value) => value !== undefined)
  @CalendarDate('date')
  date?: string;
}
