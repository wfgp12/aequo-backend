import { randomUUID } from 'node:crypto';
import {
  PAYMENT_KEYS,
  DEBT_WITH_FIGURES_KEYS,
  MESSAGES,
  messageStartsWithField,
  messageMentionsField,
  OTHER_USER_ID,
  USER_ID,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';

const NONEXISTENT = '665f1c2e9b1d4a0012ab3499';

// Paquete 6.2.1 (RF-37): registrar abonos a una deuda. Integración: guard de sesión real y MongoDB simulado.
// Escenario base: la deuda «Juan Pérez», sin interés, con un préstamo de $500.000 del 2026-11-10; «hoy» es 2026-11-27.
describe('POST /debts/:debtId/payments: registrar un abono (integración)', () => {
  const e = useDebtsEnvironment();

  beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

  /** La deuda base: saldo 500.000. */
  const baseDebt = async () => {
    const debtId = await e.seedDebt();
    await e.seedLoan(debtId);
    return debtId;
  };
  const savedPayments = () => e.transactions.docs.filter((t) => t.flowType === 'DEBT_PAYMENT');

  it('CA-RF37-01 un abono válido se registra y devuelve el saldo nuevo', async () => {
    const debtId = await baseDebt();

    const { status, body } = await e.pay(debtId, e.basePayment());

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(['debt', 'payment']);
    expect(Object.keys(body.payment).sort()).toEqual(PAYMENT_KEYS);
    expect(body.payment).toMatchObject({
      amount: 100000,
      date: '2026-11-15',
      description: 'Abono a deuda',
    });
    expect(Object.keys(body.debt).sort()).toEqual(DEBT_WITH_FIGURES_KEYS);
    expect(body.debt).toMatchObject({
      id: debtId,
      creditor: 'Juan Pérez',
      settled: false,
      borrowed: 500000,
      interest: 0,
      paid: 100000,
      balance: 400000,
    });
  });

  it('CA-RF37-02 se guarda como un egreso DEBT_PAYMENT asociado a la deuda', async () => {
    const debtId = await baseDebt();

    const { status, body } = await e.pay(debtId, e.basePayment());

    expect(status).toBe(201);
    expect(e.transactions.docs).toHaveLength(2);
    expect(savedPayments()).toHaveLength(1);
    const payment = savedPayments()[0];
    expect(String(payment._id)).toBe(body.payment.id);
    expect(String(payment.userId)).toBe(USER_ID);
    expect(payment.type).toBe('EXPENSE');
    expect(payment.flowType).toBe('DEBT_PAYMENT');
    expect(payment.amount).toBe(100000);
    expect(payment.date.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    expect(payment.paymentMethod).toBe('CASH');
    expect(payment.categoryId).toBeNull();
    expect(payment.cardId).toBeNull();
    expect(String(payment.debtId)).toBe(debtId);
  });

  it('CA-RF37-03 afecta el balance del mes sin ser egreso propio ni gasto por categoría', async () => {
    await e.seedTransaction({ type: 'INCOME', amount: 3000000 });
    await e.seedTransaction({ amount: 500000 });
    const debtId = await baseDebt();
    const before = await e.period('month=2026-11');
    const categoriesBefore = await e.categoriesReport('month=2026-11');
    expect(before.body).toMatchObject({
      debtPayments: 0,
      balance: 2500000,
      borrowedMoney: 500000,
    });

    const { status } = await e.pay(debtId, e.basePayment());
    const after = await e.period('month=2026-11');
    const categoriesAfter = await e.categoriesReport('month=2026-11');

    expect(status).toBe(201);
    expect(after.body.debtPayments).toBe(100000);
    expect(after.body.balance).toBe(2400000);
    expect(after.body.availableMoney).toBe(before.body.availableMoney - 100000);
    expect(after.body.income).toBe(before.body.income);
    expect(after.body.expenses).toBe(before.body.expenses);
    expect(after.body.borrowedMoney).toBe(before.body.borrowedMoney);
    expect(categoriesAfter.body).toEqual(categoriesBefore.body);
  });

  it.each([0.01, 123.45, 500000])('CA-RF37-10 acepta el monto %s y lo conserva exacto', async (amount) => {
    const debtId = await baseDebt();

    const { status, body } = await e.pay(debtId, e.basePayment({ amount }));

    expect(status).toBe(201);
    expect(body.payment.amount).toBe(amount);
    expect(savedPayments()[0].amount).toBe(amount);
  });

  it('CA-RF37-10 acepta el monto máximo, 999999999999, en una deuda de ese tamaño', async () => {
    const debtId = await e.seedDebt();
    await e.seedLoan(debtId, { amount: 999999999999 });

    const { status, body } = await e.pay(debtId, e.basePayment({ amount: 999999999999 }));

    expect(status).toBe(201);
    expect(body.payment.amount).toBe(999999999999);
    expect(body.debt.settled).toBe(true);
  });

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['cero', 0],
    ['negativo', -1],
    ['con 3 decimales', 10.001],
    ['sobre el máximo', 1000000000000],
    ['en texto', '100000'],
  ])('CA-RF37-10 un monto %s responde 400 y no guarda nada', async (_label, amount) => {
    const debtId = await baseDebt();
    const before = e.snapshot();

    const { status, body } = await e.pay(debtId, e.basePayment({ amount }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'amount')).toBe(true);
    expect(e.snapshot()).toEqual(before);
  });

  it.each(['2026-11-10', '2026-11-30', '2020-01-31'])(
    'CA-RF37-11 acepta la fecha %s, la guarda a medianoche UTC y el abono cuenta de inmediato',
    async (date) => {
      const debtId = await baseDebt();

      const { status, body } = await e.pay(debtId, e.basePayment({ date }));

      expect(status).toBe(201);
      expect(body.payment.date).toBe(date);
      expect(savedPayments()[0].date.toISOString()).toBe(`${date}T00:00:00.000Z`);
      expect(body.debt).toMatchObject({ paid: 100000, balance: 400000 });
    },
  );

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['que no existe', '2026-02-30'],
    ['en otro formato', '15-11-2026'],
    ['con hora', '2026-11-15T15:00:00Z'],
  ])('CA-RF37-11 una fecha %s responde 400 y no guarda nada', async (_label, date) => {
    const debtId = await baseDebt();
    const before = e.snapshot();

    const { status, body } = await e.pay(debtId, e.basePayment({ date }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'date')).toBe(true);
    expect(e.snapshot()).toEqual(before);
  });

  it.each([
    ['con espacios en los extremos', '  Cuota de noviembre  ', 'Cuota de noviembre'],
    ['de 200 caracteres', 'x'.repeat(200), 'x'.repeat(200)],
  ])('CA-RF37-12 una descripción %s se acepta y se recorta', async (_label, description, saved) => {
    const debtId = await baseDebt();

    const { status, body } = await e.pay(debtId, e.basePayment({ description }));

    expect(status).toBe(201);
    expect(body.payment.description).toBe(saved);
    expect(savedPayments()[0].description).toBe(saved);
  });

  it.each([
    ['null', null],
    ['vacía', ''],
    ['de solo espacios', '   '],
    ['numérica', 123],
    ['de 201 caracteres', 'x'.repeat(201)],
  ])('CA-RF37-12 una descripción %s responde 400 y no guarda nada', async (_label, description) => {
    const debtId = await baseDebt();
    const before = e.snapshot();

    const { status, body } = await e.pay(debtId, e.basePayment({ description }));

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'description')).toBe(true);
    expect(e.snapshot()).toEqual(before);
  });

  it.each([
    ['paymentMethod', 'CASH'],
    ['type', 'EXPENSE'],
    ['flowType', 'DEBT_PAYMENT'],
    ['categoryId', '665f1c2e9b1d4a0012ab34aa'],
    ['debtId', '665f1c2e9b1d4a0012ab34aa'],
    ['userId', '665f1c2e9b1d4a0012ab34ff'],
    ['settled', true],
    ['sobrante', 'x'],
  ])('CA-RF37-13 enviar %s responde 400 y no guarda nada', async (field, value) => {
    const debtId = await baseDebt();
    const before = e.snapshot();

    const { status, body } = await e.pay(debtId, e.basePayment({ [field]: value }));

    expect(status).toBe(400);
    expect(messageMentionsField(body, field)).toBe(true);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF37-13 sin sesión o con una inválida responde 401 y no guarda nada', async () => {
    const debtId = await baseDebt();
    const before = e.snapshot();

    const withoutSession = await e.pay(debtId, e.basePayment(), { token: null });
    const invalid = await e.pay(debtId, e.basePayment(), {
      token: 'token-que-no-es-valido',
    });

    expect(withoutSession.status).toBe(401);
    expect(invalid.status).toBe(401);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF37-14 a una deuda de otro usuario o inexistente responde 404 «Deuda no encontrada»; un id inválido, 400', async () => {
    await baseDebt();
    const ofB = await e.seedDebt({ creditor: 'Banco de B' }, OTHER_USER_ID);
    await e.seedLoan(ofB, {}, OTHER_USER_ID);
    const before = e.snapshot();

    const other = await e.pay(ofB, e.basePayment());
    const nonexistent = await e.pay(NONEXISTENT, e.basePayment());
    const invalid = await e.pay('abc', e.basePayment());

    for (const response of [other, nonexistent]) {
      expect(response.status).toBe(404);
      expect(response.body).toMatchObject({
        statusCode: 404,
        message: MESSAGES.debtNotFound,
      });
    }
    expect(invalid.status).toBe(400);
    expect(messageStartsWithField(invalid.body, 'debtId')).toBe(true);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF37-16 repetir con la misma clave devuelve la misma respuesta y no duplica; otro cuerpo da 422', async () => {
    const debtId = await baseDebt();
    const key = randomUUID();

    const first = await e.pay(debtId, e.basePayment(), { key });
    const repeated = await e.pay(debtId, e.basePayment(), { key });
    const otherBody = await e.pay(debtId, e.basePayment({ amount: 200000 }), {
      key,
    });

    expect(first.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.body).toEqual(first.body);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(otherBody.status).toBe(422);
    expect(savedPayments()).toHaveLength(1);
    expect(repeated.body.debt.balance).toBe(400000);
  });

  it('CA-RF37-16 con la clave obligatoria, sin el header responde 400 y no guarda nada', async () => {
    const debtId = await baseDebt();
    const before = e.snapshot();
    vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');

    const { status } = await e.pay(debtId, e.basePayment());

    expect(status).toBe(400);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF37-17 si falla el guardado, responde 500 y la deuda y sus transacciones siguen como estaban', async () => {
    const debtId = await baseDebt();
    const before = e.snapshot();
    e.transactions.failWrites = true;

    const { status } = await e.pay(debtId, e.basePayment());

    expect(status).toBe(500);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF37-21 el abono se ve en /transactions pero no se edita ni se elimina desde allí', async () => {
    const debtId = await baseDebt();
    const record = await e.pay(debtId, e.basePayment());
    expect(record.status).toBe(201);
    const id: string = record.body.payment.id;
    const before = e.snapshot();

    const listing = await e.listTransactions();
    const edit = await e.editTransaction(id, { amount: 1 });
    const deleted = await e.deleteTransaction(id);

    const item = listing.body.items.find((transaction: { id: string }) => transaction.id === id);
    expect(item).toMatchObject({
      flowType: 'DEBT_PAYMENT',
      type: 'EXPENSE',
    });
    expect(edit.status).toBe(409);
    expect(deleted.status).toBe(409);
    expect(e.snapshot()).toEqual(before);
  });
});
