import { expectError, OTHER_USER_ID, USER_ID, useIncomesEnvironment } from '../../test/incomes/incomes-harness.js';

// Paquete 7.2.1 (RF-44): lo que pasa con los ingresos recurrentes al eliminar su categoría (RF-12, D51) o la cuenta (RF-04).
describe('Ingresos recurrentes: categoría y cuenta (integración)', () => {
  const e = useIncomesEnvironment();

  beforeEach(() => e.todayIs('2026-12-10'));

  describe('eliminar su categoría (D51)', () => {
    it('CA-RF44-33 los ingresos recurrentes, activos e inactivos, pasan a «Otros ingresos» sin cambiar nada más', async () => {
      const own = await e.seedCategory('Mi salario', 'INCOME', USER_ID);
      const theirs = await e.seedCategory('Ventas', 'INCOME', OTHER_USER_ID);
      const active = await e.register({ categoryId: own.id, description: 'Activo' });
      const inactive = await e.register({ categoryId: own.id, description: 'Inactivo', dayOfMonth: 1 });
      await e.edit(inactive.id, { active: false });
      const others = await e.register({ categoryId: theirs.id, description: 'De otro' }, { token: e.otherToken });
      const before = (await e.list()).body.items as Record<string, unknown>[];
      const othersBefore = e.state().recurringIncomes.find((doc) => doc._id === others.id);

      const response = await e.deleteCategory(own.id);

      expect(response.status).toBe(204);
      const after = (await e.list()).body.items as Record<string, unknown>[];
      expect(after.map((item) => item.categoryId)).toEqual([e.otherIncome.id, e.otherIncome.id]);
      expect(after.map(({ categoryId: _category, updatedAt: _updated, ...rest }) => rest)).toEqual(
        before.map(({ categoryId: _category, updatedAt: _updated, ...rest }) => rest),
      );
      expect(after.map((item) => item.active)).toEqual([true, false]);
      expect([active.id, inactive.id]).toEqual(after.map((item) => item.id));
      expect(e.state().recurringIncomes.find((doc) => doc._id === others.id)).toEqual(othersBefore);
      expect(e.categories.docs.some((category) => String(category._id) === own.id)).toBe(false);
    });

    it('CA-RF44-33 la siguiente generación usa «Otros ingresos»', async () => {
      const own = await e.seedCategory('Mi salario', 'INCOME', USER_ID);
      await e.register({ categoryId: own.id });
      await e.deleteCategory(own.id);
      e.todayIs('2026-12-15');

      const response = await e.generate();

      expect(response.status).toBe(201);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0].categoryId).toBe(e.otherIncome.id);
    });

    it('CA-RF44-33 si falla a mitad, la categoría sigue existiendo y repetir la petición completa la operación', async () => {
      const own = await e.seedCategory('Mi salario', 'INCOME', USER_ID);
      await e.register({ categoryId: own.id });
      e.recurringIncomes.failWrites = true;

      const failed = await e.deleteCategory(own.id);

      expectError(failed, 500, 'INTERNAL_ERROR');
      expect(e.categories.docs.some((category) => String(category._id) === own.id)).toBe(true);

      e.recurringIncomes.failWrites = false;
      const repeated = await e.deleteCategory(own.id);

      expect(repeated.status).toBe(204);
      expect((await e.list()).body.items.map((item: { categoryId: string }) => item.categoryId)).toEqual([
        e.otherIncome.id,
      ]);
      expect(e.categories.docs.some((category) => String(category._id) === own.id)).toBe(false);
    });
  });

  describe('eliminar la cuenta (RF-04)', () => {
    it('CA-RF44-34 se borran los ingresos recurrentes y las transacciones generadas del usuario y los del otro quedan intactos', async () => {
      await e.register({ description: 'Mío' });
      await e.register({ description: 'Mío 2', dayOfMonth: 1 });
      await e.register({ description: 'De otro' }, { token: e.otherToken });
      e.todayIs('2027-01-15');
      await e.generate();
      await e.generate({ token: e.otherToken });
      const othersTransactions = e.incomes(OTHER_USER_ID).map((doc) => String(doc._id));
      expect(e.incomes(USER_ID).length).toBeGreaterThan(0);

      const response = await e.deleteAccount();

      expect(response.status).toBe(204);
      expect(e.recurringIncomes.docs.map((doc) => String(doc.userId))).toEqual([OTHER_USER_ID]);
      expect(e.incomes(USER_ID)).toEqual([]);
      expect(e.incomes(OTHER_USER_ID).map((doc) => String(doc._id))).toEqual(othersTransactions);
    });
  });
});
