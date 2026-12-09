import {
  OTHER_USER_ID,
  near,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  BASE_TABLE,
  monthsOf,
  seedBaseScenario,
} from '../../test/cards/projection-scenario.js';

/** Lo que cada 400 debe cumplir: el formato de error de Nest, el mensaje como arreglo y nada calculado. */
const isError400 = (response: { status: number; body: any }) => {
  expect(response.status).toBe(400);
  expect(response.body.statusCode).toBe(400);
  expect(response.body.error).toBe('Bad Request');
  expect(Array.isArray(response.body.message)).toBe(true);
  expect(response.body).not.toHaveProperty('installments');
  expect(response.body).not.toHaveProperty('projection');
};

// Con los campos del paquete 5.3.2 (RF-32): `paid` y `difference` en el nivel superior (CA-RF32-34 modifica CA-RF30-18),
// y con el del paquete 5.3.6: `details` (CA-RF31-18 lo vuelve a modificar: diez claves).
const TOP_LEVEL_KEYS = [
  'cardId',
  'details',
  'difference',
  'fixedCharges',
  'installments',
  'month',
  'outstandingBalance',
  'paid',
  'projection',
  'total',
];
const MONTH_KEYS = [
  'fixedCharges',
  'installments',
  'month',
  'outstandingBalance',
  'total',
];
const FORBIDDEN_KEYS = ['id', '_id', 'userId', '__v'];

// Paquete 5.3.1 (RF-30, RF-31): la consulta: forma de la respuesta, mes de referencia, zona horaria y parámetros.
describe('GET /tarjetas/:cardId/proyeccion: la consulta (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF30-18 la forma exacta de la respuesta (con `paid` y `difference`, CA-RF32-34, y `details`, CA-RF31-18)', async () => {
    const { visa } = await seedBaseScenario(e);

    const { status, body } = await e.projection(visa, 'month=2026-12');

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(TOP_LEVEL_KEYS);
    expect(body.cardId).toBe(visa);
    expect(body.month).toMatch(/^\d{4}-\d{2}$/);
    expect(body.projection).toHaveLength(11);
    for (const level of [body, ...body.projection]) {
      for (const field of ['installments', 'fixedCharges', 'total', 'outstandingBalance'])
        expect(typeof level[field]).toBe('number');
      expect(level.month).toMatch(/^\d{4}-\d{2}$/);
      for (const forbidden of FORBIDDEN_KEYS)
        expect(level).not.toHaveProperty(forbidden);
    }
    for (const row of body.projection)
      expect(Object.keys(row).sort()).toEqual(MONTH_KEYS);
  });

  describe('Mes de referencia y zona horaria', () => {
    const isTableMonth = (body: any, index: number) => {
      const row = BASE_TABLE[index];
      expect(body.month).toBe(row.month);
      near(body.installments, row.installments, 6);
      near(body.total, row.total, 6);
    };

    it('CA-RF30-19 sin mes, se usa el mes actual en UTC', async () => {
      e.todayIs('2026-12-15T12:00:00.000Z');
      const { visa } = await seedBaseScenario(e);

      const { status, body } = await e.projection(visa);

      expect(status).toBe(200);
      expect(body.month).toBe('2026-12');
      isTableMonth(body, 0);
    });

    it('CA-RF30-20 sin mes, a las 03:00Z del 1 de enero el mes actual depende de X-Time-Zone (Bogotá aún es diciembre)', async () => {
      e.todayIs('2027-01-01T03:00:00.000Z');
      const { visa } = await seedBaseScenario(e);

      const withoutHeader = await e.projection(visa);
      const inBogota = await e.projection(visa, '', {
        zone: 'America/Bogota',
      });

      expect(withoutHeader.status).toBe(200);
      expect(withoutHeader.body.month).toBe('2027-01');
      expect(inBogota.status).toBe(200);
      expect(inBogota.body.month).toBe('2026-12');
    });

    it('CA-RF30-20 sin mes, a las 20:00Z del 31 de diciembre el mes actual depende de X-Time-Zone (Tokio ya es enero)', async () => {
      e.todayIs('2026-12-31T20:00:00.000Z');
      const { visa } = await seedBaseScenario(e);

      const withoutHeader = await e.projection(visa);
      const inTokyo = await e.projection(visa, '', { zone: 'Asia/Tokyo' });

      expect(withoutHeader.status).toBe(200);
      expect(withoutHeader.body.month).toBe('2026-12');
      expect(inTokyo.status).toBe(200);
      expect(inTokyo.body.month).toBe('2027-01');
    });

    it('CA-RF30-21 con mes, la zona no cambia nada; una zona inválida es 400 siempre', async () => {
      const { visa } = await seedBaseScenario(e);
      const withoutHeader = await e.projection(visa, 'month=2026-12');

      const inTokyo = await e.projection(visa, 'month=2026-12', {
        zone: 'Asia/Tokyo',
      });
      const invalidWithMonth = await e.projection(visa, 'month=2026-12', {
        zone: 'Zona/Invalida',
      });
      const invalidWithoutMonth = await e.projection(visa, '', {
        zone: 'Zona/Invalida',
      });

      expect(inTokyo.status).toBe(200);
      expect(inTokyo.body).toEqual(withoutHeader.body);
      for (const response of [invalidWithMonth, invalidWithoutMonth]) {
        isError400(response);
        expect(messageStartsWithField(response.body, 'X-Time-Zone')).toBe(true);
      }
    });

    const invalidMonths = [
      '2026-13',
      '2026-00',
      '2026-1',
      '202612',
      '2026-12-01',
      'diciembre',
      '',
      ' 2026-12',
    ];

    it.each(invalidMonths)(
      'CA-RF30-22 rechaza mes="%s" con 400 y un texto que empieza por mes',
      async (month) => {
        const { visa } = await seedBaseScenario(e);

        const response = await e.projection(
          visa,
          `month=${encodeURIComponent(month)}`,
        );

        isError400(response);
        expect(messageStartsWithField(response.body, 'month')).toBe(true);
      },
    );

    it('CA-RF30-23 un mes muy pasado o muy futuro es válido y no tiene tope', async () => {
      const { visa } = await seedBaseScenario(e);

      const past = await e.projection(visa, 'month=2020-01');
      const future = await e.projection(visa, 'month=2099-12');

      expect(past.status).toBe(200);
      expect(past.body.installments).toBe(0);
      expect(past.body.fixedCharges).toBe(55000);
      near(past.body.outstandingBalance, 2057798.940366);
      expect(past.body.projection).toHaveLength(94);
      expect(
        past.body.projection.map((row: { month: string }) => row.month),
      ).toEqual(monthsOf('2020-02', '2027-11'));
      expect(future.status).toBe(200);
      expect(future.body.installments).toBe(0);
      expect(future.body.total).toBe(55000);
      expect(future.body.outstandingBalance).toBe(0);
      expect(future.body.projection).toEqual([]);
    });
  });

  describe('Parámetros', () => {
    it('CA-RF30-24 un mes repetido se rechaza', async () => {
      const { visa } = await seedBaseScenario(e);

      const response = await e.projection(visa, 'month=2026-12&month=2027-01');

      isError400(response);
      expect(messageStartsWithField(response.body, 'month')).toBe(true);
    });

    const undeclared: Array<[string, string]> = [
      ['from', '2026-12'],
      ['to', '2027-11'],
      ['period', '2026-12'],
      ['effectiveAnnualRate', '0.5'],
      ['appliedEffectiveAnnualRate', '0.5'],
      ['userId', OTHER_USER_ID],
      ['cardId', '665f1c2e9b1d4a0012ab34ee'],
      ['foo', '1'],
    ];

    it.each(undeclared)(
      'CA-RF30-25 el parámetro no declarado %s responde 400 y el texto menciona su nombre',
      async (parameter, value) => {
        const { visa } = await seedBaseScenario(e);

        const response = await e.projection(
          visa,
          `month=2026-12&${parameter}=${encodeURIComponent(value)}`,
        );

        // El ValidationPipe estricto de Nest redacta «property <nombre> should not exist»: se verifica que mencione el nombre.
        isError400(response);
        expect(messageMentionsField(response.body, parameter)).toBe(true);
      },
    );
  });
});
