import mongoose from 'mongoose';
import {
  type Doc,
  USER_ID,
  useTrendEnvironment,
} from '../../test/reports/trend-harness.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * La clave estable (`systemKey`) de las categorías generales en los reportes por categoría (RF-47, issue #93).
 * Integración con el guard de sesión real y MongoDB simulado. Criterios en `criteria/09-system-category-key.md`.
 */
describe('systemKey en los reportes por categoría (RF-47, integración)', () => {
  const environment = useTrendEnvironment();

  const october = async () => {
    const { status, body } =
      await environment.categoriesReport('month=2026-10');
    expect(status).toBe(200);
    return body;
  };
  const expense = (amount: number, category: Doc, date = '2026-10-05') =>
    environment.expense(date, amount, undefined, category);
  const entry = (
    category: Doc | null,
    name: string,
    systemKey: string | null,
    total: number,
    percentage: number,
  ) => ({
    categoryId: category ? String(category._id) : null,
    name,
    systemKey,
    total,
    percentage,
  });

  it('CA-RF47-01 las categorías generales traen su clave y las propias null', async () => {
    const market = environment.category('Mercado', 'EXPENSE', USER_ID);
    expense(600_000, environment.food);
    expense(400_000, market);

    const body = await october();

    expect(body.total).toBe(1_000_000);
    expect(body.categories).toEqual([
      entry(environment.food, 'Alimentación', 'FOOD', 600_000, 60),
      entry(market, 'Mercado', null, 400_000, 40),
    ]);
  });

  it('CA-RF47-02 una categoría general con solo compras con tarjeta trae su clave', async () => {
    await environment.purchase('2026-10-07', 80_000, environment.transport);

    const body = await october();

    expect(body.categories).toEqual([
      entry(environment.transport, 'Transporte', 'TRANSPORT', 80_000, 100),
    ]);
  });

  it('CA-RF47-03 egresos y compras de la misma categoría general son una sola entrada con su clave', async () => {
    expense(100_000, environment.food);
    await environment.purchase(
      '2026-10-10',
      1_254_700,
      environment.food,
      undefined,
      { installments: 12, appliedEffectiveAnnualRate: 0.2921 },
    );

    const body = await october();

    expect(body.categories).toEqual([
      entry(environment.food, 'Alimentación', 'FOOD', 1_354_700, 100),
    ]);
  });

  it('CA-RF47-04 la entrada «Sin categoría» no tiene clave', async () => {
    expense(70_000, environment.home);
    expense(30_000, { _id: new ObjectId() });

    const body = await october();

    expect(body.categories).toEqual([
      entry(environment.home, 'Hogar', 'HOME', 70_000, 70),
      entry(null, 'Sin categoría', null, 30_000, 30),
    ]);
  });

  it('CA-RF47-05 la clave sale de la categoría, no de su nombre', async () => {
    // La API responde 409 a este nombre (CA-RF10-03): la categoría se siembra directo en la base.
    const own = environment.category('Alimentación', 'EXPENSE', USER_ID);
    expense(70_000, environment.food);
    expense(30_000, own);

    const body = await october();

    expect(body.categories).toEqual([
      entry(environment.food, 'Alimentación', 'FOOD', 70_000, 70),
      entry(own, 'Alimentación', null, 30_000, 30),
    ]);
  });

  it('CA-RF47-06 la comparación por categoría trae la clave en todos los meses', async () => {
    const market = environment.category('Mercado', 'EXPENSE', USER_ID);
    expense(100_000, environment.food, '2026-09-05');
    await environment.purchase('2026-10-07', 80_000, environment.transport);
    expense(50_000, market);
    expense(30_000, { _id: new ObjectId() });

    const { status, body } = await environment.comparison('type=category');

    expect(status).toBe(200);
    expect(body.periods).toEqual([
      {
        period: '2026-09',
        total: 100_000,
        categories: [
          entry(environment.food, 'Alimentación', 'FOOD', 100_000, 100),
        ],
      },
      {
        period: '2026-10',
        total: 160_000,
        categories: [
          entry(environment.transport, 'Transporte', 'TRANSPORT', 80_000, 50),
          entry(market, 'Mercado', null, 50_000, 31.25),
          entry(null, 'Sin categoría', null, 30_000, 18.75),
        ],
      },
    ]);
    for (const { period, total, categories } of body.periods) {
      const report = await environment.categoriesReport(`month=${period}`);
      expect([total, categories]).toEqual([
        report.body.total,
        report.body.categories,
      ]);
    }
  });
});
