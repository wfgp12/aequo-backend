import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import {
  type PurchasesEnvironment,
  MESSAGES,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
  near,
  error404,
  messageStartsWithField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import { seedBaseScenario } from '../../test/cards/projection-scenario.js';

const ERROR_401 = {
  statusCode: 401,
  message: 'Sesión inválida o vencida',
  error: 'Unauthorized',
};

const sessions: Array<[string, () => string | null]> = [
  ['sin el header Authorization', () => null],
  [
    'con un token que no emitió este backend',
    () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa',
  ],
  [
    'con un token vencido',
    () =>
      new JwtService({
        secret: TEST_JWT_SECRET,
        signOptions: { algorithm: 'HS256' },
      }).sign({ sub: USER_ID }, { expiresIn: -10 }),
  ],
];

/** Todo lo guardado en cada colección, con marcas de tiempo, para comprobar que nada cambió ni siquiera `updatedAt`. */
const state = (e: PurchasesEnvironment) =>
  JSON.stringify({
    cards: e.cards.docs,
    charges: e.charges.docs,
    purchases: e.purchases.docs,
    transactions: e.transactions.docs,
    categories: e.categories.docs,
    idempotencyKeys: e.idempotencyKeys.docs,
  });

// Paquete 5.3.1 (RF-30, RF-31): la tarjeta de la ruta, la sesión y que la consulta no escribe nada.
describe('GET /tarjetas/:cardId/proyeccion: tarjeta, sesión y efectos (integración)', () => {
  const e = usePurchasesEnvironment();

  describe('La tarjeta y la sesión', () => {
    it('CA-RF30-26 tarjeta de otro usuario o inexistente: 404; cardId mal formado: 400', async () => {
      const { visa: ofB } = await seedBaseScenario(e, OTHER_USER_ID);
      const nonexistent = '665f1c2e9b1d4a0012ab34ee';

      const foreign = await e.projection(ofB, 'month=2026-12');
      const doesNotExist = await e.projection(nonexistent, 'month=2026-12');
      const malformed = await e.projection('no-es-un-id');

      // El mismo mensaje y sin ninguna cifra de la tarjeta ajena.
      for (const response of [foreign, doesNotExist]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(error404(MESSAGES.cardNotFound));
      }
      expect(malformed.status).toBe(400);
      expect(Array.isArray(malformed.body.message)).toBe(true);
      expect(messageStartsWithField(malformed.body, 'cardId')).toBe(true);
    });

    it('CA-RF30-27 primero se valida la consulta y después la tarjeta', async () => {
      const { visa: ofB } = await seedBaseScenario(e, OTHER_USER_ID);

      const invalid = await e.projection(ofB, 'month=2026-13');
      const valid = await e.projection(ofB, 'month=2026-12');

      expect(invalid.status).toBe(400);
      expect(messageStartsWithField(invalid.body, 'month')).toBe(true);
      expect(valid.status).toBe(404);
      expect(valid.body).toEqual(error404(MESSAGES.cardNotFound));
    });

    it.each(sessions)(
      'CA-RF30-28 la ruta responde 401 %s y no calcula nada',
      async (_case, getToken) => {
        const { visa } = await seedBaseScenario(e);
        const { visa: ofB } = await seedBaseScenario(e, OTHER_USER_ID);
        const before = state(e);
        const token = getToken();

        const queries: Array<[string, string]> = [
          [visa, 'month=2026-12'],
          [ofB, 'month=2026-12'],
          [visa, 'month=2026-13'],
        ];
        for (const [cardId, query] of queries) {
          const response = await e.projection(cardId, query, { token });
          expect(response.status).toBe(401);
          expect(response.body).toEqual(ERROR_401);
        }
        expect(state(e)).toBe(before);
      },
    );
  });

  describe('Sin efectos secundarios', () => {
    it('CA-RF30-29 la consulta no guarda nada y no usa la idempotencia', async () => {
      const { visa } = await seedBaseScenario(e);
      // Datos ya guardados por la API: una compra con su clave de idempotencia, un avance y su transacción.
      await e.createPurchase(visa, e.basePurchase(), { key: randomUUID() });
      await e.createCashAdvance(visa, e.baseCashAdvance(), { key: randomUUID() });
      await e.seedTransaction();
      expect(e.transactions.docs.length).toBeGreaterThan(0);
      expect(e.idempotencyKeys.docs.length).toBeGreaterThan(0);
      const before = state(e);
      const keysBefore = e.idempotencyKeys.docs.length;

      // Con la clave obligatoria (el servidor la exige a los POST que crean datos) este GET sigue sin pedirla.
      vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');
      const responses = [
        await e.projection(visa, 'month=2026-12'),
        await e.projection(visa, 'month=2026-12', { key: randomUUID() }),
        await e.projection(visa, 'month=2027-01'),
        await e.projection(visa),
      ];

      for (const response of responses) {
        expect(response.status).toBe(200);
        expect(response.headers['idempotent-replayed']).toBeUndefined();
      }
      expect(e.idempotencyKeys.docs).toHaveLength(keysBefore);
      expect(state(e)).toBe(before);
    });

    it('CA-RF30-30 repetir la consulta da la misma respuesta, y responde aunque la base rechace escrituras', async () => {
      const { visa } = await seedBaseScenario(e);

      const first = await e.projection(visa, 'month=2026-12');
      const second = await e.projection(visa, 'month=2026-12');
      expect(first.status).toBe(200);
      expect(second.status).toBe(200);
      expect(second.body).toEqual(first.body);

      for (const collection of [
        e.cards,
        e.charges,
        e.purchases,
        e.transactions,
        e.categories,
      ]) {
        collection.failWrites = true;
      }
      const reject = async () => {
        throw new Error('Fallo simulado de la base de datos');
      };
      e.idempotencyKeys.create = reject as never;
      e.idempotencyKeys.updateOne = reject as never;
      e.idempotencyKeys.deleteOne = reject as never;

      const withFailingWrites = await e.projection(visa, 'month=2026-12');

      expect(withFailingWrites.status).toBe(200);
      expect(withFailingWrites.body).toEqual(first.body);
      near(withFailingWrites.body.total, 346270.05016469, 6);
    });
  });
});
