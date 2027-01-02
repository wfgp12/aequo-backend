import mongoose from 'mongoose';
import {
  OTHER_USER_ID,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  about,
  baseOctober,
  cardSlice,
  paymentMethodsHelpers,
  slice,
} from '../../test/reports/payment-methods-scenario.js';

// Issue #132 (RF-16): `GET /reports/comparison?type=payment-method`. Criterios en
// `criteria/14-payment-method-report.md`.
describe('GET /reports/comparison?type=payment-method (integración)', () => {
  const environment = usePurchasesEnvironment();
  const {
    report,
    comparison,
    expense,
    income,
    purchase,
    debtPayment,
    seedComparison,
    readSpies,
  } = paymentMethodsHelpers(environment);

  const compare = async (query = '') => {
    const { status, body } = await comparison(query);
    expect(status).toBe(200);
    return body;
  };
  const byType = async (type: string) => {
    const { status, body } = await environment.comparison(`type=${type}`);
    expect(status).toBe(200);
    return body;
  };
  const months = (body: any) => body.periods.map((p: any) => p.period);
  const totals = (body: any) => body.periods.map((p: any) => p.total);

  it('CA-RF16-20 cada mes con su total y sus medios', async () => {
    const cards = await seedComparison();

    expect(await compare()).toEqual({
      type: 'payment-method',
      from: '2026-07',
      to: '2026-10',
      periods: [
        {
          period: '2026-07',
          total: about(100_000),
          paymentMethods: [slice('CASH', 100_000, 100)],
        },
        {
          period: '2026-09',
          total: about(400_000),
          paymentMethods: [
            slice('DEBIT', 300_000, 75),
            slice('CREDIT_CARD', 100_000, 25, [
              cardSlice(cards.visa, 'Visa', 100_000, 25),
            ]),
          ],
        },
        {
          period: '2026-10',
          total: about(2_700_000),
          paymentMethods: baseOctober(cards),
        },
      ],
    });
  });

  it('CA-RF16-21 cada mes coincide con la distribución del mes y solo difiere de category por los abonos', async () => {
    await seedComparison();

    const body = await compare();
    const categories = await byType('category');

    expect(months(body)).toEqual(['2026-07', '2026-09', '2026-10']);
    for (const { period, total, paymentMethods } of body.periods) {
      const single = await report(`month=${period}`);
      expect(single.status).toBe(200);
      expect({ total, paymentMethods }).toEqual({
        total: single.body.total,
        paymentMethods: single.body.paymentMethods,
      });
    }
    expect(totals(body)).toEqual([100_000, 400_000, 2_700_000].map(about));
    expect(totals(categories)).toEqual(
      [100_000, 400_000, 2_500_000].map(about),
    );
  });

  it('CA-RF16-22 aparecen los mismos meses que en category', async () => {
    const { visa } = await seedComparison();
    await purchase(visa, '2026-08-15', 200_000);
    await income('2026-11-10', 3_000_000);

    const body = await compare();
    const categories = await byType('category');

    const expected = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];
    expect(months(body)).toEqual(expected);
    expect(months(categories)).toEqual(expected);
    expect([body.from, body.to]).toEqual([categories.from, categories.to]);
    expect(totals(body)).toEqual(
      [100_000, 200_000, 400_000, 2_700_000, 0].map(about),
    );
    expect(totals(categories)).toEqual(
      [100_000, 200_000, 400_000, 2_500_000, 0].map(about),
    );
    expect(body.periods.at(-1).paymentMethods).toEqual([]);
  });

  it('CA-RF16-23 respeta el rango y el tope de 120 meses', async () => {
    await seedComparison();

    expect(months(await compare('from=2026-09&to=2026-10'))).toEqual([
      '2026-09',
      '2026-10',
    ]);
    expect(await compare('from=2026-11&to=2026-12')).toEqual({
      type: 'payment-method',
      from: '2026-11',
      to: '2026-12',
      periods: [],
    });

    const tooLong = await comparison('from=2016-12&to=2026-12');
    expect(tooLong.status).toBe(400);
    expect(tooLong.body.message).toContain(
      'el rango no puede abarcar más de 120 meses; envía from para acotarlo',
    );
  });

  it('CA-RF16-23 un usuario sin datos responde sin periodos ni extremos', async () => {
    expect(await compare()).toEqual({
      type: 'payment-method',
      from: null,
      to: null,
      periods: [],
    });
  });

  it.each(['', 'type=metodo-pago', 'type=PAYMENT-METHOD'])(
    'CA-RF16-24 el tipo faltante o no soportado (%j) responde 400 con el mensaje del tipo, sin consultar',
    async (query) => {
      const reads = readSpies();

      const { status, body } = await environment.comparison(query);

      expect(status).toBe(400);
      expect(body.message).toContain(
        'type debe ser uno de: balance, income-expenses, category, payment-method',
      );
      for (const read of reads) expect(read).not.toHaveBeenCalled();
    },
  );

  it('CA-RF16-25 los datos de otro usuario no crean meses ni cifras', async () => {
    await seedComparison();
    const before = await compare();
    const foreign = await environment.seedCard({ name: 'De B' }, OTHER_USER_ID);
    await expense('2026-05-10', 700_000, 'CASH', OTHER_USER_ID);
    await expense('2026-10-10', 900_000, 'DEBIT', OTHER_USER_ID);
    await purchase(foreign, '2026-05-11', 600_000, OTHER_USER_ID);
    await purchase(foreign, '2026-09-11', 800_000, OTHER_USER_ID);
    await debtPayment('2026-05-12', 500_000, 'DEBIT', OTHER_USER_ID);
    await debtPayment('2026-10-12', 400_000, 'CASH', OTHER_USER_ID);

    expect(await compare()).toEqual(before);
    expect(months(before)).not.toContain('2026-05');
  });

  it('CA-RF16-25 una compra propia con tarjeta ajena o inexistente va a «Sin tarjeta» sin el nombre ajeno', async () => {
    const foreign = await environment.seedCard(
      { name: 'Secreta' },
      OTHER_USER_ID,
    );
    await purchase(foreign, '2026-10-05', 20_000);
    await purchase(String(new mongoose.Types.ObjectId()), '2026-10-06', 30_000);

    const body = await compare();

    expect(body.periods).toEqual([
      {
        period: '2026-10',
        total: about(50_000),
        paymentMethods: [
          slice('CREDIT_CARD', 50_000, 100, [
            cardSlice(null, 'Sin tarjeta', 50_000, 100),
          ]),
        ],
      },
    ]);
    expect(JSON.stringify(body)).not.toContain('Secreta');
    expect(JSON.stringify(body)).not.toContain(foreign);
  });

  it('CA-RF16-26 forma estable y los otros tres tipos no cambian', async () => {
    await seedComparison();

    const body = await compare();
    const balance = await byType('balance');
    const incomeExpenses = await byType('income-expenses');
    const category = await byType('category');

    const expected = ['2026-07', '2026-09', '2026-10'];
    for (const result of [body, balance, incomeExpenses, category])
      expect(months(result)).toEqual(expected);
    expect(totals(body)).toEqual([100_000, 400_000, 2_700_000].map(about));
    for (const period of body.periods)
      expect(Object.keys(period).sort()).toEqual([
        'paymentMethods',
        'period',
        'total',
      ]);
    expect(balance.periods).toEqual([
      { period: '2026-07', balance: about(-100_000) },
      { period: '2026-09', balance: about(-300_000) },
      { period: '2026-10', balance: about(1_934_897.87) },
    ]);
    expect(incomeExpenses.periods).toEqual([
      { period: '2026-07', income: 0, expenses: about(100_000) },
      { period: '2026-09', income: 0, expenses: about(300_000) },
      { period: '2026-10', income: about(3_000_000), expenses: about(745_300) },
    ]);
    expect(totals(category)).toEqual([100_000, 400_000, 2_500_000].map(about));
    for (const period of category.periods)
      expect(Object.keys(period).sort()).toEqual([
        'categories',
        'period',
        'total',
      ]);
  });

  it('CA-RF16-29 un mes con solo un abono aparece, con total 0 en category', async () => {
    await debtPayment('2026-11-10', 150_000, 'DEBIT');

    const body = await compare();
    const categories = await byType('category');

    expect(body.periods).toEqual([
      {
        period: '2026-11',
        total: about(150_000),
        paymentMethods: [slice('DEBIT', 150_000, 100)],
      },
    ]);
    expect(categories.periods).toEqual([
      { period: '2026-11', total: 0, categories: [] },
    ]);
  });

  it('CA-RF16-28 un usuario solo con compras ve su mes', async () => {
    const visa = await environment.seedCard();
    await purchase(visa, '2026-10-10', 300_000);

    expect(await compare()).toEqual({
      type: 'payment-method',
      from: '2026-10',
      to: '2026-10',
      periods: [
        {
          period: '2026-10',
          total: about(300_000),
          paymentMethods: [
            slice('CREDIT_CARD', 300_000, 100, [
              cardSlice(visa, 'Visa', 300_000, 100),
            ]),
          ],
        },
      ],
    });
  });
});
