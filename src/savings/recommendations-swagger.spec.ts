/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 4.2.2: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber qué debe
// existir. Los controladores del módulo se descubren, así esta prueba falla por lo que falta y no por un import.
const modules = import.meta.glob('./*.controller.ts', {
  eager: true,
}) as Record<string, Record<string, unknown>>;
const controllerClasses = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' &&
      Reflect.getMetadata('path', value) !== undefined,
  );

interface Operation {
  tags?: string[];
  description?: string;
  parameters?: Array<{ in?: string; name?: string }>;
  responses: Record<string, any>;
}

const CODES = [
  'NO_GOAL',
  'EXPENSES_EXCEED_INCOME',
  'GOAL_AT_RISK',
  'CATEGORY_SPIKE',
  'GOAL_MET',
];

describe('Swagger de GET /savings/recommendations (RF-46, 4.2.2)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({
      controllers: controllerClasses,
    })
      .useMocker(() => ({}))
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = () =>
    document.paths['/savings/recommendations']?.get as Operation | undefined;
  /** El esquema, siguiendo su `$ref` (directo o dentro de `allOf`) si lo tiene. */
  const resolver = (schema: any): any => {
    const ref: string | undefined = schema?.$ref ?? schema?.allOf?.[0]?.$ref;
    return ref
      ? (document.components?.schemas as any)?.[ref.split('/').pop() ?? '']
      : schema;
  };
  const response200 = () =>
    resolver(
      operation()?.responses['200']?.content?.['application/json']?.schema,
    );
  const recommendation = () =>
    resolver(response200()?.properties?.recommendations?.items);
  const documented = (
    field: { description?: string; example?: unknown } | undefined,
    name: string,
  ) => {
    expect(field?.description?.trim(), `${name}: sin descripción`).toBeTruthy();
    expect(field?.example, `${name}: sin ejemplo`).toBeDefined();
  };

  it('CA-RF46-61 documenta la ruta con la etiqueta savings, una descripción detallada y sus respuestas', () => {
    const op = operation();

    expect(
      op,
      'GET /savings/recommendations no está documentado',
    ).toBeDefined();
    expect(op?.tags).toContain('savings');
    expect(op?.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(Object.keys(op?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '400', '401', '500']),
    );
  });

  it('CA-RF46-61 documenta el parámetro mes y el header X-Time-Zone', () => {
    const params = operation()?.parameters ?? [];

    expect(params.some((p) => p.in === 'query' && p.name === 'month')).toBe(
      true,
    );
    expect(
      params.some((p) => p.in === 'header' && p.name === 'X-Time-Zone'),
    ).toBe(true);
    expect(
      params.some((p) => p.in === 'header' && p.name === 'Idempotency-Key'),
    ).toBe(false);
  });

  it('CA-RF46-61 la descripción explica de dónde salen las cifras, el umbral y la lista vacía', () => {
    const description = operation()?.description ?? '';

    expect(description).toContain('/savings/progress');
    expect(description).toContain('/reports/categories');
    expect(description).toContain('ADR-014');
    expect(description).toContain('30 %');
    expect(description).toMatch(/mes anterior/i);
    expect(description).toMatch(/\[\]|vacía/i);
    for (const code of CODES)
      expect(description, `la descripción no menciona ${code}`).toContain(code);
  });

  it('CA-RF46-61 la respuesta documenta period y recommendations con descripción y ejemplo', () => {
    const schema = response200();

    expect(Object.keys(schema?.properties ?? {}).sort()).toEqual([
      'period',
      'recommendations',
    ]);
    documented(schema?.properties?.period, 'period');
    expect(schema?.properties?.recommendations?.type).toBe('array');
    expect(
      schema?.properties?.recommendations?.description?.trim(),
    ).toBeTruthy();
  });

  it('CA-RF46-61 cada recomendación documenta code, message y data con descripción y ejemplo', () => {
    const schema = recommendation();

    expect(Object.keys(schema?.properties ?? {}).sort()).toEqual([
      'code',
      'data',
      'message',
    ]);
    for (const name of ['code', 'message', 'data'])
      documented(schema?.properties?.[name], name);
  });

  it('CA-RF46-61 code documenta los cinco valores de RecommendationCode', () => {
    const code = recommendation()?.properties?.code;
    const values: string[] = code?.enum ?? resolver(code)?.enum ?? [];

    expect([...values].sort()).toEqual([...CODES].sort());
  });

  it('CA-RF47-09 la descripción y el ejemplo de data incluyen systemKey en CATEGORY_SPIKE', () => {
    expect(operation()?.description).toMatch(/CATEGORY_SPIKE[^\n]*systemKey/);
    expect(recommendation()?.properties?.data?.example).toHaveProperty(
      'systemKey',
    );
  });

  // Paquete 3.1.5 (amplía CA-RF46-61): el gasto por categoría incluye las compras con tarjeta.
  const plain = (text: string | undefined) =>
    (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  it('CA-RF46-75 la descripción del endpoint dice que el gasto por categoría incluye las compras con tarjeta', () => {
    const description = plain(operation()?.description);

    expect(description).toContain('compras con tarjeta');
    expect(description).toMatch(/avances?/);
    expect(description).toContain('valor completo');
    expect(description).toContain('/reports/categories');
    // Las compras no cambian el ahorro del mes (no son egresos hasta que se paga la tarjeta).
    expect(description).toMatch(
      /compras[^.]*(no (cambian|afectan|modifican|restan)|sin (cambiar|afectar))[^.]*monthsavings|monthsavings[^.]*compras[^.]*(no|sin)/,
    );
    // La frase vieja («No incluye ... compras con tarjeta») ya no vale.
    expect(description).not.toMatch(/no incluye[^.]*compras con tarjeta/);
  });

  it('CA-RF46-75 la etiqueta savings recoge que el gasto por categoría incluye las compras con tarjeta', () => {
    const label = plain(
      document.tags?.find((t) => t.name === 'savings')?.description,
    );

    expect(label).toContain('compras con tarjeta');
    expect(label).toMatch(
      /gasto por categoria[^.]*compras con tarjeta|compras con tarjeta[^.]*gasto por categoria/,
    );
  });
});
