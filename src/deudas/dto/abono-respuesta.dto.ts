import type { Type } from '@nestjs/common';
import { ApiExtraModels, ApiProperty, type ApiPropertyOptions, getSchemaPath } from '@nestjs/swagger';
import { DeudaConCifrasRespuestaDto } from './deuda-respuesta.dto.js';

/**
 * Propiedad que apunta a otro DTO con un `$ref` directo y su descripción. Con `type` y `description` Swagger envuelve
 * el `$ref` en `allOf` y la prueba de las deudas no lo resuelve; los tipos de `ApiProperty` no admiten `$ref`.
 */
const referencia = (dto: Type, description: string) =>
  ({ $ref: getSchemaPath(dto), description }) as unknown as ApiPropertyOptions;

export class AbonoRespuestaDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3610',
    description: 'Id del abono: el de su transacción en GET /transacciones. Es el que se usa para eliminarlo.',
  })
  id: string;

  @ApiProperty({ type: Number, example: 100000, description: 'Lo abonado, en pesos colombianos.' })
  monto: number;

  @ApiProperty({ type: String, format: 'date', example: '2026-11-15', description: 'Día en que se hizo el abono.' })
  fecha: string;

  @ApiProperty({ type: String, example: 'Abono a deuda', description: 'Nota del abono.' })
  descripcion: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-27T15:00:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) en que se registró.',
  })
  creadaEn: string;
}

@ApiExtraModels(AbonoRespuestaDto, DeudaConCifrasRespuestaDto)
export class AbonoRegistradoRespuestaDto {
  @ApiProperty(referencia(AbonoRespuestaDto, 'El abono registrado.'))
  abono: AbonoRespuestaDto;

  @ApiProperty(
    referencia(
      DeudaConCifrasRespuestaDto,
      'La deuda con sus cifras ya actualizadas (`abonado`, `saldo` y `saldada`), para mostrar el saldo nuevo sin otra llamada. No trae `prestamos`.',
    ),
  )
  deuda: DeudaConCifrasRespuestaDto;
}

export class ListaAbonosRespuestaDto {
  @ApiProperty({
    type: [AbonoRespuestaDto],
    description: 'Los abonos de la deuda, del más reciente al más antiguo (por `fecha` y, a igual fecha, el registrado último primero).',
  })
  items: AbonoRespuestaDto[];
}
