import {
  calculateProjection,
  type ProjectableCharge,
  type ProjectablePurchase,
  type ProjectedMonth,
} from './card-projection.js';

/** Un pago de tarjeta: lo que importa es su monto y su fecha de calendario (00:00 UTC). */
export interface CardPayment {
  amount: number;
  date: Date;
}

interface CardFigures {
  today: string;
  purchases: ProjectablePurchase[];
  charges: ProjectableCharge[];
  payments: CardPayment[];
}

export interface NextPayment {
  amount: number;
  /** `YYYY-MM-DD`. */
  date: string;
}

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Año, mes (1 a 12) y día de un `YYYY-MM-DD` que exista en el calendario; si no, `RangeError`. */
function parseDay(today: unknown): { year: number; month: number; day: number } {
  const parts = typeof today === 'string' ? DAY_PATTERN.exec(today) : null;
  const [year, month, day] = (parts ?? []).slice(1).map(Number);
  const real = new Date(Date.UTC(year, month - 1, day));
  const exists = parts && real.getUTCFullYear() === year && real.getUTCMonth() === month - 1 && real.getUTCDate() === day;
  if (!exists) throw new RangeError('today debe ser una fecha real con el formato YYYY-MM-DD.');
  return { year, month, day };
}

function validatePaymentDay(paymentDay: unknown): asserts paymentDay is number {
  if (typeof paymentDay !== 'number' || !Number.isInteger(paymentDay) || paymentDay < 1 || paymentDay > 31) {
    throw new RangeError('paymentDay debe ser un entero entre 1 y 31.');
  }
}

/** El día de pago, ajustado al último día del mes cuando el mes es más corto (`month` de 1 a 12). */
const dayIn = (year: number, month: number, paymentDay: number) =>
  Math.min(paymentDay, new Date(Date.UTC(year, month, 0)).getUTCDate());

const isoDay = (year: number, month: number, day: number) =>
  new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);

/**
 * La próxima fecha con ese día de pago que sea hoy o posterior. En un mes que no tiene ese día, cae el último del mes
 * (31 en febrero es el 28 o el 29) y eso no corre el mes siguiente. `today` es `YYYY-MM-DD`.
 */
export function nextPaymentDate(paymentDay: number, today: string): string {
  const { year, month, day } = parseDay(today);
  validatePaymentDay(paymentDay);
  const thisMonth = dayIn(year, month, paymentDay);
  if (day <= thisMonth) return isoDay(year, month, thisMonth);
  const following = new Date(Date.UTC(year, month, 1));
  const followingMonth = following.getUTCMonth() + 1;
  return isoDay(following.getUTCFullYear(), followingMonth, dayIn(following.getUTCFullYear(), followingMonth, paymentDay));
}

/** La proyección de un mes con compras y cargos de una tarjeta; un cargo con un valor que no es número finito no se acepta. */
function projectMonth(month: string, purchases: ProjectablePurchase[], charges: ProjectableCharge[]): ProjectedMonth {
  if (charges.some(({ value }) => typeof value !== 'number' || !Number.isFinite(value))) {
    throw new RangeError('value de un cargo fijo debe ser un número finito.');
  }
  return calculateProjection({ month, purchases, charges });
}

/** Lo pagado en un mes (`YYYY-MM`) por la fecha de calendario del pago, sin pasarla a la zona del cliente. */
const paidIn = (payments: CardPayment[], month: string) =>
  payments.reduce((sum, { amount, date }) => (date.toISOString().slice(0, 7) === month ? sum + amount : sum), 0);

/**
 * Deuda pendiente de una tarjeta (RF-48): `O + max(0, I − max(0, P − F))`, con las cifras del mes de `today`: `O` es lo
 * que queda por cuotas (con intereses) de los meses posteriores, `I` las cuotas del mes, `F` los cargos fijos activos y
 * `P` lo pagado en el mes. Los cargos fijos no son deuda y los pagos del mes cubren primero los cargos y luego las
 * cuotas del mes; un pago de más no baja las cuotas futuras. Función pura, sin redondear, nunca negativa.
 */
export function calculateCardDebt({ today, purchases, charges, payments }: CardFigures): number {
  parseDay(today);
  const { month, installments, fixedCharges, outstandingBalance } = projectMonth(today.slice(0, 7), purchases, charges);
  const paid = paidIn(payments, month);
  return outstandingBalance + Math.max(0, installments - Math.max(0, paid - fixedCharges));
}

/**
 * Lo que falta pagar en la próxima fecha de pago: lo estimado del mes de esa fecha (cuotas vigentes + cargos fijos
 * activos) menos los pagos de ese mes, con mínimo 0. `null` si la tarjeta no tiene día de pago.
 */
export function calculateNextPayment({
  paymentDay,
  today,
  purchases,
  charges,
  payments,
}: CardFigures & { paymentDay: number | null | undefined }): NextPayment | null {
  if (paymentDay === null || paymentDay === undefined) return null;
  const date = nextPaymentDate(paymentDay, today);
  const { month, total } = projectMonth(date.slice(0, 7), purchases, charges);
  return { amount: Math.max(0, total - paidIn(payments, month)), date };
}
