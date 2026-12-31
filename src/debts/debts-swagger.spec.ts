/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { ERROR_ACTIONS } from '../common/error-catalog.js';
import { buildSwaggerConfig } from '../common/swagger.js';
import { ReportsController } from '../reports/reports.controller.js';

// Paquete 6.1.2: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber qué debe
// existir. Los controladores del módulo se descubren, así esta prueba falla por lo que falta y no por un import.
const modules = import.meta.glob('./*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

interface Operation {
  tags?: string[];
  description?: string;
  parameters?: Array<{ in?: string; name?: string }>;
  responses: Record<string, unknown>;
}

describe('Swagger de las deudas y los préstamos', () => {
  let apiDocument: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers: [...controllers, ReportsController] })
      .useMocker(() => ({}))
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    apiDocument = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = (method: 'get' | 'post' | 'delete', route: string) =>
    apiDocument.paths[route]?.[method] as Operation | undefined;

  it.each([
    ['post', '/debts/loans', ['201', '400', '401', '409', '422', '500']],
    ['get', '/debts', ['200', '401', '500']],
    ['delete', '/debts/{debtId}/loans/{loanId}', ['204', '400', '401', '404', '409', '500']],
  ] as const)('CA-RF34-33 documenta %s %s con la etiqueta debts y sus respuestas', (method, route, codes) => {
    const op = operation(method, route);

    expect(op, `${method.toUpperCase()} ${route} no está documentado`).toBeDefined();
    expect(op?.tags).toContain('debts');
    expect(op?.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining([...codes]));
  });

  it('CA-RF34-33 la etiqueta debts tiene descripción general', () => {
    const label = apiDocument.tags?.find((tag) => tag.name === 'debts');

    expect(label?.description?.trim()).toBeTruthy();
  });

  it('CA-RF34-33 el POST documenta Idempotency-Key y los siete campos del cuerpo', () => {
    const op = operation('post', '/debts/loans') as (Operation & { requestBody?: any }) | undefined;

    expect(op?.parameters?.some((p) => p.in === 'header' && p.name === 'Idempotency-Key')).toBe(true);
    const ref: string | undefined = op?.requestBody?.content?.['application/json']?.schema?.$ref;
    const schema = apiDocument.components?.schemas?.[ref?.split('/').pop() ?? ''] as
      | { properties?: Record<string, unknown> }
      | undefined;
    expect(Object.keys(schema?.properties ?? {}).sort()).toEqual([
      'amount',
      'creditor',
      'date',
      'description',
      'interestType',
      'interestValue',
      'paymentMethod',
    ]);
  });

  it('CA-RF34-33 el GET documenta la respuesta como un objeto con el arreglo items', () => {
    const op = operation('get', '/debts') as { responses: Record<string, any> } | undefined;
    // El esquema puede ir en línea (como en los demás listados) o en un DTO propio.
    let schema: any = op?.responses['200']?.content?.['application/json']?.schema;
    if (schema?.$ref) schema = apiDocument.components?.schemas?.[schema.$ref.split('/').pop()];

    expect(schema?.properties?.items?.type).toBe('array');
  });

  /** El esquema, siguiendo su `$ref` si lo tiene. */
  const resolver = (schema: any): any =>
    schema?.$ref ? (apiDocument.components?.schemas as any)?.[schema.$ref.split('/').pop()] : schema;
  const listingResponse = () => {
    const op = operation('get', '/debts') as { responses: Record<string, any> } | undefined;
    return resolver(op?.responses['200']?.content?.['application/json']?.schema);
  };
  const documented = (field: { description?: string; example?: unknown } | undefined, name: string) => {
    expect(field?.description?.trim(), `${name}: sin descripción`).toBeTruthy();
    expect(field?.example, `${name}: sin ejemplo`).toBeDefined();
  };

  it('CA-RF38-08 el GET documenta el header X-Time-Zone y el 400', () => {
    const op = operation('get', '/debts');

    expect(op?.parameters?.some((p) => p.in === 'header' && p.name === 'X-Time-Zone')).toBe(true);
    expect(Object.keys(op?.responses ?? {})).toContain('400');
  });

  it('CA-RF38-08 el GET documenta totalOwed', () => {
    documented(listingResponse()?.properties?.totalOwed, 'totalOwed');
  });

  it.each(['borrowed', 'interest', 'paid', 'balance'])('CA-RF38-08 cada deuda del listado documenta %s', (name) => {
    const debt = resolver(listingResponse()?.properties?.items?.items);

    documented(debt?.properties?.[name], name);
  });

  // Paquete 6.2.1 (RF-37, RF-38): los endpoints de los abonos.
  const PAYMENTS_PATH = '/debts/{debtId}/payments';
  const PAYMENT_PATH = '/debts/{debtId}/payments/{paymentId}';
  const schemaOf = (response: any) => resolver(response?.content?.['application/json']?.schema);
  const hasHeader = (op: Operation | undefined, name: string) =>
    op?.parameters?.some((p) => p.in === 'header' && p.name === name) ?? false;

  it.each([
    ['post', PAYMENTS_PATH, ['201', '400', '401', '404', '409', '422', '500']],
    ['get', PAYMENTS_PATH, ['200', '400', '401', '404', '500']],
    ['delete', PAYMENT_PATH, ['204', '400', '401', '404', '409', '500']],
  ] as const)('CA-RF37-27 documenta %s %s con la etiqueta debts y sus respuestas', (method, route, codes) => {
    const op = operation(method, route);

    expect(op, `${method.toUpperCase()} ${route} no está documentado`).toBeDefined();
    expect(op?.tags).toContain('debts');
    expect(op?.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining([...codes]));
  });

  it('CA-RF37-27 el POST documenta Idempotency-Key, X-Time-Zone y los cuatro campos del cuerpo', () => {
    const op = operation('post', PAYMENTS_PATH) as (Operation & { requestBody?: any }) | undefined;

    expect(hasHeader(op, 'Idempotency-Key')).toBe(true);
    expect(hasHeader(op, 'X-Time-Zone')).toBe(true);
    const schema = resolver(op?.requestBody?.content?.['application/json']?.schema);
    expect(Object.keys(schema?.properties ?? {}).sort()).toEqual(['amount', 'date', 'description', 'paymentMethod']);
    for (const field of ['amount', 'date', 'description']) documented(schema?.properties?.[field], field);
  });

  it('CA-RF37-27 el POST documenta la respuesta con abono y deuda, esta con las cifras', () => {
    const op = operation('post', PAYMENTS_PATH) as { responses: Record<string, any> } | undefined;
    const schema = schemaOf(op?.responses['201']);

    expect(Object.keys(schema?.properties ?? {}).sort()).toEqual(['debt', 'payment']);
    const payment = resolver(schema?.properties?.payment);
    for (const field of ['id', 'amount', 'date', 'description', 'createdAt']) {
      documented(payment?.properties?.[field], `payment.${field}`);
    }
    const debt = resolver(schema?.properties?.debt);
    for (const field of ['settled', 'borrowed', 'interest', 'paid', 'balance']) {
      documented(debt?.properties?.[field], `debt.${field}`);
    }
  });

  it('CA-RF37-27 la descripción del POST explica la tolerancia de saldada, los efectos en el balance y que no hay edición', () => {
    const description = operation('post', PAYMENTS_PATH)?.description ?? '';

    expect(description).toMatch(/saldada|settled/i);
    expect(description).toMatch(/medio peso|0[,.]5/i);
    expect(description).toMatch(/saldo|balance/i);
    expect(description).toMatch(/edici[oó]n|edit/i);
  });

  it('CA-RF37-27 el DELETE documenta X-Time-Zone y el GET del historial no lo usa', () => {
    expect(hasHeader(operation('delete', PAYMENT_PATH), 'X-Time-Zone')).toBe(true);
    expect(hasHeader(operation('get', PAYMENTS_PATH), 'X-Time-Zone')).toBe(false);
  });

  it('CA-RF37-27 el GET documenta la respuesta como un objeto con el arreglo items de abonos', () => {
    const op = operation('get', PAYMENTS_PATH) as { responses: Record<string, any> } | undefined;
    const schema = schemaOf(op?.responses['200']);

    expect(schema?.properties?.items?.type).toBe('array');
    const payment = resolver(schema?.properties?.items?.items);
    for (const field of ['id', 'amount', 'date', 'description', 'createdAt']) {
      documented(payment?.properties?.[field], `payment.${field}`);
    }
  });

  // Corrección de la 6.2.1 (#114): el abono anterior al préstamo más antiguo.
  const BEFORE_LOAN = 'DEBT_PAYMENT_BEFORE_LOAN';

  it('CA-RF37-53 el código está en el catálogo con su action', () => {
    expect((ERROR_ACTIONS as Record<string, string | undefined>)[BEFORE_LOAN]).toBe(
      'Elige la fecha del préstamo más antiguo o una posterior',
    );
  });

  it('CA-RF37-53 la descripción general lo menciona entre los códigos 409', () => {
    const conflicts = (apiDocument.info.description ?? '').split('\n').find((line) => line.startsWith('- Conflicto (409)'));

    expect(conflicts).toContain(BEFORE_LOAN);
  });

  it('CA-RF37-54 la respuesta 409 del POST menciona el código y su mensaje', () => {
    const conflict = operation('post', PAYMENTS_PATH)?.responses['409'] as { description?: string } | undefined;

    expect(conflict?.description).toContain(BEFORE_LOAN);
    expect(conflict?.description).toContain('La fecha del abono es anterior a la del préstamo más antiguo de la deuda');
  });

  it('CA-RF37-54 la descripción del POST menciona el código y que el mismo día se permite', () => {
    const description = operation('post', PAYMENTS_PATH)?.description ?? '';

    expect(description).toContain(BEFORE_LOAN);
    expect(description).toMatch(/mismo día/i);
  });

  it('CA-RF37-54 el campo date dice que no puede ser anterior al préstamo más antiguo', () => {
    const op = operation('post', PAYMENTS_PATH) as (Operation & { requestBody?: any }) | undefined;
    const date = resolver(op?.requestBody?.content?.['application/json']?.schema)?.properties?.date;

    expect(date?.description).toMatch(/anterior/i);
    expect(date?.description).toMatch(/préstamo más antiguo/i);
  });

  // Issue #127: medio de pago en préstamos y abonos.
  const bodySchema = (route: string) =>
    resolver((operation('post', route) as any)?.requestBody?.content?.['application/json']?.schema);

  it.each(['/debts/loans', PAYMENTS_PATH])(
    'CA-RF34-45 el cuerpo de POST %s documenta paymentMethod opcional con sus tres valores',
    (route) => {
      const schema = bodySchema(route);
      const field = schema?.properties?.paymentMethod;

      documented(field, 'paymentMethod');
      expect([...(field?.enum ?? resolver(field?.allOf?.[0])?.enum ?? [])].sort()).toEqual(['CASH', 'DEBIT', 'TRANSFER']);
      expect(schema?.required ?? []).not.toContain('paymentMethod');
    },
  );

  it.each([
    ['POST /debts/loans (loan)', 'post', '/debts/loans', '201', (s: any) => s?.properties?.loan],
    ['GET /debts (loans)', 'get', '/debts', '200', (s: any) => resolver(s?.properties?.items?.items)?.properties?.loans?.items],
    ['POST de abonos (payment)', 'post', PAYMENTS_PATH, '201', (s: any) => s?.properties?.payment],
    ['GET de abonos (items)', 'get', PAYMENTS_PATH, '200', (s: any) => s?.properties?.items?.items],
  ] as const)('CA-RF34-45 la respuesta de %s documenta paymentMethod', (_label, method, route, code, pick) => {
    const schema = schemaOf((operation(method, route) as any)?.responses[code]);

    documented(resolver(pick(schema))?.properties?.paymentMethod, 'paymentMethod');
  });

  it('CA-RF34-16 el resumen del periodo documenta availableMoney', () => {
    const schema = apiDocument.components?.schemas?.PeriodResponseDto as {
      properties?: Record<string, { description?: string; example?: unknown }>;
    };
    const field = schema.properties?.availableMoney;

    expect(field?.description?.trim()).toBeTruthy();
    expect(field?.example).toBeDefined();
  });
});
