import mongoose from 'mongoose';
import {
  CARD_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  messageStartsWithField,
  messageMentionsField,
  expectedCard,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const foreignId = () => new mongoose.Types.ObjectId().toString();

describe('GET /tarjetas y GET /tarjetas/:id (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useCardsEnvironment();

  describe('listar', () => {
    it('CA-RF24-31 lista solo las tarjetas del usuario, por nombre sin distinguir mayúsculas', async () => {
      await environment.seedCard({ name: 'visa' });
      await environment.seedCard({ name: 'Amex' });
      await environment.seedCard({ name: 'banco' });
      await environment.seedCard({ name: 'Cencosud' }, OTHER_USER_ID);

      const { status, body } = await environment.listCards();

      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(['items']);
      expect(body.items.map((card: { name: string }) => card.name)).toEqual(['Amex', 'banco', 'visa']);
      for (const card of body.items) {
        expect(card).toEqual(expectedCard());
        expect(Object.keys(card).sort()).toEqual(CARD_KEYS);
      }
    });

    it('CA-RF24-32 sin tarjetas, la lista es vacía (no 404)', async () => {
      const { status, body } = await environment.listCards();

      expect(status).toBe(200);
      expect(body).toEqual({ items: [] });
    });

    it.each(['active=true', 'pagina=2'])(
      'CA-RF24-33 el parámetro de query desconocido %s responde 400',
      async (query) => {
        const { status, body } = await environment.listCards(query);

        expect(status).toBe(400);
        expect(messageMentionsField(body, query.split('=')[0])).toBe(true);
      },
    );
  });

  describe('consultar una tarjeta', () => {
    it('CA-RF24-34 consultar una tarjeta propia devuelve exactamente la tarjeta del contrato', async () => {
      const id = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });

      const { status, body } = await environment.getCard(id);

      expect(status).toBe(200);
      expect(body).toEqual(expectedCard({ id, name: 'Visa', effectiveAnnualRate: 0.2921, interestFreeSingleInstallment: false }));
      expect(Object.keys(body).sort()).toEqual(CARD_KEYS);
    });

    it('CA-RF24-35 una tarjeta inexistente o de otro usuario responde 404 con el mismo mensaje, no 403', async () => {
      const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);

      const nonexistent = await environment.getCard(foreignId());
      const foreign = await environment.getCard(ofB);

      const expectedValue = { statusCode: 404, message: MESSAGES.cardNotFound, error: 'Not Found' };
      expect(nonexistent.status).toBe(404);
      expect(nonexistent.body).toEqual(expectedValue);
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual(expectedValue);
    });

    it('CA-RF24-36 un id mal formado responde 400 en GET, PATCH y DELETE', async () => {
      const responses = [
        await environment.getCard('abc'),
        await environment.editCard('abc', { name: 'Nueva' }),
        await environment.deleteCard('abc'),
      ];

      for (const { status, body } of responses) {
        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'id')).toBe(true);
      }
    });
  });
});
