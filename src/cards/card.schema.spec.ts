import mongoose from 'mongoose';
import { CardSchema } from './card.schema.js';

// Paquete 5.1.1 (RF-24): el esquema de la tarjeta de crédito.
describe('Esquema de Tarjeta de crédito', () => {
  const CardModel = mongoose.model(
    'CardTestOnly',
    CardSchema,
  );
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    name: 'Visa Bancolombia',
    effectiveAnnualRate: 0.2921,
    interestFreeSingleInstallment: true,
    ...changes,
  });
  const fieldsWithErrors = (data: Record<string, unknown>) =>
    Object.keys(new CardModel(data).validateSync()?.errors ?? {});
  const distinct = () =>
    CardSchema.indexes().filter(([, options]) => options?.unique);

  describe('forma del documento', () => {
    it('CA-RF24-01 acepta una tarjeta válida y conserva sus valores', () => {
      const card = new CardModel(validData());

      expect(card.validateSync()).toBeUndefined();
      expect(card.name).toBe('Visa Bancolombia');
      expect(card.effectiveAnnualRate).toBe(0.2921);
      expect(card.interestFreeSingleInstallment).toBe(true);
    });

    it('CA-RF24-02 guarda solo los campos del modelo: nada calculado', () => {
      const fields = Object.keys(CardSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );

      // Los tres opcionales (cupo, día de corte, día de pago) se guardan; totalDebt, availableCredit y nextPayment se calculan al leer.
      expect(fields.sort()).toEqual([
        'creditLimit',
        'cutoffDay',
        'effectiveAnnualRate',
        'interestFreeSingleInstallment',
        'name',
        'paymentDay',
        'userId',
      ]);
    });

    it('CA-RF24-03 usa la colección tarjetas y registra las fechas de creación y modificación', () => {
      expect(CardSchema.get('collection')).toBe('cards');
      expect(CardSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario dueño', () => {
    it('CA-RF24-04 userId es un ObjectId que referencia a User', () => {
      const field = CardSchema.path('userId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('User');
    });

    it.each([undefined, null])(
      'CA-RF24-05 rechaza una tarjeta sin userId (%s)',
      (value) => {
        expect(fieldsWithErrors(validData({ userId: value }))).toEqual([
          'userId',
        ]);
      },
    );

    it('CA-RF24-06 rechaza un userId que no es un id', () => {
      expect(
        fieldsWithErrors(validData({ userId: 'no-es-un-id' })),
      ).toEqual(['userId']);
    });
  });

  describe('nombre', () => {
    it.each([undefined, null, '', '   '])(
      'CA-RF24-07 rechaza una tarjeta sin nombre (%j)',
      (name) => {
        expect(fieldsWithErrors(validData({ name }))).toEqual(['name']);
      },
    );

    it('CA-RF24-08 guarda el nombre sin espacios sobrantes', () => {
      const card = new CardModel(
        validData({ name: '  Visa Bancolombia  ' }),
      );

      expect(card.validateSync()).toBeUndefined();
      expect(card.name).toBe('Visa Bancolombia');
    });

    it('CA-RF24-09 acepta un nombre de 50 caracteres y rechaza uno de 51', () => {
      expect(fieldsWithErrors(validData({ name: 'a'.repeat(50) }))).toEqual(
        [],
      );
      expect(fieldsWithErrors(validData({ name: 'a'.repeat(51) }))).toEqual([
        'name',
      ]);
    });
  });

  describe('tasa efectiva anual', () => {
    it.each([undefined, null])(
      'CA-RF24-10 rechaza una tarjeta sin effectiveAnnualRate (%s)',
      (effectiveAnnualRate) => {
        expect(fieldsWithErrors(validData({ effectiveAnnualRate }))).toEqual(['effectiveAnnualRate']);
      },
    );

    it('CA-RF24-11 rechaza una effectiveAnnualRate que no es número', () => {
      expect(fieldsWithErrors(validData({ effectiveAnnualRate: 'alta' }))).toEqual([
        'effectiveAnnualRate',
      ]);
    });

    it('CA-RF24-12 acepta la tasa 0', () => {
      const card = new CardModel(validData({ effectiveAnnualRate: 0 }));

      expect(card.validateSync()).toBeUndefined();
      expect(card.effectiveAnnualRate).toBe(0);
    });

    it.each([0.0001, 0.2921, 1])('CA-RF24-13 acepta la tasa %s', (effectiveAnnualRate) => {
      expect(fieldsWithErrors(validData({ effectiveAnnualRate }))).toEqual([]);
    });

    it.each([-0.01, 1.0001, 29.21])(
      'CA-RF24-13 rechaza la tasa %s',
      (effectiveAnnualRate) => {
        expect(fieldsWithErrors(validData({ effectiveAnnualRate }))).toEqual(['effectiveAnnualRate']);
      },
    );
  });

  describe('cuota única sin interés', () => {
    it('CA-RF24-14 interestFreeSingleInstallment vale false si no se indica', () => {
      const data: Record<string, unknown> = validData();
      delete data.interestFreeSingleInstallment;
      const card = new CardModel(data);

      expect(card.validateSync()).toBeUndefined();
      expect(card.interestFreeSingleInstallment).toBe(false);
    });

    it.each([true, false])(
      'CA-RF24-15 acepta interestFreeSingleInstallment %s y lo conserva',
      (value) => {
        const card = new CardModel(
          validData({ interestFreeSingleInstallment: value }),
        );

        expect(card.validateSync()).toBeUndefined();
        expect(card.interestFreeSingleInstallment).toBe(value);
      },
    );

    it('CA-RF24-15 rechaza un interestFreeSingleInstallment que no es lógico', () => {
      expect(
        fieldsWithErrors(validData({ interestFreeSingleInstallment: 'quizás' })),
      ).toEqual(['interestFreeSingleInstallment']);
    });
  });

  describe('índices', () => {
    it('CA-RF24-16 el único índice único es (userId, nombre) y no distingue mayúsculas', () => {
      expect(distinct().map(([indexKeys]) => Object.keys(indexKeys))).toEqual([
        ['userId', 'name'],
      ]);
      expect([1, 2]).toContain(distinct()[0][1]?.collation?.strength);
    });
  });
});
