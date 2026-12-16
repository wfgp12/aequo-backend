import { useBudgetsEnvironment, USER_ID } from '../../test/budgets/budgets-harness.js';
import {
  BASE_CATEGORIES,
  BASE_TOTALS,
  CASH_ADVANCE_INSTALLMENT,
  cardPayment,
  categoryNamed,
  close,
  expense,
  fixedCharge,
  PENDING_OBLIGATIONS,
  row,
  seedBaseData,
  seedTransport,
  summary,
  summaryOf,
} from '../../test/budgets/summary-scenario.js';
import { day, REFERENCE_INSTALLMENT } from '../../test/cards/purchases-harness.js';
import type { Doc } from '../../test/common/in-memory-collection.js';

// Paquete 7.1.3 (RF-42): presupuesto frente a real por categoría en `GET /budgets/summary`.
describe('Presupuesto frente a real: GET /budgets/summary (integración)', () => {
  const e = useBudgetsEnvironment();

  const purchaseOn = (cardId: string, categoryId: unknown, value: number, date: string) =>
    e.seedPurchase(cardId, { categoryId, value, date: day(date) });

  it('CA-RF42-01 presupuestado, real, diferencia y proyectado por categoría, con sus totales', async () => {
    await seedBaseData(e);

    const body = await summaryOf(e);

    expect(body.categories).toEqual(BASE_CATEGORIES);
    expect(body.totals).toEqual(BASE_TOTALS);
    expect(categoryNamed(body, 'Alimentación')!.categoryId).toBe(e.food.id);
  });

  it('CA-RF42-02 el real son los egresos ordinarios y el valor completo de las compras en su mes', async () => {
    const technology = await e.seedCategory('Tecnología', 'EXPENSE', USER_ID);
    const visa = await e.seedCard();
    await expense(e, e.food._id, 100000, '2026-12-05');
    await purchaseOn(visa, technology._id, 1254700, '2026-12-10');
    await expense(e, e.salary._id, 5000000, '2026-12-01', { type: 'INCOME' });
    await expense(e, null, 300000, '2026-12-02', { type: 'INCOME', flowType: 'BORROWED_MONEY', debtId: e.newId() });
    await expense(e, null, 90000, '2026-12-03', { flowType: 'DEBT_PAYMENT', debtId: e.newId() });
    await cardPayment(e, visa, 50000, '2026-12-15');
    expect((await e.createCashAdvance(visa, e.baseCashAdvance({ date: '2026-12-10' }))).status).toBe(201);
    await fixedCharge(e, visa, 30000);

    const body = await summaryOf(e);
    const report = await e.categoriesReport('month=2026-12');

    expect(body.categories).toEqual([
      row('Alimentación', null, 100000, null, 100000),
      row('Tecnología', null, 1254700, null, 1254700),
    ]);
    const pairs = (list: Doc[], field: string) =>
      list.map((item) => `${item.categoryId}:${item[field]}`).sort((a, b) => a.localeCompare(b));
    expect(pairs(body.categories, 'actual')).toEqual(pairs(report.body.categories, 'total'));

    const next = await summaryOf(e, '2027-01');
    expect(next.categories).toEqual([]);
    // La cuota de la compra, la del avance y el cargo fijo; el pago fue en diciembre.
    expect(next.pending.cards).toBeCloseTo(REFERENCE_INSTALLMENT + CASH_ADVANCE_INSTALLMENT + 30000, 6);
  });

  const boundaries: Array<[string, string[], string[]]> = [
    ['2026-12', ['2026-12-01', '2026-12-31'], ['2026-11-30', '2027-01-01']],
    ['2028-02', ['2028-02-01', '2028-02-29'], ['2028-01-31', '2028-03-01']],
  ];

  it.each(boundaries)(
    'CA-RF42-03 en %s solo cuenta lo fechado dentro del mes, con cualquier X-Time-Zone',
    async (month, inside, outside) => {
      const visa = await e.seedCard();
      // Cada fecha vale una potencia de 2 (1 y 2 las de dentro; 4 y 8 las de fuera): la suma delata cuál se coló.
      for (const [position, date] of [...inside, ...outside].entries()) {
        await expense(e, e.food._id, 2 ** position, date);
        await purchaseOn(visa, e.food._id, 2 ** position * 16, date);
      }

      const plain = await summaryOf(e, month);
      expect(plain.categories).toEqual([row('Alimentación', null, 51, null, 51)]);

      for (const zone of ['America/Bogota', 'Asia/Tokyo', 'zona/invalida']) {
        const { status, body } = await summary(e, month, zone);

        expect(status).toBe(200);
        expect(body).toEqual(plain);
      }
    },
  );

  it.each([
    [0, 600000, -600000],
    [0.01, 0.01, -599999.99],
    [600000, 600000, 0],
    [700000.75, 700000.75, 100000.75],
  ])('CA-RF42-04 con presupuesto 600.000 y gastado %s proyecta %s', async (actual, projected, difference) => {
    await e.seedBudget({ categoryId: e.food._id });
    if (actual) await expense(e, e.food._id, actual, '2026-12-05');

    const body = await summaryOf(e);

    expect(body.categories).toEqual([row('Alimentación', 600000, actual, difference, projected)]);
  });

  it('CA-RF42-05 un mes sin presupuestos ni obligaciones muestra solo lo real', async () => {
    await expense(e, e.food._id, 100000, '2026-12-05');
    await expense(e, e.home._id, 5000, '2026-12-05');

    const body = await summaryOf(e);

    expect(body.categories).toEqual([
      row('Alimentación', null, 100000, null, 100000),
      row('Hogar', null, 5000, null, 5000),
    ]);
    expect(body.totals.budgeted).toBe(0);
  });

  it.each([
    ['con presupuesto', 250000, 250000],
    ['sin presupuesto', null, 180000],
  ])('CA-RF42-06 %s, lo presupuestado no suma presupuesto y obligaciones', async (_case, budget, budgeted) => {
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    if (budget) await e.seedBudget({ categoryId: services._id, amount: budget });
    const paid = await expense(e, services._id, 120000, '2026-12-05');
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 120000, transactionId: paid });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 60000 });

    const body = await summaryOf(e);

    expect(categoryNamed(body, 'Servicios')!.budgeted).toBeCloseTo(budgeted, 6);
  });

  it('CA-RF42-07 una obligación pagada en otro mes o categoría cuenta donde está el movimiento', async () => {
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    const rent = await expense(e, e.home._id, 1200000, '2026-11-30');
    const water = await expense(e, e.food._id, 60000, '2026-12-05');
    await e.seedObligation({ transactionId: rent });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 60000, transactionId: water });

    const november = await summaryOf(e, '2026-11');
    const december = await summaryOf(e);

    expect(categoryNamed(november, 'Hogar')!.actual).toBeCloseTo(1200000, 6);
    expect(december.categories).toEqual([
      row('Alimentación', null, 60000, null, 60000),
      row('Hogar', 1200000, 0, -1200000, 0),
      row('Servicios', 60000, 0, -60000, 0),
    ]);
    expect(december.totals.projected).toBeCloseTo(60000, 6);
    expect(december.pending.obligations).toBe(0);
    expect(november.pending.obligations).toBe(0);
  });

  it('CA-RF42-08 los presupuestos son solo los del mes consultado', async () => {
    await e.seedBudget({ categoryId: e.food._id, period: '2026-11', amount: 999000 });
    await e.seedBudget({ categoryId: e.food._id, amount: 600000 });
    await e.seedBudget({ categoryId: e.home._id, period: '2026-11', amount: 111000 });

    const november = await summaryOf(e, '2026-11');
    const december = await summaryOf(e);

    expect(november.categories).toEqual([
      row('Alimentación', 999000, 0, -999000, 999000),
      row('Hogar', 111000, 0, -111000, 111000),
    ]);
    expect(december.categories).toEqual([row('Alimentación', 600000, 0, -600000, 600000)]);
  });

  it('CA-RF42-08 salen las categorías con presupuesto, obligación o gasto, por nombre y «Sin categoría» al final', async () => {
    const success = await e.seedCategory('Éxito', 'EXPENSE', USER_ID);
    await expense(e, success._id, 2000, '2026-12-05');
    const utils = await e.seedCategory('Útiles', 'EXPENSE', USER_ID);
    const cleaning = await e.seedCategory('aseo', 'EXPENSE', USER_ID);
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    await e.seedCategory('Vacía', 'EXPENSE', USER_ID);
    await e.seedBudget({ categoryId: e.food._id });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 50000 });
    await expense(e, utils._id, 7000, '2026-12-05');
    await expense(e, cleaning._id, 3000, '2026-12-05');
    await expense(e, e.newId(), 10, '2026-12-05');
    await expense(e, e.newId(), 5, '2026-12-05');
    await expense(e, e.salary._id, 5000000, '2026-12-01', { type: 'INCOME' });

    const body = await summaryOf(e);

    expect(body.categories).toEqual([
      row('Alimentación', 600000, 0, -600000, 600000),
      row('aseo', null, 3000, null, 3000),
      row('Éxito', null, 2000, null, 2000),
      row('Servicios', 50000, 0, -50000, 50000),
      row('Útiles', null, 7000, null, 7000),
      { ...row('Sin categoría', null, 15, null, 15), categoryId: null },
    ]);
  });

  it('CA-RF42-08 «Sin categoría» queda al final aunque sea el mayor gasto y haya nombres posteriores', async () => {
    const transport = await e.seedCategory('Transporte', 'EXPENSE', USER_ID);
    await expense(e, e.newId(), 9000, '2026-12-05');
    await expense(e, transport._id, 100, '2026-12-05');
    await expense(e, e.food._id, 50, '2026-12-05');

    const body = await summaryOf(e);

    expect(body.categories.map(({ name }: Doc) => name)).toEqual(['Alimentación', 'Transporte', 'Sin categoría']);
  });

  it('CA-RF42-09 refleja al instante la edición y la eliminación de un egreso', async () => {
    const { foodExpenses } = await seedBaseData(e);
    const [first, second] = foodExpenses;
    const actualOf = async (name: string) => categoryNamed(await summaryOf(e), name)!.actual;
    expect(await actualOf('Alimentación')).toBeCloseTo(300000.5, 6);

    expect((await e.editTransaction(first, { amount: 1000 })).status).toBe(200);
    expect(await actualOf('Alimentación')).toBeCloseTo(101000, 6);

    expect((await e.editTransaction(first, { date: '2026-11-15' })).status).toBe(200);
    expect(await actualOf('Alimentación')).toBeCloseTo(100000, 6);

    expect((await e.editTransaction(second, { categoryId: e.home.id })).status).toBe(200);
    expect(await actualOf('Alimentación')).toBeCloseTo(0, 6);
    expect(await actualOf('Hogar')).toBeCloseTo(1350000, 6);

    expect((await e.deleteTransaction(second)).status).toBe(204);
    expect(await actualOf('Hogar')).toBeCloseTo(1250000, 6);
  });

  it('CA-RF42-09 refleja al instante la edición y la eliminación de una compra', async () => {
    const { visa, purchase } = await seedBaseData(e);
    await summaryOf(e);

    expect((await e.editPurchase(visa, purchase, { value: 1000000, categoryId: e.food.id })).status).toBe(200);
    const edited = await summaryOf(e);
    expect(categoryNamed(edited, 'Tecnología')).toBeUndefined();
    expect(categoryNamed(edited, 'Alimentación')!.actual).toBeCloseTo(1300000.5, 6);

    expect((await e.deletePurchase(visa, purchase)).status).toBe(204);
    expect(categoryNamed(await summaryOf(e), 'Alimentación')!.actual).toBeCloseTo(300000.5, 6);
  });

  it('CA-RF42-09 refleja al instante el reemplazo y la eliminación de un presupuesto', async () => {
    const { budgets } = await seedBaseData(e);
    await summaryOf(e);

    const replaced = await e.putBudget({ categoryId: e.food.id, period: '2026-12', amount: 700000 });
    expect(replaced.status).toBe(200);
    expect(categoryNamed(await summaryOf(e), 'Alimentación')!.budgeted).toBeCloseTo(700000, 6);

    expect((await e.deleteBudget(budgets.transport)).status).toBe(204);
    expect(categoryNamed(await summaryOf(e), 'Transporte')).toBeUndefined();
  });

  it('CA-RF42-09 al eliminar una categoría, su gasto y sus obligaciones pasan a «Otros egresos»', async () => {
    const { visa, services } = await seedBaseData(e);
    await purchaseOn(visa, services._id, 40000, '2026-12-08');
    await summaryOf(e);

    expect((await e.deleteCategory(services.id)).status).toBe(204);
    const body = await summaryOf(e);

    expect(categoryNamed(body, 'Servicios')).toBeUndefined();
    expect(categoryNamed(body, 'Otros egresos')).toEqual(row('Otros egresos', 180000, 40000, -140000, 220000));
    expect(body.pending.obligations).toBeCloseTo(PENDING_OBLIGATIONS, 6);
  });

  it('CA-RF42-10 no redondea ningún valor', async () => {
    await e.seedBudget({ categoryId: e.food._id, amount: 0.3 });
    await expense(e, e.food._id, 0.1, '2026-12-05');
    await expense(e, e.food._id, 0.2, '2026-12-05');
    await e.seedPurchase(await e.seedCard());

    const body = await summaryOf(e);

    expect(categoryNamed(body, 'Alimentación')!.actual).toBeCloseTo(0.3, 6);
    expect(categoryNamed(body, 'Alimentación')!.difference).toBeCloseTo(0, 6);
    expect(body.pending.cards).toBeCloseTo(REFERENCE_INSTALLMENT, 6);
  });

  it('CA-RF42-12 el porcentaje es lo gastado sobre lo presupuestado, sin tope y null sin presupuestado', async () => {
    const transport = await seedTransport(e);
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    const technology = await e.seedCategory('Tecnología', 'EXPENSE', USER_ID);
    await e.seedBudget({ categoryId: e.food._id, amount: 600000 });
    await e.seedBudget({ categoryId: transport._id, amount: 150000 });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 120000 });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 60000 });
    await expense(e, e.food._id, 750000, '2026-12-05');
    await expense(e, services._id, 45000, '2026-12-05');
    await expense(e, technology._id, 80000, '2026-12-05');

    const body = await summaryOf(e);
    const percentageOf = (name: string) => categoryNamed(body, name)!.percentage;

    expect(percentageOf('Alimentación')).toBeCloseTo(125, 6);
    expect(percentageOf('Transporte')).toBe(0);
    expect(percentageOf('Servicios')).toBeCloseTo(25, 6);
    expect(percentageOf('Tecnología')).toBeNull();
    expect(Object.keys(body.totals).sort((a, b) => a.localeCompare(b))).toEqual(['actual', 'budgeted', 'projected']);
  });

  it('CA-RF42-12 con presupuesto y obligaciones, el porcentaje es sobre el presupuesto', async () => {
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    await e.seedBudget({ categoryId: services._id, amount: 250000 });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 120000 });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 60000 });
    await expense(e, services._id, 100000, '2026-12-05');

    const body = await summaryOf(e);

    expect(categoryNamed(body, 'Servicios')!.percentage).toBeCloseTo(40, 6);
  });

  it('CA-RF42-11 con gasto, proyecta lo gastado más lo pendiente; lo pagado no suma', async () => {
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    await e.seedBudget({ categoryId: services._id, amount: 250000 });
    const energy = await e.seedObligation({ categoryId: services._id, budgetedAmount: 120000 });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 60000 });
    expect((await e.pay(energy, { expense: e.baseExpense({ amount: 130000 }) })).status).toBe(201);

    const body = await summaryOf(e);

    expect(body.categories).toEqual([row('Servicios', 250000, 130000, -120000, 190000)]);
    expect(body.totals).toEqual({ budgeted: close(250000), actual: close(130000), projected: close(190000) });
  });

  it.each([
    ['presupuesto 250.000 y 180.000 pendientes', 250000, 120000, 250000],
    ['presupuesto 250.000 y 300.000 pendientes', 250000, 240000, 300000],
    ['sin presupuesto y 180.000 pendientes', null, 120000, 180000],
  ])('CA-RF42-11 sin gasto, con %s proyecta el mayor', async (_case, budget, energy, projected) => {
    const services = await e.seedCategory('Servicios', 'EXPENSE', USER_ID);
    if (budget) await e.seedBudget({ categoryId: services._id, amount: budget });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: energy });
    await e.seedObligation({ categoryId: services._id, budgetedAmount: 60000 });

    const body = await summaryOf(e);

    expect(categoryNamed(body, 'Servicios')!.projected).toBeCloseTo(projected, 6);
  });
});
