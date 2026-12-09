import {
  MESSAGES,
  OTHER_USER_ID,
  error404,
  messageStartsWithField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import { fullState } from '../../test/cards/payments-scenario.js';
import { seedBaseScenario } from '../../test/cards/projection-scenario.js';

// Paquete 5.3.6 (RF-31): el detalle no cambia las reglas de acceso y de error de la ruta ni revela compras ajenas.
describe('GET /tarjetas/:cardId/proyeccion: acceso y errores con el detalle (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF31-43 las reglas de acceso y de error siguen igual y no revelan compras ajenas', async () => {
    const { visa } = await seedBaseScenario(e);
    const { visa: ofB, purchases: purchasesOfB } = await seedBaseScenario(
      e,
      OTHER_USER_ID,
    );
    const nonexistent = '665f1c2e9b1d4a0012ab34ee';
    const before = fullState(e);

    const foreign = await e.projection(ofB, 'month=2026-12');
    const doesNotExist = await e.projection(nonexistent, 'month=2026-12');
    const invalidMonth = await e.projection(visa, 'month=2026-13');
    const malformed = await e.projection('no-es-un-id');
    const withoutSession = await e.projection(ofB, 'month=2026-12', { token: null });

    for (const response of [foreign, doesNotExist]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual(error404(MESSAGES.cardNotFound));
    }
    expect(invalidMonth.status).toBe(400);
    expect(messageStartsWithField(invalidMonth.body, 'month')).toBe(true);
    expect(malformed.status).toBe(400);
    expect(messageStartsWithField(malformed.body, 'cardId')).toBe(true);
    expect(withoutSession.status).toBe(401);
    for (const response of [foreign, doesNotExist, invalidMonth, malformed, withoutSession]) {
      expect(response.body).not.toHaveProperty('details');
      const text = JSON.stringify(response.body);
      for (const id of Object.values(purchasesOfB)) expect(text).not.toContain(id);
    }
    // La consulta sigue sin guardar nada (CA-RF30-29).
    expect(fullState(e)).toBe(before);
  });
});
