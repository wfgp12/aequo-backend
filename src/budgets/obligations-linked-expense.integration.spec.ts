import {
  type BudgetsEnvironment,
  expectError,
  OTHER_USER_ID,
  USER_ID,
  useBudgetsEnvironment,
} from '../../test/budgets/budgets-harness.js';

// Paquete 7.1.2 (RF-40, RF-12): qué pasa con las obligaciones cuando cambia o desaparece su egreso o su categoría.
describe('Obligaciones fijas: cambios en el egreso asociado y en la categoría (integración)', () => {
  const e = useBudgetsEnvironment();

  /** Una obligación pagada con transacción y otra con compra. */
  const twoPaid = async () => {
    const cardId = await e.seedCard();
    const transactionId = await e.seedTransaction();
    const purchaseId = await e.seedPurchase(cardId);
    const withTransaction = await e.seedObligation({ transactionId });
    const withPurchase = await e.seedObligation({ purchaseId });
    return { cardId, transactionId, purchaseId, withTransaction, withPurchase };
  };
  type Paid = Awaited<ReturnType<typeof twoPaid>>;
  const paymentOf = async (id: string) => {
    const { body } = await e.listObligations();
    return body.items.find((item: { id: string }) => item.id === id).payment;
  };

  it('CA-RF40-40 eliminar la transacción devuelve su obligación a pendiente y no toca las demás', async () => {
    const { transactionId, purchaseId, withTransaction, withPurchase } = await twoPaid();
    const before = e.state();

    const foreign = await e.deleteTransaction(transactionId, { token: e.otherToken });

    expect(foreign.status).toBe(404);
    expect(e.state()).toEqual(before);

    const response = await e.deleteTransaction(transactionId);

    expect(response.status).toBe(204);
    e.expectPending(withTransaction);
    expect(String(e.stored(e.obligations, withPurchase)!.purchaseId)).toBe(purchaseId);
    expect(e.stored(e.obligations, withPurchase)!.paid).toBe(true);
    e.expectConsistent();
  });

  it('CA-RF40-40 eliminar la compra devuelve su obligación a pendiente y no toca las demás', async () => {
    const { cardId, transactionId, purchaseId, withTransaction, withPurchase } = await twoPaid();
    const before = e.state();

    const foreign = await e.deletePurchase(cardId, purchaseId, { token: e.otherToken });

    expect(foreign.status).toBe(404);
    expect(e.state()).toEqual(before);

    const response = await e.deletePurchase(cardId, purchaseId);

    expect(response.status).toBe(204);
    e.expectPending(withPurchase);
    expect(String(e.stored(e.obligations, withTransaction)!.transactionId)).toBe(transactionId);
    expect(e.stored(e.obligations, withTransaction)!.paid).toBe(true);
    e.expectConsistent();
  });

  it('CA-RF40-41 pasar la transacción a ingreso devuelve la obligación a pendiente', async () => {
    const { transactionId, withTransaction } = await twoPaid();

    const response = await e.editTransaction(transactionId, { type: 'INCOME', categoryId: e.salary.id });

    expect(response.status).toBe(200);
    e.expectPending(withTransaction);
    e.expectConsistent();
  });

  it('CA-RF40-41 los demás cambios de la transacción la dejan pagada y el resumen muestra lo nuevo', async () => {
    const { transactionId, withTransaction } = await twoPaid();

    const response = await e.editTransaction(transactionId, {
      amount: 2000,
      date: '2026-12-09',
      categoryId: e.food.id,
      paymentMethod: 'DEBIT',
      description: 'Otro texto',
    });

    expect(response.status).toBe(200);
    expect(e.stored(e.obligations, withTransaction)!.paid).toBe(true);
    expect(await paymentOf(withTransaction)).toEqual({ amount: 2000, date: '2026-12-09', cardId: null });
    e.expectConsistent();
  });

  it('CA-RF40-41 editar la compra la deja pagada y el resumen muestra lo nuevo', async () => {
    const { cardId, purchaseId, withPurchase } = await twoPaid();

    const response = await e.editPurchase(cardId, purchaseId, { value: 900000, date: '2026-11-20' });

    expect(response.status).toBe(200);
    expect(e.stored(e.obligations, withPurchase)!.paid).toBe(true);
    expect(await paymentOf(withPurchase)).toEqual({ amount: 900000, date: '2026-11-20', cardId });
  });

  it('CA-RF40-41 una edición rechazada no cambia la obligación', async () => {
    const { transactionId } = await twoPaid();
    const before = e.state();

    const response = await e.editTransaction(transactionId, { type: 'INCOME' });

    expect(response.status).toBe(400);
    expect(e.state()).toEqual(before);
    // La ruta de las obligaciones existe: sin ella, esta prueba pasaría sin probar nada.
    expect((await e.listObligations()).status).toBe(200);
  });

  interface Removal {
    name: string;
    collections: Array<'obligations' | 'transactions' | 'purchases'>;
    status: number;
    send: (env: BudgetsEnvironment, data: Paid) => ReturnType<BudgetsEnvironment['pay']>;
    pending: (data: Paid) => string;
  }
  const removals: Removal[] = [
    {
      name: 'eliminar la transacción',
      collections: ['obligations', 'transactions'],
      status: 204,
      send: (env, data) => env.deleteTransaction(data.transactionId),
      pending: (data) => data.withTransaction,
    },
    {
      name: 'pasar la transacción a ingreso',
      collections: ['obligations', 'transactions'],
      status: 200,
      send: (env, data) => env.editTransaction(data.transactionId, { type: 'INCOME', categoryId: env.salary.id }),
      pending: (data) => data.withTransaction,
    },
    {
      name: 'eliminar la compra',
      collections: ['obligations', 'purchases'],
      status: 204,
      send: (env, data) => env.deletePurchase(data.cardId, data.purchaseId),
      pending: (data) => data.withPurchase,
    },
  ];

  it.each(removals.flatMap((removal) => removal.collections.map((failing) => ({ ...removal, failing }))))(
    'CA-RF40-42 $name con la escritura en $failing fallando: 500, nada cambia y se puede repetir',
    async ({ failing, status, send, pending }) => {
      const data = await twoPaid();
      const before = e.state();
      e[failing].failWrites = true;

      const failed = await send(e, data);

      expectError(failed, 500, 'INTERNAL_ERROR');
      expect(e.state()).toEqual(before);

      e[failing].failWrites = false;
      const repeated = await send(e, data);

      expect(repeated.status).toBe(status);
      e.expectPending(pending(data));
      e.expectConsistent();
    },
  );

  /** Deja pasar la primera escritura; desde la segunda fallan todas, también las que quieran deshacer la primera. */
  const failAfterFirstWrite = () => {
    let writes = 0;
    for (const collection of [e.obligations, e.transactions, e.purchases]) {
      collection.onOperation = (operation) => {
        if (operation !== 'read' && ++writes > 1) collection.failWrites = true;
      };
    }
  };

  it.each(removals)(
    'CA-RF40-42 $name sin poder escribir tras la primera escritura no deja una pagada sin egreso válido',
    async ({ send }) => {
      const data = await twoPaid();
      failAfterFirstWrite();

      const response = await send(e, data);

      expectError(response, 500, 'INTERNAL_ERROR');
      e.expectConsistent();
    },
  );

  it('CA-RF40-42 pagar con un egreso nuevo sin poder escribir tras la primera escritura no la deja pagada', async () => {
    const id = await e.seedObligation();
    failAfterFirstWrite();

    const response = await e.pay(id, { expense: e.baseExpense() });

    expectError(response, 500, 'INTERNAL_ERROR');
    e.expectConsistent();
  });

  /** Una categoría personal con obligaciones pendiente y pagada, presupuestos de dos meses y datos que no deben cambiar. */
  const category = async () => {
    const own = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);
    const transactionId = await e.seedTransaction({ categoryId: own._id });
    const pending = await e.seedObligation({ categoryId: own._id });
    const paid = await e.seedObligation({ categoryId: own._id, transactionId });
    await e.seedBudget({ categoryId: own._id, period: '2026-11' });
    await e.seedBudget({ categoryId: own._id });
    const unrelated = await e.seedObligation({ categoryId: e.food._id });
    const kept = [
      await e.seedBudget({ categoryId: e.otherExpenses._id, amount: 100 }),
      await e.seedBudget({ userId: OTHER_USER_ID, amount: 200 }),
    ];
    return { own, transactionId, pending, paid, unrelated, kept };
  };
  const expectMoved = (data: Awaited<ReturnType<typeof category>>) => {
    for (const id of [data.pending, data.paid]) {
      expect(String(e.stored(e.obligations, id)!.categoryId)).toBe(e.otherExpenses.id);
    }
    expect(String(e.stored(e.obligations, data.unrelated)!.categoryId)).toBe(e.food.id);
    expect(e.stored(e.obligations, data.pending)!.paid).toBe(false);
    expect(e.stored(e.obligations, data.paid)!.paid).toBe(true);
    expect(String(e.stored(e.obligations, data.paid)!.transactionId)).toBe(data.transactionId);
    expect(e.budgets.docs.map((doc) => String(doc._id)).sort()).toEqual([...data.kept].sort());
    expect(e.budgets.docs.map((doc) => doc.amount).sort()).toEqual([100, 200]);
  };

  it('CA-RF40-43 eliminar la categoría mueve sus obligaciones a la de respaldo y elimina sus presupuestos', async () => {
    const data = await category();

    const response = await e.deleteCategory(data.own.id);

    expect(response.status).toBe(204);
    expectMoved(data);
    e.expectConsistent();
  });

  it.each(['obligations', 'budgets'] as const)(
    'CA-RF40-43 si falla la escritura en %s, la categoría sigue y repetir completa la operación',
    async (failing) => {
      const data = await category();
      e[failing].failWrites = true;

      const failed = await e.deleteCategory(data.own.id);

      expect(failed.status).toBe(500);
      expect(e.stored(e.categories, data.own.id)).toBeDefined();

      e[failing].failWrites = false;
      const repeated = await e.deleteCategory(data.own.id);

      expect(repeated.status).toBe(204);
      expect(e.stored(e.categories, data.own.id)).toBeUndefined();
      expectMoved(data);
    },
  );
});
