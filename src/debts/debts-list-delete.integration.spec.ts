import {
  LISTED_DEBT_KEYS,
  LOAN_KEYS,
  type Doc,
  MESSAGES,
  OTHER_USER_ID,
  day,
  error404,
  error409,
  messageStartsWithField,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';

const NONEXISTENT = '665f1c2e9b1d4a0012ab3499';

// Paquete 6.1.2 (RF-34): consultar las deudas con sus préstamos y eliminar un préstamo mal registrado.
describe('GET /debts y DELETE /debts/:debtId/loans/:loanId (integración)', () => {
  const e = useDebtsEnvironment();

  describe('GET /debts', () => {
    it('CA-RF34-23 lista las deudas por acreedor, sin distinguir mayúsculas, con sus préstamos', async () => {
      const zoe = await e.seedDebt({ creditor: 'Zoe', settled: true });
      await e.seedLoan(zoe);
      const pedro = await e.seedDebt({ creditor: 'pedro', interestType: 'RATE', interestValue: 0.02 });
      await e.seedLoan(pedro);
      const ana = await e.seedDebt({ creditor: 'Ana' });
      const oldest = await e.seedLoan(ana, { amount: 100000, date: day('2026-11-05') });
      const recent = await e.seedLoan(ana, { amount: 200000, date: day('2026-11-20') });

      const { status, body } = await e.list();

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(['items', 'totalOwed']);
      const { items } = body;
      expect(items.map((debt: Doc) => debt.creditor)).toEqual(['Ana', 'pedro', 'Zoe']);
      for (const debt of items) {
        expect(Object.keys(debt).sort()).toEqual(LISTED_DEBT_KEYS);
        for (const loan of debt.loans) {
          expect(Object.keys(loan).sort()).toEqual(LOAN_KEYS);
        }
      }
      expect(items[0].loans).toMatchObject([
        { id: recent, amount: 200000, date: '2026-11-20', description: 'Préstamo recibido' },
        { id: oldest, amount: 100000, date: '2026-11-05', description: 'Préstamo recibido' },
      ]);
      expect(items[1]).toMatchObject({ id: pedro, interestType: 'RATE', interestValue: 0.02, settled: false });
      expect(items[2]).toMatchObject({ id: zoe, settled: true });
    });

    it('CA-RF34-23 a igual acreedor, la deuda creada más recientemente va primero', async () => {
      const old = await e.seedDebt({ creditor: 'Ana', settled: true });
      const fresh = await e.seedDebt({ creditor: 'ana' });

      const { body } = await e.list();

      expect(body.items.map((debt: Doc) => debt.id)).toEqual([fresh, old]);
    });

    it('CA-RF34-24 solo se ven las deudas y los préstamos propios (ni avances ni abonos)', async () => {
      const other = await e.seedDebt({ creditor: 'Banco de B' }, OTHER_USER_ID);
      await e.seedLoan(other, {}, OTHER_USER_ID);
      const own = await e.seedDebt();
      const loan = await e.seedLoan(own);
      await e.seedPayment(own);
      await e.seedTransaction({ type: 'INCOME', amount: 300000, flowType: 'BORROWED_MONEY' });

      const { status, body } = await e.list();

      expect(status).toBe(200);
      expect(body.items.map((debt: Doc) => debt.id)).toEqual([own]);
      expect(body.items[0].loans.map((p: Doc) => p.id)).toEqual([loan]);
    });

    it('CA-RF34-25 sin deudas responde items vacío', async () => {
      const { status, body } = await e.list();

      expect(status).toBe(200);
      expect(body).toEqual({ totalOwed: 0, items: [] });
    });

    it('CA-RF34-25 sin sesión o con una inválida responde 401', async () => {
      const withoutSession = await e.list({ token: null });
      const invalid = await e.list({ token: 'token-que-no-es-valido' });

      expect(withoutSession.status).toBe(401);
      expect(invalid.status).toBe(401);
    });
  });

  describe('DELETE /debts/:debtId/loans/:loanId', () => {
    it('CA-RF34-27 elimina un préstamo de una deuda con varios; repetirlo responde 404', async () => {
      const debtId = await e.seedDebt();
      const remaining = await e.seedLoan(debtId);
      const extra = await e.seedLoan(debtId, { amount: 200000 });

      const first = await e.deleteLoan(debtId, extra);
      const repeated = await e.deleteLoan(debtId, extra);
      const period = await e.period('month=2026-11');

      expect(first.status).toBe(204);
      expect(repeated.status).toBe(404);
      expect(repeated.body).toEqual(error404(MESSAGES.loanNotFound));
      expect(e.debts.docs.map((d) => String(d._id))).toEqual([debtId]);
      expect(e.transactions.docs.map((t) => String(t._id))).toEqual([remaining]);
      expect(period.body.borrowedMoney).toBe(500000);
    });

    it('CA-RF34-28 eliminar el único préstamo elimina la deuda y permite registrarla con otro interés', async () => {
      const record = await e.register(e.baseLoan({ interestType: 'RATE', interestValue: 0.02 }));
      expect(record.status).toBe(201);

      const deleted = await e.deleteLoan(record.body.debt.id, record.body.loan.id);

      expect(deleted.status).toBe(204);
      expect(e.debts.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);

      const fresh = await e.register(e.baseLoan());

      expect(fresh.status).toBe(201);
      expect(fresh.body.debtCreated).toBe(true);
      expect(fresh.body.debt.interestType).toBe('NO_INTEREST');
    });

    it('CA-RF34-29 no elimina el único préstamo de una deuda con abonos (ver CA-RF34-39)', async () => {
      const debtId = await e.seedDebt();
      const loan = await e.seedLoan(debtId);
      await e.seedPayment(debtId);
      const before = e.snapshot();

      const { status, body } = await e.deleteLoan(debtId, loan);

      expect(status).toBe(409);
      expect(body).toEqual(error409(MESSAGES.debtHasPayments));
      expect(e.snapshot()).toEqual(before);
    });

    it('CA-RF34-28 si falla el borrado de la deuda, responde 500 y el préstamo se recupera', async () => {
      const debtId = await e.seedDebt();
      const loan = await e.seedLoan(debtId);
      const before = e.snapshot();
      e.debts.failWrites = true;

      const { status } = await e.deleteLoan(debtId, loan);

      expect(status).toBe(500);
      expect(e.snapshot()).toEqual(before);

      // Con la base de vuelta, el mismo préstamo (mismo id) se puede eliminar junto con su deuda.
      e.debts.failWrites = false;
      expect((await e.deleteLoan(debtId, loan)).status).toBe(204);
      expect(e.debts.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    });

    /** Dos deudas de A (la segunda con abono), un egreso ordinario de A y una deuda de B. */
    const scenario = async () => {
      const first = await e.seedDebt({ creditor: 'Primera' });
      const ofFirst = await e.seedLoan(first);
      const second = await e.seedDebt({ creditor: 'Segunda' });
      const ofSecond = await e.seedLoan(second);
      const payment = await e.seedPayment(second);
      const expense = await e.seedTransaction();
      const other = await e.seedDebt({ creditor: 'Ajena' }, OTHER_USER_ID);
      const ofOther = await e.seedLoan(other, {}, OTHER_USER_ID);
      return { first, ofFirst, second, ofSecond, payment, expense, other, ofOther };
    };
    type Scenario = Awaited<ReturnType<typeof scenario>>;
    type Route = (s: Scenario) => [string, string];

    it.each<[string, Route, string]>([
      ['la deuda de otro usuario', (s) => [s.other, s.ofOther], MESSAGES.debtNotFound],
      ['una deuda inexistente', (s) => [NONEXISTENT, s.ofFirst], MESSAGES.debtNotFound],
      ['el préstamo ajeno bajo una deuda propia', (s) => [s.first, s.ofOther], MESSAGES.loanNotFound],
      ['el préstamo de otra deuda propia', (s) => [s.first, s.ofSecond], MESSAGES.loanNotFound],
      ['un abono de la deuda', (s) => [s.second, s.payment], MESSAGES.loanNotFound],
      ['un egreso ordinario', (s) => [s.first, s.expense], MESSAGES.loanNotFound],
      ['un préstamo inexistente', (s) => [s.first, NONEXISTENT], MESSAGES.loanNotFound],
    ])('CA-RF34-30 eliminar %s responde 404 y no borra nada', async (_label, route, message) => {
      const seeded = await scenario();
      const before = e.snapshot();

      const { status, body } = await e.deleteLoan(...route(seeded));

      expect(status).toBe(404);
      expect(body).toEqual(error404(message));
      expect(e.snapshot()).toEqual(before);
    });

    it.each([
      ['debtId', 'abc', NONEXISTENT],
      ['loanId', NONEXISTENT, 'abc'],
    ])('CA-RF34-30 un %s inválido responde 400', async (field, debtId, loanId) => {
      const { status, body } = await e.deleteLoan(debtId, loanId);

      expect(status).toBe(400);
      expect(messageStartsWithField(body, field)).toBe(true);
    });

    it('CA-RF34-30 sin sesión responde 401 y no borra nada', async () => {
      const { first, ofFirst } = await scenario();
      const before = e.snapshot();

      const withoutSession = await e.deleteLoan(first, ofFirst, { token: null });
      const invalid = await e.deleteLoan(first, ofFirst, { token: 'token-que-no-es-valido' });

      expect(withoutSession.status).toBe(401);
      expect(invalid.status).toBe(401);
      expect(e.snapshot()).toEqual(before);
    });
  });
});
