import {
  type BudgetsEnvironment,
  day,
  expectError,
  MISSING_ID,
  OBLIGATION_KEYS,
  OTHER_USER_ID,
  USER_ID,
  useBudgetsEnvironment,
} from '../../test/budgets/budgets-harness.js';

// Paquete 7.1.2 (RF-40, CU-23): marcar una obligación como pagada y deshacerlo. Criterio de la EDT: la obligación
// pagada queda asociada al egreso que la pagó.
describe('Obligaciones fijas: POST y DELETE /fixed-obligations/:id/payment (integración)', () => {
  const e = useBudgetsEnvironment();

  it('CA-RF40-31 pagar creando el egreso lo asocia y guarda el valor real en el egreso', async () => {
    const id = await e.seedObligation({ categoryId: e.food._id });

    const { status, body } = await e.pay(id, { expense: e.baseExpense() });

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(OBLIGATION_KEYS);
    expect(e.transactions.docs).toHaveLength(1);
    const transaction = e.transactions.docs[0];
    expect(body).toMatchObject({
      id,
      paid: true,
      transactionId: String(transaction._id),
      purchaseId: null,
      budgetedAmount: 1200000,
      payment: { amount: 1250000, date: '2026-12-05', cardId: null },
    });
    expect(String(transaction.userId)).toBe(USER_ID);
    expect(String(transaction.categoryId)).toBe(e.food.id);
    expect(transaction).toMatchObject({
      type: 'EXPENSE',
      flowType: 'REGULAR',
      amount: 1250000,
      date: day('2026-12-05'),
      paymentMethod: 'TRANSFER',
      description: 'Arriendo',
    });
    expect(e.stored(e.obligations, id)!.budgetedAmount).toBe(1200000);
    e.expectConsistent();
  });

  it.each([
    ['Pago en efectivo', 'Pago en efectivo'],
    ['', 'Arriendo'],
    ['   ', 'Arriendo'],
  ])('CA-RF40-31 con expense.description "%s" el egreso queda como "%s"', async (description, expected) => {
    const id = await e.seedObligation();

    const { status } = await e.pay(id, { expense: e.baseExpense({ description }) });

    expect(status).toBe(201);
    expect(e.transactions.docs[0].description).toBe(expected);
  });

  it.each([
    ['amount', 0.01],
    ['amount', 999_999_999_999],
    ['description', 'x'.repeat(200)],
  ])('CA-RF40-33 acepta expense.%s en su límite: %s', async (field, value) => {
    const id = await e.seedObligation();

    const { status } = await e.pay(id, { expense: e.baseExpense({ [field]: value }) });

    expect(status).toBe(201);
    expect(e.transactions.docs[0][field]).toBe(value);
  });

  it('CA-RF40-32 asocia un egreso existente de otro mes, categoría y valor sin cambiarlo', async () => {
    const id = await e.seedObligation();
    const transactionId = await e.seedTransaction({
      categoryId: e.food._id,
      date: day('2026-11-30'),
      amount: 999.5,
    });
    const before = e.state();

    const { status, body } = await e.pay(id, { transactionId });

    expect(status).toBe(201);
    expect(body).toMatchObject({ paid: true, transactionId, purchaseId: null });
    expect(body.payment).toEqual({ amount: 999.5, date: '2026-11-30', cardId: null });
    expect(e.state().transactions).toEqual(before.transactions);
    e.expectConsistent();
  });

  it('CA-RF40-32 asocia una compra con tarjeta y resume su valor total, no la cuota', async () => {
    const visa = await e.seedCard();
    const id = await e.seedObligation();
    const purchaseId = await e.seedPurchase(visa);
    const before = e.state();

    const { status, body } = await e.pay(id, { purchaseId });

    expect(status).toBe(201);
    expect(body).toMatchObject({ paid: true, transactionId: null, purchaseId });
    expect(body.payment).toEqual({ amount: 1254700, date: '2026-11-10', cardId: visa });
    expect(e.state().purchases).toEqual(before.purchases);
    expect(e.transactions.docs).toHaveLength(0);
    e.expectConsistent();
  });

  it.each<[string, (env: BudgetsEnvironment) => Record<string, unknown>]>([
    ['ninguna opción', () => ({})],
    ['transactionId y expense', (env) => ({ transactionId: MISSING_ID, expense: env.baseExpense() })],
    ['transactionId y purchaseId', () => ({ transactionId: MISSING_ID, purchaseId: MISSING_ID })],
    ['transactionId mal formado', () => ({ transactionId: 'abc' })],
    ['purchaseId mal formado', () => ({ purchaseId: 'abc' })],
    ['un campo de más', () => ({ transactionId: MISSING_ID, paid: true })],
    ['expense sin amount', (env) => ({ expense: env.baseExpense({ amount: undefined }) })],
    ['expense sin date', (env) => ({ expense: env.baseExpense({ date: undefined }) })],
    ['expense sin paymentMethod', (env) => ({ expense: env.baseExpense({ paymentMethod: undefined }) })],
    ['expense.amount 0', (env) => ({ expense: env.baseExpense({ amount: 0 }) })],
    ['expense.amount con tres decimales', (env) => ({ expense: env.baseExpense({ amount: 10.123 }) })],
    ['expense.amount sobre el máximo', (env) => ({ expense: env.baseExpense({ amount: 1_000_000_000_000 }) })],
    ['expense.date irreal', (env) => ({ expense: env.baseExpense({ date: '2026-02-30' }) })],
    ['expense con tarjeta de crédito', (env) => ({ expense: env.baseExpense({ paymentMethod: 'CREDIT_CARD' }) })],
    ['expense.description de 201', (env) => ({ expense: env.baseExpense({ description: 'x'.repeat(201) }) })],
    ['expense.categoryId', (env) => ({ expense: env.baseExpense({ categoryId: env.home.id }) })],
  ])('CA-RF40-33 con %s responde 400, no crea nada y sigue pendiente', async (_case, body) => {
    const id = await e.seedObligation();

    const response = await e.pay(id, body(e));

    expectError(response, 400, 'VALIDATION_ERROR');
    expect(e.transactions.docs).toHaveLength(0);
    e.expectPending(id);
  });

  it.each<[string, (env: BudgetsEnvironment, cardId: string) => Promise<Record<string, string>>]>([
    ['un ingreso', async (env) => ({ transactionId: await env.seedTransaction({ type: 'INCOME' }) })],
    [
      'un abono a deuda',
      async (env) => ({
        transactionId: await env.seedTransaction({ flowType: 'DEBT_PAYMENT', categoryId: null, debtId: env.newId() }),
      }),
    ],
    ['un pago de tarjeta', async (env, cardId) => ({ transactionId: await env.seedPaymentWith(cardId) })],
    [
      'un avance',
      async (env, cardId) => ({ purchaseId: await env.seedPurchase(cardId, { type: 'CASH_ADVANCE' }) }),
    ],
  ])('CA-RF40-34 %s no sirve para pagar: 400', async (_case, reference) => {
    const id = await e.seedObligation();
    const body = await reference(e, await e.seedCard());

    const response = await e.pay(id, body);

    expectError(response, 400, 'VALIDATION_ERROR');
    e.expectPending(id);
  });

  it('CA-RF40-34 un egreso o una compra inexistente o ajena responde 404', async () => {
    const id = await e.seedObligation();
    const foreignCard = await e.seedCard({}, OTHER_USER_ID);
    const transactionId = await e.seedTransaction({}, OTHER_USER_ID);
    const purchaseId = await e.seedPurchase(foreignCard, {}, OTHER_USER_ID);

    for (const body of [{ transactionId }, { transactionId: MISSING_ID }]) {
      expectError(await e.pay(id, body), 404, 'TRANSACTION_NOT_FOUND');
    }
    for (const body of [{ purchaseId }, { purchaseId: MISSING_ID }]) {
      expectError(await e.pay(id, body), 404, 'PURCHASE_NOT_FOUND');
    }
    e.expectPending(id);
  });

  it.each(['transactionId', 'purchaseId'] as const)(
    'CA-RF40-38 deshacer un pago con %s conserva el egreso, que se puede volver a usar',
    async (field) => {
      const reference =
        field === 'transactionId' ? await e.seedTransaction() : await e.seedPurchase(await e.seedCard());
      const id = await e.seedObligation({ [field]: reference });
      const other = await e.seedObligation();
      const before = e.state();

      const response = await e.undo(id);
      const { body } = await e.listObligations();
      const again = await e.undo(id);

      expect(response.status).toBe(204);
      expect(body.items.find((item: { id: string }) => item.id === id)).toMatchObject({
        paid: false,
        transactionId: null,
        purchaseId: null,
        payment: null,
      });
      expect(again.status).toBe(204);
      e.expectPending(id);
      expect(e.state().transactions).toEqual(before.transactions);
      expect(e.state().purchases).toEqual(before.purchases);
      expect((await e.pay(other, { [field]: reference })).status).toBe(201);
    },
  );

  it('CA-RF40-47 la obligación ajena o inexistente se informa antes que cualquier error del egreso', async () => {
    const foreign = await e.seedObligation({ userId: OTHER_USER_ID });

    for (const id of [foreign, MISSING_ID]) {
      expectError(await e.pay(id, { transactionId: MISSING_ID }), 404, 'OBLIGATION_NOT_FOUND');
      expectError(await e.pay(id, { purchaseId: MISSING_ID }), 404, 'OBLIGATION_NOT_FOUND');
    }
  });

  it('CA-RF40-47 ya pagada se informa antes que cualquier error del egreso', async () => {
    const own = await e.seedTransaction();
    const id = await e.seedObligation({ transactionId: own });
    const used = await e.seedTransaction();
    await e.seedObligation({ transactionId: used });
    const income = await e.seedTransaction({ type: 'INCOME' });

    for (const transactionId of [own, used, income, MISSING_ID]) {
      expectError(await e.pay(id, { transactionId }), 409, 'OBLIGATION_ALREADY_PAID');
    }
  });

  it('CA-RF40-47 un cuerpo mal formado responde 400 antes que los errores de la obligación', async () => {
    const paid = await e.seedObligation({ transactionId: await e.seedTransaction() });

    for (const id of [MISSING_ID, paid]) {
      expectError(await e.pay(id, {}), 400, 'VALIDATION_ERROR');
    }
  });
});
