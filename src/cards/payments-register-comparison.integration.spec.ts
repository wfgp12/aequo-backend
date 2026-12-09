import {
  OTHER_USER_ID,
  USER_ID,
  near,
  day,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  COMPARISON_KEYS,
  POST_KEYS,
  FORBIDDEN_PAYMENT_KEYS,
  ESTIMATED,
  stateOf,
  savedPayments,
  seedBaseScenario,
  seedScenarioWithRealCashAdvance,
  seedZeroCard,
} from '../../test/cards/payments-scenario.js';

const ID = /^[0-9a-f]{24}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// Paquete 5.3.2 (RF-32, CU-18): registrar el pago de una tarjeta y compararlo con el total estimado del mes.
// Integración por HTTP: guard de sesión real, ValidationPipe estricto y MongoDB simulado.
describe('POST /tarjetas/:cardId/pagos: el pago y su comparación con el total estimado (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF32-01 registra el pago base y devuelve su comparación con el total estimado del mes', async () => {
    const { visa } = await seedBaseScenario(e);

    const { status, body } = await e.createPayment(visa, e.basePayment());

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(POST_KEYS);
    expect(body.id).toMatch(ID);
    expect(body.cardId).toBe(visa);
    expect(body.value).toBe(300000);
    expect(body.date).toBe('2026-12-05');
    expect(body.paymentMethod).toBe('TRANSFER');
    expect(body.description).toBe('Pago de diciembre');
    expect(body.createdAt).toMatch(ISO_DATE);
    for (const forbidden of FORBIDDEN_PAYMENT_KEYS)
      expect(body).not.toHaveProperty(forbidden);
    expect(Object.keys(body.comparison).sort()).toEqual(
      COMPARISON_KEYS,
    );
    expect(body.comparison.month).toBe('2026-12');
    near(body.comparison.estimated, 346270.050165, 6);
    expect(body.comparison.paid).toBe(300000);
    near(body.comparison.difference, -46270.050165, 6);
  });

  it('CA-RF32-02 el pago se guarda como una transacción CARD_PAYMENT y no toca nada más', async () => {
    const { visa } = await seedScenarioWithRealCashAdvance(e);
    const transactionsBefore = e.transactions.docs.map((doc) =>
      JSON.stringify(doc),
    );
    expect(transactionsBefore).toHaveLength(1);
    const before = stateOf(e.cards, e.purchases, e.charges);

    const { status, body } = await e.createPayment(visa, e.basePayment());

    expect(status).toBe(201);
    expect(e.transactions.docs).toHaveLength(2);
    expect(
      e.transactions.docs.slice(0, 1).map((doc) => JSON.stringify(doc)),
    ).toEqual(transactionsBefore);
    const payments = savedPayments(e);
    expect(payments).toHaveLength(1);
    const transaction = payments[0];
    expect(String(transaction._id)).toBe(body.id);
    expect(String(transaction.userId)).toBe(USER_ID);
    expect(transaction.type).toBe('EXPENSE');
    expect(transaction.amount).toBe(300000);
    expect(transaction.date.toISOString()).toBe('2026-12-05T00:00:00.000Z');
    expect(transaction.paymentMethod).toBe('TRANSFER');
    expect(transaction.description).toBe('Pago de diciembre');
    expect(transaction.flowType).toBe('CARD_PAYMENT');
    expect(String(transaction.cardId)).toBe(visa);
    expect(transaction.debtId).toBeNull();
    expect(transaction.categoryId).toBeNull();
    expect(stateOf(e.cards, e.purchases, e.charges)).toBe(before);
  });

  it('CA-RF32-03 pagar exactamente el estimado deja la diferencia en cero', async () => {
    const zero = await seedZeroCard(e);

    const { status, body } = await e.createPayment(
      zero,
      e.basePayment({ value: 10000 }),
    );

    expect(status).toBe(201);
    expect(body.comparison.estimated).toBe(ESTIMATED.zero);
    expect(body.comparison.paid).toBe(10000);
    expect(Math.abs(body.comparison.difference)).toBe(0);
  });

  it('CA-RF32-04 varios pagos del mes se suman: se puede pagar en partes', async () => {
    const { visa } = await seedBaseScenario(e);
    const firstOne = await e.createPayment(visa, e.basePayment());
    expect(firstOne.status).toBe(201);

    const { status, body } = await e.createPayment(
      visa,
      e.basePayment({ value: 46270.05, date: '2026-12-20' }),
    );

    expect(status).toBe(201);
    near(body.comparison.paid, 346270.05, 6);
    near(body.comparison.estimated, ESTIMATED.dec2026, 6);
    near(body.comparison.difference, -0.00016468551, 6);
    expect(savedPayments(e)).toHaveLength(2);
  });

  it('CA-RF32-05 pagar de más es válido y la diferencia es positiva', async () => {
    const { visa } = await seedBaseScenario(e);

    const { status, body } = await e.createPayment(
      visa,
      e.basePayment({ value: 400000 }),
    );

    expect(status).toBe(201);
    expect(body.comparison.paid).toBe(400000);
    near(body.comparison.difference, 53729.949835, 6);
  });

  it('CA-RF32-06 pagar el valor redondeado al peso deja una diferencia mínima, no cero', async () => {
    const { visa } = await seedBaseScenario(e);

    const { status, body } = await e.createPayment(
      visa,
      e.basePayment({ value: 346270 }),
    );

    expect(status).toBe(201);
    near(body.comparison.difference, -0.05016468551, 6);
    expect(body.comparison.difference).not.toBe(0);
    near(body.comparison.estimated, ESTIMATED.dec2026, 6);
  });

  it('CA-RF32-07 un mes sin estimado: el pago se acepta y la diferencia es el pago completo', async () => {
    const empty = await e.seedCard({ name: 'Vacía' });

    const { status, body } = await e.createPayment(
      empty,
      e.basePayment({ value: 50000 }),
    );

    expect(status).toBe(201);
    expect(body.comparison.estimated).toBe(0);
    expect(body.comparison.paid).toBe(50000);
    expect(body.comparison.difference).toBe(50000);
  });

  it('CA-RF32-08 la comparación es la del mes de la fecha del pago, no la del mes actual', async () => {
    e.todayIs('2026-12-15T12:00:00.000Z');
    const { visa } = await seedBaseScenario(e);
    const december = await e.createPayment(visa, e.basePayment());
    expect(december.status).toBe(201);

    const { status, body } = await e.createPayment(
      visa,
      e.basePayment({ value: 100000, date: '2027-06-15' }),
    );

    expect(status).toBe(201);
    expect(body.comparison.month).toBe('2027-06');
    near(body.comparison.estimated, 174802.133172, 6);
    expect(body.comparison.paid).toBe(100000);
    near(body.comparison.difference, -74802.133172, 6);
  });

  it('CA-RF32-09 el mes lo decide el día de la fecha, también en los extremos del mes', async () => {
    const { visa } = await seedBaseScenario(e);
    const cases: Array<[number, string, string, number]> = [
      [1000, '2026-11-30', '2026-11', 1000],
      [2000, '2026-12-01', '2026-12', 2000],
      [3000, '2026-12-31', '2026-12', 5000],
      [4000, '2027-01-01', '2027-01', 4000],
    ];

    for (const [value, date, month, paid] of cases) {
      const { status, body } = await e.createPayment(
        visa,
        e.basePayment({ value, date }),
      );

      expect(status).toBe(201);
      expect(body.date).toBe(date);
      expect(body.comparison.month).toBe(month);
      expect(body.comparison.paid).toBe(paid);
    }
  });

  it('CA-RF32-10 solo cuentan como pagado los pagos de esa tarjeta, de ese usuario y de ese mes', async () => {
    const { visa } = await seedBaseScenario(e);
    const debit = await e.seedCard({ name: 'Débito' });
    const visaOfB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    await e.seedPaymentWith(debit, { amount: 700000, date: day('2026-12-08') });
    await e.seedPaymentWith(visa, { amount: 40000, date: day('2026-11-30') });
    await e.seedPaymentWith(visa, { amount: 50000, date: day('2027-01-01') });
    // El avance de «Visa»: su transacción de dinero recibido lleva el `cardId` pero no es un pago.
    await e.seedTransaction({
      type: 'INCOME',
      amount: 500000,
      date: day('2026-12-10'),
      categoryId: null,
      paymentMethod: 'CASH',
      flowType: 'BORROWED_MONEY',
      cardId: visa,
    });
    await e.seedTransaction({ amount: 20000, date: day('2026-12-12') });
    await e.seedTransaction({
      amount: 30000,
      date: day('2026-12-15'),
      categoryId: null,
      flowType: 'DEBT_PAYMENT',
      debtId: '665f1c2e9b1d4a0012ab3499',
    });
    await e.seedPaymentWith(visaOfB, { amount: 90000 }, OTHER_USER_ID);

    const { status, body } = await e.createPayment(visa, e.basePayment());

    expect(status).toBe(201);
    expect(body.comparison.paid).toBe(300000);
    near(body.comparison.difference, -46270.050165, 6);
  });
});
