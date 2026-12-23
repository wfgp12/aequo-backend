import type request from 'supertest';
import type { Doc } from '../common/in-memory-collection.js';
import {
  type Figures,
  type IndicatorsEnvironment,
  type Options,
  OTHER_USER_ID,
  WORKED_EXAMPLE,
} from './indicators-harness.js';

/**
 * Apoyo de las pruebas del rango de `GET /indicators` (issue #106, RF-43, CA-RF43-31 a 58): la forma de la respuesta con
 * `from` y `to`, las consultas, los datos «R» de los criterios y el reparto de un rango en tramos de mes. Se apoya en el
 * entorno del paquete 7.3.1 (`indicators-harness.ts`), que no se toca. Vive en test/ (no es producción).
 */

export { OTHER_USER_ID, WORKED_EXAMPLE };
export type { Figures, IndicatorsEnvironment, Options };

/** Las diez claves exactas de la respuesta con `from` y `to`, en orden alfabético (sin `period`). */
export const RANGE_KEYS = [
  'borrowedMoney',
  'committedPercentage',
  'deductedContributions',
  'expenses',
  'from',
  'netOwnIncome',
  'ownIncome',
  'savedPercentage',
  'savings',
  'to',
];

/** Las nueve claves del caso mes (CA-RF43-01), en orden alfabético. */
export const MONTH_KEYS = [
  'borrowedMoney',
  'committedPercentage',
  'deductedContributions',
  'expenses',
  'netOwnIncome',
  'ownIncome',
  'period',
  'savedPercentage',
  'savings',
];

export interface RangeFigures extends Figures {
  from: string;
  to: string;
}

const AMOUNTS = ['ownIncome', 'deductedContributions', 'netOwnIncome', 'borrowedMoney', 'expenses', 'savings'] as const;

/**
 * Comprueba las diez claves exactas, `from` y `to` tal cual, los montos con 2 decimales de tolerancia y los
 * porcentajes con 6 (`toBeCloseTo`); los `null` de forma estricta (ni 0, ni NaN, ni Infinity).
 */
export function expectRange(body: Doc, expected: RangeFigures, percentageDigits = 6) {
  expect(Object.keys(body).sort(), JSON.stringify(body)).toEqual(RANGE_KEYS);
  expect(body.from).toBe(expected.from);
  expect(body.to).toBe(expected.to);
  expectFigures(body, expected, percentageDigits);
}

/** Solo las ocho cifras (sin mirar las claves ni el periodo): sirve para comparar un rango con un mes. */
export function expectFigures(body: Doc, expected: Figures, percentageDigits = 6) {
  for (const field of AMOUNTS) {
    expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeCloseTo(expected[field], 2);
  }
  for (const field of ['committedPercentage', 'savedPercentage'] as const) {
    if (expected[field] === null) expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeNull();
    else expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeCloseTo(expected[field], percentageDigits);
  }
}

/** Las ocho cifras de una respuesta, sin `period`, `from` ni `to`. */
export function figuresOf(body: Doc): Figures {
  const { ownIncome, deductedContributions, netOwnIncome, borrowedMoney, expenses, savings, committedPercentage, savedPercentage } = body;
  return { ownIncome, deductedContributions, netOwnIncome, borrowedMoney, expenses, savings, committedPercentage, savedPercentage };
}

/** `?from=<from>&to=<to>`. */
export const rangeText = (from: string, to: string) => `?from=${from}&to=${to}`;

/** `GET /indicators?from=&to=`. */
export const rangeRequest = (e: IndicatorsEnvironment, from: string, to: string, options?: Options): request.Test =>
  e.indicatorsQuery(rangeText(from, to), options);

/** Pide los indicadores del rango (espera 200) y devuelve el cuerpo. */
export async function readRange(e: IndicatorsEnvironment, from: string, to: string, options?: Options): Promise<Doc> {
  const response = await rangeRequest(e, from, to, options);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as Doc;
}

/** `GET /reports/period?from=&to=`: el oráculo de las cifras de un rango. */
export const reportOf = (e: IndicatorsEnvironment, from: string, to: string, options?: Options): request.Test =>
  e.send('get', `/reports/period?from=${from}&to=${to}`, undefined, options);

const pad = (n: number) => String(n).padStart(2, '0');

/** Los tramos de mes de un rango (`YYYY-MM-DD`): la parte de cada mes calendario que cae dentro del rango. */
export function monthSlices(from: string, to: string): { from: string; to: string }[] {
  const slices: { from: string; to: string }[] = [];
  let [year, month] = from.split('-').map(Number);
  const [lastYear, lastMonth] = to.split('-').map(Number);
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const first = `${year}-${pad(month)}-01`;
    const last = `${year}-${pad(month)}-${pad(lastDay)}`;
    slices.push({ from: first < from ? from : first, to: last > to ? to : last });
    [year, month] = month === 12 ? [year + 1, 1] : [year, month + 1];
  }
  return slices;
}

/** Los datos de los criterios: el total mensual de los aportes del ejemplo trabajado. */
export const CONTRIBUTIONS_TOTAL = 170440;

/**
 * Los datos «R» del rango (criterios del issue #106), sin aportes: ingreso, egreso, préstamo (con su deuda), compra con
 * tarjeta, pago de tarjeta, abono a la deuda y avance, de octubre a diciembre de 2026, más el ruido de fuera
 * (`2026-09-30` y `2027-01-01`).
 * Da en `2026-10-01`..`2026-12-31`: ingreso propio 9.000.000, dinero recibido 750.000, egresos 4.100.000.
 */
export async function seedRangeData(e: IndicatorsEnvironment) {
  const card = await e.seedCard();
  // Fuera del rango (antes).
  await e.seedIncome('2026-09-30', 7000000);
  await e.seedExpense('2026-09-30', 6000000);
  // Octubre.
  await e.seedIncome('2026-10-05', 3000000);
  await e.seedExpense('2026-10-10', 1000000);
  const { debt } = (await e.loan(500000, '2026-10-15')) as { debt: { id: string } };
  await e.purchase(card, 600000, '2026-10-12', 3);
  // Noviembre.
  await e.seedIncome('2026-11-05', 3000000);
  const novemberExpense = await e.seedExpense('2026-11-10', 1400000);
  await e.cardPayment(card, 200000, '2026-11-20');
  // Diciembre.
  await e.seedIncome('2026-12-05', 3000000);
  await e.seedExpense('2026-12-10', 1200000);
  await e.debtPayment(debt.id, 300000, '2026-12-15');
  await e.cashAdvance(card, 250000, '2026-12-20');
  // Fuera del rango (después).
  await e.seedIncome('2027-01-01', 5000000);
  await e.seedExpense('2027-01-01', 4000000);
  await e.cashAdvance(card, 900000, '2027-01-01');
  return { card, debtId: debt.id, novemberExpenseId: novemberExpense.id as string };
}

/** Las cifras de «R» en `2026-10-01`..`2026-12-31` sin aportes. */
export const RANGE_R: RangeFigures = {
  from: '2026-10-01',
  to: '2026-12-31',
  ownIncome: 9000000,
  deductedContributions: 0,
  netOwnIncome: 9000000,
  borrowedMoney: 750000,
  expenses: 4100000,
  savings: 4900000,
  committedPercentage: 45.55555555555556,
  savedPercentage: 54.44444444444444,
};

/** Un rango sin movimientos: todo en cero y sin porcentajes. */
export const rangeEmpty = (from: string, to: string): RangeFigures => ({
  from,
  to,
  ownIncome: 0,
  deductedContributions: 0,
  netOwnIncome: 0,
  borrowedMoney: 0,
  expenses: 0,
  savings: 0,
  committedPercentage: null,
  savedPercentage: null,
});

/**
 * Los datos de CA-RF43-58 (y de la variante de CA-RF43-47): una tarjeta con una compra anterior; dentro del rango
 * `2026-12-10`..`2026-12-20` el ingreso del día de `from`, el egreso del día de `to`, un préstamo y un pago de tarjeta del
 * día de `from`, un avance y un abono del día de `to`; fuera, los mismos tipos un día antes y un día después.
 */
export async function seedBoundaryDays(e: IndicatorsEnvironment) {
  const card = await e.seedCard();
  await e.purchase(card, 1000000, '2026-11-01', 12);
  await e.seedIncome('2026-12-10', 1000000);
  await e.seedExpense('2026-12-20', 200000);
  // Dentro de 2026-12-10..2026-12-20.
  const { debt } = (await e.loan(400000, '2026-12-10')) as { debt: { id: string } };
  await e.cardPayment(card, 100000, '2026-12-10');
  await e.cashAdvance(card, 150000, '2026-12-20');
  await e.debtPayment(debt.id, 50000, '2026-12-20');
  // Fuera: un día antes y un día después.
  const { debt: debtA } = (await e.loan(800000, '2026-12-09')) as { debt: { id: string } };
  await e.debtPayment(debtA.id, 30000, '2026-12-09');
  await e.cardPayment(card, 70000, '2026-12-09');
  await e.cashAdvance(card, 600000, '2026-12-21');
  await e.cardPayment(card, 90000, '2026-12-21');
}

/** Las cifras de los datos anteriores en `2026-12-10`..`2026-12-20` sin aportes. */
export const BOUNDARY_RANGE: RangeFigures = {
  from: '2026-12-10',
  to: '2026-12-20',
  ownIncome: 1000000,
  deductedContributions: 0,
  netOwnIncome: 1000000,
  borrowedMoney: 550000,
  expenses: 350000,
  savings: 650000,
  committedPercentage: 35,
  savedPercentage: 65,
};
