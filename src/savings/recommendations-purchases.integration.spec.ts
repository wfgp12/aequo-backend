import mongoose from 'mongoose';
import {
  codesOf,
  recommendation,
  seedBaseMonthWithCategories,
} from '../../test/savings/recommendations-harness.js';
import {
  near,
  OTHER_USER_ID,
  useProgressEnvironment,
} from '../../test/savings/progress-harness.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * GET /savings/recommendations con compras con tarjeta (RF-46, paquete 3.1.5): el gasto por categoría de la regla es el de
 * `GET /reports/categories`, que desde 3.1.5 suma las compras `PURCHASE` por su valor completo y en el mes de su `date`
 * (los avances no cuentan). El ingreso propio, los egresos y la meta no cambian: una compra no afecta el balance hasta
 * que se paga la tarjeta (ADR-014). «Mes base» = 2026-11 con las categorías `Arriendo` y `Mercado`; octubre no tiene
 * movimientos salvo que la prueba los siembre. Criterios en `criterios/04-recomendaciones.md`, «Revisión por el paquete
 * 3.1.5» (CA-RF46-65 a 73; CA-RF46-64 está en `recomendaciones-categorias.integration.spec.ts`).
 */
describe('GET /savings/recommendations con compras con tarjeta (RF-46, integración)', () => {
  const environment = useProgressEnvironment({ withErrors: true });

  const fetch = async (month = '2026-11') => {
    const response = await environment.recommendations(`month=${month}`);
    expect(response.status).toBe(200);
    return response.body;
  };
  const fixedGoal = (targetValue: number, period = '2026-11') =>
    environment.seedGoal({ goalType: 'FIXED_AMOUNT', targetValue, period });
  const spikedOnes = (body: any) =>
    body.recommendations.filter((r: any) => r.code === 'CATEGORY_SPIKE');

  it('CA-RF46-65 una categoría que solo tiene compras con tarjeta también se compara', async () => {
    seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    const health = environment.category('Salud');
    await environment.purchaseIn(health, '2026-10-12', 100_000);
    await environment.purchaseIn(health, '2026-11-12', 150_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    expect(body.recommendations[0].data).toMatchObject({
      categoryId: health,
      name: 'Salud',
      monthSpending: 150_000,
      previousMonthSpending: 100_000,
      increase: 50_000,
    });
    near(body.recommendations[0].data.increasePercentage, 50);
    expect(body.recommendations[1].data.monthSavings).toBe(300_000);
  });

  it('CA-RF46-66 el mes anterior también suma las compras con tarjeta', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    await environment.purchaseIn(market, '2026-10-15', 400_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    expect(body.recommendations[0].data).toMatchObject({
      name: 'Mercado',
      monthSpending: 600_000,
      previousMonthSpending: 400_000,
      increase: 200_000,
    });
    near(body.recommendations[0].data.increasePercentage, 50);
  });

  it('CA-RF46-67 el gasto por categoría es el de GET /reports/categories con compras presentes', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    environment.expenseIn(market, '2026-10-15', 400_000);
    await environment.purchaseIn(market, '2026-10-16', 100_000);
    environment.cardPayment('2026-10-20', 900_000);
    await environment.purchaseIn(market, '2026-11-14', 300_000);
    environment.debtPayment('2026-11-25', 800_000);
    await environment.cashAdvance('2026-11-26', 700_000);

    const october = (await environment.categoriesReport('month=2026-10')).body;
    const november = (await environment.categoriesReport('month=2026-11')).body;
    const totalOf = (report: any) =>
      report.categories.find((c: any) => c.categoryId === market)?.total;
    const body = await fetch();
    const data = recommendation(body, 'CATEGORY_SPIKE')?.data;

    expect(data).toBeDefined();
    near(totalOf(october), 500_000);
    near(totalOf(november), 900_000);
    near(data?.previousMonthSpending, totalOf(october));
    near(data?.monthSpending, totalOf(november));
    // El pago de tarjeta, el abono y el avance no son gasto por categoría: Mercado es la única categoría avisada.
    expect(spikedOnes(body)).toHaveLength(1);
  });

  it('CA-RF46-68 un avance no genera aviso de categoría', async () => {
    seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    await environment.cashAdvance('2026-10-10', 300_000);
    await environment.cashAdvance('2026-11-10', 900_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['GOAL_MET']);
  });

  it('CA-RF46-69 las compras no cambian el ingreso propio, los egresos ni la meta', async () => {
    seedBaseMonthWithCategories(environment);
    await environment.seedGoal({
      goalType: 'PERCENTAGE',
      targetValue: 20,
      period: '2026-11',
    });
    await environment.purchaseIn(
      environment.category('Hogar'),
      '2026-11-15',
      2_000_000,
    );

    const body = await fetch();
    const progress = (await environment.progress('month=2026-11')).body;

    expect(codesOf(body)).toEqual(['GOAL_AT_RISK']);
    expect(body.recommendations[0].data).toEqual({
      goalAmount: 600_000,
      monthSavings: 300_000,
      missing: 300_000,
    });
    near(progress.expenses, 2_700_000);
    near(progress.monthSavings, 300_000);
  });

  it('CA-RF46-70 una compra cuya categoría no se encuentra no genera aviso de categoría', async () => {
    seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    const nonexistent = new ObjectId().toString();
    await environment.purchaseIn(nonexistent, '2026-10-12', 100_000);
    await environment.purchaseIn(nonexistent, '2026-11-12', 300_000);

    const report = (await environment.categoriesReport('month=2026-11')).body;
    // El reporte por categoría las reúne en «Sin categoría» (si no cuentan compras, esta entrada no existe).
    expect(
      report.categories.some(
        (c: any) => c.name === 'Sin categoría' && c.categoryId === null,
      ),
    ).toBe(true);
    const body = await fetch();

    expect(codesOf(body)).toEqual(['GOAL_MET']);
  });

  it('CA-RF46-71 las compras de otro usuario no cuentan', async () => {
    seedBaseMonthWithCategories(environment);
    await fixedGoal(250_000);
    const otherUsersPersonal = environment.category('Ocio', OTHER_USER_ID);
    const general = environment.categories.docs[0]._id.toString();
    for (const category of [otherUsersPersonal, general]) {
      await environment.purchaseIn(
        category,
        '2026-10-12',
        100_000,
        OTHER_USER_ID,
      );
      await environment.purchaseIn(
        category,
        '2026-11-12',
        900_000,
        OTHER_USER_ID,
      );
    }

    const body = await fetch();

    expect(codesOf(body)).toEqual(['GOAL_MET']);
    expect(body.recommendations[0].data).toEqual({
      goalAmount: 250_000,
      monthSavings: 300_000,
      surplus: 50_000,
    });
  });

  const threshold: Array<[string, number, boolean]> = [
    ['exactamente 30 % dispara', 160_000, true],
    ['un peso por debajo de 30 % no dispara', 159_999, false],
  ];

  it.each(threshold)(
    'CA-RF46-72 el umbral del 30 por ciento es exacto con gasto de las dos fuentes: %s',
    async (_case, novemberPurchase, spikes) => {
      seedBaseMonthWithCategories(environment);
      await fixedGoal(250_000);
      const home = environment.category('Hogar');
      await environment.purchaseIn(home, '2026-10-10', 200_000);
      environment.expenseIn(home, '2026-11-12', 100_000);
      await environment.purchaseIn(home, '2026-11-13', novemberPurchase);
      // Un ingreso adicional del monto del egreso deja el ahorro del mes en 300.000.
      environment.income('2026-11-12', 100_000);

      const body = await fetch();

      if (spikes) {
        const notice = recommendation(body, 'CATEGORY_SPIKE');
        expect(notice?.data).toMatchObject({
          name: 'Hogar',
          monthSpending: 260_000,
          previousMonthSpending: 200_000,
        });
        near(notice?.data.increase, 60_000);
        near(notice?.data.increasePercentage, 30);
      } else {
        expect(codesOf(body)).toEqual(['GOAL_MET']);
      }
    },
  );

  type Category = [
    name: string,
    source: 'compra' | 'egreso',
    previous: number,
    actual: number,
  ];
  const ties: Array<[string, Category[], string]> = [
    [
      'mayor gasto del mes, contando compras',
      [
        ['Salud', 'compra', 300_000, 400_000],
        ['Ocio', 'egreso', 100_000, 200_000],
      ],
      'Salud',
    ],
    [
      'mayor gasto del mes (creadas al revés)',
      [
        ['Ocio', 'egreso', 100_000, 200_000],
        ['Salud', 'compra', 300_000, 400_000],
      ],
      'Salud',
    ],
    [
      'mismo gasto: nombre primero',
      [
        ['Ocio', 'compra', 100_000, 200_000],
        ['Alimentación', 'egreso', 100_000, 200_000],
      ],
      'Alimentación',
    ],
    [
      'mismo gasto: nombre primero (creadas al revés)',
      [
        ['Alimentación', 'egreso', 100_000, 200_000],
        ['Ocio', 'compra', 100_000, 200_000],
      ],
      'Alimentación',
    ],
  ];

  it.each(ties)(
    'CA-RF46-73 con empate en pesos el gasto del mes incluye las compras: %s',
    async (_case, categories, winner) => {
      environment.income('2026-11-01', 3_000_000);
      await fixedGoal(250_000);
      for (const [name, source, previous, actual] of categories) {
        const id = environment.category(name);
        for (const [date, amount] of [
          ['2026-10-12', previous],
          ['2026-11-12', actual],
        ] as const) {
          if (source === 'compra')
            await environment.purchaseIn(id, date, amount);
          else environment.expenseIn(id, date, amount);
        }
      }

      for (let time = 0; time < 3; time++) {
        const body = await fetch();
        expect(spikedOnes(body)).toHaveLength(1);
        expect(spikedOnes(body)[0].data.name).toBe(winner);
      }
    },
  );
});
