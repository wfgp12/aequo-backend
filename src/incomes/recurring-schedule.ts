// Calendario de los ingresos recurrentes (RF-44): lógica pura sobre meses `YYYY-MM` y días `YYYY-MM-DD`. «Hoy» llega ya
// en la zona horaria del usuario, así que aquí no hay relojes ni zonas.

const pad = (value: number) => String(value).padStart(2, '0');

/** El mes que sigue a `month` (`YYYY-MM`). */
export function followingMonth(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return number === 12 ? `${year + 1}-01` : `${year}-${pad(number + 1)}`;
}

/** El día en que cae el ingreso en `month`: `dayOfMonth`, o el último del mes si este es más corto (D44). */
export function effectiveDate(month: string, dayOfMonth: number): string {
  const [year, number] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return `${month}-${pad(Math.min(dayOfMonth, lastDay))}`;
}

/** El primer mes que puede generar: el mes de `today` si su día efectivo no ha pasado (hoy incluido); si no, el siguiente (D45). */
export function firstMonth(today: string, dayOfMonth: number): string {
  const month = today.slice(0, 7);
  return effectiveDate(month, dayOfMonth) >= today ? month : followingMonth(month);
}

/** Los meses, desde `startMonth`, cuyo día efectivo ya llegó a `today`, en orden y sin saltos (D44, D46). */
export function dueMonths(startMonth: string, dayOfMonth: number, today: string): string[] {
  const months: string[] = [];
  for (let month = startMonth; effectiveDate(month, dayOfMonth) <= today; month = followingMonth(month)) {
    months.push(month);
  }
  return months;
}
