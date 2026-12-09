import mongoose from 'mongoose';
import {
  MESSAGES,
  OTHER_USER_ID,
  messageStartsWithField,
  expectedCard,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const foreignId = () => new mongoose.Types.ObjectId().toString();

describe('PATCH /tarjetas/:id con effectiveAnnualRate: actualizar la tasa (integración)', () => {
  const environment = useCardsEnvironment();

  it('CA-RF25-01 cambiar la tasa devuelve la tarjeta completa con la tasa nueva y el resto igual', async () => {
    const id = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921, interestFreeSingleInstallment: true });
    const before = (await environment.getCard(id)).body;

    const { status, body } = await environment.editCard(id, { effectiveAnnualRate: 0.315 });

    expect(status).toBe(200);
    expect(body).toEqual(
      expectedCard({
        id,
        name: 'Visa',
        effectiveAnnualRate: 0.315,
        interestFreeSingleInstallment: true,
        createdAt: before.createdAt,
      }),
    );
    expect(new Date(body.updatedAt).getTime()).toBeGreaterThanOrEqual(new Date(before.updatedAt).getTime());
    expect(environment.cards.docs).toHaveLength(1);
    expect(environment.savedCard(id)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.315, interestFreeSingleInstallment: true });
  });

  it('CA-RF25-02 la tasa se guarda sin redondear y acepta los extremos 0 y 1', async () => {
    const id = await environment.seedCard();

    for (const effectiveAnnualRate of [0.29213, 0, 1]) {
      const { status, body } = await environment.editCard(id, { effectiveAnnualRate });
      expect(status, String(effectiveAnnualRate)).toBe(200);
      expect(body.effectiveAnnualRate, String(effectiveAnnualRate)).toBe(effectiveAnnualRate);
      expect(environment.savedCard(id)?.effectiveAnnualRate).toBe(effectiveAnnualRate);
    }
  });

  it.each([
    ['negativa', -0.01],
    ['mayor que 100 % E.A.', 1.0001],
    ['un porcentaje en lugar de una fracción', 29.21],
    ['un texto numérico', '0.2921'],
    ['un texto', 'alta'],
    ['null', null],
  ])('CA-RF25-03 una tasa %s responde 400 y la tarjeta conserva la tasa 0,2921', async (_case, effectiveAnnualRate) => {
    const id = await environment.seedCard({ effectiveAnnualRate: 0.2921 });

    const { status, body } = await environment.editCard(id, { effectiveAnnualRate });

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'effectiveAnnualRate')).toBe(true);
    expect(environment.savedCard(id)?.effectiveAnnualRate).toBe(0.2921);
  });

  it('CA-RF25-04 cambiar la tasa modifica solo esa tarjeta: cargos, pagos, otras tarjetas y tarjetas ajenas quedan intactos', async () => {
    const visa = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
    const mastercard = await environment.seedCard({ name: 'Mastercard', effectiveAnnualRate: 0.3 });
    const ofB = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.25 }, OTHER_USER_ID);
    await environment.seedCharge(visa, { description: 'Netflix', value: 38900 });
    await environment.seedCharge(visa, { description: 'Seguro', value: 12000, active: false });
    await environment.seedCharge(mastercard, { description: 'Spotify', value: 19900 });
    environment.seedPayment(visa);
    const capture = () =>
      JSON.stringify({
        charges: environment.charges.docs,
        payments: environment.transactions.docs,
        mastercard: environment.savedCard(mastercard),
        ofB: environment.savedCard(ofB),
      });
    const before = capture();
    const { createdAt, name, interestFreeSingleInstallment } = environment.savedCard(visa) ?? {};

    const { status } = await environment.editCard(visa, { effectiveAnnualRate: 0.4 });

    expect(status).toBe(200);
    expect(capture()).toBe(before);
    expect(environment.savedCard(visa)).toMatchObject({ effectiveAnnualRate: 0.4, createdAt, name, interestFreeSingleInstallment });
  });

  it('CA-RF25-05 repetir el mismo cambio es inofensivo', async () => {
    const id = await environment.seedCard({ effectiveAnnualRate: 0.2921 });

    const first = await environment.editCard(id, { effectiveAnnualRate: 0.315 });
    const second = await environment.editCard(id, { effectiveAnnualRate: 0.315 });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ ...first.body, updatedAt: expect.any(String) });
    expect(environment.cards.docs).toHaveLength(1);
  });

  it('CA-RF25-06 cambiar la tasa de una tarjeta ajena o inexistente responde 404 y la de B no cambia', async () => {
    const ofB = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.25 }, OTHER_USER_ID);

    const foreign = await environment.editCard(ofB, { effectiveAnnualRate: 0.3 });
    const nonexistent = await environment.editCard(foreignId(), { effectiveAnnualRate: 0.3 });

    for (const response of [foreign, nonexistent]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ statusCode: 404, message: MESSAGES.cardNotFound, error: 'Not Found' });
    }
    expect(environment.savedCard(ofB)?.effectiveAnnualRate).toBe(0.25);
  });
});
