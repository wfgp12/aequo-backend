import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNumber, IsPositive, Max, ValidateIf } from 'class-validator';
import { FechaCalendario } from '../../common/validadores.js';
import { DESCRIPCION_COMPRA_MAXIMA, DescripcionCompra } from '../../tarjetas/dto/crear-compra.dto.js';
import { MONTO_MAXIMO } from '../../transacciones/dto/crear-transaccion.dto.js';

export const DESCRIPCION_ABONO = 'Abono a deuda';

/** Cuerpo de `POST /deudas/:deudaId/abonos`. El tipo, la clasificación, el método de pago y la deuda los fija el servidor. */
export class RegistrarAbonoDto {
  @ApiProperty({
    type: Number,
    minimum: 0.01,
    maximum: MONTO_MAXIMO,
    example: 100000,
    description: `Lo que se paga, en pesos colombianos: mayor que cero, con máximo 2 decimales y como mucho ${MONTO_MAXIMO}. No puede dejar el saldo de la deuda por debajo de −0,5 (−0,5 exacto se acepta y salda la deuda).`,
  })
  @IsNumber({ maxDecimalPlaces: 2 }, { message: 'monto debe ser un número con máximo 2 decimales' })
  @IsPositive({ message: 'monto debe ser mayor que cero' })
  @Max(MONTO_MAXIMO, { message: `monto no puede superar ${MONTO_MAXIMO}` })
  monto: number;

  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-11-15',
    description:
      'Día en que se hizo el abono, `YYYY-MM-DD` real, sin hora ni zona horaria; pasado o futuro. Resta del balance del mes de esta fecha y cuenta en el saldo de inmediato, aunque sea futura.',
  })
  @FechaCalendario('fecha')
  fecha: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: DESCRIPCION_COMPRA_MAXIMA,
    example: 'Cuota de noviembre',
    description: `Nota del abono, de 1 a ${DESCRIPCION_COMPRA_MAXIMA} caracteres (se recortan los espacios de los extremos). Opcional: sin ella es "${DESCRIPCION_ABONO}".`,
  })
  @ValidateIf((_dto, valor) => valor !== undefined)
  @DescripcionCompra()
  descripcion?: string;
}
