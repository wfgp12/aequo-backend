import mongoose from 'mongoose';
import { DebtSchema } from './debt.schema.js';

// Paquete 6.1.1 (RF-34, RF-36): el esquema de la deuda.
describe('Esquema de Deuda', () => {
  const DebtModel = mongoose.model('DebtTestOnly', DebtSchema);
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    creditor: 'Juan Pérez',
    ...changes,
  });
  const fieldsWithError = (data: Record<string, unknown>) =>
    Object.keys(new DebtModel(data).validateSync()?.errors ?? {});

  describe('forma del documento', () => {
    it('CA-RF34-01 acepta una deuda válida y conserva sus valores', () => {
      const data = validData();
      const debt = new DebtModel(data);

      expect(debt.validateSync()).toBeUndefined();
      expect(String(debt.userId)).toBe(String(data.userId));
      expect(debt.creditor).toBe('Juan Pérez');
      expect(debt.interestType).toBe('NO_INTEREST');
      expect(debt.interestValue).toBe(0);
      expect(debt.settled).toBe(false);
    });

    it('CA-RF34-02 no guarda montos calculables: solo los campos del modelo', () => {
      const fields = Object.keys(DebtSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );
      const extra = {
        amount: 500000,
        borrowedAmount: 500000,
        paid: 100000,
        balance: 400000,
        interest: 10000,
        date: '2026-11-26',
      };
      const plainDoc = new DebtModel(validData(extra)).toObject();

      expect(fields.sort()).toEqual([
        'creditor',
        'interestType',
        'interestValue',
        'settled',
        'userId',
      ]);
      for (const field of Object.keys(extra)) {
        expect(plainDoc).not.toHaveProperty(field);
      }
    });

    it('CA-RF34-03 usa la colección debts y registra las fechas de creación y modificación', () => {
      expect(DebtSchema.get('collection')).toBe('debts');
      expect(DebtSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario dueño', () => {
    it('CA-RF34-04 userId es un ObjectId que referencia a User', () => {
      const field = DebtSchema.path('userId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('User');
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF34-05 rechaza una deuda sin userId o con uno que no es un id (%j)',
      (userId) => {
        expect(fieldsWithError(validData({ userId }))).toEqual([
          'userId',
        ]);
      },
    );
  });

  describe('creditor', () => {
    it.each([undefined, null, '', '   '])(
      'CA-RF34-06 rechaza una deuda sin acreedor (%j)',
      (creditor) => {
        expect(fieldsWithError(validData({ creditor }))).toEqual([
          'creditor',
        ]);
      },
    );

    it('CA-RF34-06 guarda el acreedor sin espacios sobrantes', () => {
      const debt = new DebtModel(
        validData({ creditor: '  Juan Pérez  ' }),
      );

      expect(debt.validateSync()).toBeUndefined();
      expect(debt.creditor).toBe('Juan Pérez');
    });

    it('CA-RF34-07 acepta 50 caracteres (también rodeados de espacios) y rechaza 51', () => {
      expect(
        fieldsWithError(validData({ creditor: 'a'.repeat(50) })),
      ).toEqual([]);
      expect(
        fieldsWithError(validData({ creditor: `  ${'a'.repeat(50)}  ` })),
      ).toEqual([]);
      expect(
        fieldsWithError(validData({ creditor: 'a'.repeat(51) })),
      ).toEqual(['creditor']);
    });
  });

  describe('estado', () => {
    it('CA-RF34-08 settled vale false si no se indica y acepta true', () => {
      const unspecified = new DebtModel(validData());
      const settled = new DebtModel(validData({ settled: true }));

      expect(unspecified.settled).toBe(false);
      expect(settled.validateSync()).toBeUndefined();
      expect(settled.settled).toBe(true);
    });

    it.each([null, 'quizás'])(
      'CA-RF34-08 rechaza settled %j',
      (settled) => {
        expect(fieldsWithError(validData({ settled }))).toEqual(['settled']);
      },
    );
  });

  describe('índices', () => {
    it('CA-RF34-09 hay un índice no único por userId', () => {
      const perUser = DebtSchema.indexes().filter(
        ([fields, options]) =>
          Object.keys(fields).join() === 'userId' && !options?.unique,
      );

      expect(perUser).toHaveLength(1);
      expect(perUser[0][0]).toEqual({ userId: 1 });
    });

    it('CA-RF34-10 el único índice único permite una sola deuda activa por usuario y acreedor, sin distinguir mayúsculas', () => {
      const unique = DebtSchema.indexes().filter(
        ([, options]) => options?.unique,
      );

      expect(unique).toHaveLength(1);
      const [fields, options] = unique[0];
      expect(Object.entries(fields)).toEqual([
        ['userId', 1],
        ['creditor', 1],
      ]);
      expect(options?.partialFilterExpression).toEqual({ settled: false });
      expect(options?.collation).toEqual({ locale: 'es', strength: 2 });
    });
  });

  describe('tipo de interés (RF-36)', () => {
    it.each([
      ['NO_INTEREST', 0],
      ['RATE', 0.02],
      ['FIXED_AMOUNT', 150000],
    ])(
      'CA-RF36-01 acepta %s con el valor %s y los conserva',
      (interestType, interestValue) => {
        const debt = new DebtModel(
          validData({ interestType, interestValue }),
        );

        expect(debt.validateSync()).toBeUndefined();
        expect(debt.interestType).toBe(interestType);
        expect(debt.interestValue).toBe(interestValue);
      },
    );

    it('CA-RF36-02 sin indicar interés la deuda es sin intereses y de valor 0', () => {
      const debt = new DebtModel(validData());

      expect(debt.validateSync()).toBeUndefined();
      expect(debt.interestType).toBe('NO_INTEREST');
      expect(debt.interestValue).toBe(0);
    });

    it('CA-RF36-03 la enumeración tiene exactamente NO_INTEREST, RATE y FIXED_AMOUNT', () => {
      const values = [
        ...(
          DebtSchema.path('interestType') as unknown as {
            enumValues: string[];
          }
        ).enumValues,
      ];

      expect(values.sort()).toEqual(['FIXED_AMOUNT', 'NO_INTEREST', 'RATE']);
    });

    it.each(['LOAN', 'rate', '', null, 1])(
      'CA-RF36-03 rechaza el tipo de interés %j',
      (interestType) => {
        expect(fieldsWithError(validData({ interestType }))).toContain(
          'interestType',
        );
      },
    );

    it.each([0.02, 150000, -1])(
      'CA-RF36-04 sin intereses rechaza el valor %s',
      (interestValue) => {
        expect(
          fieldsWithError(
            validData({ interestType: 'NO_INTEREST', interestValue }),
          ),
        ).toEqual(['interestValue']);
      },
    );

    it('CA-RF36-04 sin indicar el tipo rechaza un valor distinto de 0', () => {
      expect(fieldsWithError(validData({ interestValue: 0.02 }))).toEqual([
        'interestValue',
      ]);
    });

    it.each([0.0001, 1])('CA-RF36-05 acepta la tasa %s', (interestValue) => {
      const debt = new DebtModel(
        validData({ interestType: 'RATE', interestValue }),
      );

      expect(debt.validateSync()).toBeUndefined();
      expect(debt.interestValue).toBe(interestValue);
    });

    it.each([0, -0.02, 1.01, 2])(
      'CA-RF36-05 rechaza la tasa %s (debe ser mayor que 0 y hasta 1)',
      (interestValue) => {
        expect(
          fieldsWithError(validData({ interestType: 'RATE', interestValue })),
        ).toEqual(['interestValue']);
      },
    );

    it.each(['RATE', 'FIXED_AMOUNT'])(
      'CA-RF36-06 %s sin valor se rechaza',
      (interestType) => {
        expect(fieldsWithError(validData({ interestType }))).toEqual([
          'interestValue',
        ]);
      },
    );

    it.each([0.01, 150000.5, 25000000])(
      'CA-RF36-07 acepta el monto fijo %s sin redondear',
      (interestValue) => {
        const debt = new DebtModel(
          validData({ interestType: 'FIXED_AMOUNT', interestValue }),
        );

        expect(debt.validateSync()).toBeUndefined();
        expect(debt.interestValue).toBe(interestValue);
      },
    );

    it.each([0, -1])(
      'CA-RF36-07 rechaza el monto fijo %s',
      (interestValue) => {
        expect(
          fieldsWithError(
            validData({ interestType: 'FIXED_AMOUNT', interestValue }),
          ),
        ).toEqual(['interestValue']);
      },
    );

    describe.each(['NO_INTEREST', 'RATE', 'FIXED_AMOUNT'])(
      'valor no finito con %s',
      (interestType) => {
        it.each([null, 'abc', Number.POSITIVE_INFINITY])(
          'CA-RF36-08 rechaza el valor %s',
          (interestValue) => {
            expect(
              fieldsWithError(validData({ interestType, interestValue })),
            ).toEqual(['interestValue']);
          },
        );
      },
    );

    it.each([
      ['RATE', 0.02, 'NO_INTEREST', 0],
      ['FIXED_AMOUNT', 150000, 'RATE', 0.02],
    ])(
      'CA-RF36-09 en una deuda guardada con %s %s, cambiar solo el tipo a %s se rechaza',
      async (savedType, savedValue, newType, newValue) => {
        // `hydrate` reproduce un documento leído de la base: ningún campo está modificado.
        const saved = () =>
          DebtModel.hydrate({
            _id: newId(),
            ...validData({
              interestType: savedType,
              interestValue: savedValue,
              settled: false,
            }),
          });
        const errorsWhen = (debt: ReturnType<typeof saved>) =>
          debt.validate().then(
            () => [],
            (error: mongoose.Error.ValidationError) =>
              Object.keys(error.errors),
          );

        const onlyType = saved();
        onlyType.set('interestType', newType);
        const typeAndValue = saved();
        typeAndValue.set({ interestType: newType, interestValue: newValue });

        expect(await errorsWhen(onlyType)).toEqual(['interestValue']);
        expect(await errorsWhen(typeAndValue)).toEqual([]);
      },
    );
  });
});
