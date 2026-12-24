import { JwtService } from '@nestjs/jwt';
import { OTHER_USER_ID, usePurchasesEnvironment, USER_ID } from '../../test/cards/purchases-harness.js';
import type { Doc, InMemoryCollection } from '../../test/common/in-memory-collection.js';
import { useIncomesEnvironment } from '../../test/incomes/incomes-harness.js';

// Issue #117 (RF-51): `GET /transactions/last-payment-method`. Criterios CA-RF51-01 a 14 (`criteria/11-usage-data.md`).
const PATH = '/transactions/last-payment-method';
const NONE = { paymentMethod: null, cardId: null };
const only = (paymentMethod: string) => ({ paymentMethod, cardId: null });
const withCard = (cardId: string) => ({ paymentMethod: 'CREDIT_CARD', cardId });

describe('GET /transactions/last-payment-method', () => {
  const e = usePurchasesEnvironment({ withBudgets: true, withDebts: true });

  const last = async (type: 'INCOME' | 'EXPENSE', token?: string) => {
    const response = await e.send('get', `${PATH}?type=${type}`, undefined, { token });
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body as Doc;
  };

  /** Fija el momento de creación (minuto de un día anterior a los `todayIs` de estas pruebas). */
  const createdAt = (collection: InMemoryCollection, id: string, minute: number) => {
    const record = collection.docs.find((doc) => String(doc._id) === id)!;
    record.createdAt = record.updatedAt = new Date(Date.UTC(2026, 11, 1, 10, minute));
    return id;
  };
  const txn = async (minute: number, data: Doc = {}, userId = USER_ID) =>
    createdAt(e.transactions, await e.seedTransaction(data, userId), minute);
  const income = (minute: number, data: Doc = {}, userId = USER_ID) =>
    txn(minute, { type: 'INCOME', categoryId: e.salary._id, ...data }, userId);
  const buy = async (cardId: string, minute: number, userId = USER_ID) =>
    createdAt(e.purchases, await e.seedPurchase(cardId, {}, userId), minute);
  const register = async (route: string, payload: Doc) => {
    const response = await e.send('post', route, payload);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body as Doc;
  };

  it('CA-RF51-01 sin registros responde los dos null', async () => {
    expect(await last('INCOME')).toEqual(NONE);
    expect(await last('EXPENSE')).toEqual(NONE);
  });

  it('CA-RF51-02 manda el momento de creación y no la fecha del movimiento', async () => {
    await txn(2, { paymentMethod: 'TRANSFER', date: new Date('2020-01-31T00:00:00.000Z') });
    await txn(1, { paymentMethod: 'CASH', date: new Date('2030-12-31T00:00:00.000Z') });

    expect(await last('EXPENSE')).toEqual(only('TRANSFER'));
  });

  it('CA-RF51-03 cada tipo se calcula por separado', async () => {
    await income(1, { paymentMethod: 'TRANSFER' });
    await txn(2, { paymentMethod: 'CASH' });

    expect(await last('INCOME')).toEqual(only('TRANSFER'));
    expect(await last('EXPENSE')).toEqual(only('CASH'));
  });

  it('CA-RF51-04 una compra con tarjeta cuenta como egreso, con su tarjeta', async () => {
    const older = await e.seedCard({ name: 'Master' });
    const card = await e.seedCard();
    await txn(1, { paymentMethod: 'DEBIT' });
    await buy(card, 3);
    await buy(older, 2);

    expect(await last('EXPENSE')).toEqual(withCard(card));

    await txn(4, { paymentMethod: 'CASH' });
    expect(await last('EXPENSE')).toEqual(only('CASH'));
  });

  it('CA-RF51-05 una compra con tarjeta nunca es un ingreso', async () => {
    const card = await e.seedCard();
    const otherCard = await e.seedCard({}, OTHER_USER_ID);
    await income(1, { paymentMethod: 'DEBIT' });
    await buy(card, 2);
    await buy(otherCard, 3, OTHER_USER_ID);

    expect(await last('INCOME')).toEqual(only('DEBIT'));
    expect(await last('INCOME', e.otherToken)).toEqual(NONE);
    expect(await last('EXPENSE', e.otherToken)).toEqual(withCard(otherCard));
  });

  it('CA-RF51-06 préstamos, abonos, pagos de tarjeta y avances no cuentan', async () => {
    const card = await e.seedCard();
    e.todayIs('2026-12-10T10:00:00.000Z');
    const base = { amount: 1000, date: '2026-12-01' };
    await register('/transactions', { ...base, type: 'INCOME', categoryId: e.salary.id, paymentMethod: 'TRANSFER' });
    e.todayIs('2026-12-10T10:01:00.000Z');
    await register('/transactions', { ...base, type: 'EXPENSE', categoryId: e.home.id, paymentMethod: 'DEBIT' });

    e.todayIs('2026-12-10T10:02:00.000Z');
    const loan = await register('/debts/loans', { creditor: 'Pedro', amount: 500000, date: '2026-12-01' });
    await register(`/debts/${loan.debt.id}/payments`, { amount: 100000, date: '2026-12-05' });
    await register(`/cards/${card}/payments`, e.basePayment({ paymentMethod: 'CASH' }));
    e.todayIs('2026-12-10T10:03:00.000Z');
    await register(`/cards/${card}/cash-advances`, e.baseCashAdvance());

    // Sin un método distinto entre los que no cuentan, la prueba no distinguiría nada.
    const others = e.transactions.docs.filter((doc) => doc.flowType !== 'REGULAR');
    expect(others).toHaveLength(4);
    expect(others.filter((d) => d.type === 'INCOME').every((d) => d.paymentMethod !== 'TRANSFER')).toBe(true);
    expect(others.filter((d) => d.type === 'EXPENSE').every((d) => d.paymentMethod !== 'DEBIT')).toBe(true);
    expect(await last('INCOME')).toEqual(only('TRANSFER'));
    expect(await last('EXPENSE')).toEqual(only('DEBIT'));
  });

  it('CA-RF51-08 el egreso que registra el pago de una obligación fija cuenta; asociar uno anterior no cambia nada', async () => {
    const older = await txn(1, { paymentMethod: 'CASH' });
    e.todayIs('2026-12-10T10:00:00.000Z');
    const obligation = { categoryId: e.home.id, period: '2026-12', budgetedAmount: 1000 };
    const rent = await register('/fixed-obligations', { ...obligation, description: 'Arriendo' });
    const water = await register('/fixed-obligations', { ...obligation, description: 'Agua' });

    await register(`/fixed-obligations/${rent.id}/payment`, {
      expense: { amount: 1000, date: '2026-12-05', paymentMethod: 'TRANSFER' },
    });
    expect(await last('EXPENSE')).toEqual(only('TRANSFER'));

    await register(`/fixed-obligations/${water.id}/payment`, { transactionId: older });
    expect(await last('EXPENSE')).toEqual(only('TRANSFER'));
  });

  it('CA-RF51-09 editar refleja los valores nuevos sin cambiar cuál es el más reciente', async () => {
    await income(0, { paymentMethod: 'DEBIT' });
    const x = await txn(1, { paymentMethod: 'CASH' });
    const y = await txn(2, { paymentMethod: 'DEBIT' });
    const edit = async (id: string, payload: Doc) => expect((await e.editTransaction(id, payload)).status).toBe(200);

    await edit(x, { paymentMethod: 'TRANSFER' });
    expect(await last('EXPENSE')).toEqual(only('DEBIT'));

    await edit(y, { paymentMethod: 'TRANSFER' });
    expect(await last('EXPENSE')).toEqual(only('TRANSFER'));

    await edit(y, { type: 'INCOME', categoryId: e.salary.id, paymentMethod: 'CASH' });
    expect(await last('EXPENSE')).toEqual(only('TRANSFER'));
    expect(await last('INCOME')).toEqual(only('CASH'));
  });

  it('CA-RF51-10 un registro eliminado deja de contar', async () => {
    const card = await e.seedCard();
    const transaction = await txn(1, { paymentMethod: 'CASH' });
    const purchase = await buy(card, 2);
    expect(await last('EXPENSE')).toEqual(withCard(card));

    expect((await e.deletePurchase(card, purchase)).status).toBe(204);
    expect(await last('EXPENSE')).toEqual(only('CASH'));

    expect((await e.deleteTransaction(transaction)).status).toBe(204);
    expect(await last('EXPENSE')).toEqual(NONE);
  });

  it('CA-RF51-11 no se sugiere una tarjeta que ya no existe', async () => {
    const card = await e.seedCard();
    await txn(1, { paymentMethod: 'DEBIT' });
    const purchase = await buy(card, 2);

    expect((await e.deleteCard(card)).status).toBe(409);
    expect(await last('EXPENSE')).toEqual(withCard(card));

    expect((await e.deletePurchase(card, purchase)).status).toBe(204);
    expect((await e.deleteCard(card)).status).toBe(204);
    expect(await last('EXPENSE')).toEqual(only('DEBIT'));
  });

  it('CA-RF51-12 solo se ven los registros propios', async () => {
    const otherCard = await e.seedCard({}, OTHER_USER_ID);
    await txn(1, { paymentMethod: 'CASH' });
    await income(2, { paymentMethod: 'DEBIT' }, OTHER_USER_ID);
    await txn(3, { paymentMethod: 'TRANSFER' }, OTHER_USER_ID);
    await buy(otherCard, 4, OTHER_USER_ID);

    expect(await last('EXPENSE')).toEqual(only('CASH'));
    expect(await last('INCOME')).toEqual(NONE);
  });

  it.each([
    ['sin type', '', 'type'],
    ['type vacío', '?type=', 'type'],
    ['type desconocido', '?type=OTRO', 'type'],
    ['type en minúscula', '?type=income', 'type'],
    ['type repetido', '?type=INCOME&type=EXPENSE', 'type'],
    ['parámetro desconocido', `?type=EXPENSE&userId=${OTHER_USER_ID}`, 'userId'],
  ])('CA-RF51-13 responde 400: %s', async (_case, query, parameter) => {
    const { status, body } = await e.send('get', `${PATH}${query}`);

    expect(status).toBe(400);
    expect(Array.isArray(body.message)).toBe(true);
    expect(body.message.join(' ')).toContain(parameter);
  });

  it.each([
    ['sin token', () => null],
    ['token que este backend no emitió', () => new JwtService({ secret: 'otro-secreto' }).sign({ sub: USER_ID })],
    ['token vencido', () => e.app.get(JwtService).sign({ sub: USER_ID }, { expiresIn: -60 })],
  ])('CA-RF51-14 responde 401: %s', async (_case, token) => {
    const { status, body } = await e.send('get', `${PATH}?type=EXPENSE`, undefined, { token: token() });

    expect(status).toBe(401);
    expect(body).toMatchObject({ code: 'INVALID_SESSION', message: 'Sesión inválida o vencida' });
    expect(body).not.toHaveProperty('paymentMethod');
    expect(body).not.toHaveProperty('cardId');
  });
});

describe('GET /transactions/last-payment-method: ingresos recurrentes', () => {
  const e = useIncomesEnvironment();

  const lastIncome = async () => {
    const response = await e.send('get', `${PATH}?type=INCOME`);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body as Doc;
  };
  const generateOn = async (today: string) => {
    e.todayIs(today);
    expect((await e.generate()).status).toBe(201);
    return e.transactions.docs.find((doc) => doc.recurringIncomeId)!;
  };

  it('CA-RF51-07 lo generado por un ingreso recurrente no cuenta, ni después de editarlo', async () => {
    e.todayIs('2026-12-01');
    await e.register({ paymentMethod: 'TRANSFER' });
    e.todayIs('2026-12-10');
    const manual = await e.send('post', '/transactions', {
      type: 'INCOME',
      amount: 1000,
      date: '2026-12-10',
      categoryId: e.salary.id,
      paymentMethod: 'CASH',
    });
    expect(manual.status).toBe(201);
    const generated = await generateOn('2026-12-20');
    expect(generated.paymentMethod).toBe('TRANSFER');

    expect(await lastIncome()).toEqual(only('CASH'));

    expect((await e.editTransaction(String(generated._id), { amount: 1 })).status).toBe(200);
    expect(await lastIncome()).toEqual(only('CASH'));
  });

  it('CA-RF51-07 si el único ingreso es el generado, responde los dos null', async () => {
    e.todayIs('2026-12-01');
    await e.register({ paymentMethod: 'TRANSFER' });
    await generateOn('2026-12-20');

    expect(await lastIncome()).toEqual(NONE);
  });
});
