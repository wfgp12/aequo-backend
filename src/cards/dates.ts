/** Las fechas de calendario se guardan a medianoche UTC del día indicado. */
export const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/** `[primer día del month, primer día del month siguiente)` de un `YYYY-MM`, para filtrar por la fecha de un movimiento. */
export function monthRange(month: string) {
  const [year, number] = month.split('-').map(Number);
  return { $gte: new Date(Date.UTC(year, number - 1, 1)), $lt: new Date(Date.UTC(year, number, 1)) };
}
