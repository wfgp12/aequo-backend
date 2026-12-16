import { expectError, OTHER_USER_ID, useBudgetsEnvironment } from '../../test/budgets/budgets-harness.js';
import {
  BASE_CATEGORIES,
  BASE_PENDING,
  BASE_TOTALS,
  cardPayment,
  expense,
  fixedCharge,
  seedBaseData,
  summaryOf,
} from '../../test/budgets/summary-scenario.js';

// Paquete 7.1.3 (RF-41, RF-42): entrada, sesión, aislamiento entre usuarios y ausencia de efectos.
describe('Acceso y entrada de GET /budgets/summary (integración)', () => {
  const e = useBudgetsEnvironment();
  const get = (query: string, token?: string | null) =>
    e.send('get', `/budgets/summary${query}`, undefined, { token });

  it.each([
    '',
    '?period=',
    '?period=2026-13',
    '?period=2026-1',
    '?period=2026-12-01',
    '?period=abc',
    '?period=2026-12&period=2026-11',
    '?period=2026-12&userId=665f1c2e9b1d4a0012ab0000',
    '?period=2026-12&month=2026-12',
    '?month=2026-12',
  ])('CA-RF41-12 responde 400 con la consulta «%s»', async (query) => {
    expectError(await get(query), 400, 'VALIDATION_ERROR');
  });

  it.each([
    ['sin token', null],
    ['con un token inválido', 'no-es-un-token'],
  ])('CA-RF41-13 %s responde 401', async (_case, token) => {
    expectError(await get('?period=2026-12', token), 401, 'INVALID_SESSION');
  });

  it('CA-RF41-14 los datos de otro usuario nunca cuentan ni aparecen', async () => {
    await seedBaseData(e);
    const theirs = await e.seedCategory('Categoría ajena', 'EXPENSE', OTHER_USER_ID);
    const theirCard = await e.seedCard({ name: 'Tarjeta ajena' }, OTHER_USER_ID);
    const theirIds = [
      theirs.id,
      theirCard,
      await e.seedBudget({ userId: OTHER_USER_ID, categoryId: e.food._id, amount: 111111 }),
      await e.seedBudget({ userId: OTHER_USER_ID, categoryId: theirs._id, amount: 222222 }),
      await e.seedObligation({ userId: OTHER_USER_ID, budgetedAmount: 333333 }),
      await e.seedPurchase(theirCard, { categoryId: e.food._id }, OTHER_USER_ID),
      await fixedCharge(e, theirCard, 44444, {}, OTHER_USER_ID),
      await cardPayment(e, theirCard, 5555, '2026-12-05', OTHER_USER_ID),
      await expense(e, e.food._id, 66666, '2026-12-05', {}, OTHER_USER_ID),
      await expense(e, theirs._id, 7777, '2026-12-05', {}, OTHER_USER_ID),
    ];

    const body = await summaryOf(e);

    expect(body.pending).toEqual(BASE_PENDING);
    expect(body.categories).toEqual(BASE_CATEGORIES);
    expect(body.totals).toEqual(BASE_TOTALS);
    const text = JSON.stringify(body);
    for (const id of theirIds) expect(text).not.toContain(id);
    expect(text).not.toContain('ajena');
  });

  it('CA-RF41-15 consultar no crea, modifica ni elimina nada', async () => {
    await seedBaseData(e);
    const stored = () =>
      JSON.stringify(
        [e.budgets, e.obligations, e.transactions, e.purchases, e.cards, e.charges, e.categories].map(
          (collection) => collection.docs,
        ),
      );
    const before = stored();

    const first = await summaryOf(e);
    const second = await summaryOf(e);

    expect(second).toEqual(first);
    expect(stored()).toBe(before);
  });
});
