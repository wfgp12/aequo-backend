import mongoose from 'mongoose';
import {
  CHARGE_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  expectedCharge,
  messageStartsWithField,
  messageMentionsField,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const foreignId = () => new mongoose.Types.ObjectId().toString();
const NO_CARD = { statusCode: 404, message: MESSAGES.cardNotFound, error: 'Not Found' };
const NO_CHARGE = { statusCode: 404, message: MESSAGES.chargeNotFound, error: 'Not Found' };
const descriptions = (items: Array<{ description: string }>) => items.map((charge) => charge.description);

describe('GET y PATCH de cargos fijos: listar, consultar y activar o desactivar (integración)', () => {
  const environment = useCardsEnvironment();

  describe('listar (GET /tarjetas/:cardId/cargos)', () => {
    it('CA-RF29-30 lista solo los cargos de esa tarjeta, en el orden en que se crearon', async () => {
      const visa = await environment.seedCard({ name: 'Visa' });
      const mastercard = await environment.seedCard({ name: 'Mastercard' });
      const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      await environment.seedCharge(visa, { description: 'Zeta' });
      await environment.seedCharge(mastercard, { description: 'De Mastercard' });
      await environment.seedCharge(visa, { description: 'Alfa' });
      await environment.seedCharge(ofB, { description: 'De B' }, OTHER_USER_ID);
      await environment.seedCharge(visa, { description: 'Media' });

      const { status, body } = await environment.listCharges(visa);

      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(['items']);
      expect(descriptions(body.items)).toEqual(['Zeta', 'Alfa', 'Media']);
      for (const charge of body.items) {
        expect(charge).toEqual(expectedCharge({ cardId: visa }));
        expect(Object.keys(charge).sort()).toEqual(CHARGE_KEYS);
      }
    });

    it('CA-RF29-31 filtra por activo y rechaza un filtro inválido o un parámetro desconocido', async () => {
      const cardId = await environment.seedCard();
      await environment.seedCharge(cardId, { description: 'Netflix', active: true });
      await environment.seedCharge(cardId, { description: 'Seguro', active: false });
      await environment.seedCharge(cardId, { description: 'Spotify', active: true });

      const activeOnes = await environment.listCharges(cardId, 'active=true');
      const inactiveOnes = await environment.listCharges(cardId, 'active=false');
      const everyone = await environment.listCharges(cardId);
      const invalidOne = await environment.listCharges(cardId, 'active=quizás');
      const unrecognized = await environment.listCharges(cardId, 'value=1');

      expect(descriptions(activeOnes.body.items)).toEqual(['Netflix', 'Spotify']);
      expect(descriptions(inactiveOnes.body.items)).toEqual(['Seguro']);
      expect(descriptions(everyone.body.items)).toEqual(['Netflix', 'Seguro', 'Spotify']);
      expect(invalidOne.status).toBe(400);
      expect(Array.isArray(invalidOne.body.message)).toBe(true);
      expect(messageStartsWithField(invalidOne.body, 'active')).toBe(true);
      expect(unrecognized.status).toBe(400);
      expect(messageMentionsField(unrecognized.body, 'value')).toBe(true);
    });

    it('CA-RF29-32 sin cargos la lista es vacía; la tarjeta de otro usuario responde 404', async () => {
      const own = await environment.seedCard({ name: 'Visa' });
      const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      await environment.seedCharge(ofB, { description: 'De B' }, OTHER_USER_ID);

      const empty = await environment.listCharges(own);
      const foreign = await environment.listCharges(ofB);

      expect(empty.status).toBe(200);
      expect(empty.body).toEqual({ items: [] });
      expect(foreign.status).toBe(404);
      expect(foreign.body).toEqual(NO_CARD);
    });
  });

  describe('consultar (GET /tarjetas/:cardId/cargos/:id)', () => {
    it('CA-RF29-33 consultar un cargo propio devuelve exactamente el cargo del contrato', async () => {
      const cardId = await environment.seedCard();
      const id = await environment.seedCharge(cardId, { description: 'Netflix', value: 38900 });

      const { status, body } = await environment.getCharge(cardId, id);

      expect(status).toBe(200);
      expect(body).toEqual(expectedCharge({ id, cardId, description: 'Netflix', value: 38900, active: true }));
      expect(Object.keys(body).sort()).toEqual(CHARGE_KEYS);
    });

    it('CA-RF29-34 un cargo inexistente, de otro usuario o de otra tarjeta responde 404 con el mismo mensaje', async () => {
      const visa = await environment.seedCard({ name: 'Visa' });
      const mastercard = await environment.seedCard({ name: 'Mastercard' });
      const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      const chargeOfB = await environment.seedCharge(ofB, { description: 'De B' }, OTHER_USER_ID);
      const mastercardCharge = await environment.seedCharge(mastercard, { description: 'De Mastercard' });

      const nonexistent = await environment.getCharge(visa, foreignId());
      const foreignOne = await environment.getCharge(visa, chargeOfB);
      const ofOtherCard = await environment.getCharge(visa, mastercardCharge);
      const foreignCard = await environment.getCharge(ofB, chargeOfB);
      const nonexistentCard = await environment.getCharge(foreignId(), mastercardCharge);

      for (const response of [nonexistent, foreignOne, ofOtherCard]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(NO_CHARGE);
      }
      for (const response of [foreignCard, nonexistentCard]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(NO_CARD);
      }
    });

    it('CA-RF29-35 un id mal formado, de tarjeta o de cargo, responde 400 en las cinco rutas', async () => {
      const cardId = await environment.seedCard();
      const id = await environment.seedCharge(cardId);

      const withBadCard = [
        await environment.createCharge('abc', { description: 'Netflix', value: 38900 }),
        await environment.listCharges('abc'),
        await environment.getCharge('abc', id),
        await environment.editCharge('abc', id, { value: 45000 }),
        await environment.deleteCharge('abc', id),
      ];
      const withBadId = [
        await environment.getCharge(cardId, 'abc'),
        await environment.editCharge(cardId, 'abc', { value: 45000 }),
        await environment.deleteCharge(cardId, 'abc'),
      ];

      for (const { status, body } of withBadCard) {
        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'cardId')).toBe(true);
      }
      for (const { status, body } of withBadId) {
        expect(status).toBe(400);
        expect(messageStartsWithField(body, 'id')).toBe(true);
      }
    });
  });

  describe('activar y desactivar (PATCH de activo)', () => {
    it('CA-RF29-36 desactivar y volver a activar un cargo: se conserva y el resto no cambia', async () => {
      const cardId = await environment.seedCard();
      const id = await environment.seedCharge(cardId, { description: 'Netflix', value: 38900 });
      const base = { id, cardId, description: 'Netflix', value: 38900 };

      const deactivated = await environment.editCharge(cardId, id, { active: false });
      const withoutFilter = await environment.listCharges(cardId);
      const inactiveOnes = await environment.listCharges(cardId, 'active=false');
      const activated = await environment.editCharge(cardId, id, { active: true });

      expect(deactivated.status).toBe(200);
      expect(deactivated.body).toEqual(expectedCharge({ ...base, active: false }));
      expect(withoutFilter.body.items).toHaveLength(1);
      expect(inactiveOnes.body.items).toHaveLength(1);
      expect(activated.status).toBe(200);
      expect(activated.body).toEqual(expectedCharge({ ...base, active: true }));
      expect(environment.charges.docs).toHaveLength(1);
    });
  });
});
