import {
  BUDGET_KEYS,
  type BudgetsEnvironment,
  day,
  expectError,
  MISSING_ID,
  OTHER_USER_ID,
  USER_ID,
  useBudgetsEnvironment,
} from '../../test/budgets/budgets-harness.js';

// Paquete 7.1.2 (RF-39): presupuesto mensual por categoría de egreso.
describe('Presupuestos: PUT, GET y DELETE /budgets (integración)', () => {
  const e = useBudgetsEnvironment();

  const base = (changes: Record<string, unknown> = {}) => ({
    categoryId: e.home.id,
    period: '2026-12',
    amount: 600000,
    ...changes,
  });

  it.each(['2026-12', '2026-12-31'])('CA-RF39-15 define el presupuesto del mes enviando period %s', async (period) => {
    const own = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);

    const { status, body } = await e.putBudget(base({ categoryId: own.id, period }));

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(BUDGET_KEYS);
    expect(body).toMatchObject({ categoryId: own.id, period: '2026-12', amount: 600000 });
    expect(e.budgets.docs).toHaveLength(1);
    expect(String(e.budgets.docs[0].userId)).toBe(USER_ID);
    expect(e.budgets.docs[0].period).toEqual(day('2026-12-01'));
  });

  it('CA-RF39-16 volver a definirlo cambia el monto del mismo presupuesto', async () => {
    const first = await e.putBudget(base());

    const second = await e.putBudget(base({ amount: 750000.5 }));

    expect(second.status).toBe(200);
    expect(second.body.id).toBe(first.body.id);
    expect(second.body.amount).toBe(750000.5);
    expect(e.budgets.docs).toHaveLength(1);
    expect(e.budgets.docs[0].amount).toBe(750000.5);
  });

  it('CA-RF39-16 dos peticiones simultáneas dejan un solo presupuesto y las dos responden 200', async () => {
    const [first, second] = await Promise.all([e.putBudget(base()), e.putBudget(base())]);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect(second.body.id).toBe(first.body.id);
    expect(e.budgets.docs).toHaveLength(1);
  });

  it('CA-RF39-16 otro mes, otra categoría u otro usuario tienen su propio presupuesto', async () => {
    await e.putBudget(base());

    await e.putBudget(base({ period: '2027-01', amount: 1 }));
    await e.putBudget(base({ categoryId: e.food.id, amount: 2 }));
    await e.putBudget(base({ amount: 3 }), { token: e.otherToken });

    expect(e.budgets.docs.map((doc) => doc.amount).sort()).toEqual([1, 2, 3, 600000]);
  });

  it.each<[string, (env: BudgetsEnvironment) => Record<string, unknown>]>([
    ['sin categoryId', () => ({ categoryId: undefined })],
    ['sin period', () => ({ period: undefined })],
    ['sin amount', () => ({ amount: undefined })],
    ['amount 0', () => ({ amount: 0 })],
    ['amount negativo', () => ({ amount: -1 })],
    ['amount por encima del máximo', () => ({ amount: 1_000_000_000_000 })],
    ['amount con tres decimales', () => ({ amount: 10.123 })],
    ['amount de texto', () => ({ amount: 'abc' })],
    ['period 2026-13', () => ({ period: '2026-13' })],
    ['period 2026-02-30', () => ({ period: '2026-02-30' })],
    ['categoryId que no es un id', () => ({ categoryId: 'abc' })],
    ['un campo de más', () => ({ userId: USER_ID })],
    ['una categoría de ingresos', (env) => ({ categoryId: env.salary.id })],
  ])('CA-RF39-17 %s responde 400 y no guarda nada', async (_case, changes) => {
    const response = await e.putBudget(base(changes(e)));

    expectError(response, 400, 'VALIDATION_ERROR');
    expect(e.budgets.docs).toHaveLength(0);
  });

  it.each([0.01, 999_999_999_999])('CA-RF39-17 acepta el monto límite %s', async (amount) => {
    const { status, body } = await e.putBudget(base({ amount }));

    expect(status).toBe(200);
    expect(body.amount).toBe(amount);
  });

  it('CA-RF39-18 una categoría inexistente o de otro usuario responde 404', async () => {
    const foreign = await e.seedCategory('Viajes', 'EXPENSE', OTHER_USER_ID);

    for (const categoryId of [MISSING_ID, foreign.id]) {
      expectError(await e.putBudget(base({ categoryId })), 404, 'CATEGORY_NOT_FOUND');
    }
    expect(e.budgets.docs).toHaveLength(0);
  });

  it('CA-RF39-19 lista solo los del usuario en el mes, el más antiguo primero y sin valores gastados', async () => {
    const newer = await e.seedBudget({ categoryId: e.food._id }, '2026-12-02T00:00:00.000Z');
    const older = await e.seedBudget({}, '2026-12-01T00:00:00.000Z');
    await e.seedBudget({ period: '2026-11' });
    await e.seedBudget({ userId: OTHER_USER_ID });

    const { status, body } = await e.listBudgets();
    const empty = await e.listBudgets('period=2027-01');

    expect(status).toBe(200);
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([older, newer]);
    expect(Object.keys(body.items[0]).sort()).toEqual(BUDGET_KEYS);
    expect(body.items[0]).toMatchObject({ categoryId: e.home.id, period: '2026-12', amount: 600000 });
    expect(empty.body).toEqual({ items: [] });
  });

  it.each(['', 'period=2026-12-01', 'period=2026-13', 'period=2026-12&foo=1'])(
    'CA-RF39-19 la consulta "%s" responde 400',
    async (query) => {
      expectError(await e.listBudgets(query), 400, 'VALIDATION_ERROR');
    },
  );

  it('CA-RF39-20 elimina un presupuesto propio y repetirlo responde 404', async () => {
    const id = await e.seedBudget();

    const first = await e.deleteBudget(id);
    const again = await e.deleteBudget(id);

    expect(first.status).toBe(204);
    expect(e.budgets.docs).toHaveLength(0);
    expectError(again, 404, 'BUDGET_NOT_FOUND');
  });

  it('CA-RF39-20 no elimina el de otro usuario y un id mal formado responde 400', async () => {
    const foreign = await e.seedBudget({ userId: OTHER_USER_ID });

    expectError(await e.deleteBudget(foreign), 404, 'BUDGET_NOT_FOUND');
    expectError(await e.deleteBudget('abc'), 400, 'VALIDATION_ERROR');
    expect(e.budgets.docs).toHaveLength(1);
  });
});
