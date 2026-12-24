/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from './swagger.js';

// Paquete 8.3.8: Swagger documenta `code` y `action` en cada respuesta de error y la descripción general, el catálogo.
const modules = import.meta.glob('../**/*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

const CATALOG = [
  'VALIDATION_ERROR',
  'INVALID_SESSION',
  'INVALID_GOOGLE_TOKEN',
  'ROUTE_NOT_FOUND',
  'HTTP_ERROR',
  'INTERNAL_ERROR',
  'CATEGORY_NOT_FOUND',
  'TRANSACTION_NOT_FOUND',
  'GOAL_NOT_FOUND',
  'CARD_NOT_FOUND',
  'CHARGE_NOT_FOUND',
  'PURCHASE_NOT_FOUND',
  'CARD_PAYMENT_NOT_FOUND',
  'DEBT_NOT_FOUND',
  'LOAN_NOT_FOUND',
  'CATEGORY_IS_DEFAULT',
  'CATEGORY_ALREADY_EXISTS',
  'GOAL_ALREADY_EXISTS',
  'GOAL_HAS_SAVINGS',
  'CARD_ALREADY_EXISTS',
  'CARD_HAS_PURCHASES',
  'CARD_HAS_PAYMENTS',
  'TRANSACTION_OWNED_BY_OTHER_MODULE',
  'DEBT_INTEREST_MISMATCH',
  'DEBT_CONCURRENT_REGISTRATION',
  'DEBT_HAS_PAYMENTS',
  'DEBT_PAYMENT_NOT_FOUND',
  'DEBT_PAYMENT_EXCEEDS_BALANCE',
  'DEBT_SETTLED',
  'DEBT_ALREADY_ACTIVE',
  'DEBT_PAYMENT_BEFORE_LOAN',
  'IDEMPOTENCY_IN_PROGRESS',
  'IDEMPOTENCY_KEY_REUSED',
  'BUDGET_NOT_FOUND',
  'OBLIGATION_NOT_FOUND',
  'OBLIGATION_ALREADY_PAID',
  'OBLIGATION_EXPENSE_IN_USE',
];

type Schema = {
  $ref?: string;
  required?: string[];
  properties?: Record<string, { description?: string; example?: unknown }>;
};

describe('Swagger de las respuestas de error', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers })
      .useMocker(() => ({}))
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  }, 30_000);

  /** Lo que le falta al esquema de una respuesta de error. */
  const missing = (response: { content?: Record<string, { schema?: Schema }> }): string[] => {
    let schema = response.content?.['application/json']?.schema;
    if (schema?.$ref) schema = document.components?.schemas?.[schema.$ref.split('/').pop() ?? ''] as Schema;
    if (!schema?.properties) return ['el esquema'];
    const { properties, required = [] } = schema;
    const absent = ['statusCode', 'error', 'message', 'code', 'action'].filter((name) => !properties[name]);
    for (const name of ['code', 'action']) {
      const property = properties[name];
      if (property && !property.description?.trim()) absent.push(`description de ${name}`);
      if (property && property.example === undefined) absent.push(`example de ${name}`);
    }
    if (properties.code && !required.includes('code')) absent.push('code obligatorio');
    if (required.includes('action')) absent.push('action opcional');
    return absent;
  };

  it('CA-ERR-11 cada respuesta de error documenta statusCode, error, message, code y action', () => {
    const errors = Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.entries(methods).flatMap(([method, operation]) =>
        Object.entries((operation as { responses: Record<string, object> }).responses)
          .filter(([statusCode]) => !statusCode.startsWith('2'))
          .map(([statusCode, response]) => ({ name: `${method.toUpperCase()} ${path} ${statusCode}`, response })),
      ),
    );

    expect(errors.length).toBeGreaterThan(0);
    const incomplete = errors
      .map(({ name, response }) => ({ name, absent: missing(response) }))
      .filter(({ absent }) => absent.length > 0)
      .map(({ name, absent }) => `${name}: ${absent.join(', ')}`);
    expect(incomplete).toEqual([]);
  });

  it.each(['code', 'action', ...CATALOG])('CA-ERR-12 la descripción general menciona %s', (text) => {
    expect(document.info.description).toMatch(new RegExp(`\\b${text}\\b`));
  });

  const descriptionLines = () => (document.info.description ?? '').split('\n');

  it('CA-ERR-14 la garantía de «sin detalles del fallo» cubre todo 5xx', () => {
    const guarantees = descriptionLines().filter((line) => /detalles del fallo/i.test(line));

    expect(guarantees.length).toBeGreaterThan(0);
    for (const guarantee of guarantees) expect(guarantee).toContain('5xx');
  });

  it('CA-ERR-14 el 401 se afirma de las rutas protegidas que existen y una que no existe es 404', () => {
    const convention = descriptionLines().find((line) => line.includes('Todas las rutas exigen sesión'));

    expect(convention).toMatch(/protegidas[^.]*exist/i);
    expect(convention).toContain('401');
    expect(convention).toContain('404');
    expect(convention).toContain('ROUTE_NOT_FOUND');
  });

  it('CA-ERR-14 la convención de zona horaria nombra todos los endpoints que aceptan X-Time-Zone', () => {
    type Operation = { parameters?: Array<{ in: string; name: string }> };
    const withTimeZone = Object.entries(document.paths)
      .flatMap(([path, methods]) =>
        Object.entries(methods as Record<string, Operation>)
          .filter(([, op]) => op.parameters?.some((p) => p.in === 'header' && p.name === 'X-Time-Zone'))
          .map(([method]) => `${method.toUpperCase()} ${path}`),
      )
      .sort();
    expect(withTimeZone).toEqual([
      'DELETE /debts/{debtId}/payments/{paymentId}',
      'GET /cards',
      'GET /cards/{cardId}/projection',
      'GET /cards/{id}',
      'GET /contributions/summary',
      'GET /debt-summary',
      'GET /debts',
      'GET /indicators',
      'GET /reports/categories',
      'GET /reports/period',
      'GET /savings/progress',
      'GET /savings/recommendations',
      'PATCH /cards/{id}',
      'PATCH /recurring-incomes/{id}',
      'POST /cards',
      'POST /cards/{cardId}/cash-advances',
      'POST /cards/{cardId}/payments',
      'POST /cards/{cardId}/purchases',
      'POST /debts/{debtId}/payments',
      'POST /recurring-incomes',
      'POST /recurring-incomes/generation',
    ]);

    const conventions = (document.info.description ?? '').split('## Convenciones')[1] ?? '';
    const timeZone = conventions.split(/\n(?=- )/).find((item) => item.includes('Zona horaria')) ?? '';
    // Basta el último tramo de cada ruta que no sea un parámetro: la descripción puede abreviar (`…/cash-advances`).
    const lastSegment = (endpoint: string) =>
      `/${endpoint
        .split('/')
        .filter((segment) => !segment.startsWith('{'))
        .pop()}`;
    const unnamed = withTimeZone.filter((endpoint) => !timeZone.includes(lastSegment(endpoint)));

    expect(unnamed).toEqual([]);
    for (const fact of [/mes actual/, /\bdate\b/, /interés/, /UTC/, /400/]) expect(timeZone).toMatch(fact);
  });
});
