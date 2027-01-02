import mongoose from 'mongoose';
import {
  near,
  type Doc,
  OTHER_USER_ID,
  useTrendEnvironment,
} from '../../test/reports/trend-harness.js';

/**
 * Comparación entre periodos (RF-15 y RF-16, paquete 3.1.4): `GET /reports/comparison`. Integración con el guard de
 * sesión real y MongoDB simulado. Criterios en `criteria/03-reports-comparison-trend.md` (CA-RF15-01 a
 * CA-RF15-16 y CA-RF16-01 a CA-RF16-08). Los «datos base» son los de ese archivo.
 */
describe('GET /reports/comparison (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useTrendEnvironment();

  const TYPE_MESSAGE =
    'type debe ser uno de: balance, income-expenses, category, payment-method';
  const TYPES = ['balance', 'income-expenses', 'category'] as const;
  const BASE_MONTHS = ['2026-07', '2026-09', '2026-10'];

  const months = (body: Doc) => body.periods.map((p: Doc) => p.period);
  const beginsWith = (body: Doc, text: string) =>
    body.message.some((m: string) => m.startsWith(text));

  describe('RF-15 comparar entre todos los periodos con movimientos', () => {
    it('CA-RF15-01 sin parámetros: todos los meses con movimientos, del más antiguo al más reciente', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(200);
      expect(body.type).toBe('balance');
      expect(body.from).toBe('2026-07');
      expect(body.to).toBe('2026-10');
      expect(months(body)).toEqual(BASE_MONTHS);
      expect(body.periods[0].balance).toBe(2_000_000);
      near(body.periods[1].balance, 1_780_197.87);
      expect(body.periods[2].balance).toBe(1_245_300);
    });

    it('CA-RF15-02 un usuario sin movimientos recibe una lista vacía', async () => {
      environment.seedBaseData(OTHER_USER_ID);

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(200);
      expect(body).toEqual({
        type: 'balance',
        from: null,
        to: null,
        periods: [],
      });
    });

    it('CA-RF15-03 un solo mes con movimientos', async () => {
      environment.income('2026-10-05', 500_000);

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(200);
      expect(body.from).toBe('2026-10');
      expect(body.to).toBe('2026-10');
      expect(body.periods).toEqual([{ period: '2026-10', balance: 500_000 }]);
    });

    it('CA-RF15-04 un mes con cualquier clase de movimiento cuenta como mes con movimientos', async () => {
      environment.income('2026-10-05', 1000);
      environment.borrowedMoney('2026-11-08', 500_000);
      environment.cardPayment('2026-12-09', 100_000);

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(200);
      expect(body.periods).toEqual([
        { period: '2026-10', balance: 1000 },
        { period: '2026-11', balance: 0 },
        { period: '2026-12', balance: -100_000 },
      ]);
    });

    it('CA-RF15-05 un rango con ambos extremos incluidos', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.comparison(
        'type=balance&from=2026-09&to=2026-10',
      );

      expect(status).toBe(200);
      expect(body.from).toBe('2026-09');
      expect(body.to).toBe('2026-10');
      expect(months(body)).toEqual(['2026-09', '2026-10']);
    });

    it('CA-RF15-06 con un extremo abierto, se toma el primer o el último mes con movimientos', async () => {
      environment.seedBaseData();

      const onlyFrom = await environment.comparison(
        'type=balance&from=2026-09',
      );
      const onlyTo = await environment.comparison('type=balance&to=2026-09');

      expect(onlyFrom.status).toBe(200);
      expect(months(onlyFrom.body)).toEqual(['2026-09', '2026-10']);
      expect([onlyFrom.body.from, onlyFrom.body.to]).toEqual([
        '2026-09',
        '2026-10',
      ]);
      expect(onlyTo.status).toBe(200);
      expect(months(onlyTo.body)).toEqual(['2026-07', '2026-09']);
      expect([onlyTo.body.from, onlyTo.body.to]).toEqual([
        '2026-07',
        '2026-09',
      ]);
    });

    it('CA-RF15-07 un rango sin movimientos es una lista vacía, no un error', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.comparison(
        'type=balance&from=2026-11&to=2026-12',
      );

      expect(status).toBe(200);
      expect(body).toEqual({
        type: 'balance',
        from: '2026-11',
        to: '2026-12',
        periods: [],
      });
    });

    it('CA-RF15-08 los meses se separan por el día calendario', async () => {
      for (const date of [
        '2026-08-31',
        '2026-09-01',
        '2026-12-31',
        '2027-01-01',
        '2028-02-29',
        '2028-03-01',
      ]) {
        environment.income(date, 1000);
      }

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(200);
      expect(body.periods).toEqual(
        ['2026-08', '2026-09', '2026-12', '2027-01', '2028-02', '2028-03'].map(
          (period) => ({ period, balance: 1000 }),
        ),
      );
    });

    it('CA-RF15-09 desde posterior a hasta responde 400 con el mensaje de /reports/period', async () => {
      const { status, body } = await environment.comparison(
        'type=balance&from=2026-10&to=2026-09',
      );

      expect(status).toBe(400);
      expect(body.message).toContain('from no puede ser posterior a to');
    });

    it.each(['2026-13', '2026-00', '2026-9', 'octubre', '2026-10-01'])(
      'CA-RF15-09 un desde con formato inválido (%s) responde 400 con un mensaje que empieza por desde',
      async (value) => {
        const { status, body } = await environment.comparison(
          `type=balance&from=${value}`,
        );

        expect(status).toBe(400);
        expect(beginsWith(body, 'from')).toBe(true);
      },
    );

    it.each(['2026-13', '2026-00', '2026-9', 'octubre', '2026-10-01'])(
      'CA-RF15-09 un hasta con formato inválido (%s) responde 400 con un mensaje que empieza por hasta',
      async (value) => {
        const { status, body } = await environment.comparison(
          `type=balance&to=${value}`,
        );

        expect(status).toBe(400);
        expect(beginsWith(body, 'to')).toBe(true);
      },
    );

    it('CA-RF15-10 un rango de 121 meses responde 400 y uno de 120 meses responde 200', async () => {
      environment.income('2026-10-01', 1000);

      const long = await environment.comparison(
        'type=balance&from=2016-12&to=2026-12',
      );
      const limit = await environment.comparison(
        'type=balance&from=2017-01&to=2026-12',
      );

      expect(long.status).toBe(400);
      expect(
        beginsWith(long.body, 'el rango no puede abarcar más de 120 meses'),
      ).toBe(true);
      expect(limit.status).toBe(200);
      expect(limit.body.periods).toEqual([
        { period: '2026-10', balance: 1000 },
      ]);
    });

    it('CA-RF15-10 con extremos abiertos, un rango efectivo de más de 120 meses también responde 400', async () => {
      environment.income('2010-01-10', 1000);
      environment.income('2026-10-10', 1000);

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(400);
      expect(
        beginsWith(body, 'el rango no puede abarcar más de 120 meses'),
      ).toBe(true);
    });

    it.each(['month=2026-10', 'zona=UTC', 'foo=1'])(
      'CA-RF15-11 el parámetro desconocido %s responde 400',
      async (extra) => {
        const { status } = await environment.comparison(
          `type=balance&${extra}`,
        );

        expect(status).toBe(400);
      },
    );

    it.each(TYPES)(
      'CA-RF15-12 solo cuenta lo del usuario de la sesión (tipo %s)',
      async (type) => {
        environment.seedBaseData();
        const otherUsersPersonal = environment.category(
          'Mascotas',
          'EXPENSE',
          OTHER_USER_ID,
        );
        environment.income('2026-05-10', 9_000_000, OTHER_USER_ID);
        environment.income('2026-09-10', 9_000_000, OTHER_USER_ID);
        environment.expense(
          '2026-09-11',
          7_000_000,
          OTHER_USER_ID,
          otherUsersPersonal,
        );
        environment.expense(
          '2026-10-11',
          7_000_000,
          OTHER_USER_ID,
          environment.home,
        );

        const { status, body } = await environment.comparison(`type=${type}`);

        expect(status).toBe(200);
        expect(months(body)).toEqual(BASE_MONTHS);
        expect(body.from).toBe('2026-07');
        if (type === 'balance') near(body.periods[1].balance, 1_780_197.87);
        if (type === 'income-expenses') {
          expect(body.periods[1].income).toBe(3_000_000);
          expect(body.periods[1].expenses).toBe(900_000);
        }
        if (type === 'category') {
          expect(body.periods[1].total).toBe(900_000);
          expect(body.periods[1].categories.map((c: Doc) => c.name)).toEqual([
            'Alimentación',
            'Transporte',
          ]);
          expect(body.periods[2].categories.map((c: Doc) => c.name)).toEqual([
            'Alimentación',
          ]);
        }
      },
    );

    it('CA-RF15-13 las cifras de cada mes coinciden con los reportes del mes', async () => {
      environment.seedBaseData();
      const balance = await environment.comparison('type=balance');
      const incomeExpenses = await environment.comparison(
        'type=income-expenses',
      );
      const byCategory = await environment.comparison('type=category');

      expect(months(balance.body)).toEqual(BASE_MONTHS);
      for (const [i, month] of BASE_MONTHS.entries()) {
        const summary = (await environment.period(`month=${month}`)).body;
        const categories = (
          await environment.categoriesReport(`month=${month}`)
        ).body;

        near(balance.body.periods[i].balance, summary.balance);
        near(incomeExpenses.body.periods[i].income, summary.income);
        near(incomeExpenses.body.periods[i].expenses, summary.expenses);
        const ofPeriod = byCategory.body.periods[i];
        near(ofPeriod.total, categories.total);
        expect(
          ofPeriod.categories.map((c: Doc) => [c.categoryId, c.name]),
        ).toEqual(
          categories.categories.map((c: Doc) => [c.categoryId, c.name]),
        );
        for (const [j, c] of ofPeriod.categories.entries()) {
          near(c.total, categories.categories[j].total);
          near(c.percentage, categories.categories[j].percentage);
        }
      }
    });

    it('CA-RF15-14 precisión completa, sin redondear', async () => {
      environment.income('2026-10-01', 1000);
      environment.expense('2026-10-02', 100.1);
      environment.expense('2026-10-03', 200.2);

      const incomeExpenses = await environment.comparison(
        'type=income-expenses',
      );
      const balance = await environment.comparison('type=balance');

      expect(incomeExpenses.body.periods).toHaveLength(1);
      expect(incomeExpenses.body.periods[0].income).toBe(1000);
      near(incomeExpenses.body.periods[0].expenses, 300.3);
      expect(Number.isInteger(incomeExpenses.body.periods[0].expenses)).toBe(
        false,
      );
      near(balance.body.periods[0].balance, 699.7);
    });

    it('CA-RF15-15 los cambios se reflejan al consultar, sin datos guardados que se queden viejos', async () => {
      environment.expense('2026-10-05', 45_000);
      const before = await environment.comparison('type=balance');

      const income = await environment.createViaApi({
        type: 'INCOME',
        amount: 10_000,
        date: '2026-12-10',
        categoryId: environment.incomeCategory._id.toString(),
        paymentMethod: 'CASH',
      });
      const afterCreate = await environment.comparison('type=balance');

      await environment.deleteViaApi(income.body.id);
      const afterDelete = await environment.comparison('type=balance');

      expect(income.status).toBe(201);
      expect(before.body.periods).toEqual([
        { period: '2026-10', balance: -45_000 },
      ]);
      expect(afterCreate.body.to).toBe('2026-12');
      expect(afterCreate.body.periods).toEqual([
        { period: '2026-10', balance: -45_000 },
        { period: '2026-12', balance: 10_000 },
      ]);
      expect(afterDelete.body.to).toBe('2026-10');
      expect(afterDelete.body.periods).toEqual([
        { period: '2026-10', balance: -45_000 },
      ]);
    });

    it('CA-RF15-16 sin sesión válida responde 401', async () => {
      const noToken = await environment.comparison('type=balance', {
        token: null,
      });
      const invalid = await environment.comparison('type=balance', {
        token: 'token-manipulado',
      });

      expect(noToken.status).toBe(401);
      expect(invalid.status).toBe(401);
    });
  });

  describe('RF-16 tipo de dato de la comparación', () => {
    it('CA-RF16-01 tipo balance: periodo y balance, con las reglas de ADR-014', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.comparison('type=balance');

      expect(status).toBe(200);
      expect(body.type).toBe('balance');
      for (const period of body.periods)
        expect(Object.keys(period).sort()).toEqual(['balance', 'period']);
      expect(body.periods[0].balance).toBe(2_000_000);
      near(
        body.periods[1].balance,
        3_000_000 - 900_000 - 119_802.13 - 200_000,
      );
      expect(body.periods[2].balance).toBe(1_245_300);
    });

    it('CA-RF16-02 tipo income-expenses: ingreso y gasto propios de cada mes', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.comparison(
        'type=income-expenses',
      );

      expect(status).toBe(200);
      expect(body.type).toBe('income-expenses');
      for (const period of body.periods) {
        expect(Object.keys(period).sort()).toEqual([
          'expenses',
          'income',
          'period',
        ]);
      }
      expect(
        body.periods.map((p: Doc) => [p.period, p.income, p.expenses]),
      ).toEqual([
        ['2026-07', 3_000_000, 1_000_000],
        ['2026-09', 3_000_000, 900_000],
        ['2026-10', 2_500_000, 1_254_700],
      ]);
    });

    it('CA-RF16-03 tipo categoria: total y distribución de cada mes, como /reports/categories', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.comparison('type=category');
      const { home, food, transport } = environment;

      expect(status).toBe(200);
      expect(body.type).toBe('category');
      for (const period of body.periods)
        expect(Object.keys(period).sort()).toEqual([
          'categories',
          'period',
          'total',
        ]);
      const [july, september, october] = body.periods;
      expect(july.total).toBe(1_000_000);
      expect(july.categories).toEqual([
        {
          categoryId: home._id.toString(),
          name: 'Hogar',
          systemKey: 'HOME',
          total: 1_000_000,
          percentage: 100,
        },
      ]);
      expect(september.total).toBe(900_000);
      expect(
        september.categories.map((c: Doc) => [c.categoryId, c.name, c.total]),
      ).toEqual([
        [food._id.toString(), 'Alimentación', 600_000],
        [transport._id.toString(), 'Transporte', 300_000],
      ]);
      near(september.categories[0].percentage, 66.6667);
      near(september.categories[1].percentage, 33.3333);
      expect(october.total).toBe(1_254_700);
      expect(october.categories).toEqual([
        {
          categoryId: food._id.toString(),
          name: 'Alimentación',
          systemKey: 'FOOD',
          total: 1_254_700,
          percentage: 100,
        },
      ]);
    });

    it('CA-RF16-04 tipo categoria en un mes con movimientos pero sin gastos', async () => {
      environment.expense('2026-10-05', 1000, undefined, environment.home);
      environment.income('2026-11-05', 100_000);

      const { status, body } = await environment.comparison('type=category');

      expect(status).toBe(200);
      expect(body.periods[1]).toEqual({
        period: '2026-11',
        total: 0,
        categories: [],
      });
    });

    it('CA-RF16-05 tipo categoria: el gasto sin categoría encontrada no se pierde', async () => {
      environment.expense('2026-10-05', 70_000, undefined, environment.home);
      environment.expense('2026-10-06', 30_000, undefined, {
        _id: new mongoose.Types.ObjectId(),
      });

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

    it.each(['', 'type=', 'type=gastos', 'type=BALANCE', 'type=metodo-pago'])(
      'CA-RF16-06 el tipo faltante o no soportado (%j) responde 400 con el mensaje del tipo',
      async (query) => {
        environment.seedBaseData();

        const { status, body } = await environment.comparison(query);

        expect(status).toBe(400);
        expect(body.message).toContain(TYPE_MESSAGE);
      },
    );

    it('CA-RF16-07 cambiar el tipo no cambia los meses comparados', async () => {
      environment.seedBaseData();
      environment.income('2026-12-05', 100_000);

      const responses = await Promise.all(
        TYPES.map((type) =>
          environment.comparison(`type=${type}&from=2026-07&to=2026-12`),
        ),
      );

      for (const { status, body } of responses) {
        expect(status).toBe(200);
        expect(months(body)).toEqual([
          '2026-07',
          '2026-09',
          '2026-10',
          '2026-12',
        ]);
        expect([body.from, body.to]).toEqual(['2026-07', '2026-12']);
      }
    });

    it.each(TYPES)(
      'CA-RF16-08 la respuesta del tipo %s tiene exactamente las propiedades acordadas',
      async (type) => {
        environment.seedBaseData();

        const { status, body } = await environment.comparison(`type=${type}`);
        const empty = await environment.comparison(`type=${type}`, {
          token: environment.otherToken,
        });

        expect(status).toBe(200);
        expect(Object.keys(body).sort()).toEqual([
          'from',
          'periods',
          'to',
          'type',
        ]);
        expect(body.type).toBe(type);
        expect(body.from).toMatch(/^\d{4}-\d{2}$/);
        expect(body.to).toMatch(/^\d{4}-\d{2}$/);
        for (const period of body.periods) {
          expect(period.period).toMatch(/^\d{4}-\d{2}$/);
          for (const [key, value] of Object.entries(period)) {
            if (key !== 'period' && key !== 'categories')
              expect(typeof value).toBe('number');
          }
        }
        expect(empty.body).toEqual({ type, from: null, to: null, periods: [] });
      },
    );
  });
});
