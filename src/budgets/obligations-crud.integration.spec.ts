import { randomUUID } from 'node:crypto';
import {
  type BudgetsEnvironment,
  expectError,
  MISSING_ID,
  OBLIGATION_KEYS,
  OTHER_USER_ID,
  USER_ID,
  useBudgetsEnvironment,
} from '../../test/budgets/budgets-harness.js';

// Paquete 7.1.2 (RF-40): registrar, consultar, editar y eliminar obligaciones fijas.
describe('Obligaciones fijas: CRUD /fixed-obligations (integración)', () => {
  const e = useBudgetsEnvironment();

  it('CA-RF40-26 registra una obligación pendiente sin crear ningún egreso', async () => {
    const { status, body } = await e.createObligation(e.baseObligation({ description: '  Arriendo  ' }));

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(OBLIGATION_KEYS);
    expect(body).toMatchObject({
      categoryId: e.home.id,
      period: '2026-12',
      description: 'Arriendo',
      budgetedAmount: 1200000,
      paid: false,
      transactionId: null,
      purchaseId: null,
      payment: null,
    });
    expect(String(e.obligations.docs[0].userId)).toBe(USER_ID);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it('CA-RF40-26 la misma Idempotency-Key no crea otra; dos claves distintas sí', async () => {
    const key = randomUUID();

    const first = await e.createObligation(e.baseObligation(), { key });
    const replay = await e.createObligation(e.baseObligation(), { key });
    await e.createObligation(e.baseObligation(), { key: randomUUID() });

    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body.id).toBe(first.body.id);
    expect(e.obligations.docs).toHaveLength(2);
  });

  it.each([
    ['budgetedAmount', 0.01],
    ['budgetedAmount', 999_999_999_999],
    ['description', 'x'.repeat(100)],
  ])('CA-RF40-27 acepta %s en su límite: %s', async (field, value) => {
    const { status, body } = await e.createObligation(e.baseObligation({ [field]: value }));

    expect(status).toBe(201);
    expect(body[field]).toBe(value);
  });

  type Changes = (env: BudgetsEnvironment) => Record<string, unknown>;
  const invalidFields: Array<[string, Changes]> = [
    ['description vacía', () => ({ description: '   ' })],
    ['description de 101 caracteres', () => ({ description: 'x'.repeat(101) })],
    ['description null', () => ({ description: null })],
    ['budgetedAmount 0', () => ({ budgetedAmount: 0 })],
    ['budgetedAmount con tres decimales', () => ({ budgetedAmount: 10.123 })],
    ['budgetedAmount por encima del máximo', () => ({ budgetedAmount: 1_000_000_000_000 })],
    ['period 2026-13', () => ({ period: '2026-13' })],
    ['period 2026-02-30', () => ({ period: '2026-02-30' })],
    ['una categoría de ingresos', (env) => ({ categoryId: env.salary.id })],
    ['paid', () => ({ paid: true })],
    ['transactionId', () => ({ transactionId: MISSING_ID })],
    ['purchaseId', () => ({ purchaseId: MISSING_ID })],
  ];

  it.each<[string, Changes]>([
    ...invalidFields,
    ['sin categoryId', () => ({ categoryId: undefined })],
    ['sin period', () => ({ period: undefined })],
    ['sin description', () => ({ description: undefined })],
    ['sin budgetedAmount', () => ({ budgetedAmount: undefined })],
  ])('CA-RF40-27 crear con %s responde 400 y no guarda nada', async (_case, changes) => {
    const response = await e.createObligation(e.baseObligation(changes(e)));

    expectError(response, 400, 'VALIDATION_ERROR');
    expect(e.obligations.docs).toHaveLength(0);
  });

  it.each<[string, Changes]>([
    ...invalidFields,
    ['el cuerpo vacío', () => ({})],
    ['budgetedAmount null', () => ({ budgetedAmount: null })],
    ['categoryId null', () => ({ categoryId: null })],
    ['period null', () => ({ period: null })],
  ])(
    'CA-RF40-27 editar con %s responde 400 y no cambia nada',
    async (_case, changes) => {
      const id = await e.seedObligation();
      const before = e.state();

      const response = await e.editObligation(id, changes(e));

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.state()).toEqual(before);
    },
  );

  it('CA-RF40-27 una categoría inexistente o ajena responde 404 al crear y al editar', async () => {
    const foreign = await e.seedCategory('Viajes', 'EXPENSE', OTHER_USER_ID);
    const id = await e.seedObligation();
    const before = e.state();

    for (const categoryId of [MISSING_ID, foreign.id]) {
      expectError(await e.createObligation(e.baseObligation({ categoryId })), 404, 'CATEGORY_NOT_FOUND');
      expectError(await e.editObligation(id, { categoryId }), 404, 'CATEGORY_NOT_FOUND');
    }
    expect(e.state()).toEqual(before);
  });

  it('CA-RF40-28 lista las del mes, la más antigua primero, con el resumen del egreso de las pagadas', async () => {
    const visa = await e.seedCard();
    const transactionId = await e.seedTransaction();
    const purchaseId = await e.seedPurchase(visa);
    const third = await e.seedObligation({ purchaseId }, '2026-12-03T00:00:00.000Z');
    const second = await e.seedObligation({ transactionId }, '2026-12-02T00:00:00.000Z');
    const first = await e.seedObligation({}, '2026-12-01T00:00:00.000Z');
    await e.seedObligation({ period: '2026-11' });
    await e.seedObligation({ userId: OTHER_USER_ID });

    const { status, body } = await e.listObligations();

    expect(status).toBe(200);
    expect(body.items.map((item: { id: string }) => item.id)).toEqual([first, second, third]);
    expect(Object.keys(body.items[0]).sort()).toEqual(OBLIGATION_KEYS);
    expect(body.items[0]).toMatchObject({ paid: false, transactionId: null, purchaseId: null, payment: null });
    expect(body.items[1]).toMatchObject({ paid: true, transactionId, purchaseId: null });
    expect(body.items[1].payment).toEqual({ amount: 1000, date: '2026-11-03', cardId: null });
    expect(body.items[2]).toMatchObject({ paid: true, transactionId: null, purchaseId });
    expect(body.items[2].payment).toEqual({ amount: 1254700, date: '2026-11-10', cardId: visa });
  });

  it.each(['', 'period=2026-12-01', 'period=2026-13', 'period=2026-12&foo=1'])(
    'CA-RF40-28 la consulta "%s" responde 400',
    async (query) => {
      expectError(await e.listObligations(query), 400, 'VALIDATION_ERROR');
    },
  );

  it('CA-RF40-29 una obligación pagada se puede editar y sigue pagada con el mismo egreso', async () => {
    const transactionId = await e.seedTransaction();
    const id = await e.seedObligation({ transactionId });
    const before = e.state();

    const amount = await e.editObligation(id, { budgetedAmount: 1300000 });
    const rest = await e.editObligation(id, { description: 'Canon', categoryId: e.food.id, period: '2027-01-15' });

    expect(amount.status).toBe(200);
    expect(amount.body).toMatchObject({ budgetedAmount: 1300000, description: 'Arriendo', period: '2026-12' });
    expect(rest.status).toBe(200);
    expect(rest.body).toMatchObject({
      budgetedAmount: 1300000,
      description: 'Canon',
      categoryId: e.food.id,
      period: '2027-01',
      paid: true,
      transactionId,
      payment: { amount: 1000, date: '2026-11-03', cardId: null },
    });
    expect(e.state().transactions).toEqual(before.transactions);
    e.expectConsistent();
  });

  it('CA-RF40-30 elimina una obligación, también pagada, y conserva el egreso', async () => {
    const visa = await e.seedCard();
    const pending = await e.seedObligation();
    const withTransaction = await e.seedObligation({ transactionId: await e.seedTransaction() });
    const withPurchase = await e.seedObligation({ purchaseId: await e.seedPurchase(visa) });
    const before = e.state();

    for (const id of [pending, withTransaction, withPurchase]) {
      expect((await e.deleteObligation(id)).status).toBe(204);
    }

    expect(e.obligations.docs).toHaveLength(0);
    expect(e.state().transactions).toEqual(before.transactions);
    expect(e.state().purchases).toEqual(before.purchases);
  });

  const operations: Array<[string, (env: BudgetsEnvironment, id: string) => PromiseLike<{ status: number; body: any }>]> =
    [
      ['PATCH', (env, id) => env.editObligation(id, { description: 'Canon' })],
      ['DELETE', (env, id) => env.deleteObligation(id)],
      ['POST payment', (env, id) => env.pay(id, { expense: env.baseExpense() })],
      ['DELETE payment', (env, id) => env.undo(id)],
    ];

  it.each(operations)(
    'CA-RF40-39 %s sobre una obligación ajena o inexistente responde 404 y no cambia ni crea nada',
    async (_name, operation) => {
      const transactionId = await e.seedTransaction({}, OTHER_USER_ID);
      const foreignPaid = await e.seedObligation({ userId: OTHER_USER_ID, transactionId });
      const foreignPending = await e.seedObligation({ userId: OTHER_USER_ID });
      const before = e.state();

      for (const id of [foreignPaid, foreignPending, MISSING_ID]) {
        expectError(await operation(e, id), 404, 'OBLIGATION_NOT_FOUND');
      }
      expect(e.state()).toEqual(before);
    },
  );

  it.each(operations)('CA-RF40-39 %s con un id mal formado responde 400', async (_name, operation) => {
    expectError(await operation(e, 'abc'), 400, 'VALIDATION_ERROR');
  });

  it.each([
    ['put', '/budgets'],
    ['get', '/budgets?period=2026-12'],
    ['delete', `/budgets/${MISSING_ID}`],
    ['post', '/fixed-obligations'],
    ['get', '/fixed-obligations?period=2026-12'],
    ['patch', `/fixed-obligations/${MISSING_ID}`],
    ['delete', `/fixed-obligations/${MISSING_ID}`],
    ['post', `/fixed-obligations/${MISSING_ID}/payment`],
    ['delete', `/fixed-obligations/${MISSING_ID}/payment`],
  ] as const)('CA-RF40-44 %s %s sin sesión válida responde 401', async (method, route) => {
    for (const token of [null, 'no-es-un-token']) {
      expectError(await e.send(method, route, undefined, { token }), 401, 'INVALID_SESSION');
    }
  });
});
