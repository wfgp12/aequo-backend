import { randomUUID } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { near, usePurchasesEnvironment } from '../../test/cards/purchases-harness.js';
import {
  POST_KEYS,
  savedPayments,
  seedBaseScenario,
} from '../../test/cards/payments-scenario.js';
import { buildSwaggerConfig } from '../common/swagger.js';

const SECRET = 'fallo secreto mongodb://usuario:clave@host';

// Corrección del 5.3.2 (RF-32): un pago ya guardado nunca responde error porque falle la comparación.
describe('POST /tarjetas/:cardId/pagos: falla la comparación con el pago ya guardado (integración)', () => {
  const e = usePurchasesEnvironment();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  type CollectionName = 'cards' | 'purchases' | 'charges' | 'transactions';

  /** Desde ahora, toda lectura de esa colección falla (las escrituras no: el pago se puede guardar). */
  const readsFail = (collection: CollectionName) => {
    e[collection].onOperation = (operation) => {
      if (operation === 'read') throw new Error(SECRET);
    };
  };
  const noLongerFails = (collection: CollectionName) => {
    e[collection].onOperation = undefined;
  };

  const spyOnLog = () => vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

  const logText = (spy: ReturnType<typeof spyOnLog>) =>
    spy.mock.calls
      .flat()
      .map((datum: unknown) => {
        if (datum instanceof Error) return `${datum.message}\n${datum.stack}`;
        return typeof datum === 'string' ? datum : JSON.stringify(datum);
      })
      .join('\n');

  it.each<[string, CollectionName]>([
    ['las compras', 'purchases'],
    ['los cargos', 'charges'],
    ['los pagos del mes', 'transactions'],
  ])(
    'CA-RF32-55 si falla la lectura de %s, responde 201 con `comparison: null` y registra el error',
    async (_case, collection) => {
      const { visa } = await seedBaseScenario(e);
      const log = spyOnLog();
      readsFail(collection);

      const { status, body } = await e.createPayment(visa, e.basePayment());

      expect(status).toBe(201);
      expect(Object.keys(body).sort()).toEqual(POST_KEYS);
      expect(body).toMatchObject({
        cardId: visa,
        value: 300000,
        date: '2026-12-05',
        paymentMethod: 'TRANSFER',
        description: 'Pago de diciembre',
      });
      expect(body.comparison).toBeNull();
      expect(JSON.stringify(body)).not.toContain('secreto');
      expect(savedPayments(e).map((payment) => String(payment._id))).toEqual([body.id]);
      expect(logText(log)).toContain(SECRET);
    },
  );

  it('CA-RF32-56 el reintento con la misma clave no duplica y la comparación se ve en la proyección', async () => {
    const { visa } = await seedBaseScenario(e);
    const key = randomUUID();
    spyOnLog();
    readsFail('purchases');
    const first = await e.createPayment(visa, e.basePayment(), { key });
    expect(first.status).toBe(201);
    expect(first.body.comparison).toBeNull();
    noLongerFails('purchases');

    const repeated = await e.createPayment(visa, e.basePayment(), { key });
    const projection = await e.projection(visa, 'month=2026-12');

    expect(repeated.status).toBe(201);
    expect(repeated.body).toStrictEqual(first.body);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(savedPayments(e)).toHaveLength(1);
    expect(projection.status).toBe(200);
    expect(projection.body.paid).toBe(300000);
    near(projection.body.difference, -46270.050165, 6);
  });

  it('CA-RF32-57 un fallo al leer la tarjeta, antes de guardar, sigue siendo 500, no crea nada y libera la clave', async () => {
    const { visa } = await seedBaseScenario(e);
    const key = randomUUID();
    readsFail('cards');

    const failed = await e.createPayment(visa, e.basePayment(), { key });

    expect(failed.status).toBe(500);
    expect(e.transactions.docs).toHaveLength(0);
    noLongerFails('cards');

    const retry = await e.createPayment(visa, e.basePayment(), { key });

    expect(retry.status).toBe(201);
    expect(retry.headers['idempotent-replayed']).toBeUndefined();
    expect(savedPayments(e)).toHaveLength(1);
  });

  describe('Swagger', () => {
    type SchemaShape = { required?: string[]; properties?: Record<string, { nullable?: boolean }> };
    let stored: OpenAPIObject;

    beforeEach(() => {
      stored = SwaggerModule.createDocument(e.app, buildSwaggerConfig());
    });

    it('CA-RF32-58 `comparison` es obligatoria y puede ser null', () => {
      const schemaShape = stored.components?.schemas?.RegisteredPaymentResponseDto as SchemaShape & { allOf?: SchemaShape[] };
      // Un DTO que hereda de otro puede documentarse como un solo objeto o como `allOf`.
      const parts = [schemaShape, ...(schemaShape.allOf ?? [])];

      expect(parts.flatMap((part) => part.required ?? [])).toContain('comparison');
      expect(parts.find((part) => part.properties?.comparison)?.properties?.comparison.nullable).toBe(true);
    });

    it('CA-RF32-58 la descripción dice cuándo llega null, que no se registre de nuevo y dónde consultarla', () => {
      const operation = stored.paths['/cards/{cardId}/payments']?.post;
      const lines = (operation?.description ?? '').split('\n');

      const explanation = lines.find((line) => line.includes('/projection?month='));

      expect(explanation, 'falta remitir a GET /cards/:cardId/projection?month=').toBeDefined();
      expect(explanation).toContain('comparison');
      expect(explanation).toMatch(/\bnull\b/);
      expect(explanation).toMatch(/\bno\b[^.]*registr/i);
    });
  });
});
