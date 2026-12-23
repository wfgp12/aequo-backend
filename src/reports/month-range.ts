import { BadRequestException } from '@nestjs/common';

/** Tope de meses de un rango: la evolución rellena un punto por mes, así que el rango no puede crecer sin límite. */
export const MAX_MONTHS = 120;

/** Posición absoluta del mes `YYYY-MM` (años * 12 + mes), para contar y recorrer meses sin pasar por fechas. */
const indexOf = (month: string) => {
  const [year, number] = month.split('-').map(Number);
  return year * 12 + number - 1;
};

const monthOf = (index: number) =>
  `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;

/** Cantidad de meses del rango, ambos extremos incluidos. */
export const countMonths = (from: string, to: string) =>
  indexOf(to) - indexOf(from) + 1;

/** Cada mes `YYYY-MM` del rango, ambos extremos incluidos y en orden. */
export const monthsBetween = (from: string, to: string): string[] =>
  Array.from({ length: countMonths(from, to) }, (_, i) =>
    monthOf(indexOf(from) + i),
  );

/** Rechaza un rango invertido o de más de `MAX_MONTHS` meses. Los meses `YYYY-MM` se comparan como texto. */
export function validateMonthRange(from: string, to: string): void {
  if (from > to)
    throw new BadRequestException(['from no puede ser posterior a to']);
  if (countMonths(from, to) > MAX_MONTHS) {
    throw new BadRequestException([
      `el rango no puede abarcar más de ${MAX_MONTHS} meses; envía from para acotarlo`,
    ]);
  }
}
