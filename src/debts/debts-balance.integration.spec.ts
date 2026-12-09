import mongoose from 'mongoose';
import {
  LISTED_DEBT_KEYS,
  type Doc,
  OTHER_USER_ID,
  USER_ID,
  day,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';
import { useErrorsEnvironment } from '../../test/errors/errors-harness.js';
import { TokenService } from '../auth/token.service.js';

const ObjectId = mongoose.Types.ObjectId;

// Paquete 6.1.3 (RF-38): `GET /debts` con las cifras de cada deuda y el total adeudado. Las reglas del cálculo se
// prueban caso por caso en `saldo-deuda.spec.ts`. Aún no hay endpoint de abonos: se siembran las transacciones.

const RATE = { interestType: 'RATE', interestValue: 0.02 };

/** Simula el reloj; la sesión se emite después para que sea coherente con él. */
function setNow(iso: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

const checkFigures = (debt: Doc, [borrowed, interest, paid, balance]: number[]) => {
  expect(debt.borrowed, 'borrowed').toBeCloseTo(borrowed, 6);
  expect(debt.interest, 'interest').toBeCloseTo(interest, 6);
  expect(debt.paid, 'paid').toBeCloseTo(paid, 6);
  expect(debt.balance, 'balance').toBeCloseTo(balance, 6);
};

describe('GET /debts con intereses y saldo (integración)', () => {
  const e = useDebtsEnvironment();

  afterEach(() => {
    vi.useRealTimers();
  });

  const queryAt = (iso: string) => {
    setNow(iso);
    return e.list({ token: e.app.get(TokenService).generate(USER_ID) });
  };
  const loan = (debtId: string, amount: number, date: string, userId?: string) =>
    e.seedLoan(debtId, { amount, date: day(date) }, userId);
  const payment = (debtId: string, amount: number, date: string, userId?: string) =>
    e.seedTransaction(
      { amount, date: day(date), flowType: 'DEBT_PAYMENT', debtId: new ObjectId(debtId) },
      userId,
    );

  /** Las tres deudas de CA-RF38-04: Ana (M1), Pedro (S2) y Zoe (E2, saldada). */
  const seedThreeDebts = async () => {
    const ana = await e.seedDebt({ creditor: 'Ana', ...RATE });
    await loan(ana, 1000000, '2026-01-10');
    await loan(ana, 500000, '2026-02-25');
    const pedro = await e.seedDebt({ creditor: 'Pedro' });
    await loan(pedro, 500000, '2026-01-10');
    await loan(pedro, 200000, '2026-02-25');
    await payment(pedro, 150000, '2026-03-10');
    const zoe = await e.seedDebt({ creditor: 'Zoe', settled: true, ...RATE });
    await loan(zoe, 1000000, '2026-01-10');
    await payment(zoe, 1100000, '2026-02-10');
  };

  it('CA-RF38-04 cada deuda trae borrowed, interest, paid y balance, además de lo que ya traía', async () => {
    await seedThreeDebts();

    const { status, body } = await queryAt('2026-04-10T12:00:00Z');

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['items', 'totalOwed']);
    expect(body.items.map((debt: Doc) => debt.creditor)).toEqual(['Ana', 'Pedro', 'Zoe']);
    for (const debt of body.items) {
      expect(Object.keys(debt).sort()).toEqual(LISTED_DEBT_KEYS);
    }
    const [ana, pedro, zoe] = body.items;
    checkFigures(ana, [1500000, 70000, 0, 1570000]);
    checkFigures(pedro, [700000, 0, 150000, 550000]);
    checkFigures(zoe, [1000000, 20000, 1100000, -80000]);
    expect(zoe.settled).toBe(true);
  });

  it('CA-RF38-04 consultar no escribe nada en la base ni cambia settled', async () => {
    await seedThreeDebts();
    const before = e.snapshot();

    const { body } = await queryAt('2026-04-10T12:00:00Z');

    // Sin esta cifra la prueba pasaría sin que hubiera cálculo.
    expect(body.totalOwed).toBeCloseTo(2120000, 6);
    expect(e.snapshot()).toEqual(before);
  });

  it('CA-RF38-05 el total adeudado suma los saldos positivos, sin restar los saldos a favor', async () => {
    await seedThreeDebts();

    const { body } = await queryAt('2026-04-10T12:00:00Z');

    expect(body.totalOwed).toBeCloseTo(2120000, 6);
  });

  it('CA-RF38-05 sin deudas responde total 0 e items vacío', async () => {
    const { status, body } = await e.list();

    expect(status).toBe(200);
    expect(body).toEqual({ totalOwed: 0, items: [] });
  });

  it('CA-RF38-06 solo cuentan las transacciones propias de cada deuda', async () => {
    const first = await e.seedDebt({ creditor: 'Primera', ...RATE });
    await loan(first, 1000000, '2026-01-10');
    await payment(first, 520000, '2026-02-10');
    // Un avance en efectivo de A: dinero recibido sin deuda.
    await e.seedTransaction({
      type: 'INCOME',
      amount: 300000,
      date: day('2026-01-10'),
      flowType: 'BORROWED_MONEY',
    });
    const second = await e.seedDebt({ creditor: 'Segunda' });
    await loan(second, 200000, '2026-01-10');
    // De B pero apuntando a la deuda de A: solo se puede sembrar así, directo en la base.
    await loan(first, 700000, '2026-01-10', OTHER_USER_ID);
    await payment(first, 300000, '2026-02-10', OTHER_USER_ID);
    const other = await e.seedDebt({ creditor: 'Ajena' }, OTHER_USER_ID);
    await loan(other, 9000000, '2026-01-10', OTHER_USER_ID);

    const { status, body } = await queryAt('2026-04-10T12:00:00Z');

    expect(status).toBe(200);
    expect(body.items.map((debt: Doc) => debt.id)).toEqual([first, second]);
    checkFigures(body.items[0], [1000000, 40000, 520000, 520000]);
    checkFigures(body.items[1], [200000, 0, 0, 200000]);
    expect(body.totalOwed).toBeCloseTo(720000, 6);
  });
});

// Con el arnés de errores, que sí monta `ErroresModule`: así se ve el `code` de la zona inválida.
describe('GET /debts y el «hoy» del cliente (integración)', () => {
  const e = useErrorsEnvironment();

  afterEach(() => {
    vi.useRealTimers();
  });

  /** El préstamo de T1 (cumple su primer mes el 10 de febrero), consultado a las 03:00 UTC de ese día. */
  const query = async (timeZone?: string) => {
    const debtId = await e.seedDebt(RATE);
    await e.seedLoan(debtId, { amount: 1000000, date: day('2026-01-10') });
    setNow('2026-02-10T03:00:00Z');
    const token = e.app.get(TokenService).generate(USER_ID);
    const headers = timeZone === undefined ? undefined : { 'X-Time-Zone': timeZone };
    return e.send('get', '/debts', undefined, { token, headers });
  };

  it.each([
    ['sin header (UTC) ya es 10 de febrero', undefined, 20000],
    ['en America/Bogota todavía es 9 de febrero', 'America/Bogota', 0],
  ])('CA-RF38-07 %s', async (_label, timeZone, interest) => {
    const { status, body } = await query(timeZone);

    expect(status).toBe(200);
    checkFigures(body.items[0], [1000000, interest, 0, 1000000 + interest]);
    expect(body.totalOwed).toBeCloseTo(1000000 + interest, 6);
  });

  it('CA-RF38-07 una zona horaria inválida responde 400 VALIDATION_ERROR', async () => {
    const { status, body } = await query('Zona/Invalida');

    expect(status).toBe(400);
    expect(body).toMatchObject({ code: 'VALIDATION_ERROR', action: 'Revisa los datos marcados' });
    expect(body.message[0]).toContain('X-Time-Zone');
  });
});
