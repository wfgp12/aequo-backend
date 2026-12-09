import {
  near,
  day,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.3.2 (RF-32, ADR-014): el pago registrado desde la tarjeta llega bien a los reportes que ya existen: afecta el
// balance del mes de su fecha y no aparece en el gasto por categoría. Siempre se registra con POST …/pagos.
describe('Pagos de tarjeta: efecto en los reportes (integración)', () => {
  const e = usePurchasesEnvironment();

  /** Ingreso de $2.000.000 en «Salario» (2026-12-01) y egreso ordinario de $50.000 en «Hogar» (2026-12-10). */
  const seedIncomeAndExpense = async () => {
    await e.seedTransaction({
      type: 'INCOME',
      amount: 2000000,
      date: day('2026-12-01'),
      categoryId: e.salary._id,
    });
    await e.seedTransaction({
      amount: 50000,
      date: day('2026-12-10'),
      categoryId: e.home._id,
    });
  };

  it('CA-RF32-48 el pago afecta el balance del mes del pago', async () => {
    const visa = await e.seedCard();
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const december = await e.period('month=2026-12');
    const november = await e.period('month=2026-11');
    const january = await e.period('month=2027-01');

    expect(december.status).toBe(200);
    expect(december.body.cardPayments).toBe(300000);
    expect(december.body.expenses).toBe(0);
    expect(december.body.income).toBe(0);
    expect(december.body.borrowedMoney).toBe(0);
    expect(december.body.balance).toBe(-300000);
    for (const { body } of [november, january]) {
      expect(body.cardPayments).toBe(0);
      expect(body.expenses).toBe(0);
      expect(body.income).toBe(0);
      expect(body.balance).toBe(0);
    }
  });

  it('CA-RF32-49 el pago se combina con los demás movimientos del mes', async () => {
    const visa = await e.seedCard();
    await seedIncomeAndExpense();
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const { status, body } = await e.period('month=2026-12');

    expect(status).toBe(200);
    expect(body.income).toBe(2000000);
    expect(body.expenses).toBe(50000);
    expect(body.cardPayments).toBe(300000);
    expect(body.balance).toBe(1650000);
  });

  it('CA-RF32-50 el pago no aparece en el gasto por categoría', async () => {
    const visa = await e.seedCard();
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const onlyThePayment = await e.categoriesReport('month=2026-12');

    expect(onlyThePayment.status).toBe(200);
    expect(onlyThePayment.body.total).toBe(0);
    expect(onlyThePayment.body.categories).toEqual([]);

    await e.seedTransaction({
      amount: 50000,
      date: day('2026-12-10'),
      categoryId: e.home._id,
    });
    const withExpense = await e.categoriesReport('month=2026-12');

    expect(withExpense.status).toBe(200);
    expect(withExpense.body.total).toBe(50000);
    expect(withExpense.body.categories).toHaveLength(1);
    expect(withExpense.body.categories[0]).toMatchObject({
      categoryId: e.home.id,
      name: 'Hogar',
      total: 50000,
      percentage: 100,
    });
  });

  it('CA-RF32-51 en los reportes el mes del pago es el de su fecha', async () => {
    const visa = await e.seedCard();
    expect(
      (
        await e.createPayment(
          visa,
          e.basePayment({ value: 1000, date: '2026-12-31' }),
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await e.createPayment(
          visa,
          e.basePayment({ value: 2000, date: '2027-01-01' }),
        )
      ).status,
    ).toBe(201);

    const december = await e.period('month=2026-12');
    const january = await e.period('month=2027-01');

    expect(december.body.cardPayments).toBe(1000);
    expect(december.body.balance).toBe(-1000);
    expect(january.body.cardPayments).toBe(2000);
    expect(january.body.balance).toBe(-2000);
  });

  it('CA-RF32-52 la evolución y la comparación del balance incluyen el pago', async () => {
    const visa = await e.seedCard();
    expect((await e.createPayment(visa, e.basePayment())).status).toBe(201);

    const trend = await e.trend('from=2026-12&to=2026-12');
    const balance = await e.comparison('type=balance');
    const incomeExpenses = await e.comparison('type=income-expenses');

    expect(trend.status).toBe(200);
    expect(trend.body.points).toEqual([
      { period: '2026-12', balance: -300000 },
    ]);
    expect(balance.status).toBe(200);
    expect(balance.body.periods).toEqual([
      { period: '2026-12', balance: -300000 },
    ]);
    expect(incomeExpenses.status).toBe(200);
    expect(incomeExpenses.body.periods).toEqual([
      { period: '2026-12', income: 0, expenses: 0 },
    ]);
  });

  it('CA-RF32-53 la compra con tarjeta no mueve el balance; su pago sí', async () => {
    const visa = await e.seedCard();
    const purchase = await e.createPurchase(visa, e.basePurchase());
    expect(purchase.status).toBe(201);
    const before = await e.period('month=2026-11');
    expect(before.body.balance).toBe(0);
    expect(before.body.expenses).toBe(0);

    const payment = await e.createPayment(visa, e.basePayment({ value: 119802.13 }));
    expect(payment.status).toBe(201);
    const november = await e.period('month=2026-11');
    const december = await e.period('month=2026-12');

    expect(november.body.balance).toBe(0);
    expect(november.body.expenses).toBe(0);
    near(december.body.cardPayments, 119802.13, 6);
    near(december.body.balance, -119802.13, 6);
  });

  it('CA-RF32-54 eliminar el pago revierte el balance', async () => {
    const visa = await e.seedCard();
    await seedIncomeAndExpense();
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const deletedOne = await e.deletePayment(visa, payment.body.id);
    const { status, body } = await e.period('month=2026-12');

    expect(deletedOne.status).toBe(204);
    expect(status).toBe(200);
    expect(body.cardPayments).toBe(0);
    expect(body.balance).toBe(1950000);
  });
});
