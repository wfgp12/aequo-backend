import {
  near,
  type Doc,
  OTHER_USER_ID,
  useTrendEnvironment,
} from '../../test/reports/trend-harness.js';

/**
 * Evolución del balance mes a mes (RF-19, paquete 3.1.3): `GET /reports/trend`. Integración con el guard de sesión
 * real y MongoDB simulado. Criterios en `criterios/03-reportes-comparacion-evolucion.md` (CA-RF19-01 a CA-RF19-17).
 */
describe('GET /reports/trend (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useTrendEnvironment();

  /** Los meses de la serie, en el orden en que llegan. */
  const months = (body: Doc) => body.points.map((point: Doc) => point.period);
  const balances = (body: Doc) =>
    body.points.map((point: Doc) => point.balance);

  describe('la serie: un punto por mes del rango', () => {
    it('CA-RF19-01 un punto por mes del rango, con los meses vacíos en cero', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.trend();

      expect(status).toBe(200);
      expect(body.from).toBe('2026-07');
      expect(body.to).toBe('2026-10');
      expect(months(body)).toEqual([
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
      ]);
      expect(body.points[0].balance).toBe(2_000_000);
      expect(body.points[1].balance).toBe(0);
      near(body.points[2].balance, 1_780_197.87);
      expect(body.points[3].balance).toBe(1_245_300);
    });

    it('CA-RF19-02 un solo mes', async () => {
      environment.income('2026-10-05', 500_000);

      const { status, body } = await environment.trend();

      expect(status).toBe(200);
      expect(body.from).toBe('2026-10');
      expect(body.to).toBe('2026-10');
      expect(body.points).toEqual([{ period: '2026-10', balance: 500_000 }]);
    });

    it('CA-RF19-03 un balance negativo no se trunca', async () => {
      environment.income('2026-10-05', 100_000);
      environment.expense('2026-10-06', 350_000);

      const { body } = await environment.trend();

      expect(body.points).toEqual([{ period: '2026-10', balance: -250_000 }]);
    });

    it('CA-RF19-04 la serie cruza el cambio de año', async () => {
      environment.income('2026-11-10', 1000);
      environment.income('2027-02-10', 2000);

      const { status, body } = await environment.trend();

      expect(status).toBe(200);
      expect(months(body)).toEqual([
        '2026-11',
        '2026-12',
        '2027-01',
        '2027-02',
      ]);
      expect(balances(body)).toEqual([1000, 0, 0, 2000]);
    });
  });

  describe('el rango', () => {
    it('CA-RF19-05 un rango explícito más amplio que los datos rellena los extremos con cero', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.trend(
        'from=2026-05&to=2026-11',
      );

      expect(status).toBe(200);
      expect(body.from).toBe('2026-05');
      expect(body.to).toBe('2026-11');
      expect(months(body)).toEqual([
        '2026-05',
        '2026-06',
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
        '2026-11',
      ]);
      expect([0, 1, 3, 6].map((i) => body.points[i].balance)).toEqual([
        0, 0, 0, 0,
      ]);
      expect(body.points[2].balance).toBe(2_000_000);
      expect(body.points[5].balance).toBe(1_245_300);
    });

    it('CA-RF19-06 con un extremo abierto, se toma el primer o el último mes con movimientos', async () => {
      environment.seedBaseData();

      const onlyFrom = await environment.trend('from=2026-09');
      const onlyTo = await environment.trend('to=2026-08');

      expect(onlyFrom.status).toBe(200);
      expect(months(onlyFrom.body)).toEqual(['2026-09', '2026-10']);
      expect([onlyFrom.body.from, onlyFrom.body.to]).toEqual([
        '2026-09',
        '2026-10',
      ]);
      expect(onlyTo.status).toBe(200);
      expect(months(onlyTo.body)).toEqual(['2026-07', '2026-08']);
      expect([onlyTo.body.from, onlyTo.body.to]).toEqual([
        '2026-07',
        '2026-08',
      ]);
    });

    it('CA-RF19-07 un rango sin movimientos es un estado vacío, no un error', async () => {
      environment.seedBaseData();

      const after = await environment.trend('from=2026-11&to=2026-12');
      const before = await environment.trend('from=2025-01&to=2025-06');

      expect(after.status).toBe(200);
      expect(after.body).toEqual({
        from: '2026-11',
        to: '2026-12',
        points: [],
      });
      expect(before.status).toBe(200);
      expect(before.body).toEqual({
        from: '2025-01',
        to: '2025-06',
        points: [],
      });
    });

    it('CA-RF19-08 un usuario sin movimientos recibe una serie vacía', async () => {
      environment.seedBaseData(OTHER_USER_ID);

      const { status, body } = await environment.trend();

      expect(status).toBe(200);
      expect(body).toEqual({ from: null, to: null, points: [] });
    });

    it('CA-RF19-09 el mes actual no se agrega a la serie, con o sin X-Time-Zone', async () => {
      environment.todayIs('2026-11-15T12:00:00.000Z');
      environment.seedBaseData();

      const withTimeZone = await environment.trend('', {
        timeZone: 'America/Bogota',
      });
      const noTimeZone = await environment.trend();

      for (const { status, body } of [withTimeZone, noTimeZone]) {
        expect(status).toBe(200);
        expect(body.to).toBe('2026-10');
        expect(months(body)).toEqual([
          '2026-07',
          '2026-08',
          '2026-09',
          '2026-10',
        ]);
      }
    });
  });

  describe('las cifras', () => {
    it('CA-RF19-10 el balance de cada mes coincide con el resumen del mes (ADR-014)', async () => {
      environment.seedBaseData();

      const { body } = await environment.trend();

      expect(body.points).toHaveLength(4);
      for (const point of body.points) {
        const summary = await environment.period(`month=${point.period}`);
        expect(summary.status).toBe(200);
        near(point.balance, summary.body.balance);
      }
      // El pago de tarjeta y el abono restan; el préstamo no suma.
      near(body.points[2].balance, 3_000_000 - 900_000 - 119_802.13 - 200_000);
    });

    it('CA-RF19-11 los meses se separan por el día calendario', async () => {
      for (const date of [
        '2026-08-31',
        '2026-09-01',
        '2028-02-29',
        '2028-03-01',
      ])
        environment.income(date, 1000);

      const regular = await environment.trend('from=2026-08&to=2026-09');
      const leap = await environment.trend('from=2028-02&to=2028-03');

      expect(regular.body.points).toEqual([
        { period: '2026-08', balance: 1000 },
        { period: '2026-09', balance: 1000 },
      ]);
      expect(leap.body.points).toEqual([
        { period: '2028-02', balance: 1000 },
        { period: '2028-03', balance: 1000 },
      ]);
    });

    it('CA-RF19-12 precisión completa, sin redondear', async () => {
      environment.income('2026-10-01', 1000);
      environment.expense('2026-10-02', 100.1);
      environment.expense('2026-10-03', 200.2);

      const { body } = await environment.trend();

      expect(body.points).toHaveLength(1);
      near(body.points[0].balance, 699.7);
      expect(Number.isInteger(body.points[0].balance)).toBe(false);
    });
  });

  describe('validación y alcance', () => {
    it('CA-RF19-13 desde posterior a hasta responde 400 con el mensaje de /reports/period', async () => {
      const { status, body } = await environment.trend(
        'from=2026-10&to=2026-09',
      );

      expect(status).toBe(400);
      expect(body.message).toContain('from no puede ser posterior a to');
    });

    it.each(['2026-13', '2026-00', '2026-9', 'octubre', '2026-10-01'])(
      'CA-RF19-13 un desde con formato inválido (%s) responde 400 con un mensaje que empieza por desde',
      async (value) => {
        const { status, body } = await environment.trend(`from=${value}`);

        expect(status).toBe(400);
        expect(body.message.some((m: string) => m.startsWith('from'))).toBe(
          true,
        );
      },
    );

    it.each(['2026-13', '2026-9', 'octubre', '2026-10-01'])(
      'CA-RF19-13 un hasta con formato inválido (%s) responde 400 con un mensaje que empieza por hasta',
      async (value) => {
        const { status, body } = await environment.trend(`to=${value}`);

        expect(status).toBe(400);
        expect(body.message.some((m: string) => m.startsWith('to'))).toBe(true);
      },
    );

    it('CA-RF19-13 un rango de 121 meses responde 400 y uno de 120 meses responde 200', async () => {
      environment.income('2026-10-01', 1000);

      const long = await environment.trend('from=2016-12&to=2026-12');
      const limit = await environment.trend('from=2017-01&to=2026-12');

      expect(long.status).toBe(400);
      expect(
        long.body.message.some((m: string) =>
          m.startsWith('el rango no puede abarcar más de 120 meses'),
        ),
      ).toBe(true);
      expect(limit.status).toBe(200);
      expect(limit.body.points).toHaveLength(120);
    });

    it('CA-RF19-13 con extremos abiertos, un rango efectivo de más de 120 meses también responde 400', async () => {
      environment.income('2010-01-10', 1000);
      environment.income('2026-10-10', 1000);

      const { status, body } = await environment.trend();

      expect(status).toBe(400);
      expect(
        body.message.some((m: string) =>
          m.startsWith('el rango no puede abarcar más de 120 meses'),
        ),
      ).toBe(true);
    });

    it.each(['month=2026-10', 'medida=balance', 'foo=1'])(
      'CA-RF19-13 el parámetro desconocido %s responde 400',
      async (query) => {
        const { status } = await environment.trend(query);

        expect(status).toBe(400);
      },
    );

    it('CA-RF19-14 solo cuenta lo del usuario de la sesión', async () => {
      environment.seedBaseData();
      const another = OTHER_USER_ID;
      environment.income('2026-05-10', 9_000_000, another);
      environment.income('2026-09-10', 9_000_000, another);
      environment.expense('2026-12-10', 9_000_000, another);

      const { status, body } = await environment.trend();

      expect(status).toBe(200);
      expect(body.from).toBe('2026-07');
      expect(body.to).toBe('2026-10');
      expect(months(body)).toEqual([
        '2026-07',
        '2026-08',
        '2026-09',
        '2026-10',
      ]);
      expect(body.points[0].balance).toBe(2_000_000);
      near(body.points[2].balance, 1_780_197.87);
    });

    it('CA-RF19-15 los cambios se reflejan al consultar, sin datos guardados que se queden viejos', async () => {
      environment.income('2026-10-05', 100_000);
      const before = await environment.trend();

      const expense = await environment.createViaApi({
        type: 'EXPENSE',
        amount: 30_000,
        date: '2026-10-10',
        categoryId: environment.expenseCategory._id.toString(),
        paymentMethod: 'CASH',
      });
      const afterCreate = await environment.trend();

      await environment.updateViaApi(expense.body.id, { amount: 40_000 });
      const afterUpdate = await environment.trend();

      await environment.createViaApi({
        type: 'INCOME',
        amount: 5000,
        date: '2026-12-10',
        categoryId: environment.incomeCategory._id.toString(),
        paymentMethod: 'CASH',
      });
      const afterIncome = await environment.trend();

      expect(expense.status).toBe(201);
      expect(before.body.points).toEqual([
        { period: '2026-10', balance: 100_000 },
      ]);
      expect(afterCreate.body.points).toEqual([
        { period: '2026-10', balance: 70_000 },
      ]);
      expect(afterUpdate.body.points).toEqual([
        { period: '2026-10', balance: 60_000 },
      ]);
      expect(afterIncome.body.points).toEqual([
        { period: '2026-10', balance: 60_000 },
        { period: '2026-11', balance: 0 },
        { period: '2026-12', balance: 5000 },
      ]);
    });

    it('CA-RF19-16 sin sesión válida responde 401', async () => {
      const noToken = await environment.trend('', { token: null });
      const invalid = await environment.trend('', {
        token: 'token-manipulado',
      });

      expect(noToken.status).toBe(401);
      expect(invalid.status).toBe(401);
    });

    it('CA-RF19-17 la respuesta tiene exactamente las propiedades acordadas, con sus tipos', async () => {
      environment.seedBaseData();

      const { status, body } = await environment.trend();
      const empty = await environment.trend('from=2020-01&to=2020-02');

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(['from', 'points', 'to']);
      expect(body.from).toMatch(/^\d{4}-\d{2}$/);
      expect(body.to).toMatch(/^\d{4}-\d{2}$/);
      for (const point of body.points) {
        expect(Object.keys(point).sort()).toEqual(['balance', 'period']);
        expect(point.period).toMatch(/^\d{4}-\d{2}$/);
        expect(typeof point.balance).toBe('number');
      }
      expect(Object.keys(empty.body).sort()).toEqual(['from', 'points', 'to']);
    });
  });
});
