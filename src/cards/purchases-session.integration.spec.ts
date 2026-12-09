import { JwtService } from '@nestjs/jwt';
import {
  TEST_JWT_SECRET,
  USER_ID,
  snapshot,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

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

describe('Compras y avances con tarjeta: sin sesión válida (integración)', () => {
  const e = usePurchasesEnvironment();

  it.each(sessions)(
    'CA-RF26-57 las seis rutas nuevas responden 401 %s y no cambian nada',
    async (_case, getToken) => {
      const cardId = await e.seedCard();
      const purchaseId = await e.seedPurchase(cardId);
      const before = snapshot(e.purchases);
      const token = getToken();

      // En serie: la prueba verifica una ruta tras otra, no la concurrencia.
      const routes = [
        () => e.createPurchase(cardId, e.basePurchase(), { token }),
        () => e.createCashAdvance(cardId, e.baseCashAdvance(), { token }),
        () => e.listPurchases(cardId, '', { token }),
        () => e.getPurchase(cardId, purchaseId, { token }),
        () => e.editPurchase(cardId, purchaseId, { value: 1 }, { token }),
        () => e.deletePurchase(cardId, purchaseId, { token }),
      ];
      for (const send of routes) {
        const response = await send();
        expect(response.status).toBe(401);
        expect(response.body).toEqual(ERROR_401);
      }
      expect(snapshot(e.purchases)).toEqual(before);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );
});
