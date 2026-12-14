import { Logger } from '@nestjs/common';
import { duplicateKeyError, type InMemoryCollection } from '../../test/common/in-memory-collection.js';
import {
  type BudgetsEnvironment,
  expectError,
  MISSING_ID,
  OTHER_USER_ID,
  useBudgetsEnvironment,
} from '../../test/budgets/budgets-harness.js';

// Paquete 7.1.2, refuerzo (criterios CA-RF40-48 a CA-RF40-52 y CA-RF39-21): mensajes de los errores, aislamiento por
// usuario de las consultas, orden y limpieza al quitar un egreso, y fallas de las escrituras de compensación.
describe('Presupuestos y obligaciones fijas: refuerzo (integración)', () => {
  const e = useBudgetsEnvironment();

  afterEach(() => vi.restoreAllMocks());

  const spyOnLog = () => vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  const logText = (spy: ReturnType<typeof spyOnLog>) =>
    spy.mock.calls
      .flat()
      .map((datum: unknown) => {
        if (datum instanceof Error) return `${datum.message}\n${datum.stack}`;
        return typeof datum === 'string' ? datum : JSON.stringify(datum);
      })
      .join('\n');

  /** Desde la n-ésima actualización, las escrituras de la colección fallan. */
  const failFromNthUpdate = (collection: InMemoryCollection, n: number) => {
    let updates = 0;
    collection.onOperation = (operation) => {
      if (operation === 'update' && ++updates === n) collection.failWrites = true;
    };
  };

  /** Al llegar la segunda lectura de la colección (la que sigue a marcar la obligación), ocurre `change`. */
  const onSecondRead = (collection: InMemoryCollection, change: () => void) => {
    let reads = 0;
    collection.onOperation = (operation) => {
      if (operation === 'read' && ++reads === 2) change();
    };
  };

  describe('CA-RF40-51 mensajes de los errores', () => {
    // De los 404 y 409 solo se fijan `code` y `action`: el texto de `message` no es parte del contrato (decisión del desarrollador).
    it('CA-RF40-51 los 404 y 409 se identifican por su code y su action', async () => {
      const paidWith = await e.seedTransaction();
      const paid = await e.seedObligation({ transactionId: paidWith });
      const other = await e.seedObligation();

      expectError(await e.deleteBudget(MISSING_ID), 404, 'BUDGET_NOT_FOUND');
      expectError(await e.deleteObligation(MISSING_ID), 404, 'OBLIGATION_NOT_FOUND');
      expectError(await e.pay(paid, { expense: e.baseExpense() }), 409, 'OBLIGATION_ALREADY_PAID');
      expectError(await e.pay(other, { transactionId: paidWith }), 409, 'OBLIGATION_EXPENSE_IN_USE');
      expectError(
        await e.putBudget({ categoryId: MISSING_ID, period: '2026-12', amount: 1 }),
        404,
        'CATEGORY_NOT_FOUND',
      );
      expectError(await e.pay(other, { transactionId: MISSING_ID }), 404, 'TRANSACTION_NOT_FOUND');
      expectError(await e.pay(other, { purchaseId: MISSING_ID }), 404, 'PURCHASE_NOT_FOUND');
    });

    it('CA-RF40-51 los 400 de categoría, de opciones y de egreso no válido llevan su mensaje', async () => {
      const id = await e.seedObligation();
      const income = await e.seedTransaction({ type: 'INCOME' });
      const advance = await e.seedPurchase(await e.seedCard(), { type: 'CASH_ADVANCE' });

      const responses = [
        await e.putBudget({ categoryId: e.salary.id, period: '2026-12', amount: 1 }),
        await e.createObligation(e.baseObligation({ categoryId: e.salary.id })),
        await e.pay(id, {}),
        await e.pay(id, { transactionId: MISSING_ID, purchaseId: MISSING_ID }),
        await e.pay(id, { transactionId: income }),
        await e.pay(id, { purchaseId: advance }),
      ];

      expect(responses.map(({ status }) => status)).toEqual([400, 400, 400, 400, 400, 400]);
      const category = ['categoryId debe ser una categoría de egresos: se presupuesta y se paga un gasto'];
      const options = ['Envía exactamente una de estas opciones: transactionId, purchaseId o expense'];
      expect(responses.map(({ body }) => body.message)).toEqual([
        category,
        category,
        options,
        options,
        ['transactionId debe ser un egreso ordinario: no sirven ingresos, pagos de tarjeta ni abonos a deudas'],
        ['purchaseId debe ser una compra: un avance en efectivo no sirve para pagar'],
      ]);
    });
  });

  describe('CA-RF40-52 el resumen del pago solo muestra egresos del propio usuario', () => {
    it('CA-RF40-52 una referencia a la transacción de otro usuario no muestra su resumen', async () => {
      const foreign = await e.seedTransaction({}, OTHER_USER_ID);
      const own = await e.seedTransaction();
      const foreignObligation = await e.seedObligation({ transactionId: foreign });
      const ownObligation = await e.seedObligation({ transactionId: own });

      const { body } = await e.listObligations();

      const payment = (id: string) => body.items.find((item: { id: string }) => item.id === id).payment;
      expect(payment(foreignObligation)).toBeNull();
      expect(payment(ownObligation)).toMatchObject({ amount: 1000, cardId: null });
    });

    it('CA-RF40-52 una referencia a la compra de otro usuario no muestra su resumen', async () => {
      const foreignCard = await e.seedCard({}, OTHER_USER_ID);
      const foreign = await e.seedPurchase(foreignCard, {}, OTHER_USER_ID);
      const ownCard = await e.seedCard();
      const own = await e.seedPurchase(ownCard);
      const foreignObligation = await e.seedObligation({ purchaseId: foreign });
      const ownObligation = await e.seedObligation({ purchaseId: own });

      const { body } = await e.listObligations();

      const payment = (id: string) => body.items.find((item: { id: string }) => item.id === id).payment;
      expect(payment(foreignObligation)).toBeNull();
      expect(payment(ownObligation)).toMatchObject({ amount: 1254700, cardId: ownCard });
    });

    it('CA-RF40-52 editar la obligación tampoco muestra el egreso de otro usuario', async () => {
      const foreign = await e.seedTransaction({}, OTHER_USER_ID);
      const id = await e.seedObligation({ transactionId: foreign });

      const { status, body } = await e.editObligation(id, { description: 'Canon' });

      expect(status).toBe(200);
      expect(body.payment).toBeNull();
    });
  });

  describe('pagar mientras el egreso desaparece o deja de servir', () => {
    const recordsWithout = (collection: InMemoryCollection, id: string) =>
      collection.records.filter((doc) => String(doc._id) !== id);

    interface Vanish {
      name: string;
      collection: 'transactions' | 'purchases';
      status: number;
      code: string;
      /** Solo los 400 fijan el texto; de los 404 solo se fijan `code` y `action`. */
      message?: string[];
      /** Una obligación sin pagar, el cuerpo del pago con su egreso y lo que hace desaparecer o invalidar al egreso. */
      setup: () => Promise<{ id: string; body: Record<string, string>; vanish: () => void }>;
    }
    const vanishes: Vanish[] = [
      {
        name: 'la transacción se elimina',
        collection: 'transactions',
        status: 404,
        code: 'TRANSACTION_NOT_FOUND',
        setup: async () => {
          const transactionId = await e.seedTransaction();
          return {
            id: await e.seedObligation(),
            body: { transactionId },
            vanish: () => (e.transactions.records = recordsWithout(e.transactions, transactionId)),
          };
        },
      },
      {
        name: 'la transacción pasa a ingreso',
        collection: 'transactions',
        status: 400,
        code: 'VALIDATION_ERROR',
        message: [
          'transactionId debe ser un egreso ordinario: no sirven ingresos, pagos de tarjeta ni abonos a deudas',
        ],
        setup: async () => {
          const transactionId = await e.seedTransaction();
          return {
            id: await e.seedObligation(),
            body: { transactionId },
            vanish: () => (e.stored(e.transactions, transactionId)!.type = 'INCOME'),
          };
        },
      },
      {
        name: 'la compra se elimina',
        collection: 'purchases',
        status: 404,
        code: 'PURCHASE_NOT_FOUND',
        setup: async () => {
          const purchaseId = await e.seedPurchase(await e.seedCard());
          return {
            id: await e.seedObligation(),
            body: { purchaseId },
            vanish: () => (e.purchases.records = recordsWithout(e.purchases, purchaseId)),
          };
        },
      },
    ];

    /** Una obligación pagada de otro usuario, sembrada antes: es la primera de la colección. */
    const seedForeignPaid = async () => {
      const transactionId = await e.seedTransaction({}, OTHER_USER_ID);
      return { id: await e.seedObligation({ userId: OTHER_USER_ID, transactionId }), transactionId };
    };

    it.each(vanishes)(
      'CA-RF40-48 cuando $name tras marcar la obligación, vuelve a pendiente solo esa y responde el error real',
      async ({ collection, status, code, message, setup }) => {
        const foreign = await seedForeignPaid();
        const sibling = await e.seedTransaction();
        const siblingId = await e.seedObligation({ transactionId: sibling });
        const { id, body, vanish } = await setup();
        onSecondRead(e[collection], vanish);

        const response = await e.pay(id, body);

        expectError(response, status, code);
        if (message) expect(response.body.message).toEqual(message);
        e.expectPending(id);
        expect(e.stored(e.obligations, foreign.id)).toMatchObject({ paid: true });
        expect(String(e.stored(e.obligations, foreign.id)!.transactionId)).toBe(foreign.transactionId);
        expect(e.stored(e.obligations, siblingId)).toMatchObject({ paid: true });
        expect(String(e.stored(e.obligations, siblingId)!.transactionId)).toBe(sibling);
      },
    );

    it.each(vanishes)(
      'CA-RF40-48 cuando $name y falla también la escritura que la devuelve a pendiente, responde el error real y solo lo registra',
      async ({ collection, status, code, message, setup }) => {
        const { id, body, vanish } = await setup();
        const log = spyOnLog();
        const changeAndFailRestore = () => {
          vanish();
          // Ya se marcó la obligación: la siguiente actualización es la que la devuelve a pendiente.
          failFromNthUpdate(e.obligations, 1);
        };
        onSecondRead(e[collection], changeAndFailRestore);

        const response = await e.pay(id, body);

        expectError(response, status, code);
        if (message) expect(response.body.message).toEqual(message);
        expect(logText(log)).toContain('Fallo simulado de la base de datos');
      },
    );
  });

  describe('quitar el egreso que paga una obligación', () => {
    interface Removal {
      name: string;
      collection: 'transactions' | 'purchases';
      status: number;
      setup: () => Promise<{ id: string; reference: string; send: () => ReturnType<BudgetsEnvironment['pay']> }>;
    }
    const removals: Removal[] = [
      {
        name: 'eliminar la transacción',
        collection: 'transactions',
        status: 204,
        setup: async () => {
          const transactionId = await e.seedTransaction();
          return {
            id: await e.seedObligation({ transactionId }),
            reference: transactionId,
            send: () => e.deleteTransaction(transactionId),
          };
        },
      },
      {
        name: 'pasar la transacción a ingreso',
        collection: 'transactions',
        status: 200,
        setup: async () => {
          const transactionId = await e.seedTransaction();
          return {
            id: await e.seedObligation({ transactionId }),
            reference: transactionId,
            send: () => e.editTransaction(transactionId, { type: 'INCOME', categoryId: e.salary.id }),
          };
        },
      },
      {
        name: 'eliminar la compra',
        collection: 'purchases',
        status: 204,
        setup: async () => {
          const cardId = await e.seedCard();
          const purchaseId = await e.seedPurchase(cardId);
          return {
            id: await e.seedObligation({ purchaseId }),
            reference: purchaseId,
            send: () => e.deletePurchase(cardId, purchaseId),
          };
        },
      },
    ];

    it.each(removals)(
      'CA-RF40-49 al $name, la obligación ya está pendiente cuando se escribe el egreso',
      async ({ collection, status, setup }) => {
        const { id, send } = await setup();
        const pendingWhenWritten: unknown[] = [];
        e[collection].onOperation = (operation) => {
          if (operation !== 'read') pendingWhenWritten.push(e.stored(e.obligations, id)!.paid === false);
        };

        const response = await send();

        expect(response.status).toBe(status);
        expect(pendingWhenWritten.length).toBeGreaterThan(0);
        expect(new Set(pendingWhenWritten)).toEqual(new Set([true]));
      },
    );

    it.each(removals)(
      'CA-RF40-49 al $name, si falla el último paso a pendiente responde como si hubiera funcionado y lo registra',
      async ({ status, setup }) => {
        const { id, reference, send } = await setup();
        const log = spyOnLog();
        failFromNthUpdate(e.obligations, 2);

        const response = await send();

        expect(response.status).toBe(status);
        e.expectPending(id);
        expect(log).toHaveBeenCalled();
        expect(logText(log)).toContain(reference);
      },
    );

    it.each(removals)(
      'CA-RF40-49 al $name, si falla el egreso y falla también la restauración responde 500 y registra la obligación',
      async ({ collection, setup }) => {
        const { id, reference, send } = await setup();
        const log = spyOnLog();
        e[collection].failWrites = true;
        failFromNthUpdate(e.obligations, 2);

        const response = await send();

        expectError(response, 500, 'INTERNAL_ERROR');
        e.expectPending(id);
        expect(e.stored(e[collection], reference)).toBeDefined();
        expect(log).toHaveBeenCalled();
        expect(logText(log)).toContain(id);
      },
    );
  });

  describe('pagar con un egreso nuevo mientras se elimina la obligación', () => {
    /** La obligación desaparece justo al marcarla; con `expenseCleanupFails`, tampoco se puede borrar el egreso recién creado. */
    const vanishOnClaim = (id: string, expenseCleanupFails: boolean) => {
      e.obligations.onOperation = (operation) => {
        if (operation !== 'update') return;
        e.obligations.records = e.obligations.records.filter((doc) => String(doc._id) !== id);
        if (expenseCleanupFails) e.transactions.failWrites = true;
      };
    };

    it('CA-RF40-50 si tampoco se puede borrar el egreso creado, responde el error real y registra los ids', async () => {
      const id = await e.seedObligation();
      const log = spyOnLog();
      vanishOnClaim(id, true);

      const response = await e.pay(id, { expense: e.baseExpense() });

      expectError(response, 404, 'OBLIGATION_NOT_FOUND');
      const created = String(e.transactions.docs[0]._id);
      expect(log).toHaveBeenCalled();
      expect(logText(log)).toContain(created);
      expect(logText(log)).toContain(id);
    });

    it('CA-RF40-45 la obligación que desaparece se informa como inexistente aunque haya otras obligaciones', async () => {
      await e.seedObligation({ userId: OTHER_USER_ID });
      await e.seedObligation();
      const id = await e.seedObligation();
      const log = spyOnLog();
      vanishOnClaim(id, false);

      const response = await e.pay(id, { expense: e.baseExpense() });

      expectError(response, 404, 'OBLIGATION_NOT_FOUND');
      expect(e.transactions.docs).toHaveLength(0);
      expect(log).not.toHaveBeenCalled();
    });
  });

  describe('RF-39 definir el presupuesto cuando falla la escritura', () => {
    const base = { period: '2026-12', amount: 750000 };

    it('CA-RF39-21 si otra petición creó el presupuesto (clave duplicada), reintenta y actualiza el monto', async () => {
      let first = true;
      e.budgets.onOperation = async (operation) => {
        if (operation !== 'update' || !first) return;
        first = false;
        await e.seedBudget({ amount: 1 });
        throw duplicateKeyError();
      };

      const { status, body } = await e.putBudget({ ...base, categoryId: e.home.id });

      expect(status).toBe(200);
      expect(body.amount).toBe(750000);
      expect(e.budgets.docs).toHaveLength(1);
      expect(e.budgets.docs[0].amount).toBe(750000);
    });

    it('CA-RF39-21 si el reintento también choca con una clave duplicada, reintenta una sola vez y responde 500', async () => {
      let writes = 0;
      e.budgets.onOperation = (operation) => {
        if (operation !== 'update') return;
        writes++;
        throw duplicateKeyError();
      };

      const response = await e.putBudget({ ...base, categoryId: e.home.id });

      expectError(response, 500, 'INTERNAL_ERROR');
      expect(writes).toBe(2);
      expect(e.budgets.docs).toHaveLength(0);
    });

    it('CA-RF39-21 cualquier otra falla de la escritura no se reintenta: responde 500 y no guarda nada', async () => {
      let writes = 0;
      e.budgets.onOperation = (operation) => {
        if (operation !== 'update') return;
        writes++;
        throw new Error('Fallo simulado de la base de datos');
      };

      const response = await e.putBudget({ ...base, categoryId: e.home.id });

      expectError(response, 500, 'INTERNAL_ERROR');
      expect(writes).toBe(1);
      expect(e.budgets.docs).toHaveLength(0);
    });
  });
});
