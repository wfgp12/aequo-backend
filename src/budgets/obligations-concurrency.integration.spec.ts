import { randomUUID } from 'node:crypto';
import {
  type BudgetsEnvironment,
  expectError,
  useBudgetsEnvironment,
} from '../../test/budgets/budgets-harness.js';

// Paquete 7.1.2 (RF-40): son cifras de dinero. Nunca se crean dos egresos, nunca se pierde uno que ya existía y nunca
// queda una obligación pagada sin un egreso válido.
describe('Obligaciones fijas: pagos repetidos, simultáneos y con fallas (integración)', () => {
  const e = useBudgetsEnvironment();

  type Body = (env: BudgetsEnvironment) => Promise<Record<string, unknown>>;
  const newExpense: Body = async (env) => ({ expense: env.baseExpense() });
  const existingTransaction: Body = async (env) => ({ transactionId: await env.seedTransaction() });
  const existingPurchase: Body = async (env) => ({ purchaseId: await env.seedPurchase(await env.seedCard()) });

  /** Marca la petición con su propia clave, como dos acciones distintas del usuario. */
  const payWithKey = (id: string, body: unknown) => () => e.pay(id, body, { key: randomUUID() });

  it.each<[string, Body]>([
    ['un egreso nuevo', newExpense],
    ['una transacción existente', existingTransaction],
    ['una compra existente', existingPurchase],
  ])('CA-RF40-35 pagar una obligación ya pagada con %s responde 409 sin tocar nada', async (_case, body) => {
    const id = await e.seedObligation({ transactionId: await e.seedTransaction() });
    const payload = await body(e);
    const before = e.state();

    const response = await e.pay(id, payload);

    expectError(response, 409, 'OBLIGATION_ALREADY_PAID');
    expect(e.state()).toEqual(before);
  });

  it.each<[string, Body, Body]>([
    ['dos egresos nuevos', newExpense, newExpense],
    ['dos transacciones existentes', existingTransaction, existingTransaction],
    ['un egreso nuevo y una transacción existente', newExpense, existingTransaction],
    ['una transacción existente y un egreso nuevo', existingTransaction, newExpense],
    ['una compra existente y un egreso nuevo', existingPurchase, newExpense],
  ])('CA-RF40-35 dos pagos simultáneos con %s: entra uno solo', async (_case, firstBody, secondBody) => {
    const id = await e.seedObligation();
    const [one, two] = [await firstBody(e), await secondBody(e)];
    const before = e.state();

    // El primero ya revisó la obligación y va a marcarla cuando llega el segundo.
    const [first, second] = await e.cross(
      { collection: e.obligations, operation: 'update' },
      payWithKey(id, one),
      payWithKey(id, two),
    );

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expectError(first.status === 409 ? first : second, 409, 'OBLIGATION_ALREADY_PAID');
    e.expectConsistent();
    // Los egresos que ya existían siguen intactos, ganen o pierdan, y no queda ninguno nuevo sin asociar.
    const after = e.state();
    expect(after.transactions).toEqual(expect.arrayContaining(before.transactions));
    expect(after.purchases).toEqual(before.purchases);
    const { transactionId } = e.stored(e.obligations, id)!;
    const created = after.transactions.filter((t) => !before.transactions.some((old) => old._id === t._id));
    expect(created.map((t) => t._id)).toEqual(created.length ? [String(transactionId)] : []);
  });

  it.each<[string, Body]>([
    ['una transacción', existingTransaction],
    ['una compra', existingPurchase],
  ])('CA-RF40-36 %s ya usada no paga otra obligación', async (_case, body) => {
    const payload = await body(e);
    const first = await e.seedObligation();
    const second = await e.seedObligation();
    await e.pay(first, payload);
    const before = e.state();

    const response = await e.pay(second, payload);

    expectError(response, 409, 'OBLIGATION_EXPENSE_IN_USE');
    expect(e.state()).toEqual(before);
  });

  it.each<[string, Body]>([
    ['la misma transacción', existingTransaction],
    ['la misma compra', existingPurchase],
  ])('CA-RF40-36 dos obligaciones que piden %s a la vez: la paga una sola', async (_case, body) => {
    const payload = await body(e);
    const one = await e.seedObligation();
    const two = await e.seedObligation();
    const before = e.state();

    const [first, second] = await e.cross(
      { collection: e.obligations, operation: 'update' },
      payWithKey(one, payload),
      payWithKey(two, payload),
    );

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expectError(first.status === 409 ? first : second, 409, 'OBLIGATION_EXPENSE_IN_USE');
    e.expectPending(first.status === 409 ? one : two);
    expect(e.state().transactions).toEqual(before.transactions);
    expect(e.state().purchases).toEqual(before.purchases);
    e.expectConsistent();
  });

  it('CA-RF40-37 repetir el pago con la misma Idempotency-Key no crea otro egreso', async () => {
    const id = await e.seedObligation();
    const key = randomUUID();
    const body = { expense: e.baseExpense() };

    const first = await e.pay(id, body, { key });
    const replay = await e.pay(id, body, { key });

    expect(replay.status).toBe(201);
    expect(replay.headers['idempotent-replayed']).toBe('true');
    expect(replay.body).toEqual(first.body);
    expect(e.transactions.docs).toHaveLength(1);
  });

  it.each(['obligations', 'transactions'] as const)(
    'CA-RF40-37 si falla la escritura en %s al pagar con un egreso nuevo: 500, nada cambia y se puede reintentar',
    async (failing) => {
      const id = await e.seedObligation();
      const key = randomUUID();
      const body = { expense: e.baseExpense() };
      const before = e.state();
      e[failing].failWrites = true;

      const failed = await e.pay(id, body, { key });

      expectError(failed, 500, 'INTERNAL_ERROR');
      expect(e.state()).toEqual(before);

      e[failing].failWrites = false;
      const retried = await e.pay(id, body, { key });

      expect(retried.status).toBe(201);
      expect(e.transactions.docs).toHaveLength(1);
      e.expectConsistent();
    },
  );

  it.each<[string, Body]>([
    ['una transacción', existingTransaction],
    ['una compra', existingPurchase],
  ])('CA-RF40-37 si falla al asociar %s existente: 500 y sigue como estaba', async (_case, body) => {
    const id = await e.seedObligation();
    const payload = await body(e);
    const before = e.state();
    e.obligations.failWrites = true;

    const response = await e.pay(id, payload);

    expectError(response, 500, 'INTERNAL_ERROR');
    expect(e.state()).toEqual(before);
  });

  describe('pagar mientras se quita el egreso', () => {
    interface Removal {
      name: string;
      reference: Body;
      /** Dónde escribe la petición que quita el egreso. */
      point: (env: BudgetsEnvironment) => Parameters<BudgetsEnvironment['cross']>[0];
      status: number;
      send: (env: BudgetsEnvironment, reference: any) => ReturnType<BudgetsEnvironment['pay']>;
    }
    const removals: Removal[] = [
      {
        name: 'se elimina la transacción',
        reference: existingTransaction,
        point: (env) => ({ collection: env.transactions, operation: 'delete' }),
        status: 204,
        send: (env, { transactionId }) => env.deleteTransaction(transactionId),
      },
      {
        name: 'la transacción pasa a ingreso',
        reference: existingTransaction,
        point: (env) => ({ collection: env.transactions, operation: 'update' }),
        status: 200,
        send: (env, { transactionId }) =>
          env.editTransaction(transactionId, { type: 'INCOME', categoryId: env.salary.id }),
      },
      {
        name: 'se elimina la compra',
        reference: existingPurchase,
        point: (env) => ({ collection: env.purchases, operation: 'delete' }),
        status: 204,
        send: (env, { purchaseId }) =>
          env.deletePurchase(String(env.stored(env.purchases, purchaseId)!.cardId), purchaseId),
      },
    ];

    it.each(removals)('CA-RF40-45 el pago va a marcarse cuando $name', async ({ reference, status, send }) => {
      const id = await e.seedObligation();
      const payload = await reference(e);

      const [payment, removal] = await e.cross(
        { collection: e.obligations, operation: 'update' },
        () => e.pay(id, payload),
        () => send(e, payload),
      );

      expect(removal.status).toBe(status);
      // Responde según quién llegó primero (201, 400 o 404), pero la ruta existe y no falla.
      expect(payment.status).toBeLessThan(500);
      expect(payment.body.code).not.toBe('ROUTE_NOT_FOUND');
      e.expectConsistent();
    });

    it.each(removals)('CA-RF40-45 llega el pago cuando $name, antes de escribirse', async ({ reference, point, status, send }) => {
      const id = await e.seedObligation();
      const payload = await reference(e);

      const [removal, payment] = await e.cross(
        point(e),
        () => send(e, payload),
        () => e.pay(id, payload),
      );

      expect(removal.status).toBe(status);
      // Responde según quién llegó primero (201, 400 o 404), pero la ruta existe y no falla.
      expect(payment.status).toBeLessThan(500);
      expect(payment.body.code).not.toBe('ROUTE_NOT_FOUND');
      e.expectConsistent();
    });
  });

  it.each(['pay', 'edit'] as const)(
    'CA-RF40-45 editar la obligación mientras se paga (llega primero %s) la deja editada y pagada con un solo egreso',
    async (firstToArrive) => {
      const id = await e.seedObligation();
      const pay = () => e.pay(id, { expense: e.baseExpense() });
      const edit = () => e.editObligation(id, { description: 'Canon', budgetedAmount: 1300000 });
      const point = { collection: e.obligations, operation: 'update' } as const;

      const responses =
        firstToArrive === 'pay' ? await e.cross(point, pay, edit) : await e.cross(point, edit, pay);

      expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
      expect(e.transactions.docs).toHaveLength(1);
      expect(e.stored(e.obligations, id)).toMatchObject({
        paid: true,
        description: 'Canon',
        budgetedAmount: 1300000,
      });
      e.expectConsistent();
    },
  );

  it('CA-RF40-45 eliminar la obligación mientras se paga con un egreso nuevo: 404 y ningún egreso suelto', async () => {
    const id = await e.seedObligation();

    const [payment, removal] = await e.cross(
      { collection: e.obligations, operation: 'update' },
      () => e.pay(id, { expense: e.baseExpense() }),
      () => e.deleteObligation(id),
    );

    expect(removal.status).toBe(204);
    expectError(payment, 404, 'OBLIGATION_NOT_FOUND');
    expect(e.obligations.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);
  });
});
