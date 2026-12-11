import mongoose from 'mongoose';
import { FixedObligationSchema } from './fixed-obligation.schema.js';

// Paquete 7.1.1 (RF-40): el esquema de la obligación fija del mes.
describe('Esquema de Obligación fija', () => {
  const ObligationModel = mongoose.model(
    'FixedObligationTestOnly',
    FixedObligationSchema,
  );
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    categoryId: newId(),
    period: '2026-12',
    description: 'Arriendo',
    budgetedAmount: 1200000,
    ...changes,
  });
  // `validate()` y no `validateSync()`: la regla entre campos puede vivir en un validador o en un hook.
  const errorFields = async (doc: mongoose.Document) => {
    try {
      await doc.validate();
      return [];
    } catch (error) {
      return Object.keys((error as mongoose.Error.ValidationError).errors);
    }
  };
  const fieldsWithError = (data: Record<string, unknown>) =>
    errorFields(new ObligationModel(data));
  const REFERENCES = ['transactionId', 'purchaseId'];

  describe('forma del documento', () => {
    it('CA-RF40-01 una obligación válida nace pendiente y sin egreso', async () => {
      const data = validData();
      const obligation = new ObligationModel(data);

      expect(await errorFields(obligation)).toEqual([]);
      expect(String(obligation.userId)).toBe(String(data.userId));
      expect(String(obligation.categoryId)).toBe(String(data.categoryId));
      expect(obligation.period.toISOString()).toBe('2026-12-01T00:00:00.000Z');
      expect(obligation.description).toBe('Arriendo');
      expect(obligation.budgetedAmount).toBe(1200000);
      expect(obligation.paid).toBe(false);
      expect(obligation.transactionId).toBeNull();
      expect(obligation.purchaseId).toBeNull();
    });

    it('CA-RF40-02 guarda solo los campos del modelo', () => {
      const fields = Object.keys(FixedObligationSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );
      const extra = {
        paidAmount: 1250000,
        paidDate: '2026-12-05',
        dueDate: '2026-12-10',
        amount: 1200000,
        recurring: true,
      };
      const plainDoc = new ObligationModel(validData(extra)).toObject();

      expect(fields.sort()).toEqual([
        'budgetedAmount',
        'categoryId',
        'description',
        'paid',
        'period',
        'purchaseId',
        'transactionId',
        'userId',
      ]);
      for (const field of Object.keys(extra)) {
        expect(plainDoc).not.toHaveProperty(field);
      }
    });

    it('CA-RF40-03 usa la colección fixedobligations y registra las fechas de creación y modificación', () => {
      expect(FixedObligationSchema.get('collection')).toBe('fixedobligations');
      expect(FixedObligationSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario, categoría y egreso', () => {
    it.each([
      ['userId', 'User'],
      ['categoryId', 'Category'],
      ['transactionId', 'Transaction'],
      ['purchaseId', 'CreditPurchase'],
    ])('CA-RF40-04 %s es un ObjectId que referencia a %s', (name, ref) => {
      const field = FixedObligationSchema.path(name);

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe(ref);
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF40-05 rechaza una obligación sin userId o con uno que no es un id (%j)',
      async (userId) => {
        expect(await fieldsWithError(validData({ userId }))).toEqual([
          'userId',
        ]);
      },
    );

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF40-06 rechaza una obligación sin categoryId o con uno que no es un id (%j)',
      async (categoryId) => {
        expect(await fieldsWithError(validData({ categoryId }))).toEqual([
          'categoryId',
        ]);
      },
    );
  });

  describe('mes', () => {
    it.each([undefined, null, 'no-es-fecha'])(
      'CA-RF40-07 rechaza el mes %j',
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
      'CA-RF40-08 normaliza %s al día 1 a las 00:00 UTC',
      (period, expected) => {
        const obligation = new ObligationModel(validData({ period }));

        expect(obligation.period.toISOString()).toBe(expected);
      },
    );

    it('CA-RF40-08 también normaliza el mes al cambiarlo en una obligación ya creada', () => {
      const obligation = new ObligationModel(validData());

      obligation.set('period', '2027-01-31');

      expect(obligation.period.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    });
  });

  describe('descripción', () => {
    it.each([undefined, null, '', '   '])(
      'CA-RF40-09 rechaza una obligación sin descripción (%j)',
      async (description) => {
        expect(await fieldsWithError(validData({ description }))).toEqual([
          'description',
        ]);
      },
    );

    it('CA-RF40-09 guarda la descripción sin espacios sobrantes', async () => {
      const obligation = new ObligationModel(
        validData({ description: '  Arriendo  ' }),
      );

      expect(await errorFields(obligation)).toEqual([]);
      expect(obligation.description).toBe('Arriendo');
    });

    it('CA-RF40-10 acepta 100 caracteres (también rodeados de espacios) y rechaza 101', async () => {
      expect(
        await fieldsWithError(validData({ description: 'a'.repeat(100) })),
      ).toEqual([]);
      expect(
        await fieldsWithError(
          validData({ description: `  ${'a'.repeat(100)}  ` }),
        ),
      ).toEqual([]);
      expect(
        await fieldsWithError(validData({ description: 'a'.repeat(101) })),
      ).toEqual(['description']);
    });
  });

  describe('valor presupuestado', () => {
    it.each([undefined, null, 'abc'])(
      'CA-RF40-11 rechaza el valor presupuestado %j',
      async (budgetedAmount) => {
        expect(await fieldsWithError(validData({ budgetedAmount }))).toEqual([
          'budgetedAmount',
        ]);
      },
    );

    it.each([0, -0.01, -1200000, Infinity])(
      'CA-RF40-12 rechaza el valor presupuestado %s',
      async (budgetedAmount) => {
        expect(await fieldsWithError(validData({ budgetedAmount }))).toEqual([
          'budgetedAmount',
        ]);
      },
    );

    it.each([0.01, 119802.13, 1000000000000])(
      'CA-RF40-13 acepta el valor presupuestado %s sin redondear ni tope',
      async (budgetedAmount) => {
        const obligation = new ObligationModel(validData({ budgetedAmount }));

        expect(await errorFields(obligation)).toEqual([]);
        expect(obligation.budgetedAmount).toBe(budgetedAmount);
      },
    );
  });

  describe('estado y egreso asociado', () => {
    it.each([null, 'quizás'])('CA-RF40-14 rechaza paid %j', async (paid) => {
      expect(await fieldsWithError(validData({ paid }))).toEqual(['paid']);
    });

    it.each(REFERENCES)(
      'CA-RF40-15 %s admite null y rechaza lo que no es un id',
      async (reference) => {
        expect(await fieldsWithError(validData({ [reference]: null }))).toEqual(
          [],
        );
        expect(
          await fieldsWithError(validData({ [reference]: 'no-es-un-id' })),
        ).toEqual([reference]);
      },
    );

    it.each(REFERENCES)(
      'CA-RF40-16 acepta una obligación pagada solo con %s',
      async (reference) => {
        const id = newId();
        const obligation = new ObligationModel(
          validData({ paid: true, [reference]: id }),
        );

        expect(await errorFields(obligation)).toEqual([]);
        expect(obligation.paid).toBe(true);
        expect(String(obligation.get(reference))).toBe(String(id));
      },
    );

    it.each([{}, { transactionId: null, purchaseId: null }])(
      'CA-RF40-17 rechaza una obligación pagada sin egreso (%j)',
      async (references) => {
        expect(
          await fieldsWithError(validData({ paid: true, ...references })),
        ).toEqual(['paid']);
      },
    );

    // Con la clave presente y `undefined`, Mongoose no pone el `null` por defecto: también es «sin egreso».
    const undefinedReferences = {
      transactionId: undefined,
      purchaseId: undefined,
    };

    it('CA-RF40-17 rechaza una obligación pagada con las dos referencias en undefined', async () => {
      expect(
        await fieldsWithError(
          validData({ paid: true, ...undefinedReferences }),
        ),
      ).toEqual(['paid']);
    });

    it('CA-RF40-17 acepta una obligación pendiente con las dos referencias en undefined', async () => {
      expect(await fieldsWithError(validData(undefinedReferences))).toEqual([]);
    });

    it.each(REFERENCES)(
      'CA-RF40-18 rechaza una obligación pendiente con %s',
      async (reference) => {
        expect(
          await fieldsWithError(
            validData({ paid: false, [reference]: newId() }),
          ),
        ).toEqual(['paid']);
        expect(
          await fieldsWithError(validData({ [reference]: newId() })),
        ).toEqual(['paid']);
      },
    );

    it('CA-RF40-25 rechaza una obligación pagada con transactionId y purchaseId a la vez', async () => {
      expect(
        await fieldsWithError(
          validData({
            paid: true,
            transactionId: newId(),
            purchaseId: newId(),
          }),
        ),
      ).toEqual(['paid']);
    });
  });

  describe('cambios sobre una obligación guardada', () => {
    // `hydrate` reproduce un documento leído de la base: nada está marcado como modificado.
    const saved = (changes: Record<string, unknown> = {}) =>
      ObligationModel.hydrate({
        _id: newId(),
        userId: newId(),
        categoryId: newId(),
        period: new Date('2026-12-01T00:00:00.000Z'),
        description: 'Arriendo',
        budgetedAmount: 1200000,
        paid: false,
        transactionId: null,
        purchaseId: null,
        ...changes,
      });
    const pending = () => saved();
    const paidWithMoney = () => saved({ paid: true, transactionId: newId() });

    it.each<[string, () => mongoose.Document, () => Record<string, unknown>]>([
      ['marcar pagada sin egreso', pending, () => ({ paid: true })],
      [
        'marcar pendiente sin quitar el egreso',
        paidWithMoney,
        () => ({ paid: false }),
      ],
      [
        'quitar el egreso a una pagada',
        paidWithMoney,
        () => ({ transactionId: null }),
      ],
      [
        'agregar una segunda referencia',
        paidWithMoney,
        () => ({ purchaseId: newId() }),
      ],
    ])('CA-RF40-19 rechaza %s', async (_case, build, changes) => {
      const obligation = build();

      obligation.set(changes());

      expect(await errorFields(obligation)).toEqual(['paid']);
    });

    it.each<[string, () => mongoose.Document, () => Record<string, unknown>]>([
      [
        'pagar con una transacción',
        pending,
        () => ({ paid: true, transactionId: newId() }),
      ],
      [
        'pagar con una compra con tarjeta',
        pending,
        () => ({ paid: true, purchaseId: newId() }),
      ],
      [
        'deshacer el pago',
        paidWithMoney,
        () => ({ paid: false, transactionId: null }),
      ],
      [
        'pasar de transacción a compra',
        paidWithMoney,
        () => ({ transactionId: null, purchaseId: newId() }),
      ],
    ])('CA-RF40-19 acepta %s', async (_case, build, changes) => {
      const obligation = build();

      obligation.set(changes());

      expect(await errorFields(obligation)).toEqual([]);
    });
  });

  describe('índices', () => {
    const uniqueIndexes = () =>
      FixedObligationSchema.indexes().filter(([, options]) => options?.unique);

    it('CA-RF40-20 hay un índice no único por usuario y mes', () => {
      const perMonth = FixedObligationSchema.indexes().filter(
        ([fields, options]) =>
          Object.keys(fields).join() === 'userId,period' && !options?.unique,
      );

      expect(perMonth).toHaveLength(1);
      expect(perMonth[0][0]).toEqual({ userId: 1, period: 1 });
    });

    it('CA-RF40-20 no hay índices sueltos de userId ni de period', () => {
      const indexed = FixedObligationSchema.indexes().map(([fields]) =>
        Object.keys(fields).join(),
      );

      expect(indexed).not.toContain('userId');
      expect(indexed).not.toContain('period');
    });

    it('CA-RF40-21 ningún índice único impide dos obligaciones iguales en el mismo mes', () => {
      const uniqueFields = uniqueIndexes().flatMap(([fields]) =>
        Object.keys(fields),
      );

      for (const field of ['userId', 'period', 'categoryId', 'description']) {
        expect(uniqueFields).not.toContain(field);
      }
    });

    it('CA-RF40-22 los únicos índices únicos son los de las dos referencias', () => {
      const indexed = uniqueIndexes().map(([fields]) =>
        Object.keys(fields).join(),
      );

      expect(indexed.sort()).toEqual(['purchaseId', 'transactionId']);
    });

    it.each(REFERENCES)(
      'CA-RF40-22 un mismo %s paga como máximo una obligación y las pendientes no chocan',
      (reference) => {
        const matching = uniqueIndexes().filter(
          ([fields]) => Object.keys(fields).join() === reference,
        );

        expect(matching).toHaveLength(1);
        const [fields, options] = matching[0];
        expect(fields).toEqual({ [reference]: 1 });
        expect(options?.partialFilterExpression).toEqual({
          [reference]: { $type: 'objectId' },
        });
      },
    );
  });
});
