import mongoose from 'mongoose';
import {
  near,
  type Doc,
  OTHER_USER_ID,
  USER_ID,
  useTrendEnvironment,
} from '../../test/reports/trend-harness.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * Compras con tarjeta en el gasto por categoría (paquete 3.1.5): `GET /reports/categories`. ADR-014: las compras de
 * `creditpurchases` cuentan por su categoría, por su valor completo y en el mes de su `date`; los avances, los pagos de
 * tarjeta y los abonos no. Integración con el guard de sesión real y MongoDB simulado. Criterios en
 * `criteria/03-reports.md`, paquete 3.1.5 (CA-RF18-16 a 31, CA-RF13-13 y CA-RF18-08 modificado).
 */
describe('GET /reports/categories con compras con tarjeta (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useTrendEnvironment();

  const october = () => environment.categoriesReport('month=2026-10');
  /** `[nombre, total, porcentaje]` de cada entrada, en el orden de la respuesta. */
  const summary = (body: Doc) =>
    body.categories.map((c: Doc) => [c.name, c.total, c.percentage]);

  it('CA-RF18-16 una compra suma por su categoría con su valor completo, no la cuota', async () => {
    await environment.purchase(
      '2026-10-10',
      1_254_700,
      environment.home,
      undefined,
      { installments: 12, appliedEffectiveAnnualRate: 0.2921 },
    );

    const { status, body } = await october();

    expect(status).toBe(200);
    expect(body.total).toBe(1_254_700);
    expect(body.categories).toEqual([
      {
        categoryId: environment.home._id.toString(),
        name: 'Hogar',
        systemKey: 'HOME',
        total: 1_254_700,
        percentage: 100,
      },
    ]);
    // Ni la cuota de referencia ni los intereses son gasto por categoría.
    expect(body.total).not.toBeCloseTo(119_802.13, 2);
  });

  it('CA-RF18-17 el gasto directo y las compras de la misma categoría son una sola entrada', async () => {
    const { food, transport } = environment;
    environment.expense('2026-10-05', 45_000, undefined, food);
    environment.expense('2026-10-06', 80_000, undefined, food);
    await environment.purchase('2026-10-07', 75_000, food);
    environment.expense('2026-10-08', 50_000, undefined, transport);

    const { body } = await october();

    expect(body.total).toBe(250_000);
    expect(body.categories).toHaveLength(2);
    expect(summary(body)).toEqual([
      ['Alimentación', 200_000, 80],
      ['Transporte', 50_000, 20],
    ]);
  });

  it('CA-RF18-18 el orden y los porcentajes consideran las dos fuentes', async () => {
    const health = environment.category('Salud');
    environment.expense('2026-10-05', 100_000, undefined, environment.home);
    await environment.purchase('2026-10-06', 300_000, health);
    await environment.purchase('2026-10-07', 100_000, environment.transport);

    const { body } = await october();

    expect(body.total).toBe(500_000);
    expect(summary(body)).toEqual([
      ['Salud', 300_000, 60],
      ['Hogar', 100_000, 20],
      ['Transporte', 100_000, 20],
    ]);
  });

  it('CA-RF18-19 varias compras, de varias tarjetas, se suman', async () => {
    await environment.purchase('2026-10-05', 40_000, environment.food);
    await environment.purchase('2026-10-06', 60_000, environment.food);
    await environment.purchase('2026-10-07', 100_000, environment.food);

    const { body } = await october();

    expect(
      new Set(environment.purchases.docs.map((c) => String(c.cardId))).size,
    ).toBeGreaterThan(1);
    expect(body.categories).toHaveLength(1);
    expect(summary(body)).toEqual([['Alimentación', 200_000, 100]]);
  });

  it('CA-RF18-20 un mes con solo compras responde con ellas', async () => {
    const health = environment.category('Salud');
    await environment.purchase('2026-10-05', 300_000, environment.home);
    await environment.purchase('2026-10-06', 100_000, health);

    const { status, body } = await october();

    expect(status).toBe(200);
    expect(environment.transactions.docs).toHaveLength(0);
    expect(body.total).toBe(400_000);
    expect(summary(body)).toEqual([
      ['Hogar', 300_000, 75],
      ['Salud', 100_000, 25],
    ]);
  });

  it('CA-RF18-21 los avances no cuentan: son dinero recibido, no gasto', async () => {
    await environment.cashAdvance('2026-10-04', 500_000);
    await environment.purchase('2026-10-05', 80_000, environment.home);
    await environment.cashAdvance('2026-11-04', 500_000);

    const withPurchase = await october();
    const onlyCashAdvance = await environment.categoriesReport('month=2026-11');

    expect(withPurchase.body.total).toBe(80_000);
    expect(summary(withPurchase.body)).toEqual([['Hogar', 80_000, 100]]);
    // La categoría de respaldo del avance no aparece en ningún caso.
    expect(
      withPurchase.body.categories.some(
        (c: Doc) => c.categoryId === environment.expenseCategory._id.toString(),
      ),
    ).toBe(false);
    expect(onlyCashAdvance.body.total).toBe(0);
    expect(onlyCashAdvance.body.categories).toEqual([]);
  });

  it('CA-RF18-22 el pago de la tarjeta y el abono siguen sin contar, y la compra no se cuenta dos veces', async () => {
    await environment.purchase('2026-10-10', 1_254_700, environment.home);
    environment.cardPayment('2026-10-12', 119_802.13);
    environment.debtPayment('2026-10-14', 200_000);
    environment.income('2026-10-01', 3_000_000);
    environment.borrowedMoney('2026-10-03', 1_000_000);
    environment.cardPayment('2026-11-05', 119_802.13);

    const ofMonth = await october();
    const next = await environment.categoriesReport('month=2026-11');

    expect(ofMonth.body.total).toBe(1_254_700);
    expect(summary(ofMonth.body)).toEqual([['Hogar', 1_254_700, 100]]);
    expect(next.body.total).toBe(0);
    expect(next.body.categories).toEqual([]);
  });

  it('CA-RF18-23 la compra cuenta en el mes de su fecha, no en el de firstPayment ni en el de cada cuota', async () => {
    await environment.purchase(
      '2026-11-10',
      1_200_000,
      environment.home,
      undefined,
      {
        installments: 12,
        firstPayment: new Date('2026-12-01T00:00:00.000Z'),
      },
    );

    const responses = await Promise.all(
      ['2026-10', '2026-11', '2026-12', '2027-01'].map((month) =>
        environment.categoriesReport(`month=${month}`),
      ),
    );

    expect(responses.map(({ body }) => body.total)).toEqual([
      0, 1_200_000, 0, 0,
    ]);
    expect(summary(responses[1].body)).toEqual([['Hogar', 1_200_000, 100]]);
    for (const i of [0, 2, 3]) expect(responses[i].body.categories).toEqual([]);
  });

  it('CA-RF18-24 una compra cuya categoría no se encuentra no se pierde', async () => {
    await environment.purchase('2026-10-05', 30_000);
    environment.expense('2026-10-06', 70_000, undefined, environment.home);

    const { status, body } = await october();

    expect(status).toBe(200);
    expect(body.total).toBe(100_000);
    expect(
      body.categories.map((c: Doc) => [c.categoryId, c.name, c.total]),
    ).toEqual([
      [environment.home._id.toString(), 'Hogar', 70_000],
      [null, 'Sin categoría', 30_000],
    ]);
  });

  it('CA-RF18-25 el gasto sin categoría de las dos fuentes es una sola entrada', async () => {
    await environment.purchase('2026-10-05', 20_000, { _id: new ObjectId() });
    environment.expense('2026-10-06', 10_000, undefined, {
      _id: new ObjectId(),
    });

    const { body } = await october();

    expect(body.total).toBe(30_000);
    expect(body.categories).toEqual([
      {
        categoryId: null,
        name: 'Sin categoría',
        systemKey: null,
        total: 30_000,
        percentage: 100,
      },
    ]);
  });

  it('CA-RF18-26 las compras de otro usuario no cuentan', async () => {
    const otherUsersPersonal = environment.category(
      'Mascotas',
      'EXPENSE',
      OTHER_USER_ID,
    );
    await environment.purchase(
      '2026-10-05',
      9_000_000,
      environment.home,
      OTHER_USER_ID,
    );
    await environment.purchase(
      '2026-10-06',
      7_000_000,
      otherUsersPersonal,
      OTHER_USER_ID,
    );
    await environment.purchase('2026-10-07', 50_000, environment.home, USER_ID);

    const { body } = await october();

    expect(body.total).toBe(50_000);
    expect(summary(body)).toEqual([['Hogar', 50_000, 100]]);
  });

  it('CA-RF18-27 los bordes del mes con compras: primer y último día, febrero bisiesto', async () => {
    for (const date of [
      '2026-08-31',
      '2026-09-01',
      '2026-09-30',
      '2026-10-01',
      '2028-02-29',
      '2028-03-01',
    ]) {
      await environment.purchase(date, 1000, environment.home);
    }

    const september = await environment.categoriesReport('month=2026-09');
    const leap = await environment.categoriesReport('month=2028-02');

    expect(september.body.from).toBe('2026-09-01');
    expect(september.body.to).toBe('2026-09-30');
    expect(september.body.total).toBe(2000);
    expect(leap.body.to).toBe('2028-02-29');
    expect(leap.body.total).toBe(1000);
  });

  it('CA-RF18-28 un rango desde/hasta con compras incluye ambos extremos', async () => {
    for (const date of [
      '2026-10-09',
      '2026-10-10',
      '2026-10-15',
      '2026-10-20',
      '2026-10-21',
    ]) {
      await environment.purchase(date, 1000, environment.home);
    }
    environment.expense('2026-10-20', 1000, undefined, environment.home);

    const range = await environment.categoriesReport(
      'from=2026-10-10&to=2026-10-20',
    );
    const oneDay = await environment.categoriesReport(
      'from=2026-10-15&to=2026-10-15',
    );

    expect(range.body.total).toBe(4000);
    expect(oneDay.body.total).toBe(1000);
  });

  it('CA-RF13-13 el mes actual por defecto, con compras, sigue la zona horaria', async () => {
    // En UTC es el 1 de noviembre de 2026, 01:00; en Bogotá, el 31 de octubre, 8:00 p. m.
    environment.todayIs('2026-11-01T01:00:00.000Z');
    await environment.purchase('2026-10-20', 10_000, environment.home);
    await environment.purchase('2026-11-05', 20_000, environment.home);

    const bogota = await environment.categoriesReport('', {
      timeZone: 'America/Bogota',
    });
    const utc = await environment.categoriesReport('');

    expect(bogota.body.from).toBe('2026-10-01');
    expect(bogota.body.total).toBe(10_000);
    expect(utc.body.from).toBe('2026-11-01');
    expect(utc.body.total).toBe(20_000);
  });

  it('CA-RF18-29 la precisión es completa con las dos fuentes, sin redondear', async () => {
    environment.expense('2026-10-05', 100.1, undefined, environment.food);
    await environment.purchase('2026-10-06', 200.2, environment.food);
    // Tres categorías de 100.000: una por compra, una por egreso y una mitad y mitad.
    await environment.purchase('2026-11-05', 100_000, environment.home);
    environment.expense('2026-11-06', 100_000, undefined, environment.food);
    await environment.purchase('2026-11-07', 50_000, environment.transport);
    environment.expense('2026-11-08', 50_000, undefined, environment.transport);

    const decimals = await october();
    const equal = await environment.categoriesReport('month=2026-11');

    expect(decimals.body.categories).toHaveLength(1);
    near(decimals.body.categories[0].total, 300.3);
    expect(Number.isInteger(decimals.body.categories[0].total)).toBe(false);
    expect(equal.body.categories).toHaveLength(3);
    for (const entry of equal.body.categories) {
      expect(entry.total).toBe(100_000);
      near(entry.percentage, 33.3333);
    }
    near(
      equal.body.categories.reduce(
        (sum: number, c: Doc) => sum + c.percentage,
        0,
      ),
      100,
    );
  });

  it('CA-RF18-31 la forma de la respuesta no cambia: ningún campo distingue la fuente', async () => {
    environment.expense('2026-10-05', 40_000, undefined, environment.home);
    await environment.purchase('2026-10-06', 60_000, environment.food);

    const { status, body } = await october();

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual([
      'categories',
      'from',
      'to',
      'total',
    ]);
    expect(body.categories).toHaveLength(2);
    for (const entry of body.categories) {
      expect(Object.keys(entry).sort()).toEqual([
        'categoryId',
        'name',
        'percentage',
        'systemKey',
        'total',
      ]);
      expect(typeof entry.categoryId).toBe('string');
    }
  });

  it('CA-RF18-08 (modificado) el total es la suma de las entradas y es egresos más las compras del mes', async () => {
    const pets = environment.category('Mascotas', 'EXPENSE', USER_ID);
    environment.expense('2026-10-05', 45_000, undefined, environment.food);
    environment.expense('2026-10-06', 80_000, undefined, environment.food);
    environment.expense(
      '2026-10-07',
      120_000.5,
      undefined,
      environment.transport,
    );
    environment.expense('2026-10-08', 30_000, undefined, pets);
    environment.income('2026-10-01', 3_000_000);
    environment.borrowedMoney('2026-10-10', 1_000_000);
    environment.cardPayment('2026-10-15', 119_802.13);
    environment.debtPayment('2026-10-18', 200_000);
    await environment.purchase('2026-10-09', 150_000, environment.home);
    await environment.purchase('2026-10-11', 25_000.25, environment.transport);
    await environment.cashAdvance('2026-10-12', 500_000);

    const byCategory = await october();
    const monthSummary = await environment.period('month=2026-10');

    const sum = byCategory.body.categories.reduce(
      (cumulative: number, c: Doc) => cumulative + c.total,
      0,
    );
    near(byCategory.body.total, sum);
    near(
      byCategory.body.total,
      monthSummary.body.expenses + 150_000 + 25_000.25,
    );
    // El resumen no incluye las compras: su `expenses` ya no es igual al total por categoría.
    near(monthSummary.body.expenses, 45_000 + 80_000 + 120_000.5 + 30_000);
    expect(byCategory.body.total).not.toBeCloseTo(
      monthSummary.body.expenses,
      2,
    );
    expect(Object.keys(monthSummary.body).sort()).toEqual([
      'availableMoney',
      'balance',
      'borrowedMoney',
      'cardPayments',
      'debtPayments',
      'expenses',
      'from',
      'income',
      'to',
    ]);
  });
});
