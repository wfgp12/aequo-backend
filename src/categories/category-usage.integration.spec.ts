import mongoose from 'mongoose';
import { day, OTHER_USER_ID, usePurchasesEnvironment, USER_ID } from '../../test/cards/purchases-harness.js';
import type { Doc } from '../../test/common/in-memory-collection.js';
import { useIncomesEnvironment } from '../../test/incomes/incomes-harness.js';

// Issue #117 (RF-50): `usageCount` en las categorías = movimientos + compras con tarjeta del usuario, sin avances.
// Criterios CA-RF50-01 a 11 (`criteria/11-usage-data.md`).
const { ObjectId } = mongoose.Types;
const KEYS = ['entries', 'icon', 'id', 'isDefault', 'name', 'systemKey', 'type', 'usageCount'];

describe('GET /categories: cuántas veces usa el usuario cada categoría', () => {
  const e = usePurchasesEnvironment();

  const list = async (query = '', token?: string) => {
    const response = await e.send('get', `/categories${query}`, undefined, { token });
    expect(response.status).toBe(200);
    return response.body.items as Doc[];
  };
  /** `[entries, usageCount]` de cada categoría pedida. */
  const counts = async (names: string[], token?: string) => {
    const items = await list('', token);
    return names.map((name) => {
      const item = items.find((c) => c.name === name)!;
      return [item.entries, item.usageCount];
    });
  };
  const usages = async (names: string[], token?: string) => (await counts(names, token)).map(([, usage]) => usage);

  it('CA-RF50-01 sin registros cada categoría trae usageCount 0', async () => {
    const items = await list();

    expect(items).toHaveLength(5);
    for (const item of items) {
      expect(Object.keys(item).sort()).toEqual(KEYS);
      expect(item.usageCount).toBe(0);
    }
  });

  it('CA-RF50-02 suma movimientos y compras con tarjeta, y entries no cambia', async () => {
    const card = await e.seedCard();
    const pets = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);
    for (let i = 0; i < 2; i++) await e.seedTransaction({ categoryId: e.food._id });
    for (let i = 0; i < 3; i++) await e.seedPurchase(card, { categoryId: e.food._id });
    await e.seedPurchase(card, { categoryId: pets._id });
    await e.seedTransaction({ type: 'INCOME', categoryId: e.salary._id });

    expect(await counts(['Alimentación', 'Mascotas', 'Salario'])).toEqual([
      [2, 5],
      [0, 1],
      [1, 1],
    ]);
  });

  it('CA-RF50-03 un avance en efectivo no suma', async () => {
    const card = await e.seedCard();
    const purchase = await e.createPurchase(card, e.basePurchase({ categoryId: e.otherExpenses.id, value: 80000 }));
    expect(purchase.status).toBe(201);
    const advance = await e.createCashAdvance(card, e.baseCashAdvance());
    expect(advance.status).toBe(201);
    expect(advance.body.categoryId).toBe(e.otherExpenses.id);

    const items = await list();

    expect(Object.fromEntries(items.map((c) => [c.name, c.usageCount]))).toEqual({
      Alimentación: 0,
      Hogar: 0,
      'Otros egresos': 1,
      'Otros ingresos': 0,
      Salario: 0,
    });
  });

  it('CA-RF50-04 cuenta todo el histórico, incluidos los ingresos generados por un recurrente', async () => {
    const card = await e.seedCard();
    await e.seedTransaction({ date: day('2020-01-31') });
    await e.seedPurchase(card, { date: day('2024-02-29') });
    await e.seedTransaction({ date: day('2030-12-31') });
    await e.seedTransaction({
      type: 'INCOME',
      categoryId: e.salary._id,
      recurringIncomeId: new ObjectId(),
      recurringMonth: '2026-11',
    });

    expect(await usages(['Hogar', 'Salario'])).toEqual([3, 1]);
  });

  it('CA-RF50-05 cuenta solo los registros del propio usuario', async () => {
    const card = await e.seedCard();
    const otherCard = await e.seedCard({}, OTHER_USER_ID);
    await e.seedTransaction({ categoryId: e.food._id });
    for (let i = 0; i < 4; i++) await e.seedTransaction({ categoryId: e.food._id }, OTHER_USER_ID);
    for (let i = 0; i < 2; i++) await e.seedPurchase(otherCard, { categoryId: e.food._id }, OTHER_USER_ID);

    expect(card).not.toBe(otherCard);
    expect(await usages(['Alimentación'])).toEqual([1]);
    expect(await usages(['Alimentación'], e.otherToken)).toEqual([6]);
  });

  it('CA-RF50-06 editar o eliminar un registro se refleja', async () => {
    const card = await e.seedCard();
    const transaction = await e.seedTransaction({ categoryId: e.food._id });
    const purchase = await e.seedPurchase(card, { categoryId: e.food._id });
    const pair = () => usages(['Alimentación', 'Hogar']);
    expect(await pair()).toEqual([2, 0]);

    expect((await e.editTransaction(transaction, { categoryId: e.home.id })).status).toBe(200);
    expect(await pair()).toEqual([1, 1]);

    expect((await e.editPurchase(card, purchase, { categoryId: e.home.id })).status).toBe(200);
    expect(await pair()).toEqual([0, 2]);

    expect((await e.deleteTransaction(transaction)).status).toBe(204);
    expect((await e.deletePurchase(card, purchase)).status).toBe(204);
    expect(await pair()).toEqual([0, 0]);
  });

  it('CA-RF50-08 al eliminar una categoría sus usos pasan a la de respaldo', async () => {
    const card = await e.seedCard();
    const pets = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);
    for (let i = 0; i < 2; i++) await e.seedTransaction({ categoryId: pets._id });
    await e.seedPurchase(card, { categoryId: pets._id });
    expect(await usages(['Otros egresos'])).toEqual([0]);

    expect((await e.deleteCategory(pets.id)).status).toBe(204);

    expect(await usages(['Otros egresos'])).toEqual([3]);
  });

  it('CA-RF50-09 el orden no depende de usageCount y el filtro por tipo trae los mismos números', async () => {
    const card = await e.seedCard();
    const shoes = await e.seedCategory('Zapatos', 'EXPENSE', USER_ID);
    for (let i = 0; i < 5; i++) await e.seedPurchase(card, { categoryId: shoes._id });

    const all = await list();
    const expenses = await list('?type=EXPENSE');

    const order = ['Alimentación', 'Hogar', 'Otros egresos', 'Zapatos', 'Otros ingresos', 'Salario'];
    expect(all.map((c) => c.name)).toEqual(order);
    expect(expenses.map((c) => c.name)).toEqual(order.slice(0, 4));
    expect(all.map((c) => c.usageCount)).toEqual([0, 0, 0, 5, 0, 0]);
    expect(expenses.map((c) => c.usageCount)).toEqual([0, 0, 0, 5]);
  });

  it('CA-RF50-10 crear y renombrar devuelven usageCount', async () => {
    const card = await e.seedCard();
    const otherCard = await e.seedCard({}, OTHER_USER_ID);
    const pets = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);
    await e.seedTransaction({ categoryId: pets._id });
    for (let i = 0; i < 2; i++) await e.seedPurchase(card, { categoryId: pets._id });
    await e.seedTransaction({ categoryId: pets._id }, OTHER_USER_ID);
    await e.seedPurchase(otherCard, { categoryId: pets._id }, OTHER_USER_ID);

    const created = await e.send('post', '/categories', { name: 'Gimnasio', type: 'EXPENSE' });
    const renamed = await e.send('patch', `/categories/${pets.id}`, { name: 'Veterinario' });

    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({ name: 'Gimnasio', entries: 0, usageCount: 0 });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ name: 'Veterinario', entries: 1, usageCount: 3 });
  });

  it('CA-RF50-11 la categoría dentro de un movimiento no trae entries ni usageCount', async () => {
    const created = await e.send('post', '/transactions', {
      type: 'EXPENSE',
      amount: 1000,
      date: '2026-12-01',
      categoryId: e.home.id,
      paymentMethod: 'CASH',
    });
    const listed = await e.listTransactions();

    const embedded = ['icon', 'id', 'isDefault', 'name', 'systemKey', 'type'];
    expect(created.status).toBe(201);
    expect(Object.keys(created.body.category).sort()).toEqual(embedded);
    expect(Object.keys(listed.body.items[0].category).sort()).toEqual(embedded);
  });
});

describe('GET /categories: lo que referencia una categoría sin ser un registro', () => {
  const e = useIncomesEnvironment({ withBudgets: true });

  it('CA-RF50-07 presupuestos, obligaciones pendientes e ingresos recurrentes sin generar no suman', async () => {
    await e.register();
    const budget = await e.send('put', '/budgets', { categoryId: e.home.id, period: '2026-12', amount: 600000 });
    expect(budget.status, JSON.stringify(budget.body)).toBe(200);
    const obligation = await e.send('post', '/fixed-obligations', {
      categoryId: e.home.id,
      period: '2026-12',
      description: 'Arriendo',
      budgetedAmount: 1200000,
    });
    expect(obligation.status, JSON.stringify(obligation.body)).toBe(201);
    expect(e.transactions.docs).toHaveLength(0);

    const response = await e.send('get', '/categories');

    expect(response.status).toBe(200);
    expect(response.body.items.map((c: Doc) => c.usageCount)).toEqual([0, 0, 0, 0]);
  });
});
