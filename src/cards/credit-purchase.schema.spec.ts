import mongoose from 'mongoose';
import { CreditPurchaseSchema } from './credit-purchase.schema.js';

// Paquete 5.2.1 (RF-26, RF-28): el esquema de la compra con tarjeta de crédito y del avance en efectivo.
describe('Esquema de Compra con tarjeta de crédito', () => {
  const PurchaseModel = mongoose.model(
    'CreditPurchaseTestOnly',
    CreditPurchaseSchema,
  );
  const newId = () => new mongoose.Types.ObjectId();
  const validData = (changes: Record<string, unknown> = {}) => ({
    userId: newId(),
    cardId: newId(),
    categoryId: newId(),
    description: 'Televisor',
    value: 1254700,
    installments: 12,
    date: '2026-11-10T15:00:00.000Z',
    firstPayment: '2026-12-01T00:00:00.000Z',
    appliedEffectiveAnnualRate: 0.2921,
    interestFreeSingleInstallment: false,
    ...changes,
  });
  const without = (field: string) => validData({ [field]: undefined });
  const fieldsWithErrors = (data: Record<string, unknown>) =>
    Object.keys(new PurchaseModel(data).validateSync()?.errors ?? {});
  const indexes = () => CreditPurchaseSchema.indexes();

  describe('forma del documento', () => {
    it('CA-RF26-01 acepta una compra válida y conserva sus valores', () => {
      const data = validData();
      const purchase = new PurchaseModel(data);

      expect(purchase.validateSync()).toBeUndefined();
      expect(String(purchase.userId)).toBe(String(data.userId));
      expect(String(purchase.cardId)).toBe(String(data.cardId));
      expect(String(purchase.categoryId)).toBe(String(data.categoryId));
      expect(purchase.description).toBe('Televisor');
      expect(purchase.value).toBe(1254700);
      expect(purchase.installments).toBe(12);
      expect(purchase.date.toISOString()).toBe('2026-11-10T15:00:00.000Z');
      expect(purchase.firstPayment.toISOString()).toBe('2026-12-01T00:00:00.000Z');
      expect(purchase.appliedEffectiveAnnualRate).toBe(0.2921);
      expect(purchase.interestFreeSingleInstallment).toBe(false);
      expect(purchase.type).toBe('PURCHASE');
    });

    // Modificado en 5.2.3 (D12, aprobado el 2026-11-13): la lista incluye `transactionId`, el enlace del avance con su transacción.
    it('CA-RF26-02 guarda solo los campos del modelo (más transactionId): nada calculado', () => {
      const fields = Object.keys(CreditPurchaseSchema.paths).filter(
        (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
      );

      expect(fields.sort()).toEqual([
        'appliedEffectiveAnnualRate',
        'cardId',
        'categoryId',
        'date',
        'description',
        'firstPayment',
        'installments',
        'interestFreeSingleInstallment',
        'transactionId',
        'type',
        'userId',
        'value',
      ]);
    });

    it('CA-RF26-03 usa la colección comprascredito y registra las fechas de creación y modificación', () => {
      expect(CreditPurchaseSchema.get('collection')).toBe('creditpurchases');
      expect(CreditPurchaseSchema.get('timestamps')).toBe(true);
    });
  });

  describe('usuario, tarjeta y categoría', () => {
    it('CA-RF26-04 userId es un ObjectId que referencia a User', () => {
      const field = CreditPurchaseSchema.path('userId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('User');
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF26-05 rechaza una compra sin userId o con uno que no es un id (%j)',
      (value) => {
        expect(fieldsWithErrors(validData({ userId: value }))).toEqual([
          'userId',
        ]);
      },
    );

    it('CA-RF26-06 cardId es un ObjectId que referencia a Card', () => {
      const field = CreditPurchaseSchema.path('cardId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('Card');
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF26-07 rechaza una compra sin cardId o con uno que no es un id (%j)',
      (value) => {
        expect(fieldsWithErrors(validData({ cardId: value }))).toEqual([
          'cardId',
        ]);
      },
    );

    it('CA-RF26-08 categoryId es un ObjectId que referencia a Category', () => {
      const field = CreditPurchaseSchema.path('categoryId');

      expect(field.instance).toBe('ObjectId');
      expect(field.options.ref).toBe('Category');
    });

    it.each([undefined, null, 'no-es-un-id'])(
      'CA-RF26-09 rechaza una compra sin categoryId o con uno que no es un id (%j)',
      (value) => {
        expect(fieldsWithErrors(validData({ categoryId: value }))).toEqual([
          'categoryId',
        ]);
      },
    );
  });

  describe('descripción', () => {
    it.each([undefined, null, '', '   '])(
      'CA-RF26-10 rechaza una compra sin descripción (%j)',
      (description) => {
        expect(fieldsWithErrors(validData({ description }))).toEqual([
          'description',
        ]);
      },
    );

    it('CA-RF26-11 guarda la descripción sin espacios sobrantes', () => {
      const purchase = new PurchaseModel(
        validData({ description: '  Televisor  ' }),
      );

      expect(purchase.validateSync()).toBeUndefined();
      expect(purchase.description).toBe('Televisor');
    });

    it('CA-RF26-12 acepta una descripción de 200 caracteres y rechaza una de 201', () => {
      expect(
        fieldsWithErrors(validData({ description: 'a'.repeat(200) })),
      ).toEqual([]);
      expect(
        fieldsWithErrors(validData({ description: 'a'.repeat(201) })),
      ).toEqual(['description']);
    });
  });

  describe('valor', () => {
    it.each([undefined, null, 'caro'])(
      'CA-RF26-13 rechaza una compra con valor ausente o no numérico (%j)',
      (value) => {
        expect(fieldsWithErrors(validData({ value }))).toEqual(['value']);
      },
    );

    it.each([0, -1254700])(
      'CA-RF26-14 rechaza un valor en cero o negativo (%s)',
      (value) => {
        expect(fieldsWithErrors(validData({ value }))).toEqual(['value']);
      },
    );

    it.each([1, 1254700, 1500000.5, 999999999])(
      'CA-RF26-15 acepta el valor %s sin tope superior y sin redondear',
      (value) => {
        const purchase = new PurchaseModel(validData({ value }));

        expect(purchase.validateSync()).toBeUndefined();
        expect(purchase.value).toBe(value);
      },
    );
  });

  describe('número de cuotas', () => {
    it.each([undefined, null, 'doce'])(
      'CA-RF26-16 rechaza una compra con cuotas ausentes o no numéricas (%j)',
      (installments) => {
        expect(fieldsWithErrors(validData({ installments }))).toEqual(['installments']);
      },
    );

    it.each([1, 12, 60])('CA-RF26-17 acepta %s cuotas', (installments) => {
      const purchase = new PurchaseModel(validData({ installments }));

      expect(purchase.validateSync()).toBeUndefined();
      expect(purchase.installments).toBe(installments);
    });

    it.each([0, -1, 12.5, 61])(
      'CA-RF26-18 rechaza %s cuotas (cero, negativas, no enteras o sobre el máximo)',
      (installments) => {
        expect(fieldsWithErrors(validData({ installments }))).toEqual(['installments']);
      },
    );
  });

  describe('fechas', () => {
    it.each([undefined, null, 'ayer'])(
      'CA-RF26-19 rechaza una compra sin fecha o con una que no es fecha (%j)',
      (date) => {
        expect(fieldsWithErrors(validData({ date }))).toEqual(['date']);
      },
    );

    it.each([
      '2026-11-10T15:00:00.000Z',
      '2020-01-31T23:59:59.000Z',
      '2030-06-15T00:00:00.000Z',
    ])(
      'CA-RF26-20 guarda la fecha de compra %s tal cual, sin llevarla al día 1 ni a medianoche',
      (date) => {
        const purchase = new PurchaseModel(validData({ date }));

        expect(purchase.validateSync()).toBeUndefined();
        expect(purchase.date.toISOString()).toBe(new Date(date).toISOString());
      },
    );

    it.each([undefined, null, 'pronto'])(
      'CA-RF26-21 rechaza una compra sin mes del primer pago o con uno que no es fecha (%j)',
      (firstPayment) => {
        expect(fieldsWithErrors(validData({ firstPayment }))).toEqual([
          'firstPayment',
        ]);
      },
    );

    it.each([
      ['2026-12-15T10:30:00.000Z', '2026-12-01T00:00:00.000Z'],
      ['2026-01-31T23:59:59.000Z', '2026-01-01T00:00:00.000Z'],
      ['2026-02-28T12:00:00.000Z', '2026-02-01T00:00:00.000Z'],
      ['2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z'],
      ['2026-03-20', '2026-03-01T00:00:00.000Z'],
    ])(
      'CA-RF26-22 guarda el primer pago %s como el día 1 de su mes a las 00:00 UTC (%s)',
      (entry, expectedValue) => {
        const purchase = new PurchaseModel(validData({ firstPayment: entry }));

        expect(purchase.validateSync()).toBeUndefined();
        expect(purchase.firstPayment.toISOString()).toBe(expectedValue);
      },
    );

    it.each([
      ['el mismo mes', '2026-11-20T00:00:00.000Z'],
      ['el mes siguiente', '2026-12-01T00:00:00.000Z'],
      ['un mes anterior', '2026-10-15T00:00:00.000Z'],
    ])(
      'CA-RF26-23 no compara el primer pago con la fecha de compra (%s)',
      (_case, firstPayment) => {
        const data = validData({
          date: '2026-11-10T15:00:00.000Z',
          firstPayment,
        });

        expect(new PurchaseModel(data).validateSync()).toBeUndefined();
      },
    );
  });

  describe('tasa y bandera copiadas de la tarjeta', () => {
    it.each([undefined, null, 'alta'])(
      'CA-RF26-24 rechaza una compra sin tasa aplicada o con una que no es número (%j)',
      (appliedEffectiveAnnualRate) => {
        expect(fieldsWithErrors(validData({ appliedEffectiveAnnualRate }))).toEqual([
          'appliedEffectiveAnnualRate',
        ]);
      },
    );

    it.each([0, 0.0001, 0.2921, 1])(
      'CA-RF26-25 acepta la tasa aplicada %s sin redondear',
      (appliedEffectiveAnnualRate) => {
        const purchase = new PurchaseModel(validData({ appliedEffectiveAnnualRate }));

        expect(purchase.validateSync()).toBeUndefined();
        expect(purchase.appliedEffectiveAnnualRate).toBe(appliedEffectiveAnnualRate);
      },
    );

    it.each([-0.01, 1.0001, 29.21])(
      'CA-RF26-25 rechaza la tasa aplicada %s (fuera de 0 a 1)',
      (appliedEffectiveAnnualRate) => {
        expect(fieldsWithErrors(validData({ appliedEffectiveAnnualRate }))).toEqual([
          'appliedEffectiveAnnualRate',
        ]);
      },
    );

    it.each([undefined, null, 'quizás'])(
      'CA-RF26-26 rechaza una compra sin interestFreeSingleInstallment o con uno que no es lógico (%j)',
      (interestFreeSingleInstallment) => {
        expect(fieldsWithErrors(validData({ interestFreeSingleInstallment }))).toEqual([
          'interestFreeSingleInstallment',
        ]);
      },
    );

    it.each([true, false])(
      'CA-RF26-27 acepta interestFreeSingleInstallment %s y lo conserva',
      (interestFreeSingleInstallment) => {
        const purchase = new PurchaseModel(validData({ interestFreeSingleInstallment }));

        expect(purchase.validateSync()).toBeUndefined();
        expect(purchase.interestFreeSingleInstallment).toBe(interestFreeSingleInstallment);
      },
    );
  });

  describe('índices', () => {
    it('CA-RF26-28 hay un índice por usuario que incluye la fecha y otro por tarjeta', () => {
      const indexKeys = indexes().map(([fields]) => Object.keys(fields));

      expect(
        indexKeys.some(
          (fields) => fields[0] === 'userId' && fields.includes('date'),
        ),
      ).toBe(true);
      expect(indexKeys.some((fields) => fields[0] === 'cardId')).toBe(true);
    });

    it('CA-RF26-29 ningún índice es único: dos compras iguales son legítimas', () => {
      const distinct = indexes().filter(([, options]) => options?.unique);

      expect(distinct).toEqual([]);
    });
  });

  describe('avances en efectivo (RF-28)', () => {
    it('CA-RF28-01 acepta un avance válido y conserva su tipo', () => {
      const purchase = new PurchaseModel(
        validData({
          type: 'CASH_ADVANCE',
          description: 'Avance en efectivo',
          value: 500000,
          installments: 6,
        }),
      );

      expect(purchase.validateSync()).toBeUndefined();
      expect(purchase.type).toBe('CASH_ADVANCE');
      expect(purchase.description).toBe('Avance en efectivo');
      expect(purchase.value).toBe(500000);
      expect(purchase.installments).toBe(6);
      expect(purchase.appliedEffectiveAnnualRate).toBe(0.2921);
      expect(purchase.interestFreeSingleInstallment).toBe(false);
    });

    it('CA-RF28-02 el tipo vale PURCHASE si no se indica', () => {
      const purchase = new PurchaseModel(validData());

      expect(purchase.validateSync()).toBeUndefined();
      expect(purchase.type).toBe('PURCHASE');
    });

    it.each(['LOAN', 'cash_advance', '', null, 1])(
      'CA-RF28-03 rechaza el tipo %j',
      (type) => {
        expect(fieldsWithErrors(validData({ type }))).toEqual(['type']);
      },
    );

    it('CA-RF28-04 la enumeración del tipo tiene exactamente PURCHASE y CASH_ADVANCE', () => {
      const values = [
        ...(
          CreditPurchaseSchema.path('type') as unknown as {
            enumValues: string[];
          }
        ).enumValues,
      ];

      expect(values.sort()).toEqual(['CASH_ADVANCE', 'PURCHASE']);
    });

    it.each([
      'categoryId',
      'installments',
      'firstPayment',
      'appliedEffectiveAnnualRate',
      'interestFreeSingleInstallment',
    ])(
      'CA-RF28-05 un avance sin %s se rechaza con error solo en ese campo',
      (field) => {
        expect(fieldsWithErrors({ ...without(field), type: 'CASH_ADVANCE' })).toEqual([
          field,
        ]);
      },
    );

    describe('transactionId: el enlace del avance con su transacción (5.2.3)', () => {
      it('CA-RF28-25 es un ObjectId opcional que referencia a Transaction y no tiene valor por defecto', () => {
        const field = CreditPurchaseSchema.path('transactionId');

        expect(field.instance).toBe('ObjectId');
        expect(field.options.ref).toBe('Transaction');
        expect(field.isRequired).toBeFalsy();
        expect(field.options.default).toBeUndefined();
      });

      it('CA-RF28-25 sin transactionId o con un id válido pasa la validación, y sin él el documento no tiene el campo', () => {
        const withoutLink = new PurchaseModel(validData());
        const idOfTransaction = newId();
        const withLink = new PurchaseModel(
          validData({ type: 'CASH_ADVANCE', transactionId: idOfTransaction }),
        );

        expect(withoutLink.validateSync()).toBeUndefined();
        expect(withoutLink.transactionId).toBeUndefined();
        expect(withoutLink.toObject()).not.toHaveProperty('transactionId');
        expect(withLink.validateSync()).toBeUndefined();
        expect(String(withLink.transactionId)).toBe(String(idOfTransaction));
      });

      it('CA-RF28-25 un transactionId que no es un id falla con error solo en ese campo', () => {
        expect(
          fieldsWithErrors(
            validData({ type: 'CASH_ADVANCE', transactionId: 'no-es-un-id' }),
          ),
        ).toEqual(['transactionId']);
      });
    });
  });
});
