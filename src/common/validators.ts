import { applyDecorators } from '@nestjs/common';
import { IsISO8601, isISO8601, Matches, ValidateBy } from 'class-validator';

/**
 * Una fecha de calendario `YYYY-MM-DD`, sin hora ni zona horaria (así no hay desfases entre cliente y servidor), y
 * que sea un día real (el 30 de febrero no existe). Los mensajes empiezan por el nombre del campo.
 */
export const CalendarDate = (field: string) =>
  applyDecorators(
    Matches(/^\d{4}-\d{2}-\d{2}$/, { message: `${field} debe tener el formato YYYY-MM-DD` }),
    IsISO8601({ strict: true }, { message: `${field} debe ser una fecha real del calendario (YYYY-MM-DD)` }),
  );

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Un mes de calendario `YYYY-MM` (mes de 01 a 12). El mensaje empieza por el nombre del campo. */
export const CalendarMonth = (field: string) =>
  Matches(MONTH, { message: `${field} debe tener el formato YYYY-MM con un mes de 01 a 12` });

/**
 * Un mes expresado como `YYYY-MM` o como una fecha real `YYYY-MM-DD` (sin hora): lo que importa es el mes y el día
 * se descarta. El mensaje empieza por el nombre del campo.
 */
export const MonthOrCalendarDate = (field: string) =>
  ValidateBy({
    name: 'monthOrCalendarDate',
    validator: {
      validate: (value: unknown) =>
        typeof value === 'string' &&
        (MONTH.test(value) || (/^\d{4}-\d{2}-\d{2}$/.test(value) && isISO8601(value, { strict: true }))),
      defaultMessage: () => `${field} debe tener el formato YYYY-MM (o una fecha real YYYY-MM-DD)`,
    },
  });
