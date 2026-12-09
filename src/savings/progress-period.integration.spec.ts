import { JwtService } from '@nestjs/jwt';
import {
  near,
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
 * Periodo consultado, parámetros, sesión y forma de la respuesta de GET /savings/progress (RF-22, 4.3.1).
 * Integración con el guard de sesión real y MongoDB simulado.
 */
describe('GET /savings/progress: periodo, parámetros, sesión y contrato (RF-22, integración)', () => {
  const environment = useProgressEnvironment();

  describe('periodo consultado', () => {
    it('CA-RF22-17 solo cuentan las transacciones del mes pedido', async () => {
      environment.income('2026-10-31', 1_000_000);
      environment.income('2026-11-01', 2_000_000);
      environment.expense('2026-11-30', 300_000);
      environment.expense('2026-12-01', 900_000);

      const response = await environment.progress('month=2026-11');

      expect(response.status).toBe(200);
      near(response.body.ownIncome, 2_000_000);
      near(response.body.expenses, 300_000);
      near(response.body.monthSavings, 1_700_000);
    });

    it('CA-RF22-18 febrero bisiesto', async () => {
      environment.income('2028-02-29', 500_000);
      environment.income('2028-03-01', 700_000);

      const response = await environment.progress('month=2028-02');

      expect(response.status).toBe(200);
      expect(response.body.period).toBe('2028-02');
      near(response.body.ownIncome, 500_000);
    });

    it('CA-RF22-19 sin mes, el mes actual según la zona horaria del usuario', async () => {
      // En UTC es 1 de diciembre de 2026, 03:00; en Bogotá todavía es el 30 de noviembre, 10:00 p. m.
      environment.todayIs('2026-12-01T03:00:00.000Z');
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 300_000,
        period: '2026-11',
      });
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 100_000,
        period: '2026-12',
      });

      const bogota = await environment.progress('', {
        timeZone: 'America/Bogota',
      });
      expect(bogota.status).toBe(200);
      expect(bogota.body.period).toBe('2026-11');
      near(bogota.body.goal.goalAmount, 300_000);

      const utc = await environment.progress('');
      expect(utc.status).toBe(200);
      expect(utc.body.period).toBe('2026-12');
      near(utc.body.goal.goalAmount, 100_000);

      const explicit = await environment.progress('month=2026-12', {
        timeZone: 'America/Bogota',
      });
      expect(explicit.status).toBe(200);
      expect(explicit.body.period).toBe('2026-12');
    });

    const invalidOnes: Array<[string, string, string | undefined]> = [
      ['mes con mes 13', 'month=2026-13', undefined],
      ['mes con texto', 'month=noviembre', undefined],
      ['mes sin cero a la izquierda', 'month=2026-1', undefined],
      [
        'un rango desde/hasta (solo se acepta mes)',
        'from=2026-11-01&to=2026-11-30',
        undefined,
      ],
      ['un parámetro desconocido', 'month=2026-11&extra=1', undefined],
      ['una zona horaria que no existe', '', 'No/Existe'],
      [
        'una zona horaria que no existe junto a un mes válido',
        'month=2026-11',
        'No/Existe',
      ],
    ];

    it.each(invalidOnes)(
      'CA-RF22-20 parámetros inválidos: %s responde 400',
      async (_case, query, timeZone) => {
        environment.seedBaseMonth();

        const response = await environment.progress(query, { timeZone });

        expect(response.status).toBe(400);
        expect(Array.isArray(response.body.message)).toBe(true);
      },
    );
  });

  describe('sesión y contrato', () => {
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
      'CA-RF22-24 responde 401 %s y no devuelve datos',
      async (_case, getToken) => {
        environment.seedBaseMonth();

        const response = await environment.progress('month=2026-11', {
          token: getToken(),
        });

        expect(response.status).toBe(401);
        expect(response.body).toEqual(ERROR_401);
      },
    );

    it('CA-RF22-25 la respuesta tiene exactamente los campos del contrato', async () => {
      environment.seedBaseMonth();
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const withGoal = await environment.progress('month=2026-11');
      const noGoal = await environment.progress('month=2026-10');

      const keys = [
        'monthSavings',
        'available',
        'expenses',
        'ownIncome',
        'goal',
        'period',
        'progressPercentage',
      ].sort();
      for (const response of [withGoal, noGoal]) {
        expect(response.status).toBe(200);
        expect(Object.keys(response.body).sort()).toEqual(keys);
        for (const field of [
          'ownIncome',
          'expenses',
          'monthSavings',
          'available',
        ]) {
          expect(typeof response.body[field]).toBe('number');
        }
      }
      expect(Object.keys(withGoal.body.goal).sort()).toEqual([
        'goalAmount',
        'goalType',
        'id',
        'targetValue',
      ]);
      expect(withGoal.body.goal.id).toMatch(/^[0-9a-f]{24}$/);
      expect(typeof withGoal.body.goal.goalAmount).toBe('number');
      expect(typeof withGoal.body.goal.targetValue).toBe('number');
      expect(typeof withGoal.body.progressPercentage).toBe('number');
      expect(noGoal.body.goal).toBeNull();
      expect(JSON.stringify(withGoal.body)).not.toMatch(/userId|_id|__v/);
    });
  });
});
