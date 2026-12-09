import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  MESSAGES,
  OTHER_USER_ID,
  messageStartsWithField,
  messageMentionsField,
  expectedGoal,
  useGoalsEnvironment,
} from '../../test/savings/goals-harness.js';

const ERROR_404 = {
  statusCode: 404,
  message: MESSAGES.notFound,
  error: 'Not Found',
};
const ERROR_409 = {
  statusCode: 409,
  message: MESSAGES.duplicate,
  error: 'Conflict',
};
const missingId = () => new mongoose.Types.ObjectId().toString();

describe('PATCH /savings/goals/:id (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useGoalsEnvironment();

  /** Lo guardado de una meta, para comprobar que una edición rechazada no cambió nada. */
  const stateOf = (id: string) => {
    const { goalType, targetValue, period, actualSavings } =
      environment.saved(id) ?? {};
    return {
      goalType,
      targetValue,
      period: (period as Date | undefined)?.toISOString(),
      actualSavings,
    };
  };

  describe('ajustar valor y tipo', () => {
    it('CA-RF21-49 ajusta el valor de la meta del mes y deja el resto igual, sin duplicarla', async () => {
      const id = await environment.seed({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });
      const before = { ...environment.saved(id) };

      const { status, body } = await environment.update(id, {
        targetValue: 25,
      });

      expect(status).toBe(200);
      expect(body).toEqual(
        expectedGoal({
          id,
          goalType: 'PERCENTAGE',
          targetValue: 25,
          period: '2026-11',
          actualSavings: 0,
          createdAt: before.createdAt.toISOString(),
        }),
      );
      expect(new Date(body.updatedAt).getTime()).toBeGreaterThanOrEqual(
        before.updatedAt.getTime(),
      );
      expect(environment.goals.docs).toHaveLength(1);
      expect(environment.saved(id)?.targetValue).toBe(25);
    });

    it.each([
      [
        'de porcentaje a monto fijo',
        'PERCENTAGE',
        20,
        { goalType: 'FIXED_AMOUNT', targetValue: 300000 },
      ],
      [
        'de monto fijo a porcentaje',
        'FIXED_AMOUNT',
        300000,
        { goalType: 'PERCENTAGE', targetValue: 15 },
      ],
    ])(
      'CA-RF21-50 cambia el tipo y el valor a la vez %s',
      async (_case, goalType, targetValue, change) => {
        const id = await environment.seed({ goalType, targetValue });

        const { status, body } = await environment.update(id, change);

        expect(status).toBe(200);
        expect(body.goalType).toBe(change.goalType);
        expect(body.targetValue).toBe(change.targetValue);
        expect(environment.saved(id)).toMatchObject(change);
      },
    );

    it('CA-RF21-51 enviar solo el valor lo revalida contra el tipo guardado: tope de 100 en porcentaje, sin tope en monto fijo', async () => {
      const percentage = await environment.seed({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-10',
      });
      const amount = await environment.seed({
        goalType: 'FIXED_AMOUNT',
        targetValue: 300000,
        period: '2026-11',
      });

      const rejected = await environment.update(percentage, {
        targetValue: 150,
      });
      const acceptedAmount = await environment.update(amount, {
        targetValue: 150,
      });

      expect(rejected.status).toBe(400);
      expect(messageStartsWithField(rejected.body, 'targetValue')).toBe(true);
      expect(rejected.body.message.join(' ')).toContain('100');
      expect(environment.saved(percentage)?.targetValue).toBe(20);
      expect(acceptedAmount.status).toBe(200);
      expect(acceptedAmount.body.targetValue).toBe(150);

      const atCap = await environment.update(percentage, { targetValue: 100 });
      expect(atCap.status).toBe(200);
      expect(atCap.body.targetValue).toBe(100);
    });

    it.each([
      ['de monto fijo a porcentaje', 'FIXED_AMOUNT', 300000, 'PERCENTAGE'],
      ['de porcentaje a monto fijo', 'PERCENTAGE', 20, 'FIXED_AMOUNT'],
    ])(
      'CA-RF21-52 cambiar el tipo %s sin enviar el valor responde 400 y no cambia nada',
      async (_case, goalType, targetValue, newType) => {
        const id = await environment.seed({ goalType, targetValue });
        const before = stateOf(id);

        const { status, body } = await environment.update(id, {
          goalType: newType,
        });

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'targetValue')).toBe(true);
        expect(body.message.join(' ')).toContain('goalType');
        expect(stateOf(id)).toEqual(before);
      },
    );

    it('CA-RF21-65 al cambiar el tipo, el valor enviado se valida contra el tipo nuevo', async () => {
      const amount = await environment.seed({
        goalType: 'FIXED_AMOUNT',
        targetValue: 300000,
        period: '2026-10',
      });
      const percentage = await environment.seed({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });
      const before = stateOf(amount);

      const rejected = await environment.update(amount, {
        goalType: 'PERCENTAGE',
        targetValue: 300000,
      });
      const accepted = await environment.update(percentage, {
        goalType: 'FIXED_AMOUNT',
        targetValue: 150,
      });

      expect(rejected.status).toBe(400);
      expect(messageStartsWithField(rejected.body, 'targetValue')).toBe(true);
      expect(rejected.body.message.join(' ')).toContain('100');
      expect(stateOf(amount)).toEqual(before);
      expect(accepted.status).toBe(200);
      expect(accepted.body).toMatchObject({
        goalType: 'FIXED_AMOUNT',
        targetValue: 150,
      });
    });
  });

  describe('edición inválida: 400 y la meta no cambia', () => {
    it.each([
      ['targetValue en cero', 'targetValue', { targetValue: 0 }],
      ['targetValue negativo', 'targetValue', { targetValue: -3 }],
      ['targetValue como texto', 'targetValue', { targetValue: '20' }],
      [
        'goalType fuera de la enumeración',
        'goalType',
        { goalType: 'OBJETIVO', targetValue: 20 },
      ],
      ['targetValue null', 'targetValue', { targetValue: null }],
    ])('CA-RF21-53 %s', async (_case, field, payload) => {
      const id = await environment.seed();
      const before = stateOf(id);

      const { status, body } = await environment.update(id, payload);

      expect(status).toBe(400);
      expect(messageStartsWithField(body, field)).toBe(true);
      expect(stateOf(id)).toEqual(before);
    });

    it('CA-RF21-54 un cuerpo vacío responde 400 y la meta no cambia', async () => {
      const id = await environment.seed();
      const before = stateOf(id);

      const { status } = await environment.update(id, {});

      expect(status).toBe(400);
      expect(stateOf(id)).toEqual(before);
    });

    it.each(['userId', 'id', 'createdAt', 'updatedAt'])(
      'CA-RF21-55 rechaza el campo no editable %s, solo o junto a un campo válido, sin cambiar nada',
      async (field) => {
        const id = await environment.seed({ targetValue: 20 });
        const before = stateOf(id);

        const only = await environment.update(id, { [field]: OTHER_USER_ID });
        const together = await environment.update(id, {
          targetValue: 25,
          [field]: OTHER_USER_ID,
        });

        for (const response of [only, together]) {
          expect(response.status).toBe(400);
          expect(messageMentionsField(response.body, field)).toBe(true);
        }
        expect(stateOf(id)).toEqual(before);
      },
    );

    it('CA-RF21-56 repetir el mismo ajuste es inofensivo: responde 200 con la misma meta', async () => {
      const id = await environment.seed({ targetValue: 20 });

      const first = await environment.update(id, { targetValue: 25 });
      const second = await environment.update(id, { targetValue: 25 });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect({ ...second.body, updatedAt: undefined }).toEqual({
        ...first.body,
        updatedAt: undefined,
      });
      expect(environment.goals.docs).toHaveLength(1);
    });

    it('CA-RF21-57 editar la meta de otro usuario o una inexistente responde 404 con el mismo mensaje', async () => {
      const ofOther = await environment.seed(
        { targetValue: 20, period: '2026-11' },
        OTHER_USER_ID,
      );
      const before = stateOf(ofOther);

      const cases = [
        await environment.update(ofOther, { targetValue: 25 }),
        await environment.update(ofOther, { period: '2027-01' }),
        await environment.update(missingId(), { targetValue: 25 }),
      ];

      for (const response of cases) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(ERROR_404);
      }
      expect(stateOf(ofOther)).toEqual(before);
    });
  });

  describe('actualSavings', () => {
    it('CA-RF21-68 se puede editar el actualSavings, positivo, negativo o cero, sin exigir targetValue', async () => {
      const id = await environment.seed({ targetValue: 20, actualSavings: 0 });

      for (const actualSavings of [150000, -25000, 0]) {
        const { status, body } = await environment.update(id, {
          actualSavings,
        });
        expect(status, String(actualSavings)).toBe(200);
        expect(body).toEqual(
          expectedGoal({
            id,
            goalType: 'PERCENTAGE',
            targetValue: 20,
            period: '2026-11',
            actualSavings,
          }),
        );
        expect(environment.saved(id)?.actualSavings).toBe(actualSavings);
      }
    });

    it.each([
      ['un texto', 'mucho'],
      ['un texto numérico', '150000'],
      ['null', null],
    ])(
      'CA-RF21-69 rechaza un actualSavings que es %s',
      async (_case, actualSavings) => {
        const id = await environment.seed({ actualSavings: 1000 });
        const before = stateOf(id);

        const { status, body } = await environment.update(id, {
          actualSavings,
        });

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'actualSavings')).toBe(true);
        expect(stateOf(id)).toEqual(before);
      },
    );
  });

  describe('mover la meta a otro mes', () => {
    it('CA-RF21-70 mueve la meta a un mes libre (YYYY-MM o fecha completa) y libera el mes anterior', async () => {
      const id = await environment.seed({ targetValue: 20, period: '2026-11' });
      const other = await environment.seed({
        targetValue: 30,
        period: '2026-12',
      });

      const toJanuary = await environment.update(id, { period: '2027-01' });
      const toMarch = await environment.update(other, { period: '2027-03-20' });

      expect(toJanuary.status).toBe(200);
      expect(toJanuary.body).toEqual(
        expectedGoal({
          id,
          goalType: 'PERCENTAGE',
          targetValue: 20,
          period: '2027-01',
          actualSavings: 0,
        }),
      );
      expect(toMarch.status).toBe(200);
      expect(toMarch.body.period).toBe('2027-03');
      expect(environment.goals.docs).toHaveLength(2);
      expect(environment.saved(id)?.period.toISOString()).toBe(
        '2027-01-01T00:00:00.000Z',
      );
      expect(environment.saved(other)?.period.toISOString()).toBe(
        '2027-03-01T00:00:00.000Z',
      );

      const newOne = await environment.create({
        goalType: 'PERCENTAGE',
        targetValue: 10,
        period: '2026-11',
      });
      expect(newOne.status).toBe(201);
    });

    it.each([
      ['en YYYY-MM', { period: '2026-12' }],
      ['como fecha completa', { period: '2026-12-15' }],
      ['junto a otro campo válido', { period: '2026-12', targetValue: 40 }],
    ])(
      'CA-RF21-71 mover la meta a un mes que ya tiene otra (%s) responde 409 y no cambia ninguna',
      async (_case, payload) => {
        const moved = await environment.seed({
          targetValue: 20,
          period: '2026-11',
        });
        const occupant = await environment.seed({
          targetValue: 30,
          period: '2026-12',
        });
        const before = [stateOf(moved), stateOf(occupant)];

        const { status, body } = await environment.update(moved, payload);

        expect(status).toBe(409);
        expect(body).toEqual(ERROR_409);
        expect([stateOf(moved), stateOf(occupant)]).toEqual(before);
      },
    );

    it.each(['2026-11', '2026-11-25'])(
      'CA-RF21-72 mover una meta a su propio mes (%s) no es conflicto',
      async (period) => {
        const id = await environment.seed({
          targetValue: 20,
          period: '2026-11',
        });

        const { status, body } = await environment.update(id, { period });

        expect(status).toBe(200);
        expect(body).toEqual(
          expectedGoal({ id, targetValue: 20, period: '2026-11' }),
        );
        expect(environment.goals.docs).toHaveLength(1);
      },
    );

    it('CA-RF21-73 un mes ocupado por otro usuario no estorba', async () => {
      const mine = await environment.seed({ period: '2026-11' });
      const ofOther = await environment.seed(
        { period: '2027-01' },
        OTHER_USER_ID,
      );
      const beforeOther = stateOf(ofOther);

      const { status, body } = await environment.update(mine, {
        period: '2027-01',
      });

      expect(status).toBe(200);
      expect(body.period).toBe('2027-01');
      expect(stateOf(ofOther)).toEqual(beforeOther);
    });

    it.each([
      'noviembre',
      '2026-13',
      '2026-1',
      '2027-02-29',
      '2026-11-15T10:00:00Z',
      null,
    ])(
      'CA-RF21-74 rechaza el periodo inválido %j al editar',
      async (period) => {
        const id = await environment.seed({ period: '2026-11' });
        const before = stateOf(id);

        const { status, body } = await environment.update(id, { period });

        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'period')).toBe(true);
        expect(stateOf(id)).toEqual(before);
      },
    );

    it('CA-RF21-75 dos movimientos simultáneos al mismo mes libre: uno responde 200, el otro 409, nunca 500', async () => {
      const a = await environment.seed({ period: '2026-11' });
      const b = await environment.seed({ period: '2026-12' });

      const [first, second] = await Promise.all([
        environment.update(a, { period: '2027-01' }),
        environment.update(b, { period: '2027-01' }),
      ]);

      expect([first.status, second.status].sort()).toEqual([200, 409]);
      const loser = first.status === 409 ? first : second;
      expect(loser.body).toEqual(ERROR_409);
      const inJanuary = environment.goals.docs.filter(
        (doc) => doc.period.toISOString() === '2027-01-01T00:00:00.000Z',
      );
      expect(inJanuary).toHaveLength(1);
      expect(environment.goals.docs).toHaveLength(2);
    });

    it('CA-RF21-75 un movimiento y una creación simultáneos para el mismo mes libre: solo uno gana, nunca 500', async () => {
      const id = await environment.seed({ period: '2026-11' });

      const [ledgerEntry, creation] = await Promise.all([
        environment.update(id, { period: '2027-01' }),
        environment.create(
          { goalType: 'FIXED_AMOUNT', targetValue: 300000, period: '2027-01' },
          { key: randomUUID() },
        ),
      ]);

      expect([ledgerEntry.status, creation.status]).toSatisfy(
        ([m, c]: number[]) =>
          (m === 200 && c === 409) || (m === 409 && c === 201),
      );
      const inJanuary = environment.goals.docs.filter(
        (doc) => doc.period.toISOString() === '2027-01-01T00:00:00.000Z',
      );
      expect(inJanuary).toHaveLength(1);
    });
  });
});
