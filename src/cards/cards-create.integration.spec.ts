import { randomUUID } from 'node:crypto';
import {
  CARD_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  messageStartsWithField,
  messageMentionsField,
  expectedCard,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const valid = (changes: Record<string, unknown> = {}) => ({ name: 'Visa', effectiveAnnualRate: 0.2921, ...changes });

describe('POST /tarjetas (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useCardsEnvironment();

  describe('crear una tarjeta', () => {
    it('CA-RF24-17 crea una tarjeta y devuelve 201 con la forma del contrato', async () => {
      const { status, body } = await environment.createCard({
        name: 'Visa Bancolombia',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
      });

      expect(status).toBe(201);
      expect(body).toEqual(expectedCard({ name: 'Visa Bancolombia', effectiveAnnualRate: 0.2921, interestFreeSingleInstallment: true }));
      expect(Object.keys(body).sort()).toEqual(CARD_KEYS);
      expect(environment.cards.docs).toHaveLength(1);
      expect(String(environment.cards.docs[0].userId)).toBe(USER_ID);
    });

    it('CA-RF24-18 sin interestFreeSingleInstallment vale false y se aceptan la tasa 0, la tasa 1 y un nombre de 50 caracteres', async () => {
      const name50 = 'x'.repeat(50);
      const cases: Array<[Record<string, unknown>, Record<string, unknown>]> = [
        [{ name: 'Sin bandera' }, { interestFreeSingleInstallment: false, effectiveAnnualRate: 0.2921 }],
        [{ name: 'Sin interés', effectiveAnnualRate: 0 }, { effectiveAnnualRate: 0 }],
        [{ name: 'Tasa máxima', effectiveAnnualRate: 1 }, { effectiveAnnualRate: 1 }],
        [{ name: name50 }, { name: name50 }],
      ];

      for (const [changes, expectedValue] of cases) {
        const { status, body } = await environment.createCard(valid(changes));
        expect(status, JSON.stringify(changes)).toBe(201);
        expect(body, JSON.stringify(changes)).toMatchObject(expectedValue);
      }
    });

    it('CA-RF24-19 el nombre se guarda sin espacios sobrantes', async () => {
      const { status, body } = await environment.createCard(valid({ name: '  Visa Bancolombia  ' }));

      expect(status).toBe(201);
      expect(body.name).toBe('Visa Bancolombia');
      expect(environment.cards.docs[0].name).toBe('Visa Bancolombia');
    });
  });

  describe('validación del cuerpo', () => {
    it.each([
      ['sin nombre', { effectiveAnnualRate: 0.2921 }, ['name']],
      ['sin tasaEA', { name: 'Visa' }, ['effectiveAnnualRate']],
      ['con el cuerpo vacío', {}, ['effectiveAnnualRate', 'name']],
      ['con nombre null', { name: null, effectiveAnnualRate: 0.2921 }, ['name']],
      ['con tasaEA null', { name: 'Visa', effectiveAnnualRate: null }, ['effectiveAnnualRate']],
    ])(
      'CA-RF24-20 faltan campos obligatorios: %s responde 400 con un texto por campo',
      async (_case, payload, fields) => {
        const { status, body } = await environment.createCard(payload);

        expect(status).toBe(400);
        for (const field of fields) expect(messageStartsWithField(body, field), field).toBe(true);
        expect(environment.cards.docs).toHaveLength(0);
      },
    );

    it.each([
      ['vacío', ''],
      ['solo espacios', '   '],
      ['de 51 caracteres', 'x'.repeat(51)],
      ['un número', 123],
      ['un booleano', true],
    ])('CA-RF24-21 un nombre %s responde 400 y no guarda nada', async (_case, name) => {
      const { status, body } = await environment.createCard(valid({ name }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'name')).toBe(true);
      expect(environment.cards.docs).toHaveLength(0);
    });

    it.each([
      ['negativa', -0.01],
      ['mayor que 100 % E.A.', 1.0001],
      ['un porcentaje en lugar de una fracción', 29.21],
      ['un texto', 'alta'],
      ['un texto numérico', '0.2921'],
    ])('CA-RF24-22 una tasa %s responde 400 y no guarda nada', async (_case, effectiveAnnualRate) => {
      const { status, body } = await environment.createCard(valid({ effectiveAnnualRate }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'effectiveAnnualRate')).toBe(true);
      expect(environment.cards.docs).toHaveLength(0);
    });

    it.each([
      ['el texto "true"', 'true'],
      ['el número 1', 1],
      ['un texto cualquiera', 'quizás'],
      ['null', null],
    ])('CA-RF24-23 interestFreeSingleInstallment con %s responde 400 y no guarda nada', async (_case, interestFreeSingleInstallment) => {
      const { status, body } = await environment.createCard(valid({ interestFreeSingleInstallment }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'interestFreeSingleInstallment')).toBe(true);
      expect(environment.cards.docs).toHaveLength(0);
    });

    it.each([
      ['userId', OTHER_USER_ID],
      ['id', '665f1c2e9b1d4a0012ab34aa'],
      ['createdAt', '2026-11-01T00:00:00.000Z'],
      ['createdAt', '2026-11-01T00:00:00.000Z'],
      ['cupo', 5000000],
    ])('CA-RF24-24 el campo no declarado %s se rechaza con 400 y no guarda nada', async (field, value) => {
      const { status, body } = await environment.createCard(valid({ [field]: value }));

      expect(status).toBe(400);
      expect(messageMentionsField(body, field)).toBe(true);
      expect(environment.cards.docs).toHaveLength(0);
    });
  });

  describe('nombre repetido', () => {
    it.each(['Visa', 'visa', 'VISA', '  Visa  '])(
      'CA-RF24-25 crear una tarjeta llamada "%s" cuando ya existe "Visa" responde 409 y deja la original intacta',
      async (name) => {
        await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });

        const { status, body } = await environment.createCard(valid({ name, effectiveAnnualRate: 0.5 }));

        expect(status).toBe(409);
        expect(body).toEqual({ statusCode: 409, message: MESSAGES.duplicateName, error: 'Conflict' });
        expect(environment.cards.docs).toHaveLength(1);
        expect(environment.cards.docs[0]).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      },
    );

    it('CA-RF24-26 la unicidad del nombre es por usuario: otro usuario puede tener «Visa» y el mismo usuario otra tarjeta', async () => {
      await environment.seedCard({ name: 'Visa' });

      const ofB = await environment.createCard(valid({ name: 'Visa' }), { token: environment.otherToken });
      const otherOfA = await environment.createCard(valid({ name: 'Mastercard' }));

      expect(ofB.status).toBe(201);
      expect(otherOfA.status).toBe(201);
    });

    it('CA-RF24-27 dos peticiones simultáneas con el mismo nombre: una responde 201, la otra 409, nunca 500', async () => {
      const [a, b] = await Promise.all([
        environment.createCard(valid({ effectiveAnnualRate: 0.2 }), { key: randomUUID() }),
        environment.createCard(valid({ effectiveAnnualRate: 0.3 }), { key: randomUUID() }),
      ]);

      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(environment.cards.docs).toHaveLength(1);
      const loser = a.status === 409 ? a : b;
      expect(loser.body).toEqual({ statusCode: 409, message: MESSAGES.duplicateName, error: 'Conflict' });
    });
  });

  describe('idempotencia del POST (Idempotency-Key)', () => {
    it('CA-RF24-28 repetir la petición con la misma clave devuelve la misma respuesta marcada como repetida', async () => {
      const key = randomUUID();

      const first = await environment.createCard(valid(), { key });
      const second = await environment.createCard(valid(), { key });

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(second.body.id).toBe(first.body.id);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(environment.cards.docs).toHaveLength(1);
    });

    it('CA-RF24-29 la misma clave con una petición distinta responde 422 y la tarjeta no cambia', async () => {
      const key = randomUUID();
      await environment.createCard(valid({ effectiveAnnualRate: 0.2921 }), { key });

      const { status, body } = await environment.createCard(valid({ effectiveAnnualRate: 0.3 }), { key });

      expect(status).toBe(422);
      expect(body).toEqual({
        statusCode: 422,
        message: 'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
        error: 'Unprocessable Entity',
      });
      expect(environment.cards.docs).toHaveLength(1);
      expect(environment.cards.docs[0].effectiveAnnualRate).toBe(0.2921);
    });
  });

  describe('sin tope de tarjetas', () => {
    it('CA-RF24-30 un usuario con 100 tarjetas puede crear otra', async () => {
      for (let i = 0; i < 100; i++) await environment.seedCard({ name: `Tarjeta ${i}` });

      const { status } = await environment.createCard(valid({ name: 'Tarjeta 100' }));

      expect(status).toBe(201);
      expect(environment.cards.docs).toHaveLength(101);
    });
  });
});
