import {
  MESSAGES,
  OTHER_USER_ID,
  expectedCharge,
  messageStartsWithField,
  messageMentionsField,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const NO_CHARGE = { statusCode: 404, message: MESSAGES.chargeNotFound, error: 'Not Found' };

describe('PATCH y DELETE /tarjetas/:cardId/cargos/:id: editar y eliminar cargos fijos (integración)', () => {
  const environment = useCardsEnvironment();
  let cardId: string;
  let id: string;

  beforeEach(async () => {
    cardId = await environment.seedCard({ name: 'Visa' });
    id = await environment.seedCharge(cardId, { description: 'Netflix', value: 38900 });
  });

  describe('editar', () => {
    it('CA-RF33-12 editar la descripción, el valor o ambos devuelve el cargo completo, sin redondear', async () => {
      const base = { id, cardId, active: true };

      const description = await environment.editCharge(cardId, id, { description: '  Netflix Premium  ' });
      const value = await environment.editCharge(cardId, id, { value: 45900.5 });
      const both = await environment.editCharge(cardId, id, { description: 'Netflix 4K', value: 52900 });

      expect(description.status).toBe(200);
      expect(description.body).toEqual(expectedCharge({ ...base, description: 'Netflix Premium', value: 38900 }));
      expect(value.status).toBe(200);
      expect(value.body).toEqual(expectedCharge({ ...base, description: 'Netflix Premium', value: 45900.5 }));
      expect(both.status).toBe(200);
      expect(both.body).toEqual(expectedCharge({ ...base, description: 'Netflix 4K', value: 52900 }));
      expect(environment.charges.docs).toHaveLength(1);
    });

    it.each([
      ['un cuerpo vacío', {}, null],
      ['descripción vacía', { description: '' }, 'description'],
      ['descripción de 101 caracteres', { description: 'x'.repeat(101) }, 'description'],
      ['valor 0', { value: 0 }, 'value'],
      ['valor negativo', { value: -5 }, 'value'],
      ['valor como texto numérico', { value: '38900' }, 'value'],
      ['value null', { value: null }, 'value'],
      ['activo con un texto', { active: 'quizás' }, 'active'],
    ])('CA-RF33-13 %s responde 400 y el cargo no cambia', async (_case, payload, field) => {
      const { status, body } = await environment.editCharge(cardId, id, payload);

      expect(status).toBe(400);
      if (field) expect(messageStartsWithField(body, field)).toBe(true);
      expect(environment.savedCharge(id)).toMatchObject({ description: 'Netflix', value: 38900, active: true });
    });

    it.each(['cardId', 'userId', 'id', 'createdAt', 'createdAt'])(
      'CA-RF33-14 el campo %s no se puede cambiar: 400, solo o together a un campo válido, y el cargo no cambia',
      async (field) => {
        const otherCard = await environment.seedCard({ name: 'Mastercard' });
        const value = { cardId: otherCard, userId: OTHER_USER_ID }[field] ?? '2026-11-01T00:00:00.000Z';

        const only = await environment.editCharge(cardId, id, { [field]: value });
        const together = await environment.editCharge(cardId, id, { [field]: value, value: 50000 });

        for (const { status, body } of [only, together]) {
          expect(status).toBe(400);
          expect(messageMentionsField(body, field)).toBe(true);
        }
        expect(environment.savedCharge(id)).toMatchObject({ value: 38900 });
        expect(String(environment.savedCharge(id)?.cardId)).toBe(cardId);
      },
    );

    it('CA-RF33-15 repetir la misma edición de un cargo es inofensivo', async () => {
      const first = await environment.editCharge(cardId, id, { value: 45900 });
      const second = await environment.editCharge(cardId, id, { value: 45900 });

      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(second.body).toEqual({ ...first.body, updatedAt: expect.any(String) });
      expect(environment.charges.docs).toHaveLength(1);
    });
  });

  describe('eliminar', () => {
    it('CA-RF33-24 eliminar un cargo responde 204 y deja intactos la tarjeta y los otros cargos', async () => {
      const inactive = await environment.seedCharge(cardId, { description: 'Seguro', active: false });

      const response = await environment.deleteCharge(cardId, id);
      const another = await environment.deleteCharge(cardId, inactive);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(another.status).toBe(204);
      expect(environment.charges.docs).toHaveLength(0);
      expect((await environment.getCharge(cardId, id)).status).toBe(404);
      expect((await environment.listCharges(cardId)).body).toEqual({ items: [] });
      expect(environment.savedCard(cardId)).toBeDefined();
    });

    it('CA-RF33-24 eliminar un cargo no toca el otro cargo de la tarjeta', async () => {
      const another = await environment.seedCharge(cardId, { description: 'Spotify', value: 19900 });

      const { status } = await environment.deleteCharge(cardId, id);

      expect(status).toBe(204);
      expect(environment.charges.docs.map((charge) => String(charge._id))).toEqual([another]);
    });

    it('CA-RF33-25 eliminar un cargo de nuevo responde 404', async () => {
      await environment.deleteCharge(cardId, id);

      const { status, body } = await environment.deleteCharge(cardId, id);

      expect(status).toBe(404);
      expect(body).toEqual(NO_CHARGE);
    });
  });

  it('CA-RF33-26 editar o eliminar el cargo de otro usuario o de otra tarjeta responde 404 y no cambia nada', async () => {
    const mastercard = await environment.seedCard({ name: 'Mastercard' });
    const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    const mastercardCharge = await environment.seedCharge(mastercard, { description: 'Gimnasio', value: 80000 });
    const chargeOfB = await environment.seedCharge(ofB, { description: 'Netflix', value: 38900 }, OTHER_USER_ID);

    for (const foreignOne of [chargeOfB, mastercardCharge]) {
      const editedOne = await environment.editCharge(cardId, foreignOne, { value: 50000 });
      const deletedOne = await environment.deleteCharge(cardId, foreignOne);

      expect(editedOne.status).toBe(404);
      expect(editedOne.body).toEqual(NO_CHARGE);
      expect(deletedOne.status).toBe(404);
      expect(deletedOne.body).toEqual(NO_CHARGE);
    }
    expect(environment.savedCharge(chargeOfB)).toMatchObject({ description: 'Netflix', value: 38900 });
    expect(environment.savedCharge(mastercardCharge)).toMatchObject({ description: 'Gimnasio', value: 80000 });
  });
});
