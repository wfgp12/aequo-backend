import mongoose from 'mongoose';
import { GoalType } from './saving-goal.enums.js';
import { SavingGoalSchema } from './saving-goal.schema.js';

// Paquete 4.1.1 (RF-21): el esquema de la meta de ahorro mensual, por porcentaje del ingreso propio o monto fijo.
describe('Esquema de Meta de ahorro', () => {
  const SavingGoalModel = mongoose.model(
    'MetaAhorroSoloParaPruebas',
    SavingGoalSchema,
  );
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    goalType: 'FIXED_AMOUNT',
    targetValue: 300000,
    period: new Date('2026-11-01T00:00:00Z'),
    ...changes,
  });
  const without = (field: string) => {
    const data: Record<string, unknown> = validData();
    delete data[field];
    return data;
  };
  const fieldsWithError = (data: Record<string, unknown>) =>
    Object.keys(new SavingGoalModel(data).validateSync()?.errors ?? {});
  const uniqueOnes = () =>
    SavingGoalSchema.indexes().filter(([, options]) => options?.unique);

  describe('forma del documento', () => {
    it('CA-RF21-01 acepta una meta de porcentaje válida y conserva sus valores', () => {
      const goal = new SavingGoalModel(
        validData({ goalType: 'PERCENTAGE', targetValue: 20 }),
      );

      expect(goal.validateSync()).toBeUndefined();
      expect(goal.goalType).toBe('PERCENTAGE');
      expect(goal.targetValue).toBe(20);
      expect(goal.period).toEqual(new Date('2026-11-01T00:00:00Z'));
    });

    it('CA-RF21-02 acepta una meta de monto fijo válida y conserva sus valores', () => {
      const goal = new SavingGoalModel(
        validData({ goalType: 'FIXED_AMOUNT', targetValue: 300000 }),
      );

      expect(goal.validateSync()).toBeUndefined();
      expect(goal.goalType).toBe('FIXED_AMOUNT');
      expect(goal.targetValue).toBe(300000);
      expect(goal.period).toEqual(new Date('2026-11-01T00:00:00Z'));
    });

    it('CA-RF21-03 guarda solo los campos del modelo: sin acumulado ni plazo', () => {
      const fields = Object.keys(SavingGoalSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );

      expect(fields.sort()).toEqual([
        'actualSavings',
        'goalType',
        'period',
        'targetValue',
        'userId',
      ]);
    });

    it('CA-RF21-04 usa la colección savinggoals y registra las fechas de creación y modificación', () => {
      expect(SavingGoalSchema.get('collection')).toBe('savinggoals');
      expect(SavingGoalSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario dueño', () => {
    it('CA-RF21-05 userId es un ObjectId que referencia a Usuario', () => {
      const field = SavingGoalSchema.path('userId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('User');
    });

    it.each([undefined, null])(
      'CA-RF21-06 rechaza una meta sin userId (%s)',
      (value) => {
        expect(fieldsWithError(validData({ userId: value }))).toEqual([
          'userId',
        ]);
      },
    );

    it('CA-RF21-07 rechaza un userId que no es un id', () => {
      expect(fieldsWithError(validData({ userId: 'no-es-un-id' }))).toEqual([
        'userId',
      ]);
    });
  });

  describe('tipo de meta', () => {
    it('CA-RF21-08 acepta PERCENTAGE y FIXED_AMOUNT, y la enumeración tiene solo esos dos valores', () => {
      expect(Object.values(GoalType).sort()).toEqual([
        'FIXED_AMOUNT',
        'PERCENTAGE',
      ]);
      expect(
        fieldsWithError(validData({ goalType: 'PERCENTAGE', targetValue: 20 })),
      ).toEqual([]);
      expect(
        fieldsWithError(
          validData({ goalType: 'FIXED_AMOUNT', targetValue: 300000 }),
        ),
      ).toEqual([]);
    });

    it.each(['OBJETIVO', 'percentage', ''])(
      'CA-RF21-09 rechaza el tipo fuera de la enumeración (%j)',
      (goalType) => {
        expect(fieldsWithError(validData({ goalType }))).toEqual(['goalType']);
      },
    );

    it('CA-RF21-10 rechaza una meta sin tipo', () => {
      expect(fieldsWithError(without('goalType'))).toEqual(['goalType']);
    });
  });

  describe('valor de la meta', () => {
    it.each([undefined, null])(
      'CA-RF21-11 rechaza una meta sin targetValue (%s)',
      (value) => {
        expect(fieldsWithError(validData({ targetValue: value }))).toEqual([
          'targetValue',
        ]);
      },
    );

    it('CA-RF21-12 rechaza un targetValue que no es número', () => {
      expect(fieldsWithError(validData({ targetValue: 'veinte' }))).toEqual([
        'targetValue',
      ]);
    });

    it.each([
      ['PERCENTAGE', -1],
      ['FIXED_AMOUNT', -50000],
    ])(
      'CA-RF21-13 rechaza un valor negativo (%s, %s)',
      (goalType, targetValue) => {
        expect(fieldsWithError(validData({ goalType, targetValue }))).toEqual([
          'targetValue',
        ]);
      },
    );

    it.each(['PERCENTAGE', 'FIXED_AMOUNT'])(
      'CA-RF21-14 rechaza un valor en cero (%s)',
      (goalType) => {
        expect(
          fieldsWithError(validData({ goalType, targetValue: 0 })),
        ).toEqual(['targetValue']);
      },
    );

    it.each([0.5, 12.5, 20, 100])(
      'CA-RF21-15 acepta el porcentaje %s',
      (targetValue) => {
        expect(
          fieldsWithError(validData({ goalType: 'PERCENTAGE', targetValue })),
        ).toEqual([]);
      },
    );

    it.each([100.01, 150])(
      'CA-RF21-15 rechaza el porcentaje %s por pasar de 100',
      (targetValue) => {
        expect(
          fieldsWithError(validData({ goalType: 'PERCENTAGE', targetValue })),
        ).toEqual(['targetValue']);
      },
    );

    it.each([1, 300000, 1500000.5, 999999999])(
      'CA-RF21-16 acepta el monto fijo %s sin tope superior',
      (targetValue) => {
        expect(
          fieldsWithError(validData({ goalType: 'FIXED_AMOUNT', targetValue })),
        ).toEqual([]);
      },
    );
  });

  describe('periodo mensual', () => {
    it.each([undefined, null])(
      'CA-RF21-17 rechaza una meta sin periodo (%s)',
      (value) => {
        expect(fieldsWithError(validData({ period: value }))).toEqual([
          'period',
        ]);
      },
    );

    it.each(['noviembre', '2026-13-45'])(
      'CA-RF21-18 rechaza un periodo que no es una fecha (%s)',
      (period) => {
        expect(fieldsWithError(validData({ period }))).toEqual(['period']);
      },
    );

    it.each(['noviembre', '2026-13-45'])(
      'CA-RF21-27 el error de un periodo inválido conserva el valor enviado (%s)',
      (period) => {
        const error = new SavingGoalModel(validData({ period })).validateSync()
          ?.errors.period;

        expect(error?.message).toContain(`"${period}"`);
      },
    );

    it.each(['2026-11-01T00:00:00Z', '2026-02-01T00:00:00Z'])(
      'CA-RF21-19 conserva tal cual el primer día del mes a las 00:00 UTC (%s)',
      (period) => {
        const goal = new SavingGoalModel(
          validData({ period: new Date(period) }),
        );

        expect(goal.validateSync()).toBeUndefined();
        expect(goal.period).toEqual(new Date(period));
      },
    );

    it.each([
      ['2026-11-15T18:30:00Z', '2026-11-01T00:00:00.000Z'],
      ['2026-11-30T23:59:59Z', '2026-11-01T00:00:00.000Z'],
      ['2026-12-31T23:59:59Z', '2026-12-01T00:00:00.000Z'],
    ])(
      'CA-RF21-20 normaliza %s al primer día del mes: %s',
      (period, expected) => {
        const goal = new SavingGoalModel(
          validData({ period: new Date(period) }),
        );

        expect(goal.validateSync()).toBeUndefined();
        expect(goal.period.toISOString()).toBe(expected);
      },
    );

    it.each(['2035-06-01T00:00:00Z', '2015-01-01T00:00:00Z'])(
      'CA-RF21-21 acepta el periodo %s',
      (period) => {
        expect(
          fieldsWithError(validData({ period: new Date(period) })),
        ).toEqual([]);
      },
    );
  });

  describe('unicidad: una meta por usuario y periodo', () => {
    it('CA-RF21-22 declara un índice único sobre userId y periodo, en ese orden', () => {
      const index = uniqueOnes().find(
        ([keys]) => 'userId' in keys && 'period' in keys,
      );

      expect(index).toBeDefined();
      expect(Object.keys(index![0])).toEqual(['userId', 'period']);
    });

    it('CA-RF21-23 ese es el único índice único: no es solo por usuario, ni solo por periodo, ni incluye el tipo', () => {
      expect(uniqueOnes().map(([keys]) => Object.keys(keys))).toEqual([
        ['userId', 'period'],
      ]);
    });
  });

  describe('ahorro real del periodo', () => {
    it('CA-RF21-24 acepta un actualSavings numérico y rechaza texto', () => {
      const goal = new SavingGoalModel(validData({ actualSavings: 150000 }));

      expect(goal.validateSync()).toBeUndefined();
      expect(goal.actualSavings).toBe(150000);
      expect(fieldsWithError(validData({ actualSavings: 'mucho' }))).toEqual([
        'actualSavings',
      ]);
    });

    it('CA-RF21-25 actualSavings es opcional y vale 0 al crear la meta', () => {
      const goal = new SavingGoalModel(validData());

      expect(goal.validateSync()).toBeUndefined();
      expect(goal.actualSavings).toBe(0);
    });

    it('CA-RF21-26 acepta un actualSavings negativo', () => {
      const goal = new SavingGoalModel(validData({ actualSavings: -25000 }));

      expect(goal.validateSync()).toBeUndefined();
      expect(goal.actualSavings).toBe(-25000);
    });
  });
});
