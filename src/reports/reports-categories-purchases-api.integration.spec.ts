import { usePurchasesEnvironment } from '../../test/cards/purchases-harness.js';

/**
 * Compras con tarjeta en el gasto por categoría, registradas y cambiadas por la API de tarjetas (paquete 3.1.5,
 * CA-RF18-30): el reporte `GET /reports/categories` se calcula al consultar, así que cada `POST`, `PATCH` y `DELETE` de
 * `/cards/:cardId/purchases` se refleja de inmediato. Usa el arnés de las compras (esquemas reales y módulos de
 * tarjetas, categorías, transacciones y reportes).
 */
describe('Gasto por categoría y compras registradas por la API (integración)', () => {
  const environment = usePurchasesEnvironment();

  const october = async () => {
    const { status, body } =
      await environment.categoriesReport('month=2026-10');
    expect(status).toBe(200);
    return {
      total: body.total as number,
      entries: body.categories.map((c: any) => [c.name, c.total]),
    };
  };

  it('CA-RF18-30 los cambios en las compras se reflejan al consultar', async () => {
    const visa = await environment.seedCard();
    const health = await environment.seedCategory('Salud', 'EXPENSE', null);
    const transport = await environment.seedCategory(
      'Transporte',
      'EXPENSE',
      null,
    );
    const payload = (changes: Record<string, unknown>) =>
      environment.basePurchase({
        date: '2026-10-10',
        firstPayment: '2026-11',
        ...changes,
      });

    const first = await environment.createPurchase(
      visa,
      payload({
        description: 'Arriendo',
        categoryId: environment.home.id,
        value: 45_000,
      }),
    );
    expect(first.status).toBe(201);
    expect(await october()).toEqual({
      total: 45_000,
      entries: [['Hogar', 45_000]],
    });

    const second = await environment.createPurchase(
      visa,
      payload({
        description: 'Droguería',
        categoryId: health.id,
        value: 5_000,
      }),
    );
    expect(second.status).toBe(201);
    expect(await october()).toEqual({
      total: 50_000,
      entries: [
        ['Hogar', 45_000],
        ['Salud', 5_000],
      ],
    });

    const categoryChange = await environment.editPurchase(visa, first.body.id, {
      categoryId: transport.id,
    });
    expect(categoryChange.status).toBe(200);
    expect(await october()).toEqual({
      total: 50_000,
      entries: [
        ['Transporte', 45_000],
        ['Salud', 5_000],
      ],
    });

    const valueChange = await environment.editPurchase(visa, second.body.id, {
      value: 8_000,
    });
    expect(valueChange.status).toBe(200);
    expect(await october()).toEqual({
      total: 53_000,
      entries: [
        ['Transporte', 45_000],
        ['Salud', 8_000],
      ],
    });

    const deleted = await environment.deletePurchase(visa, second.body.id);
    expect(deleted.status).toBe(204);
    expect(await october()).toEqual({
      total: 45_000,
      entries: [['Transporte', 45_000]],
    });
  });
});
