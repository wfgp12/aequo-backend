import mongoose from 'mongoose';
import { BudgetSchema } from './budget.schema.js';

// Paquete 7.1.1 (RF-39): el esquema del presupuesto mensual por categoría.
describe('Esquema de Presupuesto', () => {
  const BudgetModel = mongoose.model('BudgetTestOnly', BudgetSchema);
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    categoryId: newId(),
    period: '2026-12',
    amount: 600000,
    ...changes,
  });
  const errorFields = async (doc: mongoose.Document) => {
    try {
      await doc.validate();
      return [];
    } catch (error) {
      return Object.keys((error as mongoose.Error.ValidationError).errors);
    }
  };
  const fieldsWithError = (data: Record<string, unknown>) =>
    errorFields(new BudgetModel(data));

  describe('forma del documento', () => {
    it('CA-RF39-01 acepta un presupuesto válido y conserva sus valores', async () => {
      const data = validData();
      const budget = new BudgetModel(data);

      expect(await errorFields(budget)).toEqual([]);
      expect(String(budget.userId)).toBe(String(data.userId));
      expect(String(budget.categoryId)).toBe(String(data.categoryId));
      expect(budget.period.toISOString()).toBe('2026-12-01T00:00:00.000Z');
      expect(budget.amount).toBe(600000);
    });

    it('CA-RF39-02 guarda solo los campos del modelo', () => {
      const fields = Object.keys(BudgetSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );
      const extra = {
        spent: 100000,
        actualAmount: 100000,
        remaining: 500000,
        description: 'Mercado',
        paid: true,
      };
      const plainDoc = new BudgetModel(validData(extra)).toObject();

      expect(fields.sort()).toEqual([
        'amount',
        'categoryId',
        'period',
        'userId',
      ]);
      for (const field of Object.keys(extra)) {
        expect(plainDoc).not.toHaveProperty(field);
      }
    });

    it('CA-RF39-03 usa la colección budgets y registra las fechas de creación y modificación', () => {
      expect(BudgetSchema.get('collection')).toBe('budgets');
      expect(BudgetSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario y categoría', () => {
    it.each([
      ['userId', 'User'],
      ['categoryId', 'Category'],
    ])('CA-RF39-04 %s es un ObjectId que referencia a %s', (name, ref) => {
      const field = BudgetSchema.path(name);

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe(ref);
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF39-05 rechaza un presupuesto sin userId o con uno que no es un id (%j)',
      async (userId) => {
        expect(await fieldsWithError(validData({ userId }))).toEqual([
          'userId',
        ]);
      },
    );

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF39-06 rechaza un presupuesto sin categoryId o con uno que no es un id (%j)',
      async (categoryId) => {
        expect(await fieldsWithError(validData({ categoryId }))).toEqual([
          'categoryId',
        ]);
      },
    );
  });

  describe('mes', () => {
    it.each([undefined, null, 'no-es-fecha'])(
      'CA-RF39-07 rechaza el mes %j',
      async (period) => {
        expect(await fieldsWithError(validData({ period }))).toEqual([
          'period',
        ]);
      },
    );

    it.each([
      ['2026-12-31', '2026-12-01T00:00:00.000Z'],
      ['2026-12-31T23:59:59.999Z', '2026-12-01T00:00:00.000Z'],
      ['2027-02-28', '2027-02-01T00:00:00.000Z'],
      ['2028-02-29', '2028-02-01T00:00:00.000Z'],
    ])(
      'CA-RF39-08 normaliza %s al día 1 a las 00:00 UTC',
      (period, expected) => {
        const budget = new BudgetModel(validData({ period }));

        expect(budget.period.toISOString()).toBe(expected);
      },
    );

    it('CA-RF39-08 también normaliza el mes al cambiarlo en un presupuesto ya creado', () => {
      const budget = new BudgetModel(validData());

      budget.set('period', '2027-01-31');

      expect(budget.period.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    });
  });

  describe('monto', () => {
    it.each([undefined, null, 'abc'])(
      'CA-RF39-09 rechaza el monto %j',
      async (amount) => {
        expect(await fieldsWithError(validData({ amount }))).toEqual([
          'amount',
        ]);
      },
    );

    it.each([0, -0.01, -600000, Infinity])(
      'CA-RF39-10 rechaza el monto %s',
      async (amount) => {
        expect(await fieldsWithError(validData({ amount }))).toEqual([
          'amount',
        ]);
      },
    );

    it.each([0.01, 119802.13, 1000000000000])(
      'CA-RF39-11 acepta el monto %s sin redondear ni tope',
      async (amount) => {
        const budget = new BudgetModel(validData({ amount }));

        expect(await errorFields(budget)).toEqual([]);
        expect(budget.amount).toBe(amount);
      },
    );
  });

  describe('índices', () => {
    it('CA-RF39-12 el único índice único permite un solo presupuesto por usuario, mes y categoría', () => {
      const unique = BudgetSchema.indexes().filter(
        ([, options]) => options?.unique,
      );

      expect(unique).toHaveLength(1);
      const [fields, options] = unique[0];
      expect(Object.entries(fields)).toEqual([
        ['userId', 1],
        ['period', 1],
        ['categoryId', 1],
      ]);
      expect(options?.partialFilterExpression).toBeUndefined();
    });

    it('CA-RF39-12 no hay índices sueltos de userId ni de period', () => {
      const indexed = BudgetSchema.indexes().map(([fields]) =>
        Object.keys(fields).join(),
      );

      expect(indexed).not.toContain('userId');
      expect(indexed).not.toContain('period');
    });
  });
});
