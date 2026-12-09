import mongoose from 'mongoose';
import {
  GOAL_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  messageStartsWithField,
  expectedGoal,
  useGoalsEnvironment,
} from '../../test/savings/goals-harness.js';

const ERROR_404 = {
  statusCode: 404,
  message: MESSAGES.notFound,
  error: 'Not Found',
};
const missingId = () => new mongoose.Types.ObjectId().toString();

describe('GET /savings/goals y GET /savings/goals/:id (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useGoalsEnvironment();

  describe('listar', () => {
    it('CA-RF21-42 lista solo las metas del usuario, de la más reciente a la más antigua', async () => {
      await environment.seed({ period: '2026-09' });
      await environment.seed({ period: '2026-11' });
      await environment.seed({ period: '2026-10' });
      const foreign = await environment.seed(
        { period: '2026-11' },
        OTHER_USER_ID,
      );

      const { status, body } = await environment.list();

      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(['items']);
      expect(body.items).toHaveLength(3);
      expect(body.items.map((goal: { period: string }) => goal.period)).toEqual(
        ['2026-11', '2026-10', '2026-09'],
      );
      for (const goal of body.items) {
        expect(goal).toEqual(expectedGoal());
        expect(Object.keys(goal).sort()).toEqual(GOAL_KEYS);
        expect(goal.id).not.toBe(foreign);
      }
    });

    it('CA-RF21-43 sin metas la lista es vacía, no 404', async () => {
      const { status, body } = await environment.list();

      expect(status).toBe(200);
      expect(body).toEqual({ items: [] });
    });

    it.each([
      ['from=2026-09&to=2026-11', ['2026-11', '2026-10', '2026-09']],
      ['from=2026-11', ['2026-12', '2026-11']],
      ['to=2026-09', ['2026-09', '2026-08']],
    ])(
      'CA-RF21-44 el filtro %s incluye los extremos',
      async (query, expectedValues) => {
        for (const period of [
          '2026-08',
          '2026-09',
          '2026-10',
          '2026-11',
          '2026-12',
        ]) {
          await environment.seed({ period });
        }

        const { status, body } = await environment.list(query);

        expect(status).toBe(200);
        expect(
          body.items.map((goal: { period: string }) => goal.period),
        ).toEqual(expectedValues);
      },
    );

    it.each([
      'from=2026-13',
      'to=noviembre',
      'from=2026-11-01',
      'from=2026-12&to=2026-11',
      'type=PERCENTAGE',
    ])('CA-RF21-45 rechaza la consulta inválida %s con 400', async (query) => {
      const { status, body } = await environment.list(query);

      expect(status).toBe(400);
      expect(Array.isArray(body.message)).toBe(true);
      expect(body.message.length).toBeGreaterThan(0);
    });
  });

  describe('consultar una meta', () => {
    it('CA-RF21-46 devuelve exactamente la meta propia con la forma del contrato', async () => {
      const id = await environment.seed({
        goalType: 'FIXED_AMOUNT',
        targetValue: 300000,
        period: '2026-11',
        actualSavings: 150000,
      });

      const { status, body } = await environment.get(id);

      expect(status).toBe(200);
      expect(body).toEqual(
        expectedGoal({
          id,
          goalType: 'FIXED_AMOUNT',
          targetValue: 300000,
          period: '2026-11',
          actualSavings: 150000,
        }),
      );
      expect(Object.keys(body).sort()).toEqual(GOAL_KEYS);
    });

    it('CA-RF21-47 una meta inexistente y una de otro usuario responden 404 con el mismo mensaje, no 403', async () => {
      const ofOther = await environment.seed(
        { period: '2026-11' },
        OTHER_USER_ID,
      );

      const nonexistent = await environment.get(missingId());
      const foreign = await environment.get(ofOther);

      expect(nonexistent.status).toBe(404);
      expect(nonexistent.body).toEqual(ERROR_404);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual(ERROR_404);
    });

    it.each([
      ['GET', (id: string) => environment.get(id)],
      ['PATCH', (id: string) => environment.update(id, { targetValue: 25 })],
      ['DELETE', (id: string) => environment.remove(id)],
    ])(
      'CA-RF21-48 %s con un id mal formado responde 400 con un texto que empieza por id',
      async (_method, req) => {
        const { status, body } = await req('abc');

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'id')).toBe(true);
      },
    );
  });
});
