import { JwtService } from '@nestjs/jwt';
import { TEST_JWT_SECRET, USER_ID, useCardsEnvironment } from '../../test/cards/cards-harness.js';

const ERROR_401 = { statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' };

const sessions: Array<[string, () => string | null]> = [
  ['sin el header Authorization', () => null],
  ['con un token que no emitió este backend', () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa'],
  [
    'con un token vencido',
    () =>
      new JwtService({ secret: TEST_JWT_SECRET, signOptions: { algorithm: 'HS256' } }).sign(
        { sub: USER_ID },
        { expiresIn: -10 },
      ),
  ],
];

describe('Tarjetas y cargos fijos: sin sesión válida (integración)', () => {
  const environment = useCardsEnvironment();

  it.each(sessions)(
    'CA-RF24-37 las cinco rutas de /tarjetas responden 401 %s y no cambian nada',
    async (_case, getToken) => {
      const id = await environment.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const token = getToken();

      // En serie: la prueba verifica una ruta tras otra, no la concurrencia.
      const routes = [
        () => environment.createCard({ name: 'Mastercard', effectiveAnnualRate: 0.3 }, { token }),
        () => environment.listCards('', token),
        () => environment.getCard(id, token),
        () => environment.editCard(id, { effectiveAnnualRate: 0.5 }, token),
        () => environment.deleteCard(id, token),
      ];
      for (const send of routes) {
        const response = await send();
        expect(response.status).toBe(401);
        expect(response.body).toEqual(ERROR_401);
      }
      expect(environment.cards.docs).toHaveLength(1);
      expect(environment.savedCard(id)).toMatchObject({ name: 'Visa', effectiveAnnualRate: 0.2921 });
    },
  );

  it.each(sessions)(
    'CA-RF29-37 las cinco rutas de cargos responden 401 %s y no cambian nada',
    async (_case, getToken) => {
      const cardId = await environment.seedCard();
      const id = await environment.seedCharge(cardId, { description: 'Netflix', value: 38900 });
      const token = getToken();

      const routes = [
        () => environment.createCharge(cardId, { description: 'Spotify', value: 19900 }, { token }),
        () => environment.listCharges(cardId, '', token),
        () => environment.getCharge(cardId, id, token),
        () => environment.editCharge(cardId, id, { value: 45000 }, token),
        () => environment.deleteCharge(cardId, id, token),
      ];
      for (const send of routes) {
        const response = await send();
        expect(response.status).toBe(401);
        expect(response.body).toEqual(ERROR_401);
      }
      expect(environment.charges.docs).toHaveLength(1);
      expect(environment.savedCharge(id)).toMatchObject({ description: 'Netflix', value: 38900 });
    },
  );
});
