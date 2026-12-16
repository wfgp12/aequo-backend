import { day, REFERENCE_INSTALLMENT } from '../cards/purchases-harness.js';
import type { Doc } from '../common/in-memory-collection.js';
import { type BudgetsEnvironment, USER_ID } from './budgets-harness.js';

/**
 * Datos y ayudas del paquete 7.1.3 (`GET /budgets/summary`, RF-41 y RF-42): los «Base data» de
 * `criteria/07-budgets.md`. Vive en test/ (no es producción).
 */

/** «Visa»: la cuota de $1.254.700 a 12 meses (29,21 % E.A.) más el cargo activo de $30.000. */
export const VISA_ESTIMATED = REFERENCE_INSTALLMENT + 30000;
export const VISA_PENDING = VISA_ESTIMATED - 50000;
export const PENDING_OBLIGATIONS = 180000;
/** Cuota de un avance de $500.000 a 6 meses con 29,21 % E.A. */
export const CASH_ADVANCE_INSTALLMENT = 89741.08506207017;

/** La respuesta va sin redondear: se compara a 6 decimales. */
export const close = (value: number | null) => (value === null ? null : expect.closeTo(value, 6));

const SYSTEM_KEYS: Record<string, string> = {
  Alimentación: 'FOOD',
  Hogar: 'HOME',
  Transporte: 'TRANSPORT',
  'Otros egresos': 'OTHER_EXPENSES',
};

/** Una entrada de `categories` tal como debe llegar. */
export const row = (
  name: string,
  budgeted: number | null,
  actual: number,
  difference: number | null,
  projected: number,
) => ({
  categoryId: expect.any(String),
  name,
  systemKey: SYSTEM_KEYS[name] ?? null,
  budgeted: close(budgeted),
  actual: close(actual),
  difference: close(difference),
  projected: close(projected),
  percentage: close(budgeted === null ? null : (actual / budgeted) * 100),
});

/** Una entrada de `pending.byCard`. */
export const card = (name: string, estimated: number, paid: number, pending: number) => ({
  cardId: expect.any(String),
  name,
  estimated: close(estimated),
  paid: close(paid),
  pending: close(pending),
});

export const BASE_PENDING = {
  obligations: close(PENDING_OBLIGATIONS),
  cards: close(VISA_PENDING),
  total: close(PENDING_OBLIGATIONS + VISA_PENDING),
  byCard: [card('Visa', VISA_ESTIMATED, 50000, VISA_PENDING)],
};

export const BASE_CATEGORIES = [
  row('Alimentación', 600000, 300000.5, -299999.5, 300000.5),
  row('Hogar', 1200000, 1250000, 50000, 1250000),
  row('Servicios', 250000, 0, -250000, 250000),
  row('Tecnología', null, 1254700, null, 1254700),
  row('Transporte', 150000, 0, -150000, 150000),
];

export const BASE_TOTALS = { budgeted: close(2200000), actual: close(2804700.5), projected: close(3204700.5) };

export const summary = (e: BudgetsEnvironment, period = '2026-12', zone?: string) =>
  e.send('get', `/budgets/summary?period=${period}`, undefined, { zone });

/** El cuerpo de la consulta, comprobando antes que responde 200. */
export async function summaryOf(e: BudgetsEnvironment, period = '2026-12') {
  const { status, body } = await summary(e, period);
  expect(status, JSON.stringify(body)).toBe(200);
  return body;
}

export const categoryNamed = (body: Doc, name: string) =>
  (body.categories as Doc[]).find((category) => category.name === name);

/** Una transacción en la base (por defecto un egreso ordinario); `data` cambia los campos. */
export const expense = (
  e: BudgetsEnvironment,
  categoryId: unknown,
  amount: number,
  date: string,
  data: Doc = {},
  userId = USER_ID,
) => e.seedTransaction({ categoryId, amount, date: day(date), ...data }, userId);

export const cardPayment = (e: BudgetsEnvironment, cardId: string, amount: number, date: string, userId = USER_ID) =>
  e.seedPaymentWith(cardId, { amount, date: day(date) }, userId);

export const fixedCharge = (e: BudgetsEnvironment, cardId: string, value: number, data: Doc = {}, userId = USER_ID) =>
  e.seedCharge(cardId, userId, { value, ...data });

/** La general «Transporte», que el arnés de compras no siembra. */
export const seedTransport = (e: BudgetsEnvironment) =>
  e.categories.create({
    userId: null,
    name: 'Transporte',
    type: 'EXPENSE',
    isDefault: true,
    isFallback: false,
    systemKey: 'TRANSPORT',
  });

/** Los «Base data» de los criterios, con el ruido que no debe contar. */
export async function seedBaseData(e: BudgetsEnvironment) {
  const transport = await seedTransport(e);
  const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
  const technology = await e.seedCategory('Tecnología', 'EXPENSE', USER_ID);

  await e.seedBudget({ categoryId: e.food._id, amount: 600000 });
  const budgets = {
    transport: await e.seedBudget({ categoryId: transport._id, amount: 150000 }),
    services: await e.seedBudget({ categoryId: services._id, amount: 250000 }),
  };
  await e.seedBudget({ categoryId: e.food._id, amount: 999000, period: '2026-11' });

  const rentExpense = await expense(e, e.home._id, 1250000, '2026-12-05');
  await e.seedObligation({ transactionId: rentExpense });
  const obligations = {
    energy: await e.seedObligation({ categoryId: services._id, description: 'Energía', budgetedAmount: 120000 }),
    water: await e.seedObligation({ categoryId: services._id, description: 'Agua', budgetedAmount: 60000 }),
  };
  await e.seedObligation({ period: '2026-11', budgetedAmount: 777000 });

  const foodExpenses = [
    await expense(e, e.food._id, 200000.5, '2026-12-01'),
    await expense(e, e.food._id, 100000, '2026-12-31'),
  ];
  await expense(e, e.food._id, 999999, '2026-11-30');
  await expense(e, e.food._id, 888888, '2027-01-01');
  await expense(e, e.salary._id, 5000000, '2026-12-01', { type: 'INCOME' });
  await expense(e, null, 300000, '2026-12-02', { type: 'INCOME', flowType: 'BORROWED_MONEY', debtId: e.newId() });
  await expense(e, null, 90000, '2026-12-03', { flowType: 'DEBT_PAYMENT', debtId: e.newId() });

  const visa = await e.seedCard({ name: 'Visa' });
  const purchase = await e.seedPurchase(visa, {
    categoryId: technology._id,
    date: day('2026-12-10'),
    firstPayment: day('2026-12-01'),
  });
  await fixedCharge(e, visa, 30000, { description: 'Streaming' });
  await fixedCharge(e, visa, 99999, { description: 'Gimnasio', active: false });
  await cardPayment(e, visa, 50000, '2026-12-15');

  return { services, budgets, obligations, foodExpenses, visa, purchase };
}
