import mongoose from 'mongoose';
import { MESSAGES, OTHER_USER_ID, useCardsEnvironment } from '../../test/cards/cards-harness.js';

const foreignId = () => new mongoose.Types.ObjectId().toString();
const NO_CARD = { statusCode: 404, message: MESSAGES.cardNotFound, error: 'Not Found' };
const WITH_PAYMENTS = { statusCode: 409, message: MESSAGES.withPayments, error: 'Conflict' };

describe('DELETE /tarjetas/:id: eliminar una tarjeta (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useCardsEnvironment();

  it('CA-RF33-16 eliminar una tarjeta sin cargos ni pagos responde 204 y deja de existir', async () => {
    const id = await environment.seedCard({ name: 'Visa' });

    const response = await environment.deleteCard(id);

    expect(response.status).toBe(204);
    expect(response.text).toBe('');
    expect(environment.savedCard(id)).toBeUndefined();
    expect((await environment.listCards()).body).toEqual({ items: [] });
    expect((await environment.getCard(id)).status).toBe(404);
  });

  it('CA-RF33-17 eliminar de nuevo responde 404', async () => {
    const id = await environment.seedCard();
    await environment.deleteCard(id);

    const { status, body } = await environment.deleteCard(id);

    expect(status).toBe(404);
    expect(body).toEqual(NO_CARD);
  });

  it('CA-RF33-18 al eliminar una tarjeta se borran sus cargos fijos y no los de otras tarjetas ni de otros usuarios', async () => {
    const visa = await environment.seedCard({ name: 'Visa' });
    const mastercard = await environment.seedCard({ name: 'Mastercard' });
    const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    await environment.seedCharge(visa, { description: 'Netflix', active: true });
    await environment.seedCharge(visa, { description: 'Spotify', active: true });
    await environment.seedCharge(visa, { description: 'Seguro', active: false });
    const ofMastercard = await environment.seedCharge(mastercard, { description: 'Gimnasio' });
    const chargeOfB = await environment.seedCharge(ofB, { description: 'Netflix' }, OTHER_USER_ID);

    const { status } = await environment.deleteCard(visa);

    expect(status).toBe(204);
    expect(environment.charges.docs.filter((charge) => String(charge.cardId) === visa)).toHaveLength(0);
    expect(environment.charges.docs.map((charge) => String(charge._id)).sort()).toEqual([ofMastercard, chargeOfB].sort());
    expect(environment.savedCard(mastercard)).toBeDefined();
    expect(environment.savedCard(ofB)).toBeDefined();
  });

  it('CA-RF33-19 no se elimina una tarjeta con pagos registrados: 409 y no se borra nada', async () => {
    const id = await environment.seedCard({ name: 'Visa' });
    const charge = await environment.seedCharge(id);
    const payment = environment.seedPayment(id);

    const { status, body } = await environment.deleteCard(id);

    expect(status).toBe(409);
    expect(body).toEqual(WITH_PAYMENTS);
    expect(environment.savedCard(id)).toBeDefined();
    expect(environment.savedCharge(charge)).toBeDefined();
    expect(environment.transactions.docs.map((doc) => String(doc._id))).toEqual([payment]);
  });

  it('CA-RF33-20 los pagos de otra tarjeta no bloquean la eliminación', async () => {
    const visa = await environment.seedCard({ name: 'Visa' });
    const mastercard = await environment.seedCard({ name: 'Mastercard' });
    environment.seedPayment(mastercard);

    const { status } = await environment.deleteCard(visa);

    expect(status).toBe(204);
    expect(environment.savedCard(mastercard)).toBeDefined();
    expect(environment.transactions.docs).toHaveLength(1);
  });

  it('CA-RF33-21 sin los pagos, la tarjeta que daba 409 se puede eliminar', async () => {
    const id = await environment.seedCard({ name: 'Visa' });
    const payment = environment.seedPayment(id);
    expect((await environment.deleteCard(id)).status).toBe(409);

    await environment.transactions.deleteOne({ _id: payment });
    const { status } = await environment.deleteCard(id);

    expect(status).toBe(204);
    expect(environment.savedCard(id)).toBeUndefined();
  });

  it('CA-RF33-22 eliminar la tarjeta de otro usuario o inexistente responde 404, nunca 409, y la de B sigue existiendo', async () => {
    const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    const chargeOfB = await environment.seedCharge(ofB, { description: 'Netflix' }, OTHER_USER_ID);
    environment.seedPayment(ofB, OTHER_USER_ID);

    const foreign = await environment.deleteCard(ofB);
    const nonexistent = await environment.deleteCard(foreignId());

    for (const response of [foreign, nonexistent]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual(NO_CARD);
    }
    expect(environment.savedCard(ofB)).toBeDefined();
    expect(environment.savedCharge(chargeOfB)).toBeDefined();
  });

  it('CA-RF33-23 tras eliminar una tarjeta se puede crear otra con su nombre', async () => {
    const id = await environment.seedCard({ name: 'Visa' });
    await environment.deleteCard(id);

    const { status } = await environment.createCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });

    expect(status).toBe(201);
  });
});
