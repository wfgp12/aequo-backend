import { randomUUID } from 'node:crypto';
import { day, MESSAGES, OTHER_USER_ID, useDebtsEnvironment } from '../../test/debts/debts-harness.js';
import { cross } from '../../test/debts/cross-requests.js';
import { errorBody } from '../../test/errors/errors-harness.js';

const NONEXISTENT = '665f1c2e9b1d4a0012ab3499';

const BEFORE_LOAN = errorBody(
  409,
  MESSAGES.paymentBeforeLoan,
  'DEBT_PAYMENT_BEFORE_LOAN',
  'Elige la fecha del préstamo más antiguo o una posterior',
);
const NOT_FOUND = errorBody(
  404,
  MESSAGES.debtNotFound,
  'DEBT_NOT_FOUND',
  'Actualiza la lista: puede que ya se haya eliminado',
);
const SETTLED = errorBody(
  409,
  MESSAGES.debtSettled,
  'DEBT_SETTLED',
  'Esta deuda ya está saldada: no necesita más abonos',
);
const EXCEEDS = errorBody(
  409,
  MESSAGES.paymentExceedsBalance,
  'DEBT_PAYMENT_EXCEEDS_BALANCE',
  'Abona como máximo el saldo pendiente',
);
const HAS_PAYMENTS = errorBody(409, MESSAGES.debtHasPayments, 'DEBT_HAS_PAYMENTS', 'Elimina primero sus abonos');

// Corrección de la 6.2.1 (RF-37, #114): no se acepta un abono con fecha anterior al préstamo más antiguo de la deuda.
// Escenario base: la deuda «Juan Pérez», sin interés, con un préstamo de $500.000 del 2026-11-10; «hoy» es 2026-11-27.
describe('Abonos anteriores al préstamo más antiguo (integración)', () => {
  const e = useDebtsEnvironment({ errors: true });

  beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

  const debtWithLoans = async (...loans: [amount: number, date: string][]) => {
    const debtId = await e.seedDebt();
    const loanIds: string[] = [];
    for (const [amount, date] of loans) loanIds.push(await e.seedLoan(debtId, { amount, date: day(date) }));
    return { debtId, loanIds };
  };
  const baseDebt = async () => (await debtWithLoans([500000, '2026-11-10'])).debtId;
  const payment = (date: string, amount = 100000) => ({ amount, date });
  const savedPayments = () => e.transactions.docs.filter((t) => t.flowType === 'DEBT_PAYMENT');
  const debtInList = async (debtId: string) =>
    (await e.list()).body.items.find((debt: { id: string }) => debt.id === debtId);

  /** Envía la petición y comprueba que responde ese error y que no se guarda nada. */
  const expectRejected = async (debtId: string, body: unknown, expected: { statusCode: number }) => {
    const before = e.snapshot();

    const response = await e.pay(debtId, body);

    expect(response.body).toStrictEqual(expected);
    expect(response.status).toBe(expected.statusCode);
    expect(e.snapshot()).toEqual(before);
  };

  it.each(['2026-11-09', '2020-01-31'])(
    'CA-RF37-43 un abono del %s se rechaza con 409 DEBT_PAYMENT_BEFORE_LOAN y no se guarda nada',
    async (date) => {
      await expectRejected(await baseDebt(), payment(date), BEFORE_LOAN);
    },
  );

  it.each([
    [100000, 400000, false],
    [500000, 0, true],
  ])('CA-RF37-44 un abono de %d el mismo día del préstamo se acepta', async (amount, balance, settled) => {
    const debtId = await baseDebt();

    const { status, body } = await e.pay(debtId, payment('2026-11-10', amount));

    expect(status).toBe(201);
    expect(body.debt).toMatchObject({ paid: amount, balance, settled });
  });

  /** El préstamo más antiguo por fecha no es ni el primero ni el último registrado. */
  const threeLoans = async () =>
    (await debtWithLoans([200000, '2026-11-05'], [300000, '2026-11-01'], [100000, '2026-11-10'])).debtId;

  it.each([
    ['2026-11-01', 100000, 500000],
    ['2026-11-02', 400000, 200000],
  ])(
    'CA-RF37-45 con varios préstamos, un abono del %s de %d se acepta aunque sea anterior a otros préstamos',
    async (date, amount, balance) => {
      const { status, body } = await e.pay(await threeLoans(), payment(date, amount));

      expect(status).toBe(201);
      expect(body.debt).toMatchObject({ balance });
    },
  );

  it('CA-RF37-45 con varios préstamos, un abono anterior al más antiguo por fecha se rechaza', async () => {
    await expectRejected(await threeLoans(), payment('2026-10-31'), BEFORE_LOAN);
  });

  it('CA-RF37-46 los préstamos de otras deudas y los avances no cuentan como préstamo más antiguo', async () => {
    const settled = await e.seedDebt({ settled: true });
    await e.seedLoan(settled, { date: day('2026-01-10') });
    await e.seedPayment(settled, undefined, { amount: 500000, date: day('2026-01-15') });
    const debtId = await baseDebt();
    const other = await e.seedDebt({ creditor: 'Ana' });
    await e.seedLoan(other, { date: day('2026-01-10') });
    await e.seedTransaction({ type: 'INCOME', flowType: 'BORROWED_MONEY', date: day('2026-01-10') });

    await expectRejected(debtId, payment('2026-11-09'), BEFORE_LOAN);
  });

  it('CA-RF37-47 al eliminar el préstamo más antiguo, el límite pasa al que queda', async () => {
    const { debtId, loanIds } = await debtWithLoans([200000, '2026-11-01'], [500000, '2026-11-10']);

    await e.deleteLoan(debtId, loanIds[0]).expect(204);

    await expectRejected(debtId, payment('2026-11-05'), BEFORE_LOAN);
  });

  it('CA-RF37-47 al registrar un préstamo anterior, la fecha antes rechazada se acepta', async () => {
    const debtId = await baseDebt();
    await expectRejected(debtId, payment('2026-11-05'), BEFORE_LOAN);

    const loan = await e.register(e.baseLoan({ amount: 200000, date: '2026-11-01' }));
    expect(loan.body).toMatchObject({ debtCreated: false, debt: { id: debtId } });

    await e.pay(debtId, payment('2026-11-05')).expect(201);
  });

  it('CA-RF37-48 un abono rechazado no cambia nada ni consume su Idempotency-Key', async () => {
    const debtId = await baseDebt();
    const key = randomUUID();
    const before = e.snapshot();

    const rejected = await e.pay(debtId, payment('2026-11-09', 500000), { key });

    expect(rejected.body).toStrictEqual(BEFORE_LOAN);
    expect(e.snapshot()).toEqual(before);
    expect(e.debts.docs[0].settled).toBe(false);
    expect((await e.listPayments(debtId)).body).toEqual({ items: [] });
    expect(await debtInList(debtId)).toMatchObject({ paid: 0, balance: 500000, settled: false });

    const corrected = await e.pay(debtId, payment('2026-11-10', 500000), { key });

    expect(corrected.status).toBe(201);
    expect(corrected.headers['idempotent-replayed']).toBeUndefined();
    expect(savedPayments()).toHaveLength(1);
  });

  describe('CA-RF37-49 qué error gana', () => {
    it('CA-RF37-49 el cuerpo inválido (400) gana a la fecha anterior', async () => {
      const debtId = await baseDebt();
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, payment('2026-11-09', 0));

      expect(status).toBe(400);
      expect(body.code).toBe('VALIDATION_ERROR');
      expect(e.snapshot()).toEqual(before);
    });

    it('CA-RF37-49 la deuda ajena o inexistente (404) gana a la fecha anterior y no revela las de sus préstamos', async () => {
      const ofB = await e.seedDebt({}, OTHER_USER_ID);
      await e.seedLoan(ofB, {}, OTHER_USER_ID);

      await expectRejected(ofB, payment('2026-11-09'), NOT_FOUND);
      await expectRejected(NONEXISTENT, payment('2026-11-09'), NOT_FOUND);
    });

    it('CA-RF37-49 la deuda saldada gana a la fecha anterior y al exceso', async () => {
      const settled = await e.seedDebt({ settled: true });
      await e.seedLoan(settled);
      await e.seedPayment(settled, undefined, { amount: 500000, date: day('2026-11-15') });

      await expectRejected(settled, payment('2026-11-09', 600000), SETTLED);
    });

    it('CA-RF37-49 la deuda ya pagada pero sin marcar también gana a la fecha anterior', async () => {
      const paid = await baseDebt();
      await e.seedPayment(paid, undefined, { amount: 500000, date: day('2026-11-15') });

      await expectRejected(paid, payment('2026-11-09'), SETTLED);
    });

    it('CA-RF37-49 la fecha anterior gana al exceso', async () => {
      await expectRejected(await baseDebt(), payment('2026-11-09', 600000), BEFORE_LOAN);
    });

    it('CA-RF37-49 con la fecha válida, el exceso sigue rechazándose', async () => {
      await expectRejected(await baseDebt(), payment('2026-11-10', 600000), EXCEEDS);
    });
  });

  const twoLoans = () => debtWithLoans([200000, '2026-11-01'], [500000, '2026-11-10']);
  /** Ningún abono queda con fecha anterior a todos los préstamos de su deuda. */
  const expectNoPaymentBeforeEveryLoan = () => {
    const loans = e.transactions.docs.filter((t) => t.flowType === 'BORROWED_MONEY');
    for (const paid of savedPayments()) {
      expect(loans.some((loan) => String(loan.debtId) === String(paid.debtId) && loan.date <= paid.date)).toBe(true);
    }
  };

  it('CA-RF37-50 el abono entra primero: el borrado del préstamo más antiguo se rechaza', async () => {
    const { debtId, loanIds } = await twoLoans();

    // El abono ya revisó la fecha y va a guardarse cuando llega el borrado.
    const [paid, deleted] = await cross(
      e,
      { collection: e.transactions, operation: 'create' },
      () => e.pay(debtId, payment('2026-11-05')),
      () => e.deleteLoan(debtId, loanIds[0]),
    );

    expect(paid.status).toBe(201);
    expect(deleted.body).toStrictEqual(HAS_PAYMENTS);
    expect(e.transactions.docs).toHaveLength(3);
    expectNoPaymentBeforeEveryLoan();
  });

  it('CA-RF37-50 el borrado entra primero: el abono queda anterior al préstamo que resta y se rechaza', async () => {
    const { debtId, loanIds } = await twoLoans();

    // El borrado ya revisó que no hay abonos y va a quitar el préstamo cuando llega el abono.
    const [deleted, paid] = await cross(
      e,
      { collection: e.transactions, operation: 'delete' },
      () => e.deleteLoan(debtId, loanIds[0]),
      () => e.pay(debtId, payment('2026-11-05')),
    );

    expect(deleted.status).toBe(204);
    expect(paid.body).toStrictEqual(BEFORE_LOAN);
    expect(e.transactions.docs.map((t) => String(t._id))).toEqual([loanIds[1]]);
    expectNoPaymentBeforeEveryLoan();
  });

  const debtWithFutureLoan = async () => (await debtWithLoans([500000, '2026-11-30'])).debtId;

  it('CA-RF37-51 con un préstamo de fecha futura, un abono con la fecha de hoy se rechaza', async () => {
    await expectRejected(await debtWithFutureLoan(), payment('2026-11-27'), BEFORE_LOAN);
  });

  it('CA-RF37-51 con un préstamo de fecha futura, un abono de ese mismo día se acepta', async () => {
    await e.pay(await debtWithFutureLoan(), payment('2026-11-30')).expect(201);
  });

  // A las 03:00 UTC del 10 en Bogotá todavía es 9: «hoy» cambia, pero la regla compara las dos fechas.
  it.each([undefined, 'America/Bogota'])(
    'CA-RF37-51 con X-Time-Zone %s, el abono del día del préstamo se acepta',
    async (timeZone) => {
      e.setToday('2026-11-10T03:00:00Z');

      await e.pay(await baseDebt(), payment('2026-11-10'), { timeZone }).expect(201);
    },
  );

  it.each([undefined, 'America/Bogota'])(
    'CA-RF37-51 con X-Time-Zone %s, el abono del día anterior al préstamo se rechaza',
    async (timeZone) => {
      e.setToday('2026-11-10T03:00:00Z');
      const debtId = await baseDebt();
      const before = e.snapshot();

      const { body } = await e.pay(debtId, payment('2026-11-09'), { timeZone });

      expect(body).toStrictEqual(BEFORE_LOAN);
      expect(e.snapshot()).toEqual(before);
    },
  );

  /** La deuda base con un abono guardado antes de que existiera la regla. */
  const debtWithEarlyPayment = async () => {
    const debtId = await baseDebt();
    const oldId = await e.seedPayment(debtId, undefined, { date: day('2026-11-05') });
    return { debtId, oldId };
  };

  it('CA-RF37-52 un abono anterior ya guardado se lista, cuenta, no bloquea otros y se elimina', async () => {
    const { debtId, oldId } = await debtWithEarlyPayment();

    const listed = await e.listPayments(debtId);
    expect(listed.body.items).toMatchObject([{ id: oldId, amount: 100000, date: '2026-11-05' }]);
    expect(await debtInList(debtId)).toMatchObject({ paid: 100000, balance: 400000 });

    const valid = await e.pay(debtId, payment('2026-11-12'));
    expect(valid.status).toBe(201);
    expect(valid.body.debt).toMatchObject({ balance: 300000 });

    await e.deletePayment(debtId, oldId).expect(204);
    expect(await debtInList(debtId)).toMatchObject({ paid: 100000, balance: 400000 });
  });

  it('CA-RF37-52 el abono anterior ya guardado no mueve el límite', async () => {
    const { debtId } = await debtWithEarlyPayment();

    await expectRejected(debtId, payment('2026-11-05'), BEFORE_LOAN);
  });
});
