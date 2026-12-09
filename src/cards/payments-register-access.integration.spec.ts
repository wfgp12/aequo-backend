import { randomUUID } from 'node:crypto';
import { JwtService } from '@nestjs/jwt';
import {
  MESSAGES,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
  error404,
  messageStartsWithField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import { savedPayments } from '../../test/cards/payments-scenario.js';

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

// Paquete 5.3.2 (RF-32): la tarjeta de la ruta, la sesión, la idempotencia y la zona horaria del registro del pago.
describe('POST /tarjetas/:cardId/pagos: tarjeta, sesión, idempotencia y zona (integración)', () => {
  const e = usePurchasesEnvironment();

  describe('La tarjeta y la sesión', () => {
    it('CA-RF32-20 tarjeta de otro usuario o inexistente: 404; cardId mal formado: 400', async () => {
      const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);

      const foreign = await e.createPayment(ofB, e.basePayment());
      const doesNotExist = await e.createPayment(
        '665f1c2e9b1d4a0012ab34ee',
        e.basePayment(),
      );
      const malformed = await e.createPayment('no-es-un-id', e.basePayment());

      for (const response of [foreign, doesNotExist]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(error404(MESSAGES.cardNotFound));
      }
      expect(e.transactions.docs).toHaveLength(0);
      expect(malformed.status).toBe(400);
      expect(messageStartsWithField(malformed.body, 'cardId')).toBe(true);
    });

    it('CA-RF32-21 primero se valida el cuerpo y después la tarjeta', async () => {
      const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);

      const invalidOne = await e.createPayment(ofB, e.basePayment({ value: 0 }));
      const validOne = await e.createPayment(ofB, e.basePayment());

      expect(invalidOne.status).toBe(400);
      expect(messageStartsWithField(invalidOne.body, 'value')).toBe(true);
      expect(validOne.status).toBe(404);
      expect(validOne.body).toEqual(error404(MESSAGES.cardNotFound));
    });

    it.each(sessions)(
      'CA-RF32-22 la ruta responde 401 %s y no guarda nada',
      async (_case, getToken) => {
        const visa = await e.seedCard();
        const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
        const token = getToken();

        const submissions = [
          () => e.createPayment(visa, e.basePayment(), { token }),
          () => e.createPayment(ofB, e.basePayment(), { token }),
          () => e.createPayment(visa, e.basePayment({ value: 0 }), { token }),
        ];
        for (const send of submissions) {
          const response = await send();
          expect(response.status).toBe(401);
          expect(response.body).toEqual(ERROR_401);
        }
        expect(e.transactions.docs).toHaveLength(0);
      },
    );
  });

  describe('IdempotencyKey', () => {
    it('CA-RF32-23 repetir con la misma clave de idempotencia no duplica el pago', async () => {
      const visa = await e.seedCard();
      const key = randomUUID();

      const first = await e.createPayment(visa, e.basePayment(), { key });
      const repeated = await e.createPayment(visa, e.basePayment(), { key });

      expect(first.status).toBe(201);
      expect(repeated.status).toBe(201);
      expect(repeated.body).toEqual(first.body);
      expect(repeated.body.id).toBe(first.body.id);
      expect(repeated.headers['idempotent-replayed']).toBe('true');
      expect(savedPayments(e)).toHaveLength(1);
    });

    it('CA-RF32-24 la misma clave con otra petición se rechaza con 422 y no cambia nada', async () => {
      const visa = await e.seedCard();
      const key = randomUUID();
      const first = await e.createPayment(visa, e.basePayment(), { key });
      expect(first.status).toBe(201);

      const otherPayload = await e.createPayment(visa, e.basePayment({ value: 1000 }), {
        key,
      });

      expect(otherPayload.status).toBe(422);
      expect(savedPayments(e)).toHaveLength(1);
      expect(savedPayments(e)[0].amount).toBe(300000);
    });

    it('CA-RF32-25 dos pagos iguales con claves distintas (o sin clave) son legítimos', async () => {
      const visa = await e.seedCard();
      const firstOne = await e.createPayment(visa, e.basePayment(), {
        key: randomUUID(),
      });
      expect(firstOne.status).toBe(201);

      const secondOne = await e.createPayment(visa, e.basePayment(), {
        key: randomUUID(),
      });
      const withoutKey = await e.createPayment(visa, e.basePayment());

      expect(secondOne.status).toBe(201);
      expect(secondOne.body.id).not.toBe(firstOne.body.id);
      expect(secondOne.body.comparison.paid).toBe(600000);
      expect(withoutKey.status).toBe(201);
      expect(savedPayments(e)).toHaveLength(3);
    });

    it('CA-RF32-26 si falla el guardado, no queda nada y la misma clave se puede reintentar', async () => {
      const visa = await e.seedCard();
      const key = randomUUID();
      e.transactions.failWrites = true;

      const failed = await e.createPayment(visa, e.basePayment(), { key });

      expect(failed.status).toBe(500);
      expect(e.transactions.docs).toHaveLength(0);

      e.transactions.failWrites = false;
      const retry = await e.createPayment(visa, e.basePayment(), { key });

      expect(retry.status).toBe(201);
      expect(savedPayments(e)).toHaveLength(1);
    });

    it('CA-RF32-27 con IDEMPOTENCY_REQUIRED activada, el header es obligatorio', async () => {
      const visa = await e.seedCard();
      vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');

      const withoutKey = await e.createPayment(visa, e.basePayment());
      const withKey = await e.createPayment(visa, e.basePayment(), {
        key: randomUUID(),
      });

      expect(withoutKey.status).toBe(400);
      expect(messageStartsWithField(withoutKey.body, 'Idempotency-Key')).toBe(true);
      expect(withKey.status).toBe(201);
      expect(savedPayments(e)).toHaveLength(1);
    });
  });

  describe('Zona horaria', () => {
    it('CA-RF32-28 una zona horaria inválida se rechaza siempre, con o sin fecha', async () => {
      const visa = await e.seedCard();
      const { date: _date, ...withoutDate } = e.basePayment();

      const withDate = await e.createPayment(visa, e.basePayment(), {
        zone: 'Zona/Invalida',
      });
      const withoutSentDate = await e.createPayment(visa, withoutDate, {
        zone: 'Zona/Invalida',
      });

      for (const response of [withDate, withoutSentDate]) {
        expect(response.status).toBe(400);
        expect(messageStartsWithField(response.body, 'X-Time-Zone')).toBe(true);
      }
      expect(e.transactions.docs).toHaveLength(0);
    });
  });
});
