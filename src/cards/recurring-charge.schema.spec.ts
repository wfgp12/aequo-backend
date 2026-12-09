import mongoose from 'mongoose';
import { RecurringChargeSchema } from './recurring-charge.schema.js';

// Paquete 5.1.1 (RF-29): el esquema del cargo fijo mensual asociado a una tarjeta.
describe('Esquema de Cargo recurrente', () => {
  const ChargeModel = mongoose.model(
    'RecurringChargeTestOnly',
    RecurringChargeSchema,
  );
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    cardId: newId(),
    description: 'Netflix',
    value: 38900,
    active: true,
    ...changes,
  });
  const without = (field: string) => {
    const data: Record<string, unknown> = validData();
    delete data[field];
    return data;
  };
  const fieldsWithErrors = (data: Record<string, unknown>) =>
    Object.keys(new ChargeModel(data).validateSync()?.errors ?? {});
  const firstKeys = () =>
    RecurringChargeSchema.indexes().map(([indexKeys]) => Object.keys(indexKeys)[0]);

  describe('forma del documento', () => {
    it('CA-RF29-01 acepta un cargo válido y conserva sus valores', () => {
      const charge = new ChargeModel(validData());

      expect(charge.validateSync()).toBeUndefined();
      expect(charge.description).toBe('Netflix');
      expect(charge.value).toBe(38900);
      expect(charge.active).toBe(true);
    });

    it('CA-RF29-02 guarda solo los campos del modelo: sin día de cobro ni acumulados', () => {
      const fields = Object.keys(RecurringChargeSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );

      expect(fields.sort()).toEqual([
        'active',
        'cardId',
        'description',
        'userId',
        'value',
      ]);
    });

    it('CA-RF29-03 usa la colección cargosrecurrentes y registra las fechas de creación y modificación', () => {
      expect(RecurringChargeSchema.get('collection')).toBe('recurringcharges');
      expect(RecurringChargeSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario y tarjeta', () => {
    it('CA-RF29-04 userId es un ObjectId que referencia a User', () => {
      const field = RecurringChargeSchema.path('userId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('User');
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF29-05 rechaza un cargo con userId inválido (%s)',
      (userId) => {
        expect(fieldsWithErrors(validData({ userId }))).toEqual([
          'userId',
        ]);
      },
    );

    it('CA-RF29-06 cardId es un ObjectId que referencia a Card', () => {
      const field = RecurringChargeSchema.path('cardId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('Card');
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF29-07 rechaza un cargo con cardId inválido (%s)',
      (cardId) => {
        expect(fieldsWithErrors(validData({ cardId }))).toEqual([
          'cardId',
        ]);
      },
    );
  });

  describe('descripción', () => {
    it.each([undefined, null, '', '   '])(
      'CA-RF29-08 rechaza un cargo sin descripción (%j)',
      (description) => {
        expect(fieldsWithErrors(validData({ description }))).toEqual([
          'description',
        ]);
      },
    );

    it('CA-RF29-09 guarda la descripción sin espacios sobrantes', () => {
      const charge = new ChargeModel(
        validData({ description: '  Netflix  ' }),
      );

      expect(charge.validateSync()).toBeUndefined();
      expect(charge.description).toBe('Netflix');
    });

    it('CA-RF29-10 acepta una descripción de 100 caracteres y rechaza una de 101', () => {
      expect(
        fieldsWithErrors(validData({ description: 'a'.repeat(100) })),
      ).toEqual([]);
      expect(
        fieldsWithErrors(validData({ description: 'a'.repeat(101) })),
      ).toEqual(['description']);
    });
  });

  describe('valor', () => {
    it.each([undefined, null, 'barato'])(
      'CA-RF29-11 rechaza un cargo con valor ausente o no numérico (%s)',
      (value) => {
        expect(fieldsWithErrors(validData({ value }))).toEqual(['value']);
      },
    );

    it.each([0, -38900])(
      'CA-RF29-12 rechaza un valor en cero o negativo (%s)',
      (value) => {
        expect(fieldsWithErrors(validData({ value }))).toEqual(['value']);
      },
    );

    it.each([1, 38900, 1500000.5, 999999999])(
      'CA-RF29-13 acepta el valor %s sin tope superior',
      (value) => {
        const charge = new ChargeModel(validData({ value }));

        expect(charge.validateSync()).toBeUndefined();
        expect(charge.value).toBe(value);
      },
    );
  });

  describe('activar y desactivar', () => {
    it('CA-RF29-14 activo vale true si no se indica', () => {
      const charge = new ChargeModel(without('active'));

      expect(charge.validateSync()).toBeUndefined();
      expect(charge.active).toBe(true);
    });

    it.each([true, false])(
      'CA-RF29-15 acepta activo %s y lo conserva',
      (active) => {
        const charge = new ChargeModel(validData({ active }));

        expect(charge.validateSync()).toBeUndefined();
        expect(charge.active).toBe(active);
      },
    );

    it('CA-RF29-15 rechaza un activo que no es lógico', () => {
      expect(fieldsWithErrors(validData({ active: 'quizás' }))).toEqual([
        'active',
      ]);
    });
  });

  describe('índices', () => {
    it('CA-RF29-16 hay un índice por userId y otro por cardId', () => {
      expect(firstKeys()).toContain('userId');
      expect(firstKeys()).toContain('cardId');
    });

    it('CA-RF29-17 ningún índice es único: dos cargos iguales en la misma tarjeta son legítimos', () => {
      expect(
        RecurringChargeSchema.indexes().filter(
          ([, options]) => options?.unique,
        ),
      ).toEqual([]);
    });
  });
});
