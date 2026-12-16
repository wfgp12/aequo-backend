import mongoose from 'mongoose';
import {
  codesOf,
  recommendation,
  seedBaseMonthWithCategories,
} from '../../test/savings/recommendations-harness.js';
import {
  near,
  useProgressEnvironment,
} from '../../test/savings/progress-harness.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * GET /savings/recommendations: gasto por categoría y mes anterior (RF-46, 4.2.2; decisiones E1 a E5). «Mes base» =
 * 2026-11 con las categorías `Arriendo` (1.200.000) y `Mercado` (600.000); octubre de 2026 no tiene movimientos salvo
 * que la prueba lo siembre. Integración con el guard de sesión real y MongoDB simulado.
 */
describe('GET /savings/recommendations: gasto por categoría y mes anterior (RF-46, integración)', () => {
  const environment = useProgressEnvironment({ withErrors: true });

  const fetch = async (month = '2026-11') => {
    const response = await environment.recommendations(`month=${month}`);
    expect(response.status).toBe(200);
    return response.body;
  };
  const fixedGoal = (targetValue: number, period = '2026-11') =>
    environment.seedGoal({ goalType: 'FIXED_AMOUNT', targetValue, period });

  it('CA-RF46-46 una categoría que sube 30 % o más frente al mes anterior se avisa', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    environment.expenseIn(market, '2026-10-15', 400_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    expect(body.recommendations[0]).toEqual({
      code: 'CATEGORY_SPIKE',
      message:
        'Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.',
      data: {
        categoryId: market,
        name: 'Mercado',
        systemKey: null,
        monthSpending: 600_000,
        previousMonthSpending: 400_000,
        increase: 200_000,
        increasePercentage: 50,
      },
    });
  });

  it('CA-RF46-47 el gasto por categoría es el de GET /reports/categories de cada mes', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    environment.expenseIn(market, '2026-10-15', 400_000);
    environment.cardPayment('2026-10-20', 900_000);
    environment.debtPayment('2026-11-25', 800_000);

    const october = (await environment.categoriesReport('month=2026-10')).body;
    const november = (await environment.categoriesReport('month=2026-11')).body;
    const totalOf = (report: any) =>
      report.categories.find((c: any) => c.categoryId === market)?.total;
    const body = await fetch();
    const data = recommendation(body, 'CATEGORY_SPIKE')?.data;

    expect(data).toBeDefined();
    near(data?.previousMonthSpending, totalOf(october));
    near(data?.monthSpending, totalOf(november));
    near(data?.previousMonthSpending, 400_000);
    near(data?.monthSpending, 600_000);
    // Los pagos de tarjeta y los abonos no son gasto por categoría: la única categoría avisada es Mercado.
    expect(
      body.recommendations.filter((r: any) => r.code === 'CATEGORY_SPIKE'),
    ).toHaveLength(1);
  });

  const threshold: Array<[string, number, boolean]> = [
    ['exactamente 30 % dispara', 260_000, true],
    ['un peso por debajo de 30 % no dispara', 259_999, false],
  ];

  it.each(threshold)(
    'CA-RF46-48 el umbral de 30 %% es exacto: %s',
    async (_case, novemberSpending, spikes) => {
      seedBaseMonthWithCategories(environment);
      await fixedGoal(250_000);
      const home = environment.category('Hogar');
      environment.expenseIn(home, '2026-10-10', 200_000);
      environment.expenseIn(home, '2026-11-12', novemberSpending);
      // Un ingreso adicional del mismo monto deja el ahorro del mes en 300.000.
      environment.income('2026-11-12', novemberSpending);

      const body = await fetch();

      if (spikes) {
        const spiked = recommendation(body, 'CATEGORY_SPIKE');
        expect(spiked?.data.name).toBe('Hogar');
        near(spiked?.data.increase, 60_000);
        near(spiked?.data.increasePercentage, 30);
      } else {
        expect(codesOf(body)).toEqual(['GOAL_MET']);
      }
    },
  );

  it('CA-RF46-49 solo cuenta el mes calendario anterior', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    environment.expenseIn(market, '2026-09-15', 1_000_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['GOAL_MET']);
  });

  it('CA-RF46-50 en enero el mes anterior es diciembre del año previo', async () => {
    const market = environment.category('Mercado');
    environment.expenseIn(market, '2026-11-10', 1_000_000);
    environment.expenseIn(market, '2026-12-10', 400_000);
    environment.expenseIn(market, '2027-01-10', 600_000);

    const body = await fetch('2027-01');

    const spiked = recommendation(body, 'CATEGORY_SPIKE');
    expect(spiked).toBeDefined();
    expect(spiked?.data).toMatchObject({
      name: 'Mercado',
      monthSpending: 600_000,
      previousMonthSpending: 400_000,
    });
    near(spiked?.data.increasePercentage, 50);
  });

  it('CA-RF46-51 los extremos de fin de mes y febrero bisiesto', async () => {
    const market = environment.category('Mercado');
    environment.expenseIn(market, '2028-02-01', 100_000);
    environment.expenseIn(market, '2028-02-29', 300_000);
    environment.expenseIn(market, '2028-03-31', 600_000);

    const body = await fetch('2028-03');

    const spiked = recommendation(body, 'CATEGORY_SPIKE');
    expect(spiked).toBeDefined();
    expect(spiked?.data).toMatchObject({
      name: 'Mercado',
      monthSpending: 600_000,
      previousMonthSpending: 400_000,
    });
  });

  it('CA-RF46-52 una categoría nueva o una que dejó de gastarse no disparan', async () => {
    seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    const health = environment.category('Salud');
    environment.expenseIn(health, '2026-10-12', 300_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['GOAL_MET']);
  });

  it('CA-RF46-53 el gasto «Sin categoría» no genera aviso de categoría', async () => {
    seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    const nonexistent = new ObjectId().toString();
    environment.expenseIn(nonexistent, '2026-10-12', 100_000);
    environment.expenseIn(nonexistent, '2026-11-12', 300_000);
    environment.income('2026-11-12', 300_000);

    const report = (await environment.categoriesReport('month=2026-11')).body;
    expect(
      report.categories.some(
        (c: any) => c.name === 'Sin categoría' && c.categoryId === null,
      ),
    ).toBe(true);
    const body = await fetch();

    expect(codesOf(body)).toEqual(['GOAL_MET']);
  });

  it('CA-RF46-54 si varias se disparan, solo se avisa la de mayor aumento en pesos', async () => {
    const { rent, market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    environment.expenseIn(market, '2026-10-15', 400_000);
    environment.expenseIn(rent, '2026-10-03', 800_000);

    const body = await fetch();

    const spikedOnes = body.recommendations.filter(
      (r: any) => r.code === 'CATEGORY_SPIKE',
    );
    expect(spikedOnes).toHaveLength(1);
    expect(spikedOnes[0].data).toMatchObject({
      name: 'Arriendo',
      increase: 400_000,
    });
  });

  // E5: en un empate de aumento en pesos gana la de mayor gasto del mes y, con el mismo gasto, la de nombre primero.
  const ties: Array<[string, Array<[string, number, number]>, string]> = [
    [
      'mayor gasto del mes',
      [
        ['Salud', 300_000, 400_000],
        ['Mercado', 100_000, 200_000],
      ],
      'Salud',
    ],
    [
      'mayor gasto del mes (creadas al revés)',
      [
        ['Mercado', 100_000, 200_000],
        ['Salud', 300_000, 400_000],
      ],
      'Salud',
    ],
    [
      'mismo gasto: nombre primero',
      [
        ['Mercado', 100_000, 200_000],
        ['Alimentación', 100_000, 200_000],
      ],
      'Alimentación',
    ],
    [
      'mismo gasto: nombre primero (creadas al revés)',
      [
        ['Alimentación', 100_000, 200_000],
        ['Mercado', 100_000, 200_000],
      ],
      'Alimentación',
    ],
  ];

  it.each(ties)(
    'CA-RF46-55 con empate en pesos el resultado es estable: %s',
    async (_case, categories, winner) => {
      environment.income('2026-11-01', 3_000_000);
      await fixedGoal(250_000);
      for (const [name, previous, actual] of categories) {
        const id = environment.category(name);
        environment.expenseIn(id, '2026-10-12', previous);
        environment.expenseIn(id, '2026-11-12', actual);
      }

      for (let time = 0; time < 3; time++) {
        const body = await fetch();
        const spikedOnes = body.recommendations.filter(
          (r: any) => r.code === 'CATEGORY_SPIKE',
        );
        expect(spikedOnes).toHaveLength(1);
        expect(spikedOnes[0].data.name).toBe(winner);
      }
    },
  );

  it('CA-RF46-56 varios avisos a la vez salen en el orden de 4.2.1', async () => {
    environment.income('2026-11-01', 1_000_000);
    const market = environment.category('Mercado');
    const home = environment.category('Hogar');
    environment.expenseIn(home, '2026-10-05', 1_000_000);
    environment.expenseIn(home, '2026-11-05', 1_000_000);
    environment.expenseIn(market, '2026-10-10', 100_000);
    environment.expenseIn(market, '2026-11-10', 200_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual([
      'NO_GOAL',
      'EXPENSES_EXCEED_INCOME',
      'CATEGORY_SPIKE',
    ]);
    expect(body.recommendations[0].data).toEqual({ monthSavings: -200_000 });
    expect(body.recommendations[1].data).toEqual({
      ownIncome: 1_000_000,
      expenses: 1_200_000,
      excess: 200_000,
    });
    expect(body.recommendations[2].data).toMatchObject({
      name: 'Mercado',
      increase: 100_000,
    });
    near(body.recommendations[2].data.increasePercentage, 100);
  });

  // CA-RF46-57 («las compras con tarjeta no cuentan», E1) quedó sin vigencia con el paquete 3.1.5: lo reemplaza CA-RF46-64.
  it('CA-RF46-64 una categoría que sube 30 % o más por compras con tarjeta se avisa (reemplaza a CA-RF46-57)', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    environment.expenseIn(market, '2026-10-15', 600_000);
    await environment.purchaseIn(market, '2026-11-12', 500_000);
    expect(environment.purchases.docs).toHaveLength(1);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    const [spiked, covered] = body.recommendations;
    expect(spiked.data).toMatchObject({
      categoryId: market,
      name: 'Mercado',
      monthSpending: 1_100_000,
      previousMonthSpending: 600_000,
      increase: 500_000,
    });
    near(spiked.data.increasePercentage, 83.3333);
    expect(spiked.message).toBe(
      'Tu gasto en Mercado subió $500.000 (83 %) frente al mes anterior.',
    );
    // La compra no afecta el balance: el ahorro del mes sigue en 300.000.
    expect(covered.data).toEqual({
      goalAmount: 250_000,
      monthSavings: 300_000,
      surplus: 50_000,
    });
  });

  it('CA-RF46-62 en enero lee exactamente diciembre del año previo, no el mes actual ni otro cercano', async () => {
    const market = environment.category('Mercado');
    // Año lejano para que «el mes actual del reloj» nunca coincida con diciembre de 2098.
    environment.expenseIn(market, '2098-11-10', 1_000_000);
    environment.expenseIn(market, '2098-12-10', 400_000);
    environment.expenseIn(market, '2099-01-10', 600_000);
    // Gasto en el mes actual real: solo lo vería quien leyera el mes equivocado.
    environment.expenseIn(
      market,
      `${new Date().toISOString().slice(0, 7)}-15`,
      900_000,
    );

    const body = await fetch('2099-01');

    const spiked = recommendation(body, 'CATEGORY_SPIKE');
    expect(spiked).toBeDefined();
    expect(spiked?.data).toMatchObject({
      monthSpending: 600_000,
      previousMonthSpending: 400_000,
    });
    near(spiked?.data.increasePercentage, 50);
  });

  const monthsWithZero: Array<[string, string, string]> = [
    ['2027-03', '2027-02', '2027-01'],
    ['2027-10', '2027-09', '2027-08'],
  ];

  it.each(monthsWithZero)(
    'CA-RF46-63 el mes anterior de %s es %s',
    async (month, previous, another) => {
      const market = environment.category('Mercado');
      environment.expenseIn(market, `${another}-10`, 1_000_000);
      environment.expenseIn(market, `${previous}-10`, 400_000);
      environment.expenseIn(market, `${month}-10`, 600_000);

      const body = await fetch(month);

      const spiked = recommendation(body, 'CATEGORY_SPIKE');
      expect(spiked).toBeDefined();
      expect(spiked?.data).toMatchObject({
        monthSpending: 600_000,
        previousMonthSpending: 400_000,
      });
    },
  );
});
