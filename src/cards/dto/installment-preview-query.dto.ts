import { ApiProperty } from '@nestjs/swagger';
import { ValidateBy } from 'class-validator';
import { MonthOrCalendarDate } from '../../common/validators.js';
import { MAX_INSTALLMENTS } from './create-purchase.dto.js';

/**
 * Una query siempre llega como texto (y un parámetro repetido, como arreglo): se acepta solo texto con la forma
 * `pattern` cuyo valor numérico cumple `inRange`. Rechaza `1e3`, `0x10`, comas, signos, espacios y desbordes.
 */
const NumericText = (pattern: RegExp, inRange: (number: number) => boolean, message: string) =>
  ValidateBy({
    name: 'textoNumerico',
    validator: {
      validate: (value: unknown) => typeof value === 'string' && pattern.test(value) && inRange(Number(value)),
      defaultMessage: () => message,
    },
  });

/** Query de `GET /cards/:cardId/installment-preview`. Los números se convierten en el servicio, ya validados. */
export class InstallmentPreviewQueryDto {
  @ApiProperty({
    type: String,
    example: '1254700',
    pattern: '^\\d+(\\.\\d+)?$',
    description:
      'Valor total de la compra o del avance en pesos colombianos: número decimal con punto, mayor que cero y finito (`1254700`, `100.5`, `0.01`). No se aceptan comas, signos, espacios ni notación científica.',
  })
  @NumericText(
    /^\d+(\.\d+)?$/,
    (number) => Number.isFinite(number) && number > 0,
    'value debe ser un número decimal con punto, mayor que cero (por ejemplo 1254700 o 100.5)',
  )
  value: string;

  @ApiProperty({
    type: String,
    example: '12',
    pattern: '^\\d+$',
    description: `Número de cuotas: un entero de 1 a ${MAX_INSTALLMENTS}, sin decimales ni signo.`,
  })
  @NumericText(
    /^\d+$/,
    (number) => number >= 1 && number <= MAX_INSTALLMENTS,
    `installments debe ser un número entero de 1 a ${MAX_INSTALLMENTS}`,
  )
  installments: string;

  @ApiProperty({
    type: String,
    example: '2026-12',
    description:
      'Mes del primer pago: YYYY-MM, o una fecha real YYYY-MM-DD sin hora (se toma solo el mes). Sin restricción respecto de la fecha actual. Con él se calcula el mes del último pago.',
  })
  @MonthOrCalendarDate('firstPayment')
  firstPayment: string;
}
