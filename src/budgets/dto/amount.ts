import { applyDecorators } from '@nestjs/common';
import { IsNumber, IsPositive, Max } from 'class-validator';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';

/** Un monto en pesos: mayor que cero, máximo 999.999.999.999 y 2 decimales. El mensaje empieza por el nombre del campo. */
export const PositiveAmount = (field: string) =>
  applyDecorators(
    IsNumber({ maxDecimalPlaces: 2 }, { message: `${field} debe ser un número con máximo 2 decimales` }),
    IsPositive({ message: `${field} debe ser mayor que cero` }),
    Max(MAX_AMOUNT, { message: `${field} no puede superar ${MAX_AMOUNT}` }),
  );
