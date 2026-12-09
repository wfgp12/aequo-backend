import { randomUUID } from 'node:crypto';
import {
  GOAL_KEYS,
  MESSAGES,
  USER_ID,
  messageStartsWithField,
  messageMentionsField,
  expectedGoal,
  useGoalsEnvironment,
} from '../../test/savings/goals-harness.js';

const valid = (changes: Record<string, unknown> = {}) => ({
  goalType: 'PERCENTAGE',
  targetValue: 20,
  period: '2026-11',
  ...changes,
});

describe('POST /savings/goals (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useGoalsEnvironment();

  describe('crear una meta', () => {
    it('CA-RF21-28 crea una meta de porcentaje y devuelve 201 con la forma del contrato', async () => {
      const { status, body } = await environment.create(valid());

      expect(status).toBe(201);
      expect(body).toEqual(
        expectedGoal({
          goalType: 'PERCENTAGE',
          targetValue: 20,
          period: '2026-11',
          actualSavings: 0,
        }),
      );
      expect(Object.keys(body).sort()).toEqual(GOAL_KEYS);
      expect(environment.goals.docs).toHaveLength(1);
      const saved = environment.goals.docs[0];
      expect(String(saved.userId)).toBe(USER_ID);
      expect(saved.period.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    });

    it('CA-RF21-29 crea una meta de monto fijo sin redondear el valor', async () => {
      const { status, body } = await environment.create(
        valid({
          goalType: 'FIXED_AMOUNT',
          targetValue: 1500000.5,
          period: '2026-12',
        }),
      );

      expect(status).toBe(201);
      expect(body.goalType).toBe('FIXED_AMOUNT');
      expect(body.targetValue).toBe(1500000.5);
      expect(body.period).toBe('2026-12');
    });

    it('CA-RF21-30 el periodo puede escribirse como fecha completa y se normaliza al mes', async () => {
      const cases: Array<[string, string]> = [
        ['2026-11-15', '2026-11'],
        ['2026-12-31', '2026-12'],
        ['2028-02-29', '2028-02'],
      ];

      for (const [sent, expected] of cases) {
        const { status, body } = await environment.create(
          valid({ period: sent }),
        );
        expect(status, sent).toBe(201);
        expect(body.period, sent).toBe(expected);
      }

      expect(
        environment.goals.docs.map((doc) => doc.period.toISOString()).sort(),
      ).toEqual([
        '2026-11-01T00:00:00.000Z',
        '2026-12-01T00:00:00.000Z',
        '2028-02-01T00:00:00.000Z',
      ]);
    });

    it('CA-RF21-66 el actualSavings es opcional al crear: se guarda lo enviado y vale 0 si no se envía', async () => {
      const cases: Array<[string, Record<string, unknown>, number]> = [
        ['2026-01', { actualSavings: 150000 }, 150000],
        ['2026-02', { actualSavings: -25000 }, -25000],
        ['2026-03', { actualSavings: 0 }, 0],
        ['2026-04', {}, 0],
      ];

      for (const [period, extra, expected] of cases) {
        const { status, body } = await environment.create(
          valid({ period, ...extra }),
        );
        expect(status, period).toBe(201);
        expect(body.actualSavings, period).toBe(expected);
        const saved = environment.goals.docs.find((doc) =>
          doc.period.toISOString().startsWith(period),
        );
        expect(saved?.actualSavings, period).toBe(expected);
      }
    });
  });

  describe('datos inválidos: 400 con un texto por problema que empieza por el campo, y no se guarda nada', () => {
    it.each([
      'noviembre',
      '2026-13',
      '2026-00',
      '2026-1',
      '202611',
      '2026-02-30',
      '2027-02-29',
      '2026-11-15T10:00:00Z',
    ])('CA-RF21-31 rechaza el periodo mal escrito %j', async (period) => {
      const { status, body } = await environment.create(valid({ period }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'period')).toBe(true);
      expect(environment.goals.docs).toHaveLength(0);
    });

    it.each([
      [
        'sin goalType',
        'goalType',
        (c: Record<string, unknown>) => delete c.goalType,
      ],
      [
        'sin targetValue',
        'targetValue',
        (c: Record<string, unknown>) => delete c.targetValue,
      ],
      [
        'sin periodo',
        'period',
        (c: Record<string, unknown>) => delete c.period,
      ],
      [
        'con goalType null',
        'goalType',
        (c: Record<string, unknown>) => (c.goalType = null),
      ],
      [
        'con targetValue null',
        'targetValue',
        (c: Record<string, unknown>) => (c.targetValue = null),
      ],
      [
        'con periodo null',
        'period',
        (c: Record<string, unknown>) => (c.period = null),
      ],
    ])('CA-RF21-32 rechaza el cuerpo %s', async (_case, field, breakIt) => {
      const payload = valid();
      breakIt(payload);

      const { status, body } = await environment.create(payload);

      expect(status).toBe(400);
      expect(messageStartsWithField(body, field)).toBe(true);
      expect(environment.goals.docs).toHaveLength(0);
    });

    it('CA-RF21-32 con el cuerpo vacío informa los tres campos obligatorios', async () => {
      const { status, body } = await environment.create({});

      expect(status).toBe(400);
      for (const field of ['goalType', 'targetValue', 'period']) {
        expect(messageStartsWithField(body, field), field).toBe(true);
      }
      expect(environment.goals.docs).toHaveLength(0);
    });

    it.each(['OBJETIVO', 'percentage', ''])(
      'CA-RF21-33 rechaza el tipo de meta %j',
      async (goalType) => {
        const { status, body } = await environment.create(valid({ goalType }));

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'goalType')).toBe(true);
        expect(environment.goals.docs).toHaveLength(0);
      },
    );

    it.each([
      ['PERCENTAGE', 0],
      ['PERCENTAGE', -5],
      ['PERCENTAGE', 'veinte'],
      ['PERCENTAGE', '20'],
      ['FIXED_AMOUNT', 0],
      ['FIXED_AMOUNT', -5],
      ['FIXED_AMOUNT', 'veinte'],
      ['FIXED_AMOUNT', '20'],
    ])(
      'CA-RF21-34 rechaza el targetValue en %s con %j',
      async (goalType, targetValue) => {
        const { status, body } = await environment.create(
          valid({ goalType, targetValue }),
        );

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'targetValue')).toBe(true);
        expect(environment.goals.docs).toHaveLength(0);
      },
    );

    it('CA-RF21-35 el porcentaje admite de 0,5 a 100 y rechaza lo que pasa de 100; el monto fijo no tiene tope', async () => {
      const acceptedValues: Array<[string, number]> = [
        ['2026-01', 0.5],
        ['2026-02', 100],
      ];
      for (const [period, targetValue] of acceptedValues) {
        const { status } = await environment.create(
          valid({ period, targetValue }),
        );
        expect(status, `${targetValue} %`).toBe(201);
      }

      for (const targetValue of [100.01, 150]) {
        const { status, body } = await environment.create(
          valid({ period: '2026-03', targetValue }),
        );
        expect(status, `${targetValue} %`).toBe(400);
        expect(messageStartsWithField(body, 'targetValue')).toBe(true);
        expect(body.message.join(' ')).toContain('100');
      }

      const large = await environment.create(
        valid({
          goalType: 'FIXED_AMOUNT',
          period: '2026-04',
          targetValue: 999999999,
        }),
      );
      expect(large.status).toBe(201);
      expect(environment.goals.docs).toHaveLength(3);
    });

    it.each(['userId', 'id', 'createdAt', 'updatedAt', 'otroCampo'])(
      'CA-RF21-36 rechaza el campo no declarado %s',
      async (field) => {
        const { status, body } = await environment.create(
          valid({ [field]: USER_ID }),
        );

        expect(status).toBe(400);
        expect(messageMentionsField(body, field)).toBe(true);
        expect(environment.goals.docs).toHaveLength(0);
      },
    );
  });

  describe('una meta por usuario y mes', () => {
    it.each([
      ['del mismo tipo', valid({ targetValue: 30 })],
      [
        'de otro tipo',
        valid({ goalType: 'FIXED_AMOUNT', targetValue: 300000 }),
      ],
      [
        'con el periodo como fecha completa del mismo mes',
        valid({ period: '2026-11-20' }),
      ],
    ])(
      'CA-RF21-37 responde 409 si ya existe una meta para ese mes (%s) y deja intacta la original',
      async (_case, payload) => {
        const id = await environment.seed({
          goalType: 'PERCENTAGE',
          targetValue: 20,
          period: '2026-11',
        });

        const { status, body } = await environment.create(payload);

        expect(status).toBe(409);
        expect(body).toEqual({
          statusCode: 409,
          message: MESSAGES.duplicate,
          error: 'Conflict',
        });
        expect(environment.goals.docs).toHaveLength(1);
        expect(environment.saved(id)).toMatchObject({
          goalType: 'PERCENTAGE',
          targetValue: 20,
        });
      },
    );

    it('CA-RF21-38 la unicidad es por usuario y por mes: otro usuario y otro mes no chocan', async () => {
      await environment.seed({ period: '2026-11' });

      const ofOtherUser = await environment.create(
        valid({ period: '2026-11' }),
        { token: environment.otherToken },
      );
      const ofOtherMonth = await environment.create(
        valid({ period: '2026-12' }),
      );

      expect(ofOtherUser.status).toBe(201);
      expect(ofOtherMonth.status).toBe(201);
    });

    it('CA-RF21-39 dos peticiones simultáneas para el mismo mes: una responde 201, la otra 409, nunca 500', async () => {
      const [a, b] = await Promise.all([
        environment.create(valid({ targetValue: 20 }), { key: randomUUID() }),
        environment.create(valid({ targetValue: 30 }), { key: randomUUID() }),
      ]);

      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(environment.goals.docs).toHaveLength(1);
      const loser = a.status === 409 ? a : b;
      expect(loser.body).toEqual({
        statusCode: 409,
        message: MESSAGES.duplicate,
        error: 'Conflict',
      });
    });
  });

  describe('idempotencia del POST (Idempotency-Key)', () => {
    it('CA-RF21-40 repetir la petición con la misma clave devuelve la misma respuesta marcada como repetida', async () => {
      const key = randomUUID();

      const first = await environment.create(valid(), { key });
      const second = await environment.create(valid(), { key });

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(second.body.id).toBe(first.body.id);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(environment.goals.docs).toHaveLength(1);
    });

    it('CA-RF21-41 la misma clave con una petición distinta responde 422 y la meta no cambia', async () => {
      const key = randomUUID();
      await environment.create(valid({ targetValue: 20 }), { key });

      const { status, body } = await environment.create(
        valid({ targetValue: 30 }),
        { key },
      );

      expect(status).toBe(422);
      expect(body).toEqual({
        statusCode: 422,
        message:
          'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
        error: 'Unprocessable Entity',
      });
      expect(environment.goals.docs).toHaveLength(1);
      expect(environment.goals.docs[0].targetValue).toBe(20);
    });
  });

  describe('actualSavings enviado al crear', () => {
    it.each([
      ['un texto', 'mucho'],
      ['un texto numérico', '150000'],
      ['null', null],
      ['un booleano', true],
    ])(
      'CA-RF21-67 rechaza un actualSavings que es %s',
      async (_case, actualSavings) => {
        const { status, body } = await environment.create(
          valid({ actualSavings }),
        );

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'actualSavings')).toBe(true);
        expect(environment.goals.docs).toHaveLength(0);
      },
    );
  });
});
