import { type Doc, day, MESSAGES, messageMentionsField, useDebtsEnvironment } from '../../test/debts/debts-harness.js';

// Paquete 6.2.1 (RF-37, RF-38): el saldo que deja un abono, cuándo la deuda queda saldada y cuándo se rechaza. Las reglas
// del cálculo son las de 6.1.3 (`saldo-deuda.ts`); sin contrastar con la hoja de cálculo del promotor.
const RATE = { interestType: 'RATE', interestValue: 0.02 };

const checkFigures = (debt: Doc, [borrowed, interest, paid, balance]: number[]) => {
  expect(debt.borrowed, 'borrowed').toBeCloseTo(borrowed, 6);
  expect(debt.interest, 'interest').toBeCloseTo(interest, 6);
  expect(debt.paid, 'paid').toBeCloseTo(paid, 6);
  expect(debt.balance, 'balance').toBeCloseTo(balance, 6);
};

describe('Abonos: saldo, deuda saldada y exceso (integración)', () => {
  const e = useDebtsEnvironment();

  /** La deuda base (sin interés, préstamo de $500.000 del 2026-11-10): saldo 500.000. */
  const baseDebt = async () => {
    const debtId = await e.seedDebt();
    await e.seedLoan(debtId);
    return debtId;
  };
  const debtWithRate = async (amount: number, date: string, interest: Doc = RATE) => {
    const debtId = await e.seedDebt(interest);
    await e.seedLoan(debtId, { amount, date: day(date) });
    return debtId;
  };
  /** Una deuda marcada saldada, con su préstamo y un abono por el total. */
  const debtSettled = async () => {
    const debtId = await e.seedDebt({ settled: true });
    await e.seedLoan(debtId);
    await e.seedPayment(debtId, undefined, { amount: 500000 });
    return debtId;
  };
  const saved = (debtId: string) => e.debts.docs.find((debt) => String(debt._id) === debtId) as Doc;

  describe('con el reloj en 2026-11-27', () => {
    beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

    it('CA-RF37-05 varios abonos reducen el saldo hasta saldar la deuda en el último', async () => {
      const debtId = await baseDebt();

      const responses = [];
      for (const amount of [100000, 150000, 250000]) responses.push(await e.pay(debtId, e.basePayment({ amount })));
      const listing = await e.list();

      expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(responses.map((r) => r.body.debt.balance)).toEqual([400000, 250000, 0]);
      expect(responses.map((r) => r.body.debt.settled)).toEqual([false, false, true]);
      expect(listing.body.items[0]).toMatchObject({
        paid: 500000,
        balance: 0,
        settled: true,
      });
      expect(listing.body.totalOwed).toBe(0);
    });

    it('CA-RF37-06 un abono que deja el saldo en cero marca la deuda como saldada', async () => {
      const debtId = await baseDebt();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount: 500000 }));

      expect(status).toBe(201);
      expect(body.debt.balance).toBe(0);
      expect(body.debt.settled).toBe(true);
      expect(saved(debtId).settled).toBe(true);
    });

    it('CA-RF37-08 un abono no puede superar el saldo; uno por el saldo exacto sí', async () => {
      const debtId = await baseDebt();
      const before = e.snapshot();

      const little = await e.pay(debtId, e.basePayment({ amount: 500001 }));
      const much = await e.pay(debtId, e.basePayment({ amount: 600000 }));

      for (const response of [little, much]) {
        expect(response.status).toBe(409);
        expect(response.body).toMatchObject({
          statusCode: 409,
          message: MESSAGES.paymentExceedsBalance,
        });
      }
      expect(e.snapshot()).toEqual(before);
      expect(saved(debtId).settled).toBe(false);

      const exact = await e.pay(debtId, e.basePayment({ amount: 500000 }));
      expect(exact.status).toBe(201);
    });

    it.each([100, 0.01])('CA-RF37-09 una deuda saldada no recibe un abono de %s', async (amount) => {
      const debtId = await debtSettled();
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount }));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MESSAGES.debtSettled,
      });
      expect(e.snapshot()).toEqual(before);
    });

    it('CA-RF37-18 si falla marcar la deuda como saldada, responde 500 y el abono no se queda', async () => {
      const debtId = await baseDebt();
      const before = e.snapshot();
      e.debts.failWrites = true;

      const { status } = await e.pay(debtId, e.basePayment({ amount: 500000 }));

      expect(status).toBe(500);
      expect(e.snapshot()).toEqual(before);
      expect(saved(debtId).settled).toBe(false);
    });
  });

  it('CA-RF37-04 con interés, el saldo sale del cálculo de 6.1.3 (A1 y A2)', async () => {
    e.setToday('2026-03-10T12:00:00Z');
    const debtId = await debtWithRate(1000000, '2026-01-10');

    const { status, body } = await e.pay(debtId, e.basePayment({ amount: 520000, date: '2026-02-10' }));
    const listing = await e.list();

    expect(status).toBe(201);
    checkFigures(body.debt, [1000000, 30000, 520000, 510000]);
    expect(body.debt.settled).toBe(false);
    checkFigures(listing.body.items[0], [1000000, 30000, 520000, 510000]);

    e.setToday('2026-08-10T12:00:00Z');
    const august = await e.list();

    checkFigures(august.body.items[0], [1000000, 80000, 520000, 560000]);
  });

  describe('CA-RF37-07 tolerancia de medio peso (caso T7: saldo 348.332,985 el 2026-04-15)', () => {
    const T7 = { interestType: 'RATE', interestValue: 0.015 };

    it.each([
      [348332.48, false, 0.505],
      [348332.49, true, 0.495],
      [348333.48, true, -0.495],
    ])('un abono de %s responde 201, saldada %s y saldo %s sin redondear', async (amount, settled, balance) => {
      e.setToday('2026-04-15T12:00:00Z');
      const debtId = await debtWithRate(333333, '2026-01-15', T7);

      const { status, body } = await e.pay(debtId, e.basePayment({ amount, date: '2026-04-15' }));

      expect(status).toBe(201);
      expect(body.debt.settled).toBe(settled);
      expect(body.debt.balance).toBeCloseTo(balance, 6);
      expect(saved(debtId).settled).toBe(settled);
    });

    it('un abono de 348333,49 deja −0,505: responde 409 y no guarda nada', async () => {
      e.setToday('2026-04-15T12:00:00Z');
      const debtId = await debtWithRate(333333, '2026-01-15', T7);
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount: 348333.49, date: '2026-04-15' }));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MESSAGES.paymentExceedsBalance,
      });
      expect(e.snapshot()).toEqual(before);
    });
  });

  describe('CA-RF37-15 «hoy» es el día del cliente (préstamo de 1.000.000 al 2 % el 2026-01-10; son las 03:00 UTC del 10 de febrero)', () => {
    const payment = { amount: 1020000, date: '2026-02-10' };
    const prepare = async () => {
      e.setToday('2026-02-10T03:00:00Z');
      return debtWithRate(1000000, '2026-01-10');
    };

    it('sin header ya es 10 de febrero: el interés es 20.000 y el abono salda la deuda', async () => {
      const debtId = await prepare();

      const { status, body } = await e.pay(debtId, payment);

      expect(status).toBe(201);
      expect(body.debt.interest).toBeCloseTo(20000, 6);
      expect(body.debt.balance).toBeCloseTo(0, 6);
      expect(body.debt.settled).toBe(true);
    });

    it('en America/Bogota todavía es 9 de febrero: sin interés el abono pasa del saldo y responde 409', async () => {
      const debtId = await prepare();
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, payment, {
        timeZone: 'America/Bogota',
      });

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MESSAGES.paymentExceedsBalance,
      });
      expect(e.snapshot()).toEqual(before);
    });

    it('una zona inválida responde 400 y no guarda nada', async () => {
      const debtId = await prepare();
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, payment, {
        timeZone: 'Zona/Invalida',
      });

      expect(status).toBe(400);
      expect(messageMentionsField(body, 'X-Time-Zone')).toBe(true);
      expect(e.snapshot()).toEqual(before);
    });
  });

  it('CA-RF38-11 GET /debts refleja los abonos registrados (las tres deudas de CA-RF38-04 el 2026-04-10)', async () => {
    e.setToday('2026-04-10T12:00:00Z');
    const ana = await e.seedDebt({ creditor: 'Ana', ...RATE });
    await e.seedLoan(ana, { amount: 1000000, date: day('2026-01-10') });
    await e.seedLoan(ana, { amount: 500000, date: day('2026-02-25') });
    const pedro = await e.seedDebt({ creditor: 'Pedro' });
    await e.seedLoan(pedro, { amount: 500000, date: day('2026-01-10') });
    await e.seedLoan(pedro, { amount: 200000, date: day('2026-02-25') });
    await e.seedPayment(pedro, undefined, {
      amount: 150000,
      date: day('2026-03-10'),
    });
    const zoe = await e.seedDebt({
      creditor: 'Zoe',
      settled: true,
      ...RATE,
    });
    await e.seedLoan(zoe, { amount: 1000000, date: day('2026-01-10') });
    await e.seedPayment(zoe, undefined, {
      amount: 1100000,
      date: day('2026-02-10'),
    });
    const before = await e.list();
    expect(before.body.totalOwed).toBeCloseTo(2120000, 6);

    const record = await e.pay(pedro, e.basePayment({ amount: 550000, date: '2026-04-10' }));
    const { status, body } = await e.list();

    expect(record.status).toBe(201);
    expect(status).toBe(200);
    const [anaAfter, pedroAfter, zoeAfter] = body.items;
    checkFigures(pedroAfter, [700000, 0, 700000, 0]);
    expect(pedroAfter.settled).toBe(true);
    expect(anaAfter).toEqual(before.body.items[0]);
    expect(zoeAfter).toEqual(before.body.items[2]);
    expect(body.totalOwed).toBeCloseTo(1570000, 6);
  });
});
