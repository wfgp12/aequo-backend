import { randomUUID } from 'node:crypto';
import {
  day,
  type Doc,
  messageStartsWithField,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';

// Issue #127 (RF-34, RF-37, RF-38): medio de pago en préstamos y abonos. «Hoy» es 2026-11-27.
describe('Medio de pago en préstamos y abonos (integración)', () => {
  const e = useDebtsEnvironment({ errors: true });

  beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

  /** La deuda base: «Juan Pérez», sin interés, con un préstamo de $500.000 del 2026-11-10. */
  const baseDebt = async () => {
    const debtId = await e.seedDebt();
    await e.seedLoan(debtId);
    return debtId;
  };
  const methodOf = (id: string) =>
    e.transactions.docs.find((t) => String(t._id) === id)?.paymentMethod;
  const byId = (records: Doc[]) =>
    Object.fromEntries(records.map((r) => [r.id, r.paymentMethod]));

  const SENT = [
    ['CASH', 'CASH', 'CASH'],
    ['DEBIT', 'DEBIT', 'DEBIT'],
    ['TRANSFER', 'TRANSFER', 'TRANSFER'],
    ['el campo omitido', undefined, 'CASH'],
  ] as const;

  const INVALID = [
    ['CREDIT_CARD', 'CREDIT_CARD'],
    ['null', null],
    ['vacío', ''],
    ['CHEQUE', 'CHEQUE'],
    ['cash en minúsculas', 'cash'],
    ['el número 5', 5],
    ['un arreglo', ['CASH']],
  ] as const;

  const expectInvalid = (response: { status: number; body: any }) => {
    expect(response.status).toBe(400);
    expect(response.body.code).toBe('VALIDATION_ERROR');
    expect(messageStartsWithField(response.body, 'paymentMethod')).toBe(true);
  };

  it.each(SENT)(
    'CA-RF34-41 el préstamo con %s se guarda y se responde',
    async (_label, sent, expected) => {
      const { status, body } = await e.register(
        e.baseLoan({ paymentMethod: sent }),
      );

      expect(status).toBe(201);
      expect(body.loan.paymentMethod).toBe(expected);
      expect(methodOf(body.loan.id)).toBe(expected);
    },
  );

  it.each(INVALID)(
    'CA-RF34-42 un préstamo con paymentMethod %s responde 400 y no guarda nada',
    async (_label, value) => {
      const response = await e.register(e.baseLoan({ paymentMethod: value }));

      expectInvalid(response);
      expect(e.debts.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it('CA-RF34-43 el medio de pago del préstamo cuenta para la Idempotency-Key', async () => {
    const key = randomUUID();
    const loan = e.baseLoan({ paymentMethod: 'DEBIT' });

    const first = await e.register(loan, { key });
    const repeated = await e.register(loan, { key });
    const other = await e.register(e.baseLoan({ paymentMethod: 'TRANSFER' }), {
      key,
    });

    expect(first.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(repeated.body).toEqual(first.body);
    expect(repeated.body.loan.paymentMethod).toBe('DEBIT');
    expect(other.status).toBe(422);
    expect(e.transactions.docs.map((t) => t.paymentMethod)).toEqual(['DEBIT']);
  });

  it.each(SENT)(
    'CA-RF37-55 el abono con %s se guarda y se responde',
    async (_label, sent, expected) => {
      const debtId = await baseDebt();

      const { status, body } = await e.pay(
        debtId,
        e.basePayment({ paymentMethod: sent }),
      );

      expect(status).toBe(201);
      expect(body.payment.paymentMethod).toBe(expected);
      expect(methodOf(body.payment.id)).toBe(expected);
    },
  );

  it.each(INVALID)(
    'CA-RF37-56 un abono con paymentMethod %s responde 400 y no guarda nada',
    async (_label, value) => {
      const debtId = await baseDebt();
      const before = e.snapshot();

      const response = await e.pay(
        debtId,
        e.basePayment({ paymentMethod: value }),
      );

      expectInvalid(response);
      expect(e.snapshot()).toEqual(before);
    },
  );

  it('CA-RF37-57 el medio de pago del abono cuenta para la Idempotency-Key', async () => {
    const debtId = await baseDebt();
    const key = randomUUID();
    const payment = e.basePayment({ paymentMethod: 'DEBIT' });

    const first = await e.pay(debtId, payment, { key });
    const repeated = await e.pay(debtId, payment, { key });
    const other = await e.pay(
      debtId,
      e.basePayment({ paymentMethod: 'TRANSFER' }),
      { key },
    );

    expect(first.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(repeated.body).toEqual(first.body);
    expect(repeated.body.payment.paymentMethod).toBe('DEBIT');
    expect(other.status).toBe(422);
    const payments = e.transactions.docs.filter(
      (t) => t.flowType === 'DEBT_PAYMENT',
    );
    expect(payments.map((t) => t.paymentMethod)).toEqual(['DEBIT']);
  });

  it('CA-RF38-13 los listados devuelven el medio de pago de cada préstamo y abono', async () => {
    const debtId = await e.seedDebt();
    const oldLoan = await e.seedLoan(debtId);
    const oldPayment = await e.seedPayment(debtId, undefined, {
      date: day('2026-11-12'),
    });
    const loan = await e.register(e.baseLoan({ paymentMethod: 'TRANSFER' }));
    const payment = await e.pay(
      debtId,
      e.basePayment({ paymentMethod: 'DEBIT' }),
    );
    expect([loan.status, payment.status]).toEqual([201, 201]);

    const debts = await e.list();
    const payments = await e.listPayments(debtId);

    expect(byId(debts.body.items[0].loans)).toEqual({
      [oldLoan]: 'CASH',
      [loan.body.loan.id]: 'TRANSFER',
    });
    expect(byId(payments.body.items)).toEqual({
      [oldPayment]: 'CASH',
      [payment.body.payment.id]: 'DEBIT',
    });
  });

  it('CA-RF34-44 el medio de pago no cambia ningún cálculo', async () => {
    await e.seedTransaction({ type: 'INCOME', amount: 3000000 });
    await e.seedTransaction({ amount: 500000 });

    const loan = await e.register(e.baseLoan({ paymentMethod: 'TRANSFER' }));
    expect(loan.status).toBe(201);
    const payment = await e.pay(
      loan.body.debt.id,
      e.basePayment({ paymentMethod: 'DEBIT' }),
    );
    expect(payment.status).toBe(201);

    const period = await e.period('month=2026-11');
    const debts = await e.list();
    const income = await e.lastPaymentMethod('INCOME');
    const expense = await e.lastPaymentMethod('EXPENSE');

    expect(period.body).toMatchObject({
      income: 3000000,
      expenses: 500000,
      borrowedMoney: 500000,
      debtPayments: 100000,
      balance: 2400000,
      availableMoney: 2900000,
    });
    expect(debts.body.totalOwed).toBe(400000);
    expect(debts.body.items[0]).toMatchObject({
      borrowed: 500000,
      paid: 100000,
      balance: 400000,
    });
    expect(income.body.paymentMethod).toBe('CASH');
    expect(expense.body.paymentMethod).toBe('CASH');
  });
});
