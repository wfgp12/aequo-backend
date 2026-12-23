import { useIndicatorsEnvironment } from '../../test/indicators/indicators-harness.js';
import {
  BOUNDARY_RANGE,
  expectRange,
  figuresOf,
  OTHER_USER_ID,
  RANGE_R,
  rangeEmpty,
  rangeRequest,
  readRange,
  seedBoundaryDays,
  seedRangeData,
  WORKED_EXAMPLE,
} from '../../test/indicators/indicators-range-harness.js';

// Issue #106 (RF-43): la consulta de `GET /indicators` con `from` y `to` (validación con los mismos mensajes que
// `GET /reports/period`), la zona horaria, el tope de 120 meses (D13 c), la sesión, los usuarios aislados y que leer no
// escriba nada. Casos CA-RF43-45 a 47, 49 a 51 y 56.
describe('Indicadores: consulta del rango (integración)', () => {
  const e = useIndicatorsEnvironment();

  /** Lo que respondió `GET /reports/period` a la misma consulta: el oráculo de los mensajes de validación. */
  const reportsAnswer = async (query: string) => {
    const response = await e.send('get', `/reports/period${query}`);
    return { status: response.status, message: response.body.message };
  };

  describe('from o to inválidos: formato, fecha real y orden', () => {
    const invalid: [string, string, (string | string[])?][] = [
      ['from con formato día-mes-año', '?from=20-10-2026&to=2026-10-31', 'from debe tener el formato YYYY-MM-DD'],
      ['to con un día sin cero', '?from=2026-10-01&to=2026-1-31', 'to debe tener el formato YYYY-MM-DD'],
      ['from solo con año y mes', '?from=2026-10&to=2026-10-31', 'from debe tener el formato YYYY-MM-DD'],
      ['from con un 30 de febrero', '?from=2026-02-30&to=2026-03-01', 'from debe ser una fecha real del calendario (YYYY-MM-DD)'],
      ['from con un 29 de febrero de un año no bisiesto', '?from=2027-02-29&to=2027-03-01', 'from debe ser una fecha real del calendario (YYYY-MM-DD)'],
      ['to con el mes 13', '?from=2026-10-01&to=2026-13-01', 'to debe ser una fecha real del calendario (YYYY-MM-DD)'],
      [
        'from vacío',
        '?from=&to=2026-10-31',
        ['from debe tener el formato YYYY-MM-DD', 'from debe ser una fecha real del calendario (YYYY-MM-DD)'],
      ],
      [
        'from y to con texto',
        '?from=abc&to=abc',
        [
          'from debe tener el formato YYYY-MM-DD',
          'from debe ser una fecha real del calendario (YYYY-MM-DD)',
          'to debe tener el formato YYYY-MM-DD',
          'to debe ser una fecha real del calendario (YYYY-MM-DD)',
        ],
      ],
      ['from posterior a to', '?from=2026-10-20&to=2026-10-10', 'from no puede ser posterior a to'],
    ];

    it.each(invalid)('CA-RF43-45 %s responde 400 VALIDATION_ERROR con message en arreglo, como GET /reports/period', async (_name, query, text) => {
      await seedRangeData(e);
      const before = e.counts();

      const response = await e.indicatorsQuery(query);

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
      for (const fixed of [text ?? []].flat()) expect(response.body.message).toContain(fixed);
      // Los mismos mensajes que da el reporte para la misma consulta (el orden no importa: opción B aprobada el 2026-12-22).
      const reports = await reportsAnswer(query);
      expect(reports.status).toBe(400);
      expect([...response.body.message].sort()).toEqual([...reports.message].sort());
      expect(e.counts()).toEqual(before);
    });

    it.each([
      ['un solo día', '2026-10-10', '2026-10-10'],
      ['octubre completo', '2026-10-01', '2026-10-31'],
    ])('CA-RF43-45 %s es un rango válido', async (_name, from, to) => {
      const response = await rangeRequest(e, from, to);

      expect(response.status, JSON.stringify(response.body)).toBe(200);
    });
  });

  describe('from y to van juntos, no se mezclan con month y los parámetros desconocidos se rechazan', () => {
    const oneRule: [string, string, string][] = [
      ['solo from', '?from=2026-10-01', 'from y to deben enviarse juntos'],
      ['solo to', '?to=2026-10-31', 'from y to deben enviarse juntos'],
      [
        'month con from y to',
        '?month=2026-10&from=2026-10-01&to=2026-10-31',
        'month no se puede combinar con from ni to: elige un mes o un rango',
      ],
      ['month con solo from', '?month=2026-10&from=2026-10-01', 'month no se puede combinar con from ni to: elige un mes o un rango'],
      ['month con solo to', '?month=2026-10&to=2026-10-31', 'month no se puede combinar con from ni to: elige un mes o un rango'],
    ];

    it.each(oneRule)('CA-RF43-46 %s responde 400 VALIDATION_ERROR con el mismo mensaje que GET /reports/period', async (_name, query, text) => {
      const response = await e.indicatorsQuery(query);

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect(response.body.message).toContain(text);
      const reports = await reportsAnswer(query);
      expect([...response.body.message].sort()).toEqual([...reports.message].sort());
    });

    it.each([
      ['el parámetro desconocido period', '?period=2026-10'],
      ['el parámetro desconocido since', '?since=2026-10-01'],
      ['el parámetro desconocido until', '?until=2026-10-31'],
      ['un parámetro desconocido junto a un rango válido', '?from=2026-10-01&to=2026-10-31&period=2026-10'],
    ])('CA-RF43-46 %s se rechaza con 400 VALIDATION_ERROR', async (_name, query) => {
      const response = await e.indicatorsQuery(query);

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
    });

    it.each([
      ['formato mal y from posterior a to', '?from=2026-10-20&to=10-10-2026'],
      ['month inválido con from y to', '?month=2026-13&from=2026-10-01&to=2026-10-31'],
      ['from y to inválidos y month', '?month=2026-10&from=abc&to=2026-10-31'],
      ['solo from con formato malo', '?from=abc'],
    ])('CA-RF43-46 (guardia de regresión: ya pasa hoy, por el parámetro desconocido) con varias reglas rotas a la vez (%s) responde solo 400, VALIDATION_ERROR y message en arreglo', async (_name, query) => {
      const response = await e.indicatorsQuery(query);

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
    });

    it.each(['?month=2026-13', '?month=2026-1', '?month=2026-12-01', '?month=abc', '?month='])(
      'CA-RF43-46 las reglas de month no cambian: %s responde 400 con el mensaje que ya daban los indicadores',
      async (query) => {
        const response = await e.indicatorsQuery(query);

        expect(response.status, JSON.stringify(response.body)).toBe(400);
        expect(response.body.message).toContain('month debe tener el formato YYYY-MM con un mes de 01 a 12');
      },
    );
  });

  describe('la zona horaria no mueve un rango', () => {
    it.each(['America/Bogota', 'Pacific/Kiritimati', 'Pacific/Pago_Pago'])(
      'CA-RF43-47 con X-Time-Zone %s las cifras, from y to de un rango son las de «R»',
      async (zone) => {
        await seedRangeData(e);

        expectRange(await readRange(e, '2026-10-01', '2026-12-31', { zone }), RANGE_R);
      },
    );

    it('CA-RF43-47 sin el header y con el header de un mes completo las cifras del rango son idénticas', async () => {
      await seedRangeData(e);

      const without = await readRange(e, '2026-12-01', '2026-12-31');
      const withZone = await readRange(e, '2026-12-01', '2026-12-31', { zone: 'Pacific/Kiritimati' });

      expect(withZone).toEqual(without);
    });

    // Los datos «R» no distinguen D12 (a) de D12 (c): sus movimientos caen a mediodía de su día. Con movimientos el día de
    // from, el de to y los vecinos, una zona que moviera el rango cambiaría las cifras (variante aprobada el 2026-12-22).
    it.each(['Pacific/Kiritimati', 'Pacific/Pago_Pago'])(
      'CA-RF43-47 con movimientos el día de from, el de to y los vecinos las cifras son idénticas con %s y sin el header',
      async (zone) => {
        await seedBoundaryDays(e);

        const without = await readRange(e, '2026-12-10', '2026-12-20');
        const withZone = await readRange(e, '2026-12-10', '2026-12-20', { zone });

        expectRange(without, BOUNDARY_RANGE);
        expect(withZone).toEqual(without);
      },
    );

    it.each([
      ['inexistente', 'Marte/Olimpo'],
      ['vacía', ''],
    ])('CA-RF43-47 una zona %s con from y to responde 400 VALIDATION_ERROR, como con month, y el mismo rango con una zona válida responde 200', async (_name, zone) => {
      // Control: sin la zona mala el mismo rango se acepta, así el 400 se debe a la zona y no al rango.
      const control = await rangeRequest(e, '2026-10-01', '2026-12-31', { zone: 'America/Bogota' });
      expect(control.status, JSON.stringify(control.body)).toBe(200);

      const response = await rangeRequest(e, '2026-10-01', '2026-12-31', { zone });

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
    });
  });

  describe('el tope de 120 meses calendario', () => {
    const MESSAGE = 'from y to no pueden abarcar más de 120 meses';

    const seedTwoIncomes = async () => {
      await e.seedIncome('2016-01-01', 1000000);
      await e.seedIncome('2026-01-01', 1000000);
    };

    it('CA-RF43-56 del 1 de enero de 2016 al 31 de diciembre de 2025 (120 meses) responde 200 y no cuenta el ingreso de 2026', async () => {
      await seedTwoIncomes();

      const response = await rangeRequest(e, '2016-01-01', '2025-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, {
        ...rangeEmpty('2016-01-01', '2025-12-31'),
        ownIncome: 1000000,
        netOwnIncome: 1000000,
        savings: 1000000,
        committedPercentage: 0,
        savedPercentage: 100,
      });
    });

    it.each([
      ['121 meses (de enero de 2016 a enero de 2026)', '2016-01-01', '2026-01-01'],
      ['121 meses aunque dura menos de diez años (del 31 de diciembre de 2016 al 1 de diciembre de 2026)', '2016-12-31', '2026-12-01'],
      ['el rango más largo posible', '1000-01-01', '9999-12-31'],
    ])('CA-RF43-56 %s responde 400 VALIDATION_ERROR con el mensaje del tope y no calcula nada', async (_name, from, to) => {
      await seedTwoIncomes();

      const response = await rangeRequest(e, from, to);

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect(response.body.message).toContain(MESSAGE);
    }, 10000);

    it('CA-RF43-56 el tope se cuenta en meses y no depende de los aportes ni de la zona: con el ejemplo trabajado y otra zona sigue siendo 200 en 120 meses y 400 en 121', async () => {
      await seedTwoIncomes();
      await e.saveContributions(WORKED_EXAMPLE);

      const inside = await rangeRequest(e, '2016-01-01', '2025-12-31', { zone: 'Asia/Tokyo' });
      const outside = await rangeRequest(e, '2016-01-01', '2026-01-01', { zone: 'Asia/Tokyo' });

      expect(inside.status, JSON.stringify(inside.body)).toBe(200);
      expect(outside.status, JSON.stringify(outside.body)).toBe(400);
      expect(outside.body.message).toContain(MESSAGE);
    });

    it('CA-RF43-56 (guardia de regresión: ya pasa hoy, por el parámetro desconocido) con from posterior a to y muy lejos responde 400 con message en arreglo (cuál regla se informa no se afirma)', async () => {
      const response = await rangeRequest(e, '2026-01-01', '2010-01-01');

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
    });
  });

  describe('sesión y usuarios', () => {
    it.each([
      ['sin token', null],
      ['con un token inválido', 'no-es-un-token'],
    ])('CA-RF43-49 un rango válido %s responde 401 INVALID_SESSION', async (_name, token) => {
      const response = await rangeRequest(e, '2026-10-01', '2026-12-31', { token });

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_SESSION');
    });

    it.each([
      ['from posterior a to', '2026-12-31', '2026-10-01'],
      ['un formato inválido', 'abc', '2026-10-01'],
    ])('CA-RF43-49 un rango inválido (%s) sin token responde 401 y no 400: la sesión se revisa antes que la consulta', async (_name, from, to) => {
      const response = await rangeRequest(e, from, to, { token: null });

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_SESSION');
    });

    it('CA-RF43-50 dos usuarios con movimientos y aportes distintos en el mismo rango reciben cada uno lo suyo', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);
      // El otro usuario: otros movimientos en el mismo rango y sin aportes activos.
      await e.seedIncome('2026-11-03', 1000000, {}, OTHER_USER_ID);
      await e.seedExpense('2026-11-04', 250000, {}, OTHER_USER_ID);
      await e.loan(300000, '2026-12-03', { token: e.otherToken });
      await e.saveContributions({ ...WORKED_EXAMPLE, active: false }, { token: e.otherToken });

      const mine = await readRange(e, '2026-10-01', '2026-12-31');
      const theirs = await readRange(e, '2026-10-01', '2026-12-31', { token: e.otherToken });

      // Todas las cifras del usuario A son las de «R» con el ejemplo trabajado (CA-RF43-40), sin nada del otro usuario.
      expectRange(mine, {
        from: '2026-10-01',
        to: '2026-12-31',
        ownIncome: 9000000,
        deductedContributions: 511320,
        netOwnIncome: 8488680,
        borrowedMoney: 750000,
        expenses: 4100000,
        savings: 4388680,
        committedPercentage: 48.29961784399931,
        savedPercentage: 51.7003821560007,
      });
      expectRange(theirs, {
        from: '2026-10-01',
        to: '2026-12-31',
        ownIncome: 1000000,
        deductedContributions: 0,
        netOwnIncome: 1000000,
        borrowedMoney: 300000,
        expenses: 250000,
        savings: 750000,
        committedPercentage: 25,
        savedPercentage: 75,
      });
    });

    it('CA-RF43-50 un usuario sin movimientos recibe los ceros mientras el otro tiene datos', async () => {
      await seedRangeData(e);

      expectRange(await readRange(e, '2026-10-01', '2026-12-31', { token: e.otherToken }), rangeEmpty('2026-10-01', '2026-12-31'));
      expect((await readRange(e, '2026-10-01', '2026-12-31')).ownIncome).toBeCloseTo(9000000, 2);
    });
  });

  describe('se calcula al leer y leer no cambia nada', () => {
    it('CA-RF43-51 editar el egreso de noviembre a 2.000.000 y luego eliminarlo se refleja en la lectura siguiente: 4.700.000 y 2.700.000 de egresos', async () => {
      const { novemberExpenseId } = await seedRangeData(e);
      expect((await readRange(e, '2026-10-01', '2026-12-31')).expenses).toBeCloseTo(4100000, 2);

      const edited = await e.send('patch', `/transactions/${novemberExpenseId}`, { amount: 2000000 });
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      expect((await readRange(e, '2026-10-01', '2026-12-31')).expenses).toBeCloseTo(4700000, 2);

      const deleted = await e.send('delete', `/transactions/${novemberExpenseId}`);
      expect(deleted.status).toBe(204);
      expect((await readRange(e, '2026-10-01', '2026-12-31')).expenses).toBeCloseTo(2700000, 2);
    });

    it('CA-RF43-51 leer el rango varias veces, con y sin Idempotency-Key, no escribe nada, no genera el ingreso recurrente vencido y repite la misma respuesta', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);
      e.todayIs('2026-12-10');
      const recurring = await e.send('post', '/recurring-incomes', {
        categoryId: e.salary.id,
        description: 'Salario',
        amount: 3500000,
        dayOfMonth: 15,
      });
      expect(recurring.status, JSON.stringify(recurring.body)).toBe(201);
      e.todayIs('2026-12-20');
      const counts = e.counts();
      const recurringBefore = JSON.stringify(e.recurringIncomes.docs);
      const settingsBefore = JSON.stringify(e.contributionSettings.docs);

      const first = await rangeRequest(e, '2026-10-01', '2026-12-31');
      const second = await rangeRequest(e, '2026-10-01', '2026-12-31', { key: 'a1b2c3d4-0000-4000-8000-000000000002' });
      const third = await rangeRequest(e, '2026-10-01', '2026-12-31', { key: 'a1b2c3d4-0000-4000-8000-000000000002' });

      expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
      expect(second.body).toEqual(first.body);
      expect(third.body).toEqual(first.body);
      for (const response of [first, second, third]) expect(response.headers['idempotent-replayed']).toBeUndefined();
      // El ingreso del recurrente (3.500.000 de diciembre) no se generó al leer: el ingreso propio sigue en 9.000.000.
      expect(figuresOf(first.body).ownIncome).toBeCloseTo(9000000, 2);
      expect(e.counts()).toEqual(counts);
      expect(JSON.stringify(e.recurringIncomes.docs)).toBe(recurringBefore);
      expect(JSON.stringify(e.contributionSettings.docs)).toBe(settingsBefore);
    });
  });
});
