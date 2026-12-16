import {
  near,
  type Doc,
  OTHER_USER_ID,
  useTrendEnvironment,
} from '../../test/reports/trend-harness.js';

/**
 * Compras con tarjeta en la comparación entre periodos (paquete 3.1.5, decisión F1 (R)): `GET /reports/comparison`.
 * `type=category` suma las compras por su categoría y cuenta como «mes con movimientos» un mes que solo tiene compras;
 * `balance`, `income-expenses`, `GET /reports/trend` y `GET /reports/period` no cambian (una compra no es una
 * transacción: el balance lo afecta el pago de la tarjeta, ADR-014). Criterios en `criteria/03-reports.md`, paquete 3.1.5
 * (CA-RF16-07 modificado, CA-RF16-09 a 18, CA-RF15-17 a 20, CA-RF19-18 y CA-RF20-13). Los «datos base» son los de
 * `criteria/03-reports-comparison-trend.md`.
 */
describe('Compras con tarjeta en reportes por meses (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useTrendEnvironment();

  const months = (body: Doc) => body.periods.map((p: Doc) => p.period);
  const entries = (period: Doc) =>
    period.categories.map((c: Doc) => [c.name, c.total, c.percentage]);
  const beginsWith = (body: Doc, text: string) =>
    body.message.some((m: string) => m.startsWith(text));

  describe('RF-16 tipo categoria con compras', () => {
    it('CA-RF16-09 tipo=category incluye las compras de cada mes y no cuenta los avances', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-09-12', 100_000, environment.food);
      await environment.purchase('2026-10-20', 1_254_700, environment.home);
      await environment.cashAdvance('2026-07-03', 500_000);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(months(body)).toEqual(['2026-07', '2026-09', '2026-10']);
      const [july, september, october] = body.periods;
      expect(july.total).toBe(1_000_000);
      expect(entries(july)).toEqual([['Hogar', 1_000_000, 100]]);
      expect(september.total).toBe(1_000_000);
      expect(entries(september)).toEqual([
        ['Alimentación', 700_000, 70],
        ['Transporte', 300_000, 30],
      ]);
      expect(october.total).toBe(2_509_400);
      expect(entries(october)).toEqual([
        ['Alimentación', 1_254_700, 50],
        ['Hogar', 1_254_700, 50],
      ]);
    });

    it('CA-RF16-10 las cifras de cada mes coinciden con GET /reports/categories del mes', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-09-12', 100_000, environment.food);
      await environment.purchase('2026-10-20', 1_254_700, environment.home);
      await environment.cashAdvance('2026-07-03', 500_000);

      const comparison = await environment.comparison('type=category');

      expect(months(comparison.body)).toEqual([
        '2026-07',
        '2026-09',
        '2026-10',
      ]);
      for (const [i, month] of ['2026-07', '2026-09', '2026-10'].entries()) {
        const report = (await environment.categoriesReport(`month=${month}`))
          .body;
        const ofPeriod = comparison.body.periods[i];

        near(ofPeriod.total, report.total);
        expect(
          ofPeriod.categories.map((c: Doc) => [c.categoryId, c.name]),
        ).toEqual(report.categories.map((c: Doc) => [c.categoryId, c.name]));
        for (const [j, c] of ofPeriod.categories.entries()) {
          near(c.total, report.categories[j].total);
          near(c.percentage, report.categories[j].percentage);
        }
      }
      // Con compras, el total por categoría de octubre ya no es el `expenses` del resumen.
      expect(comparison.body.periods[2].total).toBeGreaterThan(
        (await environment.period('month=2026-10')).body.expenses,
      );
    });

    it('CA-RF16-12 un mes cuyo único movimiento es un avance aparece vacío, sin la categoría de respaldo', async () => {
      environment.income('2026-10-05', 100_000);
      await environment.cashAdvance('2026-11-05', 500_000);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(body.periods).toEqual([
        { period: '2026-10', total: 0, categories: [] },
        { period: '2026-11', total: 0, categories: [] },
      ]);
    });

    it('CA-RF16-13 las compras de otro usuario no crean meses ni cifras', async () => {
      environment.seedBaseData();
      const otherUsersPersonal = environment.category(
        'Mascotas',
        'EXPENSE',
        OTHER_USER_ID,
      );
      await environment.purchase(
        '2026-05-10',
        9_000_000,
        environment.home,
        OTHER_USER_ID,
      );
      await environment.purchase(
        '2026-09-10',
        7_000_000,
        otherUsersPersonal,
        OTHER_USER_ID,
      );
      await environment.purchase(
        '2026-10-11',
        7_000_000,
        environment.home,
        OTHER_USER_ID,
      );

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(months(body)).toEqual(['2026-07', '2026-09', '2026-10']);
      expect(body.from).toBe('2026-07');
      expect(body.periods[1].total).toBe(900_000);
      expect(entries(body.periods[2])).toEqual([
        ['Alimentación', 1_254_700, 100],
      ]);
    });

    it('CA-RF16-14 una compra con categoría que no se encuentra va a «Sin categoría» en la comparación', async () => {
      await environment.purchase('2026-10-05', 30_000);
      environment.expense('2026-10-06', 70_000, undefined, environment.home);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(body.periods).toHaveLength(1);
      expect(body.periods[0].total).toBe(100_000);
      expect(
        body.periods[0].categories.map((c: Doc) => [
          c.categoryId,
          c.name,
          c.total,
        ]),
      ).toEqual([
        [environment.home._id.toString(), 'Hogar', 70_000],
        [null, 'Sin categoría', 30_000],
      ]);
    });
  });

  describe('RF-15 meses que solo tienen compras (decisión F1 (R))', () => {
    it('CA-RF15-17 un mes que solo tiene compras cuenta como mes con movimientos en tipo=category', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-08-15', 200_000, environment.home);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(months(body)).toEqual([
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
      ]);
      expect([body.from, body.to]).toEqual(['2026-07', '2026-10']);
      expect(body.periods[1].total).toBe(200_000);
      expect(entries(body.periods[1])).toEqual([['Hogar', 200_000, 100]]);
    });

    it('CA-RF15-18 los extremos abiertos incluyen los meses con solo compras', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-06-15', 200_000, environment.home);
      await environment.purchase('2026-12-10', 300_000, environment.home);

      const complete = await environment.comparison('type=category');
      const fromSeptember = await environment.comparison(
        'type=category&from=2026-09',
      );

      expect(complete.status).toBe(200);
      expect([complete.body.from, complete.body.to]).toEqual([
        '2026-06',
        '2026-12',
      ]);
      expect(months(complete.body)).toEqual([
        '2026-06',
        '2026-07',
        '2026-09',
        '2026-10',
        '2026-12',
      ]);
      expect(fromSeptember.status).toBe(200);
      expect([fromSeptember.body.from, fromSeptember.body.to]).toEqual([
        '2026-09',
        '2026-12',
      ]);
      expect(months(fromSeptember.body)).toEqual([
        '2026-09',
        '2026-10',
        '2026-12',
      ]);
    });

    it('CA-RF15-19 un usuario con solo compras: categoria las lista y los otros tipos siguen vacíos', async () => {
      await environment.purchase('2026-10-10', 300_000, environment.home);

      const category = await environment.comparison('type=category');
      const balance = await environment.comparison('type=balance');
      const incomeExpenses = await environment.comparison(
        'type=income-expenses',
      );

      expect(category.status).toBe(200);
      expect([category.body.from, category.body.to]).toEqual([
        '2026-10',
        '2026-10',
      ]);
      expect(category.body.periods).toHaveLength(1);
      expect(category.body.periods[0].period).toBe('2026-10');
      expect(category.body.periods[0].total).toBe(300_000);
      expect(entries(category.body.periods[0])).toEqual([
        ['Hogar', 300_000, 100],
      ]);
      expect(balance.body).toEqual({
        type: 'balance',
        from: null,
        to: null,
        periods: [],
      });
      expect(incomeExpenses.body).toEqual({
        type: 'income-expenses',
        from: null,
        to: null,
        periods: [],
      });
    });

    it('CA-RF16-11 un rango explícito con meses de solo compras', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-08-15', 200_000, environment.home);

      const august = await environment.comparison(
        'type=category&from=2026-08&to=2026-08',
      );
      const october = await environment.comparison(
        'type=category&from=2026-10&to=2026-10',
      );

      expect(august.status).toBe(200);
      expect(months(august.body)).toEqual(['2026-08']);
      expect(august.body.periods[0].total).toBe(200_000);
      expect(october.status).toBe(200);
      expect(months(october.body)).toEqual(['2026-10']);
    });

    it('CA-RF15-20 el tope de 120 meses considera los meses con solo compras', async () => {
      environment.seedBaseData();
      await environment.purchase('2016-01-15', 1000, environment.home);

      const category = await environment.comparison('type=category');
      const balance = await environment.comparison('type=balance');

      // De 2016-01 a 2026-10 hay 130 meses.
      expect(category.status).toBe(400);
      expect(
        beginsWith(category.body, 'el rango no puede abarcar más de 120 meses'),
      ).toBe(true);
      expect(balance.status).toBe(200);
      expect(months(balance.body)).toEqual(['2026-07', '2026-09', '2026-10']);
    });

    it('CA-RF16-15 los meses se separan por el día calendario también con compras', async () => {
      const dates = [
        '2026-08-31',
        '2026-09-01',
        '2026-12-31',
        '2027-01-01',
        '2028-02-29',
        '2028-03-01',
      ];
      for (const date of dates)
        await environment.purchase(date, 1000, environment.home);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(body.periods.map((p: Doc) => [p.period, p.total])).toEqual(
        ['2026-08', '2026-09', '2026-12', '2027-01', '2028-02', '2028-03'].map(
          (period) => [period, 1000],
        ),
      );
    });

    it('CA-RF16-16 los cambios en las compras se reflejan al consultar', async () => {
      environment.seedBaseData();
      const before = await environment.comparison('type=category');

      const purchase = await environment.purchase(
        '2026-11-15',
        200_000,
        environment.home,
      );
      const afterCreate = await environment.comparison('type=category');
      await environment.purchases.updateOne(
        { _id: purchase._id },
        { $set: { date: new Date('2026-10-15T00:00:00.000Z') } },
      );
      const afterMove = await environment.comparison('type=category');
      await environment.purchases.deleteOne({ _id: purchase._id });
      const afterDelete = await environment.comparison('type=category');

      expect(before.body.to).toBe('2026-10');
      expect(afterCreate.body.to).toBe('2026-11');
      expect(months(afterCreate.body)).toEqual([
        '2026-07',
        '2026-09',
        '2026-10',
        '2026-11',
      ]);
      expect(afterMove.body.to).toBe('2026-10');
      expect(months(afterMove.body)).toEqual(['2026-07', '2026-09', '2026-10']);
      near(afterMove.body.periods[2].total, 1_454_700);
      expect(afterDelete.body).toEqual(before.body);
    });

    it('CA-RF16-07 (modificado) cambiar el tipo no cambia los meses comparados, salvo los de solo compras en categoria', async () => {
      environment.seedBaseData();
      environment.income('2026-12-05', 100_000);
      await environment.purchase('2026-08-15', 200_000, environment.home);

      const [balance, incomeExpenses, category] = await Promise.all(
        ['balance', 'income-expenses', 'category'].map((type) =>
          environment.comparison(`type=${type}&from=2026-07&to=2026-12`),
        ),
      );

      for (const { status, body } of [balance, incomeExpenses, category]) {
        expect(status).toBe(200);
        expect([body.from, body.to]).toEqual(['2026-07', '2026-12']);
      }
      expect(months(balance.body)).toEqual([
        '2026-07',
        '2026-09',
        '2026-10',
        '2026-12',
      ]);
      expect(months(incomeExpenses.body)).toEqual(months(balance.body));
      expect(months(category.body)).toEqual([
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-12',
      ]);
    });
  });

  describe('Regresión: lo que no cambia con compras presentes', () => {
    it('CA-RF16-17 balance e income-expenses no cambian con compras presentes', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-10-20', 1_254_700, environment.home);
      await environment.purchase('2026-09-12', 100_000, environment.food);
      await environment.purchase('2026-08-15', 200_000, environment.home);

      const balance = await environment.comparison('type=balance');
      const incomeExpenses = await environment.comparison(
        'type=income-expenses',
      );

      expect(balance.status).toBe(200);
      expect([balance.body.from, balance.body.to]).toEqual([
        '2026-07',
        '2026-10',
      ]);
      expect(months(balance.body)).toEqual(['2026-07', '2026-09', '2026-10']);
      expect(balance.body.periods[0].balance).toBe(2_000_000);
      near(balance.body.periods[1].balance, 1_780_197.87);
      expect(balance.body.periods[2].balance).toBe(1_245_300);
      expect(incomeExpenses.status).toBe(200);
      expect(months(incomeExpenses.body)).toEqual([
        '2026-07',
        '2026-09',
        '2026-10',
      ]);
      expect(
        incomeExpenses.body.periods.map((p: Doc) => [
          p.period,
          p.income,
          p.expenses,
        ]),
      ).toEqual([
        ['2026-07', 3_000_000, 1_000_000],
        ['2026-09', 3_000_000, 900_000],
        ['2026-10', 2_500_000, 1_254_700],
      ]);
    });

    it('CA-RF16-18 la forma de la comparación no cambia con compras: ningún campo nuevo', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-10-20', 1_254_700, environment.home);
      await environment.purchase('2026-08-15', 200_000, environment.home);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual([
        'from',
        'periods',
        'to',
        'type',
      ]);
      expect(body.periods).toHaveLength(4);
      for (const period of body.periods) {
        expect(Object.keys(period).sort()).toEqual([
          'categories',
          'period',
          'total',
        ]);
        for (const entry of period.categories) {
          expect(Object.keys(entry).sort()).toEqual([
            'categoryId',
            'name',
            'percentage',
            'systemKey',
            'total',
          ]);
        }
      }
      // Y con compras, la distribución de octubre tiene dos entradas (Alimentación del egreso y Hogar de la compra).
      expect(entries(body.periods[3])).toEqual([
        ['Alimentación', 1_254_700, 50],
        ['Hogar', 1_254_700, 50],
      ]);
    });

    it('CA-RF19-18 la evolución no cambia con compras presentes', async () => {
      environment.seedBaseData();
      await environment.purchase('2026-10-20', 1_254_700, environment.home);
      await environment.purchase('2026-08-15', 200_000, environment.home);
      await environment.purchase('2026-12-10', 300_000, environment.home);

      const byDefault = await environment.trend();
      const extended = await environment.trend('from=2026-05&to=2026-11');

      expect(byDefault.status).toBe(200);
      // La compra de diciembre no extiende la serie; la de agosto no cambia su balance.
      expect([byDefault.body.from, byDefault.body.to]).toEqual([
        '2026-07',
        '2026-10',
      ]);
      expect(byDefault.body.points.map((p: Doc) => p.period)).toEqual([
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
      ]);
      expect(byDefault.body.points[0].balance).toBe(2_000_000);
      expect(byDefault.body.points[1].balance).toBe(0);
      near(byDefault.body.points[2].balance, 1_780_197.87);
      expect(byDefault.body.points[3].balance).toBe(1_245_300);
      expect(extended.status).toBe(200);
      expect(extended.body.points).toHaveLength(7);
      for (const [i, period] of [
        '2026-05',
        '2026-06',
        '2026-08',
        '2026-11',
      ].entries()) {
        const point = extended.body.points.find(
          (p: Doc) => p.period === period,
        );
        expect(point, `falta ${period} (${i})`).toBeDefined();
        expect(point.balance).toBe(0);
      }
    });

    it('CA-RF20-13 el resumen del periodo no cambia con compras presentes', async () => {
      environment.income('2026-10-01', 3_000_000);
      environment.expense('2026-10-05', 50_000, undefined, environment.home);
      await environment.purchase('2026-10-20', 1_254_700, environment.home);
      environment.cardPayment('2026-11-05', 119_802.13);

      const october = await environment.period('month=2026-10');
      const november = await environment.period('month=2026-11');

      const keys = [
        'debtPayments',
        'balance',
        'from',
        'availableMoney',
        'borrowedMoney',
        'expenses',
        'to',
        'income',
        'cardPayments',
      ].sort();
      expect(october.status).toBe(200);
      expect(Object.keys(october.body).sort()).toEqual(keys);
      expect(october.body.income).toBe(3_000_000);
      expect(october.body.expenses).toBe(50_000);
      expect(october.body.cardPayments).toBe(0);
      expect(october.body.debtPayments).toBe(0);
      expect(october.body.borrowedMoney).toBe(0);
      // La compra no afecta el balance el día de la compra.
      expect(october.body.balance).toBe(2_950_000);
      expect(october.body.availableMoney).toBe(2_950_000);
      expect(Object.keys(november.body).sort()).toEqual(keys);
      // Lo afecta el pago de la tarjeta.
      near(november.body.cardPayments, 119_802.13);
      near(november.body.balance, -119_802.13);
    });
  });
});
