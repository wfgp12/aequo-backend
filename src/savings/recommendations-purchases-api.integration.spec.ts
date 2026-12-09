import {
  day,
  USER_ID,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

/**
 * GET /savings/recommendations y las compras registradas por la API de tarjetas (paquete 3.1.5, CA-RF46-74): las
 * recomendaciones se calculan al consultar, así que registrar o eliminar una compra con tarjeta se refleja de inmediato.
 * Usa el arnés de las compras con el módulo de ahorro (`usePurchasesEnvironment({ withSavings: true })`).
 */
describe('Recomendaciones de ahorro y compras registradas por la API (RF-46, integración)', () => {
  const environment = usePurchasesEnvironment({ withSavings: true });

  const fetch = async () => {
    const { status, body } = await environment.recommendations('month=2026-11');
    expect(status).toBe(200);
    return body;
  };
  const codes = (body: { recommendations: Array<{ code: string }> }) =>
    body.recommendations.map((r) => r.code);

  it('CA-RF46-74 registrar o eliminar una compra se refleja de inmediato', async () => {
    const visa = await environment.seedCard();
    const market = await environment.seedCategory(
      'Mercado',
      'EXPENSE',
      USER_ID,
    );
    // Mes base simplificado: ingreso propio de 3.000.000 y Mercado de 600.000 en octubre y noviembre; meta de 250.000.
    await environment.seedTransaction({
      type: 'INCOME',
      amount: 3_000_000,
      date: day('2026-11-01'),
      categoryId: environment.salary._id,
    });
    await environment.seedTransaction({
      amount: 600_000,
      date: day('2026-10-10'),
      categoryId: market._id,
    });
    await environment.seedTransaction({
      amount: 600_000,
      date: day('2026-11-10'),
      categoryId: market._id,
    });
    await environment.seedFixedGoal(250_000, '2026-11');

    const before = await fetch();
    const purchase = await environment.createPurchase(
      visa,
      environment.basePurchase({
        description: 'Mercado con tarjeta',
        categoryId: market.id,
        value: 500_000,
        date: '2026-11-12',
      }),
    );
    const withPurchase = await fetch();
    const deleted = await environment.deletePurchase(visa, purchase.body.id);
    const after = await fetch();

    expect(codes(before)).toEqual(['GOAL_MET']);
    expect(purchase.status).toBe(201);
    expect(codes(withPurchase)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    expect(withPurchase.recommendations[0].data).toMatchObject({
      name: 'Mercado',
      monthSpending: 1_100_000,
      previousMonthSpending: 600_000,
      increase: 500_000,
    });
    expect(deleted.status).toBe(204);
    expect(codes(after)).toEqual(['GOAL_MET']);
  });
});
