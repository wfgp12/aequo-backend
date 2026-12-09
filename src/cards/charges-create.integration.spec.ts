import { randomUUID } from 'node:crypto';
import mongoose from 'mongoose';
import {
  CHARGE_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  expectedCharge,
  messageStartsWithField,
  messageMentionsField,
  useCardsEnvironment,
} from '../../test/cards/cards-harness.js';

const validOne = (changes: Record<string, unknown> = {}) => ({ description: 'Netflix', value: 38900, ...changes });
const foreignId = () => new mongoose.Types.ObjectId().toString();

describe('POST /tarjetas/:cardId/cargos (integración: guard de sesión real y MongoDB simulado)', () => {
  const environment = useCardsEnvironment();
  let cardId: string;

  beforeEach(async () => {
    cardId = await environment.seedCard({ name: 'Visa' });
  });

  describe('crear un cargo', () => {
    it('CA-RF29-18 crea un cargo y devuelve 201 con la forma del contrato', async () => {
      const { status, body } = await environment.createCharge(cardId, validOne());

      expect(status).toBe(201);
      expect(body).toEqual(expectedCharge({ cardId, description: 'Netflix', value: 38900, active: true }));
      expect(Object.keys(body).sort()).toEqual(CHARGE_KEYS);
      expect(environment.charges.docs).toHaveLength(1);
      expect(String(environment.charges.docs[0].userId)).toBe(USER_ID);
      expect(String(environment.charges.docs[0].cardId)).toBe(cardId);
    });

    it('CA-RF29-19 acepta valores límite, activo false y una descripción de 100 caracteres, sin redondear', async () => {
      const description100 = 'x'.repeat(100);
      const cases: Array<[Record<string, unknown>, Record<string, unknown>]> = [
        [
          { description: 'Uno', value: 1 },
          { value: 1, active: true },
        ],
        [{ description: 'Decimal', value: 1500000.5 }, { value: 1500000.5 }],
        [{ description: 'Grande', value: 999999999 }, { value: 999999999 }],
        [{ description: 'Inactivo', active: false }, { active: false }],
        [{ description: description100 }, { description: description100 }],
      ];

      for (const [changes, expectedValue] of cases) {
        const { status, body } = await environment.createCharge(cardId, validOne(changes));
        expect(status, JSON.stringify(changes)).toBe(201);
        expect(body, JSON.stringify(changes)).toMatchObject(expectedValue);
      }
    });

    it('CA-RF29-20 la descripción se guarda sin espacios sobrantes', async () => {
      const { status, body } = await environment.createCharge(cardId, validOne({ description: '  Netflix  ' }));

      expect(status).toBe(201);
      expect(body.description).toBe('Netflix');
      expect(environment.charges.docs[0].description).toBe('Netflix');
    });
  });

  describe('validación del cuerpo', () => {
    it.each([
      ['sin descripcion', { value: 38900 }, ['description']],
      ['sin valor', { description: 'Netflix' }, ['value']],
      ['con el cuerpo vacío', {}, ['description', 'value']],
      ['con descripcion null', { description: null, value: 38900 }, ['description']],
      ['con valor null', { description: 'Netflix', value: null }, ['value']],
    ])(
      'CA-RF29-21 faltan campos obligatorios: %s responde 400 con un texto por campo',
      async (_case, payload, fields) => {
        const { status, body } = await environment.createCharge(cardId, payload);

        expect(status).toBe(400);
        for (const field of fields) expect(messageStartsWithField(body, field), field).toBe(true);
        expect(environment.charges.docs).toHaveLength(0);
      },
    );

    it.each([
      ['vacía', ''],
      ['solo espacios', '   '],
      ['de 101 caracteres', 'x'.repeat(101)],
      ['un número', 123],
    ])('CA-RF29-22 una descripción %s responde 400 y no guarda nada', async (_case, description) => {
      const { status, body } = await environment.createCharge(cardId, validOne({ description }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'description')).toBe(true);
      expect(environment.charges.docs).toHaveLength(0);
    });

    it.each([
      ['cero', 0],
      ['negativo', -38900],
      ['un texto', 'barato'],
      ['un texto numérico', '38900'],
    ])('CA-RF29-23 un valor %s responde 400 y no guarda nada', async (_case, value) => {
      const { status, body } = await environment.createCharge(cardId, validOne({ value }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'value')).toBe(true);
      expect(environment.charges.docs).toHaveLength(0);
    });

    it.each([
      ['un texto cualquiera', 'quizás'],
      ['el texto "true"', 'true'],
      ['el número 1', 1],
      ['null', null],
    ])('CA-RF29-24 activo con %s responde 400 y no guarda nada', async (_case, active) => {
      const { status, body } = await environment.createCharge(cardId, validOne({ active }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'active')).toBe(true);
      expect(environment.charges.docs).toHaveLength(0);
    });

    it.each([
      ['userId', OTHER_USER_ID],
      ['cardId', '665f1c2e9b1d4a0012ab34aa'],
      ['id', '665f1c2e9b1d4a0012ab34aa'],
      ['createdAt', '2026-11-01T00:00:00.000Z'],
      ['createdAt', '2026-11-01T00:00:00.000Z'],
    ])('CA-RF29-25 el campo no declarado %s se rechaza con 400 y no guarda nada', async (field, value) => {
      const { status, body } = await environment.createCharge(cardId, validOne({ [field]: value }));

      expect(status).toBe(400);
      expect(messageMentionsField(body, field)).toBe(true);
      expect(environment.charges.docs).toHaveLength(0);
    });
  });

  describe('la tarjeta de la ruta', () => {
    it('CA-RF29-26 una tarjeta inexistente o de otro usuario responde 404 y no se crea ningún cargo', async () => {
      const ofB = await environment.seedCard({ name: 'Visa' }, OTHER_USER_ID);

      const nonexistent = await environment.createCharge(foreignId(), validOne());
      const foreign = await environment.createCharge(ofB, validOne());

      for (const response of [nonexistent, foreign]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual({ statusCode: 404, message: MESSAGES.cardNotFound, error: 'Not Found' });
      }
      expect(environment.charges.docs).toHaveLength(0);
    });
  });

  describe('cargos repetidos e idempotencia', () => {
    it('CA-RF29-27 dos cargos iguales en la misma tarjeta son legítimos: no se deduplica por contenido', async () => {
      const firstOne = await environment.createCharge(cardId, validOne(), { key: randomUUID() });
      const secondOne = await environment.createCharge(cardId, validOne(), { key: randomUUID() });

      expect(firstOne.status).toBe(201);
      expect(secondOne.status).toBe(201);
      expect(secondOne.body.id).not.toBe(firstOne.body.id);
      expect(environment.charges.docs).toHaveLength(2);
    });

    it('CA-RF29-28 repetir la petición con la misma clave de idempotencia no crea otro cargo', async () => {
      const key = randomUUID();

      const first = await environment.createCharge(cardId, validOne(), { key });
      const second = await environment.createCharge(cardId, validOne(), { key });

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(environment.charges.docs).toHaveLength(1);
    });

    it('CA-RF29-29 la misma clave con una petición distinta responde 422 y el cargo no cambia', async () => {
      const key = randomUUID();
      await environment.createCharge(cardId, validOne({ value: 38900 }), { key });

      const { status, body } = await environment.createCharge(cardId, validOne({ value: 45000 }), { key });

      expect(status).toBe(422);
      expect(body).toEqual({
        statusCode: 422,
        message: 'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
        error: 'Unprocessable Entity',
      });
      expect(environment.charges.docs).toHaveLength(1);
      expect(environment.charges.docs[0].value).toBe(38900);
    });
  });
});
