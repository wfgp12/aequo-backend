import {
  PAYMENT_KEYS,
  type Doc,
  day,
  MESSAGES,
  messageStartsWithField,
  OTHER_USER_ID,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';

const NONEXISTENT = '665f1c2e9b1d4a0012ab3499';

// Paquete 6.2.1 (RF-37, RF-38): historial de abonos de una deuda y deshacer un abono mal registrado.
describe('GET y DELETE /debts/:debtId/payments (integración)', () => {
  const e = useDebtsEnvironment();

  beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

  const baseDebt = async (data: Doc = {}) => {
    const debtId = await e.seedDebt(data);
    await e.seedLoan(debtId);
    return debtId;
  };
  const saved = (debtId: string) => e.debts.docs.find((debt) => String(debt._id) === debtId) as Doc;

  describe('GET /debts/:debtId/payments', () => {
    it('CA-RF38-09 lista los abonos de la deuda, del más reciente al más antiguo, con la forma acordada', async () => {
      const debtId = await baseDebt();
      const old = await e.seedPayment(debtId, undefined, {
        amount: 100000,
        date: day('2026-11-15'),
        description: 'Primera cuota',
      });
      const half = await e.seedPayment(debtId, undefined, {
        amount: 50000,
        date: day('2026-11-20'),
        description: 'Segunda cuota',
      });
      const last = await e.seedPayment(debtId, undefined, {
        amount: 30000,
        date: day('2026-11-20'),
        description: 'Tercera cuota',
      });
      const otherDebt = await baseDebt({ creditor: 'Otra persona' });
      await e.seedPayment(otherDebt, undefined, {
        description: 'De otra deuda',
      });
      const ofB = await e.seedDebt({ creditor: 'Banco de B' }, OTHER_USER_ID);
      await e.seedLoan(ofB, {}, OTHER_USER_ID);
      await e.seedPayment(ofB, OTHER_USER_ID, { description: 'De B' });

      const { status, body } = await e.listPayments(debtId);

      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(['items']);
      expect(body.items.map((payment: Doc) => payment.id)).toEqual([last, half, old]);
      for (const payment of body.items) expect(Object.keys(payment).sort()).toEqual(PAYMENT_KEYS);
      expect(body.items).toMatchObject([
        { amount: 30000, date: '2026-11-20', description: 'Tercera cuota' },
        { amount: 50000, date: '2026-11-20', description: 'Segunda cuota' },
        { amount: 100000, date: '2026-11-15', description: 'Primera cuota' },
      ]);
    });

    it('CA-RF38-10 una deuda sin abonos responde items vacío', async () => {
      const debtId = await baseDebt();

      const { status, body } = await e.listPayments(debtId);

      expect(status).toBe(200);
      expect(body).toEqual({ items: [] });
    });

    it('CA-RF38-10 una deuda ajena o inexistente responde 404; un id inválido, 400; sin sesión, 401', async () => {
      const debtId = await baseDebt();
      const ofB = await e.seedDebt({ creditor: 'Banco de B' }, OTHER_USER_ID);
      await e.seedLoan(ofB, {}, OTHER_USER_ID);
      await e.seedPayment(ofB, OTHER_USER_ID);

      const other = await e.listPayments(ofB);
      const nonexistent = await e.listPayments(NONEXISTENT);
      const invalidId = await e.listPayments('abc');
      const withoutSession = await e.listPayments(debtId, { token: null });
      const invalidToken = await e.listPayments(debtId, {
        token: 'token-que-no-es-valido',
      });

      for (const response of [other, nonexistent]) {
        expect(response.status).toBe(404);
        expect(response.body).toMatchObject({
          statusCode: 404,
          message: MESSAGES.debtNotFound,
        });
      }
      expect(invalidId.status).toBe(400);
      expect(messageStartsWithField(invalidId.body, 'debtId')).toBe(true);
      expect(withoutSession.status).toBe(401);
      expect(invalidToken.status).toBe(401);
    });
  });

  describe('DELETE /debts/:debtId/payments/:paymentId', () => {
    it('CA-RF37-22 elimina un abono, devuelve el saldo y el balance del mes; repetirlo responde 404', async () => {
      await e.seedTransaction({ type: 'INCOME', amount: 3000000 });
      const debtId = await baseDebt();
      const before = await e.period('month=2026-11');
      const record = await e.pay(debtId, e.basePayment());
      expect(record.status).toBe(201);
      const paymentId: string = record.body.payment.id;

      const first = await e.deletePayment(debtId, paymentId);
      const repeated = await e.deletePayment(debtId, paymentId);
      const listing = await e.list();
      const after = await e.period('month=2026-11');

      expect(first.status).toBe(204);
      expect(e.transactions.docs.some((t) => String(t._id) === paymentId)).toBe(false);
      expect(listing.body.items[0]).toMatchObject({
        paid: 0,
        balance: 500000,
      });
      expect(after.body.debtPayments).toBe(before.body.debtPayments);
      expect(after.body.balance).toBe(before.body.balance);
      expect(repeated.status).toBe(404);
      expect(repeated.body).toMatchObject({
        statusCode: 404,
        message: MESSAGES.paymentNotFound,
      });
    });

    it('CA-RF37-23 eliminar el abono que saldó la deuda la reabre; si el saldo sigue bajo 0,5, sigue saldada', async () => {
      const first = await e.seedDebt({
        creditor: 'Primera',
        settled: true,
      });
      await e.seedLoan(first);
      const total = await e.seedPayment(first, undefined, { amount: 500000 });
      const second = await e.seedDebt({
        creditor: 'Segunda',
        settled: true,
      });
      await e.seedLoan(second);
      await e.seedPayment(second, undefined, { amount: 499999.99 });
      const cent = await e.seedPayment(second, undefined, { amount: 0.01 });

      const reopens = await e.deletePayment(first, total);
      const remains = await e.deletePayment(second, cent);
      const listing = await e.list();

      expect(reopens.status).toBe(204);
      expect(saved(first).settled).toBe(false);
      expect(listing.body.items[0]).toMatchObject({
        id: first,
        settled: false,
      });
      expect(listing.body.items[0].balance).toBeCloseTo(500000, 6);
      expect(remains.status).toBe(204);
      expect(saved(second).settled).toBe(true);
    });

    it('CA-RF37-24 no reabre una deuda si ya hay otra activa con esa persona: responde 409 y no borra nada', async () => {
      const settled = await e.seedDebt({ settled: true });
      await e.seedLoan(settled);
      const payment = await e.seedPayment(settled, undefined, { amount: 500000 });
      const active = await e.seedDebt({ creditor: 'juan pérez' });
      await e.seedLoan(active);
      const before = e.snapshot();

      const { status, body } = await e.deletePayment(settled, payment);

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MESSAGES.debtAlreadyActive,
      });
      expect(e.snapshot()).toEqual(before);
      expect(saved(settled).settled).toBe(true);
    });

    /** Dos deudas de A con préstamo y abono, un egreso ordinario de A y una deuda de B con préstamo y abono. */
    const scenario = async () => {
      const first = await e.seedDebt({ creditor: 'Primera' });
      const firstLoan = await e.seedLoan(first);
      const firstPayment = await e.seedPayment(first);
      const second = await e.seedDebt({ creditor: 'Segunda' });
      await e.seedLoan(second);
      const secondPayment = await e.seedPayment(second);
      const expense = await e.seedTransaction();
      const other = await e.seedDebt({ creditor: 'Ajena' }, OTHER_USER_ID);
      await e.seedLoan(other, {}, OTHER_USER_ID);
      const otherUsersPayment = await e.seedPayment(other, OTHER_USER_ID);
      return {
        first,
        firstLoan,
        firstPayment,
        secondPayment,
        expense,
        other,
        otherUsersPayment,
      };
    };
    type Scenario = Awaited<ReturnType<typeof scenario>>;
    type Route = (s: Scenario) => [string, string];

    it.each<[string, Route, string]>([
      ['el abono de la deuda de otro usuario', (s) => [s.other, s.otherUsersPayment], MESSAGES.debtNotFound],
      ['una deuda inexistente', (s) => [NONEXISTENT, s.firstPayment], MESSAGES.debtNotFound],
      ['el abono ajeno bajo una deuda propia', (s) => [s.first, s.otherUsersPayment], MESSAGES.paymentNotFound],
      ['el abono de otra deuda propia', (s) => [s.first, s.secondPayment], MESSAGES.paymentNotFound],
      ['el id de un préstamo', (s) => [s.first, s.firstLoan], MESSAGES.paymentNotFound],
      ['un egreso ordinario', (s) => [s.first, s.expense], MESSAGES.paymentNotFound],
      ['un abono inexistente', (s) => [s.first, NONEXISTENT], MESSAGES.paymentNotFound],
    ])('CA-RF37-25 eliminar %s responde 404 y no borra nada', async (_label, route, message) => {
      const seeded = await scenario();
      const before = e.snapshot();

      const { status, body } = await e.deletePayment(...route(seeded));

      expect(status).toBe(404);
      expect(body).toMatchObject({ statusCode: 404, message: message });
      expect(e.snapshot()).toEqual(before);
    });

    it.each([
      ['debtId', 'abc', NONEXISTENT],
      ['paymentId', NONEXISTENT, 'abc'],
    ])('CA-RF37-25 un %s inválido responde 400', async (field, debtId, paymentId) => {
      const { status, body } = await e.deletePayment(debtId, paymentId);

      expect(status).toBe(400);
      expect(messageStartsWithField(body, field)).toBe(true);
    });

    it('CA-RF37-25 sin sesión responde 401 y no borra nada', async () => {
      const { first, firstPayment } = await scenario();
      const before = e.snapshot();

      const withoutSession = await e.deletePayment(first, firstPayment, {
        token: null,
      });
      const invalid = await e.deletePayment(first, firstPayment, {
        token: 'token-que-no-es-valido',
      });

      expect(withoutSession.status).toBe(401);
      expect(invalid.status).toBe(401);
      expect(e.snapshot()).toEqual(before);
    });

    it('CA-RF37-26 si falla reabrir la deuda, responde 500 y el abono y la deuda siguen como estaban', async () => {
      const debtId = await e.seedDebt({ settled: true });
      await e.seedLoan(debtId);
      const payment = await e.seedPayment(debtId, undefined, { amount: 500000 });
      const before = e.snapshot();
      e.debts.failWrites = true;

      const { status } = await e.deletePayment(debtId, payment);

      expect(status).toBe(500);
      expect(e.snapshot()).toEqual(before);
      expect(saved(debtId).settled).toBe(true);
    });
  });

  describe('eliminar préstamos de una deuda con abonos', () => {
    it('CA-RF34-39 ningún préstamo de una deuda con abonos se elimina; sin abonos, sí', async () => {
      const debtId = await e.seedDebt();
      const large = await e.seedLoan(debtId);
      const small = await e.seedLoan(debtId, {
        amount: 200000,
        date: day('2026-11-20'),
      });
      const payment = await e.seedPayment(debtId);
      const before = e.snapshot();

      const first = await e.deleteLoan(debtId, large);
      const second = await e.deleteLoan(debtId, small);

      for (const response of [first, second]) {
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({
          statusCode: 409,
          message: MESSAGES.debtHasPayments,
        });
      }
      expect(e.snapshot()).toEqual(before);

      expect((await e.deletePayment(debtId, payment)).status).toBe(204);
      expect((await e.deleteLoan(debtId, small)).status).toBe(204);
      expect((await e.deleteLoan(debtId, large)).status).toBe(204);
    });
  });
});
