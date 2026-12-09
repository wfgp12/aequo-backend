import {
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  near,
  error404,
  snapshot,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-33): editar y eliminar compras con tarjeta.
describe('PATCH y DELETE /tarjetas/:cardId/compras/:id (integración)', () => {
  const e = usePurchasesEnvironment();

  /** Una tarjeta «Visa» con la compra base registrada por la API. */
  const withPurchase = async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const created = await e.createPurchase(visa, e.basePurchase());
    return { visa, id: created.body.id as string, created: created.body };
  };

  describe('editar', () => {
    it('CA-RF33-27 cambia la descripción de una compra y deja el resto igual', async () => {
      const { visa, id, created } = await withPurchase();

      const { status, body } = await e.editPurchase(visa, id, {
        description: '  Televisor 55 pulgadas  ',
      });

      expect(status).toBe(200);
      expect(body).toEqual({
        ...created,
        description: 'Televisor 55 pulgadas',
        updatedAt: expect.any(String),
      });
      expect(body.updatedAt >= created.updatedAt).toBe(true);
      expect(e.purchases.docs[0].description).toBe('Televisor 55 pulgadas');
    });

    it('CA-RF33-28 cambiar varios campos recalcula la cuota y el mes del último pago', async () => {
      const { visa, id } = await withPurchase();
      const pets = await e.seedCategory(
        'Mascotas',
        'EXPENSE',
        USER_ID,
      );

      const { status, body } = await e.editPurchase(visa, id, {
        value: 500000,
        installments: 6,
        firstPayment: '2027-01-20',
        date: '2026-11-28',
        categoryId: pets.id,
        description: 'Cama',
      });

      expect(status).toBe(200);
      expect(body).toMatchObject({
        id,
        cardId: visa,
        type: 'PURCHASE',
        value: 500000,
        installments: 6,
        firstPayment: '2027-01',
        lastPaymentMonth: '2027-06',
        date: '2026-11-28',
        categoryId: pets.id,
        description: 'Cama',
        appliedEffectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });
      near(body.installment, 89741.0851, 4);
      const saved = e.purchases.docs[0];
      expect(saved.firstPayment.toISOString()).toBe(
        '2027-01-01T00:00:00.000Z',
      );
      expect(saved.appliedEffectiveAnnualRate).toBe(0.2921);
      expect(saved.interestFreeSingleInstallment).toBe(false);
      expect(saved.type).toBe('PURCHASE');
      expect(String(saved.cardId)).toBe(visa);
    });

    const invalidPayloads: Array<[string, unknown]> = [
      ['{}', {}],
      ['description null', { description: null }],
      ['value null', { value: null }],
      ['installments null', { installments: null }],
      ['firstPayment null', { firstPayment: null }],
      ['date null', { date: null }],
      ['categoryId null', { categoryId: null }],
    ];

    it.each(invalidPayloads)(
      'CA-RF33-29 el cuerpo %s responde 400 y la compra no cambia',
      async (_name, payload) => {
        const { visa, id } = await withPurchase();
        const before = snapshot(e.purchases);

        const { status } = await e.editPurchase(visa, id, payload);

        expect(status).toBe(400);
        expect(snapshot(e.purchases)).toEqual(before);
      },
    );

    const invalidValues: Array<[string, unknown]> = [
      ['value', 0],
      ['installments', 61],
      ['installments', 12.5],
      ['description', 'x'.repeat(201)],
      ['description', '   '],
      ['firstPayment', 'pronto'],
      ['date', '2026-02-30'],
      ['categoryId', 'no-es-un-id'],
    ];

    it.each(invalidValues)(
      'CA-RF33-30 %s con el valor %j responde 400 y la compra no cambia',
      async (field, value) => {
        const { visa, id } = await withPurchase();
        const before = snapshot(e.purchases);

        const { status, body } = await e.editPurchase(visa, id, {
          [field]: value,
        });

        expect(status).toBe(400);
        expect(messageStartsWithField(body, field)).toBe(true);
        expect(snapshot(e.purchases)).toEqual(before);
      },
    );

    const nonEditable: Array<[string, unknown]> = [
      ['cardId', '665f1c2e9b1d4a0012ab34ee'],
      ['type', 'CASH_ADVANCE'],
      ['appliedEffectiveAnnualRate', 0.5],
      ['interestFreeSingleInstallment', true],
      ['userId', OTHER_USER_ID],
      ['id', '665f1c2e9b1d4a0012ab34ee'],
      ['installment', 1],
      ['lastPaymentMonth', '2030-01'],
      ['createdAt', '2026-01-01T00:00:00.000Z'],
      ['otherField', 'x'],
    ];

    it.each(nonEditable)(
      'CA-RF33-31 el campo %s (%j) no se edita: 400 y la compra no cambia',
      async (field, value) => {
        const { visa, id } = await withPurchase();
        const before = snapshot(e.purchases);

        const { status, body } = await e.editPurchase(visa, id, {
          [field]: value,
        });

        expect(status).toBe(400);
        expect(messageMentionsField(body, field)).toBe(true);
        expect(snapshot(e.purchases)).toEqual(before);
      },
    );

    it('CA-RF33-31 tampoco se puede mover la compra a otra tarjeta propia', async () => {
      const { visa, id } = await withPurchase();
      const mastercard = await e.seedCard({ name: 'Mastercard' });

      const { status, body } = await e.editPurchase(visa, id, {
        cardId: mastercard,
      });

      expect(status).toBe(400);
      expect(messageMentionsField(body, 'cardId')).toBe(true);
      expect(String(e.purchases.docs[0].cardId)).toBe(visa);
    });

    it('CA-RF33-32 la categoría al editar: ajena e inexistente 404, de ingreso 400, general de egresos válida', async () => {
      const { visa, id } = await withPurchase();
      const ofB = await e.seedCategory(
        'Mascotas',
        'EXPENSE',
        OTHER_USER_ID,
      );
      const before = snapshot(e.purchases);

      const foreign = await e.editPurchase(visa, id, { categoryId: ofB.id });
      const doesNotExist = await e.editPurchase(visa, id, {
        categoryId: '665f1c2e9b1d4a0012ab34ee',
      });
      const fromIncome = await e.editPurchase(visa, id, {
        categoryId: e.salary.id,
      });

      for (const { status, body } of [foreign, doesNotExist]) {
        expect(status).toBe(404);
        expect(body).toEqual(error404(MESSAGES.categoryNotFound));
      }
      expect(fromIncome.status).toBe(400);
      expect(messageStartsWithField(fromIncome.body, 'categoryId')).toBe(true);
      expect(snapshot(e.purchases)).toEqual(before);

      const valid = await e.editPurchase(visa, id, {
        categoryId: e.food.id,
      });

      expect(valid.status).toBe(200);
      expect(valid.body.categoryId).toBe(e.food.id);
      expect(String(e.purchases.docs[0].categoryId)).toBe(e.food.id);
    });

    it('CA-RF33-33 editar una compra ajena, de otra tarjeta o inexistente da 404; una tarjeta ajena también; un id mal formado, 400', async () => {
      const { visa } = await withPurchase();
      const mastercard = await e.seedCard({ name: 'Mastercard' });
      const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      const purchaseOfB = await e.seedPurchase(ofB, {}, OTHER_USER_ID);
      const mastercardPurchase = await e.seedPurchase(mastercard);
      const before = snapshot(e.purchases);
      const payload = { value: 1 };

      const responses = [
        await e.editPurchase(visa, purchaseOfB, payload),
        await e.editPurchase(visa, mastercardPurchase, payload),
        await e.editPurchase(visa, '665f1c2e9b1d4a0012ab34ee', payload),
      ];
      const foreignCard = await e.editPurchase(ofB, purchaseOfB, payload);
      const malformedOne = await e.editPurchase(visa, 'no-es-un-id', payload);

      for (const { status, body } of responses) {
        expect(status).toBe(404);
        expect(body).toEqual(error404(MESSAGES.purchaseNotFound));
      }
      expect(foreignCard.status).toBe(404);
      expect(foreignCard.body).toEqual(error404(MESSAGES.cardNotFound));
      expect(malformedOne.status).toBe(400);
      expect(snapshot(e.purchases)).toEqual(before);
    });

    it('CA-RF33-34 repetir la misma edición es inofensivo', async () => {
      const { visa, id } = await withPurchase();

      const first = await e.editPurchase(visa, id, { value: 900000 });
      const second = await e.editPurchase(visa, id, { value: 900000 });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(second.body.value).toBe(900000);
      expect(second.body.installment).toBe(first.body.installment);
      near(second.body.installment, 85934.4225, 4);
      expect(e.purchases.docs).toHaveLength(1);
    });
  });

  describe('eliminar', () => {
    it('CA-RF33-35 elimina la compra y no toca las demás compras ni las transacciones', async () => {
      const { visa, id } = await withPurchase();
      const other = (
        await e.createPurchase(visa, e.basePurchase({ description: 'Nevera' }))
      ).body.id;
      const mastercard = await e.seedCard({ name: 'Mastercard' });
      const ofMastercard = await e.seedPurchase(mastercard);
      await e.seedTransaction();

      const response = await e.deletePurchase(visa, id);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect((await e.getPurchase(visa, id)).status).toBe(404);
      expect(e.purchases.docs.map((doc) => String(doc._id)).sort()).toEqual(
        [other, ofMastercard].sort(),
      );
      expect(e.transactions.docs).toHaveLength(1);
    });

    it('CA-RF33-36 eliminar de nuevo, o una compra ajena, de otra tarjeta o inexistente, da 404 y no borra nada; un id mal formado, 400', async () => {
      const { visa, id } = await withPurchase();
      const mastercard = await e.seedCard({ name: 'Mastercard' });
      const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      const purchaseOfB = await e.seedPurchase(ofB, {}, OTHER_USER_ID);
      const mastercardPurchase = await e.seedPurchase(mastercard);
      await e.deletePurchase(visa, id);
      const before = snapshot(e.purchases);

      const responses = [
        await e.deletePurchase(visa, id),
        await e.deletePurchase(visa, purchaseOfB),
        await e.deletePurchase(visa, mastercardPurchase),
        await e.deletePurchase(visa, '665f1c2e9b1d4a0012ab34ee'),
      ];
      const malformedOne = await e.deletePurchase(visa, 'no-es-un-id');

      for (const { status, body } of responses) {
        expect(status).toBe(404);
        expect(body).toEqual(error404(MESSAGES.purchaseNotFound));
      }
      expect(malformedOne.status).toBe(400);
      expect(snapshot(e.purchases)).toEqual(before);
      expect(e.purchases.docs).toHaveLength(2);
    });
  });
});
