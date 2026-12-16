import { JwtService } from '@nestjs/jwt';
import {
  NO_GOAL_MESSAGE,
  codesOf,
  recommendation,
  seedBaseMonthWithCategories,
} from '../../test/savings/recommendations-harness.js';
import {
  near,
  TEST_JWT_SECRET,
  USER_ID,
  useProgressEnvironment,
} from '../../test/savings/progress-harness.js';

const ERROR_401 = {
  statusCode: 401,
  error: 'Unauthorized',
  message: 'Sesión inválida o vencida',
  code: 'INVALID_SESSION',
  action: 'Vuelve a iniciar sesión',
};

/**
 * GET /savings/recommendations: contrato, sesión, parámetros, mes y cifras del mes (RF-46, 4.2.2). Integración con el
 * guard de sesión real, el formato estándar de errores y MongoDB simulado. Las reglas, los textos y el orden son los de
 * 4.2.1 (`recomendaciones.spec.ts`): aquí solo se comprueba que el endpoint las alimenta con las cifras correctas.
 */
describe('GET /savings/recommendations: contrato, mes y cifras (RF-46, integración)', () => {
  const environment = useProgressEnvironment({ withErrors: true });

  const fetch = async (month = '2026-11') => {
    const response = await environment.recommendations(`month=${month}`);
    expect(response.status).toBe(200);
    return response.body;
  };

  describe('contrato, sesión y parámetros', () => {
    it('CA-RF46-32 la respuesta tiene exactamente periodo y recomendaciones', async () => {
      const { market } = seedBaseMonthWithCategories(environment);
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 250_000,
        period: '2026-11',
      });
      environment.expenseIn(market, '2026-10-15', 400_000);

      const body = await fetch();

      expect(Object.keys(body).sort()).toEqual(['period', 'recommendations']);
      expect(body.period).toBe('2026-11');
      expect(Array.isArray(body.recommendations)).toBe(true);
      expect(body.recommendations.length).toBeGreaterThan(0);
      for (const recommended of body.recommendations) {
        expect(Object.keys(recommended).sort()).toEqual([
          'code',
          'data',
          'message',
        ]);
        expect(typeof recommended.message).toBe('string');
        for (const [field, value] of Object.entries(recommended.data)) {
          // `systemKey` no es una cifra: texto o `null` (RF-47).
          if (field === 'systemKey')
            expect(value === null || typeof value === 'string').toBe(true);
          else if (field !== 'categoryId' && field !== 'name')
            expect(typeof value).toBe('number');
        }
      }
      expect(JSON.stringify(body)).not.toMatch(/userId|_id|__v/);
    });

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
      'CA-RF46-33 responde 401 %s y no devuelve datos',
      async (_case, getToken) => {
        seedBaseMonthWithCategories(environment);

        const response = await environment.recommendations('month=2026-11', {
          token: getToken(),
        });

        expect(response.status).toBe(401);
        expect(response.body).toEqual(ERROR_401);
      },
    );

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
      'CA-RF46-34 parámetros inválidos: %s responde 400',
      async (_case, query, timeZone) => {
        seedBaseMonthWithCategories(environment);

        const response = await environment.recommendations(query, { timeZone });

        expect(response.status).toBe(400);
        expect(Array.isArray(response.body.message)).toBe(true);
        expect(response.body.code).toBe('VALIDATION_ERROR');
        expect(response.body.action).toBe('Revisa los datos marcados');
      },
    );
  });

  describe('mes consultado', () => {
    it('CA-RF46-35 un mes explícito calcula ese mes', async () => {
      seedBaseMonthWithCategories(environment);
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 250_000,
        period: '2026-11',
      });
      environment.expense('2026-12-01', 900_000);

      const body = await fetch('2026-11');

      expect(body.period).toBe('2026-11');
      expect(codesOf(body)).toEqual(['GOAL_MET']);
      near(body.recommendations[0].data.monthSavings, 300_000);
    });

    it('CA-RF46-36 sin mes, el mes actual según la zona horaria del usuario', async () => {
      // En UTC es 1 de diciembre de 2026, 03:00; en Bogotá todavía es el 30 de noviembre, 10:00 p. m.
      environment.todayIs('2026-12-01T03:00:00.000Z');
      seedBaseMonthWithCategories(environment);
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

      const bogota = await environment.recommendations('', {
        timeZone: 'America/Bogota',
      });
      expect(bogota.status).toBe(200);
      expect(bogota.body.period).toBe('2026-11');
      expect(codesOf(bogota.body)).toEqual(['GOAL_MET']);
      expect(bogota.body.recommendations[0].data).toEqual({
        goalAmount: 300_000,
        monthSavings: 300_000,
        surplus: 0,
      });

      const utc = await environment.recommendations('');
      expect(utc.status).toBe(200);
      expect(utc.body.period).toBe('2026-12');
      expect(codesOf(utc.body)).toEqual(['GOAL_AT_RISK']);
      expect(utc.body.recommendations[0].data).toEqual({
        goalAmount: 100_000,
        monthSavings: 0,
        missing: 100_000,
      });

      const explicit = await environment.recommendations('month=2026-12', {
        timeZone: 'America/Bogota',
      });
      expect(explicit.status).toBe(200);
      expect(explicit.body.period).toBe('2026-12');
    });
  });

  describe('cifras del mes: ingreso propio, egresos y meta', () => {
    it('CA-RF46-37 mes con meta cubierta', async () => {
      seedBaseMonthWithCategories(environment);
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 250_000,
        period: '2026-11',
      });

      const body = await fetch();

      expect(body.recommendations).toEqual([
        {
          code: 'GOAL_MET',
          message: 'Tu meta de ahorro de $250.000 ya está cubierta.',
          data: { goalAmount: 250_000, monthSavings: 300_000, surplus: 50_000 },
        },
      ]);
    });

    it('CA-RF46-38 mes sin meta', async () => {
      seedBaseMonthWithCategories(environment);

      const body = await fetch();

      expect(body.recommendations).toEqual([
        {
          code: 'NO_GOAL',
          message: NO_GOAL_MESSAGE,
          data: { monthSavings: 300_000 },
        },
      ]);
    });

    it('CA-RF46-39 la meta de porcentaje se calcula sobre el ingreso propio, sin el dinero recibido', async () => {
      seedBaseMonthWithCategories(environment);
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const body = await fetch();

      expect(body.recommendations).toEqual([
        {
          code: 'GOAL_AT_RISK',
          message:
            'Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.',
          data: {
            goalAmount: 600_000,
            monthSavings: 300_000,
            missing: 300_000,
          },
        },
      ]);
    });

    it('CA-RF46-40 la meta de otro mes no se usa', async () => {
      seedBaseMonthWithCategories(environment);
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 250_000,
        period: '2026-12',
      });

      const november = await fetch('2026-11');
      expect(codesOf(november)).toEqual(['NO_GOAL']);

      const december = await fetch('2026-12');
      expect(codesOf(december)).toEqual(['GOAL_AT_RISK']);
      expect(december.recommendations[0].data).toEqual({
        goalAmount: 250_000,
        monthSavings: 0,
        missing: 250_000,
      });
    });

    it('CA-RF46-41 una meta de monto 0 no es «sin meta» y la lista vacía es un 200', async () => {
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const response = await environment.recommendations('month=2026-11');

      expect(response.status).toBe(200);
      expect(response.body.period).toBe('2026-11');
      expect(response.body.recommendations).toEqual([]);
    });

    it('CA-RF46-42 un mes futuro o sin ningún movimiento ni meta responde 200', async () => {
      const body = await fetch('2031-05');

      expect(body.period).toBe('2031-05');
      expect(body.recommendations).toEqual([
        {
          code: 'NO_GOAL',
          message: NO_GOAL_MESSAGE,
          data: { monthSavings: 0 },
        },
      ]);
    });

    it('CA-RF46-43 las cifras son las de GET /savings/progress', async () => {
      seedBaseMonthWithCategories(environment);
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const progress = (await environment.progress('month=2026-11')).body;
      const body = await fetch();
      const data = recommendation(body, 'GOAL_AT_RISK')?.data;

      expect(data).toBeDefined();
      near(data?.monthSavings, progress.monthSavings);
      near(data?.goalAmount, progress.goal.goalAmount);
    });

    it('CA-RF46-44 los pagos de tarjeta y los abonos cuentan como egresos; el dinero recibido no es ingreso propio', async () => {
      environment.income('2026-11-01', 1_000_000);
      environment.cardPayment('2026-11-10', 800_000);
      environment.debtPayment('2026-11-12', 300_000);
      environment.borrowedMoney('2026-11-08', 500_000);

      const body = await fetch();

      expect(body.recommendations).toEqual([
        {
          code: 'NO_GOAL',
          message: NO_GOAL_MESSAGE,
          data: { monthSavings: -100_000 },
        },
        {
          code: 'EXPENSES_EXCEED_INCOME',
          message:
            'Este mes tus egresos superan tu ingreso propio en $100.000.',
          data: { ownIncome: 1_000_000, expenses: 1_100_000, excess: 100_000 },
        },
      ]);
    });

    it('CA-RF46-45 datos conserva la precisión completa y el mensaje la redondea (RNF-11)', async () => {
      environment.income('2026-11-01', 1_254_700);
      environment.cardPayment('2026-11-10', 119_802.13);
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 1_200_000,
        period: '2026-11',
      });

      const body = await fetch();

      expect(codesOf(body)).toEqual(['GOAL_AT_RISK']);
      const { message, data } = body.recommendations[0];
      near(data.monthSavings, 1_134_897.87, 2);
      near(data.missing, 65_102.13, 2);
      expect(message).toBe(
        'Tu meta de ahorro está en riesgo: te faltan $65.102 para cubrirla.',
      );
    });
  });
});
