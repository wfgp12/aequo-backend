import type { Type } from '@nestjs/common';
import { ApiExtraModels, ApiProperty, type ApiPropertyOptions, getSchemaPath } from '@nestjs/swagger';
import { DebtWithFiguresResponseDto } from './debt-response.dto.js';

/**
 * Propiedad que apunta a otro DTO con un `$ref` directo y su descripción. Con `type` y `description` Swagger envuelve
 * el `$ref` en `allOf` y la prueba de las deudas no lo resuelve; los tipos de `ApiProperty` no admiten `$ref`.
 */
const reference = (dto: Type, description: string) =>
  ({ $ref: getSchemaPath(dto), description }) as unknown as ApiPropertyOptions;

export class PaymentResponseDto {
  @ApiProperty({
    type: String,
    example: '66a0b3c4d5e6f70012ab3610',
    description: 'Id del abono: el de su transacción en GET /transactions. Es el que se usa para eliminarlo.',
  })
  id: string;

  @ApiProperty({ type: Number, example: 100000, description: 'Lo abonado, en pesos colombianos.' })
  amount: number;

  @ApiProperty({ type: String, format: 'date', example: '2026-11-15', description: 'Día en que se hizo el abono.' })
  date: string;

  @ApiProperty({ type: String, example: 'Abono a deuda', description: 'Nota del abono.' })
  description: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    example: '2026-11-27T15:00:00.000Z',
    description: 'Fecha y hora (ISO 8601, UTC) en que se registró.',
  })
  createdAt: string;
}

@ApiExtraModels(PaymentResponseDto, DebtWithFiguresResponseDto)
export class PaymentRegisteredResponseDto {
  @ApiProperty(reference(PaymentResponseDto, 'El abono registrado.'))
  payment: PaymentResponseDto;

  @ApiProperty(
    reference(
      DebtWithFiguresResponseDto,
      'La deuda con sus cifras ya actualizadas (`paid`, `balance` y `settled`), para mostrar el saldo nuevo sin otra llamada. No trae `loans`.',
    ),
  )
  debt: DebtWithFiguresResponseDto;
}

export class PaymentListResponseDto {
  @ApiProperty({
    type: [PaymentResponseDto],
    description:
      'Los abonos de la deuda, del más reciente al más antiguo (por `date` y, a igual fecha, el registrado último primero).',
  })
  items: PaymentResponseDto[];
}
