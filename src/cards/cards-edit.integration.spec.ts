import mongoose from 'mongoose';
import {
  MESSAGES,
  OTHER_USER_ID,
  messageStartsWithField,
  messageMentionsField,
  expectedCard,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const foreignId = () => new mongoose.Types.ObjectId().toString();
const DUPLICATE_NAME = { statusCode: 409, message: MESSAGES.duplicateName, error: 'Conflict' };

describe('PATCH /tarjetas/:id: editar una tarjeta (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useCardsEnvironment();

  it('CA-RF33-01 renombrar la tarjeta devuelve el nombre sin espacios sobrantes y el resto igual', async () => {
    const id = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });

    const { status, body } = await environment.editCard(id, { name: '  Visa Oro  ' });

    expect(status).toBe(200);
    expect(body).toEqual(expectedCard({ id, name: 'Visa Oro', effectiveAnnualRate: 0.2921, interestFreeSingleInstallment: false }));
    expect(environment.savedCard(id)?.name).toBe('Visa Oro');
  });

  it('CA-RF33-02 se pueden editar los tres campos a la vez', async () => {
    const id = await environment.seedCard({ name: 'Visa', interestFreeSingleInstallment: false });

    const { status, body } = await environment.editCard(id, {
      name: 'Visa Oro',
      effectiveAnnualRate: 0.31,
      interestFreeSingleInstallment: true,
    });

    expect(status).toBe(200);
    expect(body).toEqual(expectedCard({ id, name: 'Visa Oro', effectiveAnnualRate: 0.31, interestFreeSingleInstallment: true }));
    expect(environment.savedCard(id)).toMatchObject({ name: 'Visa Oro', effectiveAnnualRate: 0.31, interestFreeSingleInstallment: true });
  });

  it('CA-RF33-03 un cuerpo vacío responde 400 y la tarjeta no cambia', async () => {
    const id = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });

    const { status } = await environment.editCard(id, {});

    expect(status).toBe(400);
    expect(environment.savedCard(id)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.2921 });
  });

  it.each([
    ['nombre vacío', { name: '' }, 'name'],
    ['nombre de solo espacios', { name: '   ' }, 'name'],
    ['nombre de 51 caracteres', { name: 'x'.repeat(51) }, 'name'],
    ['name null', { name: null }, 'name'],
    ['cuotaUnicaSinInteres con un texto', { interestFreeSingleInstallment: 'sí' }, 'interestFreeSingleInstallment'],
    ['interestFreeSingleInstallment null', { interestFreeSingleInstallment: null }, 'interestFreeSingleInstallment'],
  ])('CA-RF33-04 %s responde 400 y la tarjeta no cambia', async (_case, payload, field) => {
    const id = await environment.seedCard({ name: 'Visa', interestFreeSingleInstallment: false });

    const { status, body } = await environment.editCard(id, payload);

    expect(status).toBe(400);
    expect(messageStartsWithField(body, field)).toBe(true);
    expect(environment.savedCard(id)).toMatchObject({ name: 'Visa', interestFreeSingleInstallment: false });
  });

  it.each(['userId', 'id', 'createdAt', 'createdAt'])(
    'CA-RF33-05 el campo no editable %s se rechaza con 400, solo o together a un campo válido, y la tarjeta no cambia',
    async (field) => {
      const id = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const value = field === 'userId' ? OTHER_USER_ID : '2026-11-01T00:00:00.000Z';

      const only = await environment.editCard(id, { [field]: value });
      const together = await environment.editCard(id, { [field]: value, effectiveAnnualRate: 0.5 });

      for (const { status, body } of [only, together]) {
        expect(status).toBe(400);
        expect(messageMentionsField(body, field)).toBe(true);
      }
      expect(environment.savedCard(id)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      expect(String(environment.savedCard(id)?.userId)).not.toBe(OTHER_USER_ID);
    },
  );

  describe('nombres repetidos', () => {
    it.each(['visa', 'Visa '])(
      'CA-RF33-06 renombrar «Mastercard» a "%s" cuando ya existe «Visa» responde 409, solo o together a otro cambio, y nada cambia',
      async (name) => {
        const visa = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
        const mastercard = await environment.seedCard({ name: 'Mastercard', effectiveAnnualRate: 0.3 });

        const only = await environment.editCard(mastercard, { name });
        const together = await environment.editCard(mastercard, { name, effectiveAnnualRate: 0.4 });

        for (const { status, body } of [only, together]) {
          expect(status).toBe(409);
          expect(body).toEqual(DUPLICATE_NAME);
        }
        expect(environment.savedCard(visa)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.2921 });
        expect(environment.savedCard(mastercard)).toMatchObject({ name: 'Mastercard', effectiveAnnualRate: 0.3 });
      },
    );

    it('CA-RF33-07 cambiar solo las mayúsculas del propio nombre no es conflicto', async () => {
      const id = await environment.seedCard({ name: 'Visa' });

      const lowercase = await environment.editCard(id, { name: 'visa' });
      const original = await environment.editCard(id, { name: 'Visa' });

      expect(lowercase.status).toBe(200);
      expect(lowercase.body.name).toBe('visa');
      expect(original.status).toBe(200);
      expect(original.body.name).toBe('Visa');
    });

    it('CA-RF33-08 el nombre que usa otro usuario no estorba', async () => {
      const mastercard = await environment.seedCard({ name: 'Mastercard' });
      const ofB = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.25 }, OTHER_USER_ID);

      const { status, body } = await environment.editCard(mastercard, { name: 'Visa' });

      expect(status).toBe(200);
      expect(body.name).toBe('Visa');
      expect(environment.savedCard(ofB)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.25 });
    });

    it('CA-RF33-09 dos renombres simultáneos al mismo nombre: uno responde 200, el otro 409, nunca 500', async () => {
      const visa = await environment.seedCard({ name: 'Visa' });
      const mastercard = await environment.seedCard({ name: 'Mastercard' });

      const [a, b] = await Promise.all([
        environment.editCard(visa, { name: 'Amex' }),
        environment.editCard(mastercard, { name: 'Amex' }),
      ]);

      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect((a.status === 409 ? a : b).body).toEqual(DUPLICATE_NAME);
      expect(environment.cards.docs.filter((doc) => doc.name === 'Amex')).toHaveLength(1);
      expect(environment.cards.docs).toHaveLength(2);
    });
  });

  it('CA-RF33-10 editar la tarjeta de otro usuario o inexistente responde 404 y la de B no cambia', async () => {
    const ofB = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.25 }, OTHER_USER_ID);

    const foreign = await environment.editCard(ofB, { name: 'Nueva' });
    const nonexistent = await environment.editCard(foreignId(), { name: 'Nueva' });

    for (const response of [foreign, nonexistent]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ statusCode: 404, message: MESSAGES.cardNotFound, error: 'Not Found' });
    }
    expect(environment.savedCard(ofB)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.25 });
  });

  it('CA-RF33-11 repetir la misma edición es inofensivo', async () => {
    const id = await environment.seedCard({ name: 'Visa' });

    const first = await environment.editCard(id, { name: 'Visa Oro' });
    const second = await environment.editCard(id, { name: 'Visa Oro' });

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual({ ...first.body, updatedAt: expect.any(String) });
    expect(environment.cards.docs).toHaveLength(1);
  });
});
