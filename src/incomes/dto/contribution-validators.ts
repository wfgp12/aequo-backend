import { applyDecorators } from '@nestjs/common';
import { IsNumber, Max, Min, ValidateBy, type ValidationArguments } from 'class-validator';
import { MAX_AMOUNT } from '../../transactions/dto/create-transaction.dto.js';

/**
 * Hasta `places` decimales. No usa `IsNumber({ maxDecimalPlaces })`: con números muy pequeños (1e-7) su
 * `toString().split('.')` falla y la petición terminaría en 500. `toFixed` redondea el valor exacto del número y,
 * si al volver a leerlo es el mismo, el número tenía a lo sumo esos decimales (0.07 o 1.005 pasan; 1e-7 y 4.0001 no).
 */
const MaxDecimals = (field: string, places: number) =>
  ValidateBy({
    name: 'maxDecimals',
    validator: {
      validate: (value: unknown) => typeof value === 'number' && Number(value.toFixed(places)) === value,
      defaultMessage: () => `${field} debe tener como máximo ${places} decimales`,
    },
  });

const Finite = (field: string) =>
  IsNumber({ allowNaN: false, allowInfinity: false }, { message: `${field} debe ser un número` });

/** La base de cotización: pesos de 0 a 999.999.999.999 con 2 decimales como mucho. */
export const ContributionBase = (field: string) =>
  applyDecorators(
    Finite(field),
    Min(0, { message: `${field} no puede ser negativa` }),
    Max(MAX_AMOUNT, { message: `${field} no puede superar ${MAX_AMOUNT}` }),
    MaxDecimals(field, 2),
  );

/** Un porcentaje de 0 a 100 con 3 decimales como mucho (las tarifas de ARL traen tres, como 0,522). */
export const Percentage = (field: string) =>
  applyDecorators(
    Finite(field),
    Min(0, { message: `${field} no puede ser negativo` }),
    Max(100, { message: `${field} no puede superar 100` }),
    MaxDecimals(field, 3),
  );

const PERCENTAGES = ['healthPercentage', 'pensionPercentage', 'arlPercentage'];

/**
 * Los tres porcentajes juntos no pasan de 100. Se suman en milésimas enteras: con decimales (0.1 + 0.2 + 99.7) la
 * suma en coma flotante puede dar 100.00000000000001 y rechazaría una configuración válida. Si algún porcentaje no es
 * un número, no opina: ya lo rechaza su propio validador.
 */
export const PercentagesSum = () =>
  ValidateBy({
    name: 'percentagesSum',
    validator: {
      validate: (_value: unknown, { object }: ValidationArguments) => {
        const values = PERCENTAGES.map((name) => (object as Record<string, unknown>)[name]);
        if (!values.every((value) => typeof value === 'number' && Number.isFinite(value))) return true;
        const thousandths = values.reduce<number>((sum, value) => sum + Math.round((value as number) * 1000), 0);
        return thousandths <= 100_000;
      },
      defaultMessage: () => 'healthPercentage, pensionPercentage y arlPercentage no pueden sumar más de 100',
    },
  });
