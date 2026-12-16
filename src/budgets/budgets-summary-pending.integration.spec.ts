import { type BudgetsEnvironment, useBudgetsEnvironment } from '../../test/budgets/budgets-harness.js';
import {
  BASE_PENDING,
  card,
  CASH_ADVANCE_INSTALLMENT,
  cardPayment,
  close,
  expense,
  fixedCharge,
  PENDING_OBLIGATIONS,
  seedBaseData,
  seedTransport,
  summaryOf,
} from '../../test/budgets/summary-scenario.js';
import { day, REFERENCE_INSTALLMENT } from '../../test/cards/purchases-harness.js';

// Paquete 7.1.3 (RF-41): pendiente por pagar del mes en `GET /budgets/summary`.
describe('Pendiente por pagar del mes: GET /budgets/summary (integración)', () => {
  const e = useBudgetsEnvironment();

  it('CA-RF41-01 suma las obligaciones sin pagar y lo que falta de las tarjetas', async () => {
    await seedBaseData(e);

    const body = await summaryOf(e);

    expect(Object.keys(body).sort((a, b) => a.localeCompare(b))).toEqual([
      'categories',
      'pending',
      'period',
      'totals',
    ]);
    expect(body.period).toBe('2026-12');
    expect(body.pending).toEqual(BASE_PENDING);
  });

  type Payment = (env: BudgetsEnvironment) => Promise<Record<string, unknown>>;
  const payments: Array<[string, Payment]> = [
    ['un egreso nuevo de más', async (env) => ({ expense: env.baseExpense({ amount: 150000 }) })],
    ['un egreso nuevo de menos', async (env) => ({ expense: env.baseExpense({ amount: 1000 }) })],
    [
      'un egreso de otro mes',
      async (env) => ({ transactionId: await expense(env, env.food._id, 120000, '2026-10-05') }),
    ],
    [
      'una compra con tarjeta',
      async (env) => ({ purchaseId: await env.seedPurchase(await env.seedCard({ name: 'Otra' }), { value: 120000 }) }),
    ],
  ];

  it.each(payments)(
    'CA-RF41-02 pagada con %s deja de sumar, y al deshacer el pago vuelve',
    async (_case, payment) => {
      const { obligations } = await seedBaseData(e);
      expect((await e.pay(obligations.energy, await payment(e))).status).toBe(201);

      expect((await summaryOf(e)).pending.obligations).toBeCloseTo(60000, 6);

      expect((await e.undo(obligations.energy)).status).toBe(204);
      expect((await summaryOf(e)).pending.obligations).toBeCloseTo(PENDING_OBLIGATIONS, 6);
    },
  );

  it('CA-RF41-02 al eliminar el egreso o la compra que la pagó vuelve a sumar', async () => {
    const { obligations, visa } = await seedBaseData(e);
    const transaction = await expense(e, e.food._id, 120000, '2026-12-04');
    const purchase = await e.seedPurchase(visa, { value: 60000 });
    expect((await e.pay(obligations.energy, { transactionId: transaction })).status).toBe(201);
    expect((await e.pay(obligations.water, { purchaseId: purchase })).status).toBe(201);
    expect((await summaryOf(e)).pending.obligations).toBeCloseTo(0, 6);

    expect((await e.deleteTransaction(transaction)).status).toBe(204);
    expect((await e.deletePurchase(visa, purchase)).status).toBe(204);

    expect((await summaryOf(e)).pending.obligations).toBeCloseTo(PENDING_OBLIGATIONS, 6);
  });

  it.each([
    ['2026-11', 777000],
    ['2027-01', 0],
    ['2025-05', 0],
  ])('CA-RF41-03 en %s solo cuentan las obligaciones de ese mes', async (month, expected) => {
    await seedBaseData(e);

    const { pending } = await summaryOf(e, month);

    expect(pending.obligations).toBeCloseTo(expected, 6);
  });

  it.each([
    ['2026-12', REFERENCE_INSTALLMENT + CASH_ADVANCE_INSTALLMENT + 80000 + 30000],
    ['2026-06', 30000],
  ])('CA-RF41-04 en %s el estimado de la tarjeta es el total de su proyección', async (month, expected) => {
    const visa = await e.seedCard({ name: 'Visa' });
    await e.seedPurchase(visa);
    expect((await e.createCashAdvance(visa, e.baseCashAdvance())).status).toBe(201);
    await e.seedPurchase(visa, { value: 80000, installments: 1, interestFreeSingleInstallment: true });
    await e.seedPurchase(visa, { value: 900000, firstPayment: day('2027-02-01') });
    await e.seedPurchase(visa, { value: 700000, installments: 3, firstPayment: day('2026-01-01') });
    await fixedCharge(e, visa, 30000);
    await fixedCharge(e, visa, 99999, { active: false });

    const body = await summaryOf(e, month);
    const projection = await e.projection(visa, `month=${month}`);

    expect(projection.status).toBe(200);
    expect(body.pending.byCard).toEqual([card('Visa', expected, 0, expected)]);
    expect(body.pending.byCard[0].cardId).toBe(visa);
    expect(body.pending.byCard[0].estimated).toBeCloseTo(projection.body.total, 6);
  });

  it('CA-RF41-05 los pagos se restan tarjeta por tarjeta y pagar de más no resta a otra', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const master = await e.seedCard({ name: 'Master' });
    await e.seedPurchase(visa);
    await fixedCharge(e, visa, 30000);
    await fixedCharge(e, master, 80000);
    await cardPayment(e, visa, 150000, '2026-12-05');
    await cardPayment(e, visa, 50000, '2026-12-20');

    const { pending } = await summaryOf(e);

    expect(pending).toEqual({
      obligations: 0,
      cards: close(80000),
      total: close(80000),
      byCard: [card('Master', 80000, 0, 80000), card('Visa', REFERENCE_INSTALLMENT + 30000, 200000, 0)],
    });
  });

  it.each([
    [[1000], 0.5],
    [[1000.01], 0],
    [[500, 500.01], 0],
    [[1000.5], 0],
    [[999], 1.5],
  ])('CA-RF41-06 con un estimado de 1.000,50 y pagos %j quedan %s', async (amounts, expected) => {
    const visa = await e.seedCard();
    await fixedCharge(e, visa, 1000.5);
    for (const amount of amounts) await cardPayment(e, visa, amount, '2026-12-05');

    const { pending } = await summaryOf(e);

    expect(pending.byCard[0].pending).toBeCloseTo(expected, 6);
    expect(pending.cards).toBeCloseTo(expected, 6);
  });

  it.each([
    [119802, 0],
    [119801, REFERENCE_INSTALLMENT - 119801],
  ])('CA-RF41-06 con la cuota sin redondear y un pago de %s quedan %s', async (amount, expected) => {
    const visa = await e.seedCard();
    await e.seedPurchase(visa);
    await cardPayment(e, visa, amount, '2026-12-05');

    const { pending } = await summaryOf(e);

    expect(pending.cards).toBeCloseTo(expected, 6);
  });

  it('CA-RF41-07 un pago cuenta en el mes de su fecha', async () => {
    const visa = await e.seedCard();
    await fixedCharge(e, visa, 100000);
    await cardPayment(e, visa, 10000, '2026-11-30');
    await cardPayment(e, visa, 20000, '2026-12-01');
    await cardPayment(e, visa, 30000, '2026-12-31');
    await cardPayment(e, visa, 40000, '2027-01-01');

    const { pending } = await summaryOf(e);

    expect(pending.byCard).toEqual([card('Visa', 100000, 50000, 50000)]);
  });

  it('CA-RF41-08 solo los pagos de la tarjeta la reducen', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const other = await e.seedCard({ name: 'Otra' });
    await fixedCharge(e, visa, 100000);
    await expense(e, e.food._id, 40000, '2026-12-04');
    await expense(e, null, 50000, '2026-12-04', { flowType: 'DEBT_PAYMENT', debtId: e.newId() });
    await expense(e, null, 60000, '2026-12-04', { type: 'INCOME', flowType: 'BORROWED_MONEY', debtId: e.newId() });
    expect((await e.createCashAdvance(visa, e.baseCashAdvance({ date: '2026-12-04' }))).status).toBe(201);
    await cardPayment(e, other, 70000, '2026-12-05');

    const { pending } = await summaryOf(e);

    const estimated = 100000 + CASH_ADVANCE_INSTALLMENT;
    expect(pending.byCard).toEqual([card('Otra', 0, 70000, 0), card('Visa', estimated, 0, estimated)]);
  });

  it('CA-RF41-09 sin datos todo es cero y las listas van vacías', async () => {
    expect(await summaryOf(e)).toEqual({
      period: '2026-12',
      pending: { obligations: 0, cards: 0, total: 0, byCard: [] },
      categories: [],
      totals: { budgeted: 0, actual: 0, projected: 0 },
    });
  });

  it('CA-RF41-10 los presupuestos, los préstamos con personas y los egresos no suman al pendiente', async () => {
    const transport = await seedTransport(e);
    await e.seedBudget({ categoryId: e.food._id });
    await e.seedBudget({ categoryId: transport._id });
    await expense(e, null, 500000, '2026-12-02', { type: 'INCOME', flowType: 'BORROWED_MONEY', debtId: e.newId() });
    await expense(e, e.food._id, 50000, '2026-12-04');

    const { pending } = await summaryOf(e);

    expect(pending).toEqual({ obligations: 0, cards: 0, total: 0, byCard: [] });
  });

  it('CA-RF41-10 una obligación y un cargo fijo con el mismo nombre suman los dos', async () => {
    await e.seedObligation({ description: 'Streaming', budgetedAmount: 30000 });
    await fixedCharge(e, await e.seedCard(), 30000, { description: 'Streaming' });

    const { pending } = await summaryOf(e);

    expect(pending.total).toBeCloseTo(60000, 6);
  });

  it('CA-RF41-11 no sale la tarjeta sin nada en el mes; la que tiene un pago sale en cero', async () => {
    const finished = await e.seedCard({ name: 'Vieja' });
    const amex = await e.seedCard({ name: 'Amex' });
    await e.seedPurchase(finished, { installments: 3, firstPayment: day('2026-01-01') });
    await cardPayment(e, amex, 10000, '2026-12-05');

    const { pending } = await summaryOf(e);

    expect(pending.byCard).toEqual([card('Amex', 0, 10000, 0)]);
    expect(pending.cards).toBeCloseTo(0, 6);
  });

  it('CA-RF41-11 ordena las tarjetas por nombre sin distinguir mayúsculas ni tildes', async () => {
    for (const name of ['visa', 'Éxito', 'Amex']) await fixedCharge(e, await e.seedCard({ name }), 10000);

    const { pending } = await summaryOf(e);

    expect(pending.byCard.map((entry: { name: string }) => entry.name)).toEqual(['Amex', 'Éxito', 'visa']);
  });
});
