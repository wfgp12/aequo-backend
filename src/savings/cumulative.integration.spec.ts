import { JwtService } from '@nestjs/jwt';
import {
  near,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
  useProgressEnvironment,
} from '../../test/savings/progress-harness.js';

const ERROR_401 = {
  statusCode: 401,
  message: 'Sesión inválida o vencida',
  error: 'Unauthorized',
};

/**
 * Ahorro real acumulado mes a mes (RF-23): GET /savings/cumulative. Según la decisión P1, suma el `actualSavings` guardado en
 * cada meta mensual. Integración con el guard de sesión real y MongoDB simulado.
 */
describe('GET /savings/cumulative: ahorro real acumulado mes a mes (RF-23, integración)', () => {
  const environment = useProgressEnvironment();

  /** Las metas de CA-RF23-01: 250.000, −80.000, 0 (sin indicarlo) y 150.000. */
  const seedFourMonths = async () => {
    const ids = {
      august: await environment.seedGoal({
        period: '2026-08',
        actualSavings: 250_000,
      }),
      september: await environment.seedGoal({
        period: '2026-09',
        actualSavings: -80_000,
      }),
      october: await environment.seedGoal({ period: '2026-10' }),
      november: await environment.seedGoal({
        period: '2026-11',
        actualSavings: 150_000,
      }),
    };
    return ids;
  };

  const cumulative = async (query = '') => {
    const response = await environment.cumulative(query);
    expect(response.status).toBe(200);
    return response.body as {
      total: number;
      months: Array<{
        period: string;
        actualSavings: number;
        cumulative: number;
      }>;
    };
  };

  /** Resume la serie como `[period, actualSavings, cumulative]` para compararla de una vez. */
  const series = (body: Awaited<ReturnType<typeof cumulative>>) =>
    body.months.map(({ period, actualSavings, cumulative: sum }) => [
      period,
      actualSavings,
      sum,
    ]);

  it('CA-RF23-01 acumulado de varios meses, mes a mes', async () => {
    await seedFourMonths();

    const body = await cumulative();

    near(body.total, 320_000);
    expect(body.months).toHaveLength(4);
    expect(series(body)).toEqual([
      ['2026-08', 250_000, 250_000],
      ['2026-09', -80_000, 170_000],
      ['2026-10', 0, 170_000],
      ['2026-11', 150_000, 320_000],
    ]);
  });

  it('CA-RF23-02 sin metas, el acumulado es cero', async () => {
    const body = await cumulative();

    expect(body).toEqual({ total: 0, months: [] });
  });

  it('CA-RF23-03 cortar con hasta, extremo incluido', async () => {
    await seedFourMonths();

    const toSeptember = await cumulative('to=2026-09');
    near(toSeptember.total, 170_000);
    expect(toSeptember.months.map((month) => month.period)).toEqual([
      '2026-08',
      '2026-09',
    ]);

    const toNovember = await cumulative('to=2026-11');
    near(toNovember.total, 320_000);
    expect(toNovember.months).toHaveLength(4);

    expect(await cumulative('to=2026-07')).toEqual({ total: 0, months: [] });
  });

  it('CA-RF23-04 el ahorro negativo resta', async () => {
    await environment.seedGoal({ period: '2026-09', actualSavings: -80_000 });
    await environment.seedGoal({ period: '2026-10', actualSavings: -20_000 });

    const body = await cumulative();

    near(body.total, -100_000);
    expect(body.months.map((month) => month.cumulative)).toEqual([
      -80_000, -100_000,
    ]);
  });

  it('CA-RF23-05 los meses sin meta no aparecen y no aportan', async () => {
    await environment.seedGoal({ period: '2026-08', actualSavings: 100_000 });
    await environment.seedGoal({ period: '2026-10', actualSavings: 50_000 });

    const body = await cumulative();

    expect(body.months.map((month) => month.period)).toEqual([
      '2026-08',
      '2026-10',
    ]);
    expect(body.months.map((month) => month.cumulative)).toEqual([
      100_000, 150_000,
    ]);
  });

  it('CA-RF23-06 el orden no depende de cuándo se crearon las metas', async () => {
    await environment.seedGoal({ period: '2026-11', actualSavings: 30_000 });
    await environment.seedGoal({ period: '2026-08', actualSavings: 10_000 });
    await environment.seedGoal({ period: '2026-10', actualSavings: 20_000 });

    const body = await cumulative();

    expect(series(body)).toEqual([
      ['2026-08', 10_000, 10_000],
      ['2026-10', 20_000, 30_000],
      ['2026-11', 30_000, 60_000],
    ]);
  });

  it('CA-RF23-07 sin redondeo (RNF-11)', async () => {
    await environment.seedGoal({ period: '2026-09', actualSavings: 100_000.5 });
    await environment.seedGoal({ period: '2026-10', actualSavings: 50_000.25 });

    const body = await cumulative();

    near(body.total, 150_000.75, 2);
    near(body.months[0].cumulative, 100_000.5, 2);
    near(body.months[1].cumulative, 150_000.75, 2);
  });

  it('CA-RF23-08 solo cuentan las metas del usuario', async () => {
    await seedFourMonths();
    await environment.seedGoal(
      { period: '2026-10', actualSavings: 9_000_000 },
      OTHER_USER_ID,
    );

    const ofA = await cumulative();
    near(ofA.total, 320_000);
    expect(
      ofA.months.find((month) => month.period === '2026-10')?.actualSavings,
    ).toBe(0);

    const ofB = await environment.cumulative('', {
      token: environment.otherToken,
    });
    expect(ofB.status).toBe(200);
    near(ofB.body.total, 9_000_000);
    expect(ofB.body.months).toHaveLength(1);
  });

  it('CA-RF23-09 el acumulado refleja las ediciones de las metas', async () => {
    const ids = await seedFourMonths();

    const edition = await environment.updateGoal(ids.september, {
      actualSavings: 20_000,
    });
    expect(edition.status).toBe(200);
    const deleted = await environment.deleteGoal(ids.october);
    expect(deleted.status).toBe(204);

    const body = await cumulative();

    near(body.total, 420_000);
    expect(series(body)).toEqual([
      ['2026-08', 250_000, 250_000],
      ['2026-09', 20_000, 270_000],
      ['2026-11', 150_000, 420_000],
    ]);
  });

  it('CA-RF23-10 el acumulado no se recalcula desde las transacciones', async () => {
    environment.seedBaseMonth();
    const id = await environment.seedGoal({
      period: '2026-11',
      actualSavings: 0,
    });

    const body = await cumulative();

    near(body.total, 0);
    expect(environment.savedGoal(id)?.actualSavings).toBe(0);
  });

  it.each([
    ['hasta con mes 13', 'to=2026-13'],
    ['hasta con texto', 'to=noviembre'],
    ['hasta con día', 'to=2026-11-30'],
    ['un parámetro desconocido', 'from=2026-01'],
  ])(
    'CA-RF23-11 parámetros inválidos: %s responde 400',
    async (_case, query) => {
      await seedFourMonths();

      const response = await environment.cumulative(query);

      expect(response.status).toBe(400);
      expect(Array.isArray(response.body.message)).toBe(true);
    },
  );

  const sessions: Array<[string, () => string | null]> = [
    ['sin el header Authorization', () => null],
    [
      'con un token que no emitió este backend',
      () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa',
    ],
    [
      'con un token vencido',
      () =>
        new JwtService({
          secret: TEST_JWT_SECRET,
          signOptions: { algorithm: 'HS256' },
        }).sign({ sub: USER_ID }, { expiresIn: -10 }),
    ],
  ];

  it.each(sessions)(
    'CA-RF23-12 responde 401 %s y no devuelve datos',
    async (_case, getToken) => {
      await seedFourMonths();

      const response = await environment.cumulative('', { token: getToken() });

      expect(response.status).toBe(401);
      expect(response.body).toEqual(ERROR_401);
    },
  );

  it('CA-RF23-13 la respuesta tiene exactamente los campos del contrato', async () => {
    await seedFourMonths();

    const response = await environment.cumulative();

    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual(['months', 'total']);
    expect(typeof response.body.total).toBe('number');
    for (const month of response.body.months) {
      expect(Object.keys(month).sort()).toEqual([
        'actualSavings',
        'cumulative',
        'period',
      ]);
      expect(month.period).toMatch(/^\d{4}-\d{2}$/);
      expect(typeof month.actualSavings).toBe('number');
      expect(typeof month.cumulative).toBe('number');
    }
  });
});
