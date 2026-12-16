/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 3.1.5: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado (etiqueta, resumen, descripción,
// errores, descripción y ejemplo en cada propiedad), pero no puede saber qué debe decir. Esta prueba exige que la
// documentación de los reportes diga que el gasto por categoría incluye las compras con tarjeta (no los avances).
// Los controladores del módulo se descubren, así la prueba falla por lo que falta y no por un import.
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
  responses: Record<string, any>;
}

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) =>
  (text ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

describe('Swagger de los reportes con compras con tarjeta (paquete 3.1.5)', () => {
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

  const operation = (route: string) =>
    document.paths[route]?.get as Operation | undefined;
  const schema = (name: string): any =>
    (document.components?.schemas as any)?.[name];
  const descriptionOf = (route: string) => plain(operation(route)?.description);
  const tag = (name: string) =>
    document.tags?.find((t) => t.name === name)?.description;

  it('CA-RF18-32 la descripción de GET /reports/categories explica las compras con tarjeta', () => {
    const description = descriptionOf('/reports/categories');

    expect(
      operation('/reports/categories'),
      'GET /reports/categories no está documentado',
    ).toBeDefined();
    expect(description).toContain('compras con tarjeta');
    expect(description).toContain('valor completo');
    expect(description).toMatch(/no la cuota/);
    expect(description).toMatch(/mes de (la compra|su fecha)/);
    expect(description).toMatch(/avances?/);
    expect(description).toContain('dinero recibido');
    expect(description).toMatch(/pagos? de tarjeta/);
    expect(description).toContain('adr-014');
    // El total ya no es igual a `expenses` del resumen y la descripción vieja («por ahora solo transacciones») no debe quedar.
    expect(description).toMatch(/ya no (es|son) igual|no es igual|no coincide/);
    expect(description).not.toContain('por ahora solo suma transacciones');
  });

  it('CA-RF18-32 total y categorias de la respuesta de categorías mencionan las compras con tarjeta', () => {
    const response = schema('CategoriesResponseDto');

    expect(response, 'CategoriesResponseDto no está documentado').toBeDefined();
    expect(plain(response.properties?.total?.description)).toContain(
      'compras con tarjeta',
    );
    expect(plain(response.properties?.categories?.description)).toContain(
      'compras con tarjeta',
    );
    expect(response.properties?.total?.description).not.toContain(
      'Es igual a `egresos`',
    );
  });

  it('CA-RF16-19 la descripción de GET /reports/comparison explica el tipo categoria con compras', () => {
    const description = descriptionOf('/reports/comparison');

    expect(
      operation('/reports/comparison'),
      'GET /reports/comparison no está documentado',
    ).toBeDefined();
    expect(description).toContain('compras con tarjeta');
    expect(description).toMatch(/avances?/);
    expect(description).toMatch(/(solo|unicamente) (tienen? |con )?compras/);
    expect(description).toContain('flujo de caja');
    expect(description).toMatch(
      /(no (las )?(incluyen|incluye|cuentan|cuenta))[^.]*compras|compras[^.]*(no (las )?(incluyen|incluye|cuentan|cuenta))/,
    );
    // La regla vieja («el conjunto de meses es el mismo para los tres tipos») ya no vale.
    expect(description).not.toContain('mismo para los tres tipos');
  });

  it('CA-RF16-19 total y categorias del elemento de la comparación mencionan las compras con tarjeta', () => {
    const period = schema('ComparisonPeriodDto');

    expect(period, 'ComparisonPeriodDto no está documentado').toBeDefined();
    expect(plain(period.properties?.total?.description)).toContain(
      'compras con tarjeta',
    );
    expect(plain(period.properties?.categories?.description)).toContain(
      'compras con tarjeta',
    );
  });

  it('CA-RF47-09 la entrada de categoría de los dos reportes documenta systemKey', () => {
    const entryOf = (dto: string) =>
      schema(dto)?.properties?.categories?.items?.$ref;
    for (const dto of ['CategoriesResponseDto', 'ComparisonPeriodDto'])
      expect(entryOf(dto)).toBe('#/components/schemas/CategorySpendingDto');

    const field = schema('CategorySpendingDto')?.properties?.systemKey;

    expect(field, 'systemKey no está documentado').toBeDefined();
    expect(field.type).toBe('string');
    expect(field.nullable).toBe(true);
    expect(field.example).toBeDefined();
    for (const key of [
      'FOOD',
      'TRANSPORT',
      'HOME',
      'HEALTH',
      'SALARY',
      'OTHER_EXPENSES',
      'OTHER_INCOME',
      'null',
    ])
      expect(field.description).toContain(key);
  });

  it('CA-RF18-33 la etiqueta reports recoge las compras con tarjeta y deja de decir que solo cuenta egresos ordinarios', () => {
    const description = plain(tag('reports'));

    expect(description, 'la etiqueta reports no tiene descripción').not.toBe(
      '',
    );
    // La mención vieja («las compras con tarjeta afectan el balance cuando se paga») no basta: debe decir lo del gasto por categoría.
    expect(description).toMatch(
      /categoria[^.]*(incluy|cuent|suma)[a-z]* (tambien )?(las )?compras con tarjeta|compras con tarjeta[^.]*(incluy|cuent|suma)[a-z]*[^.]*categoria/,
    );
    expect(description).toMatch(
      /(no (cuentan|incluyen|suman)|excluy[a-z]*)[^.]*avances?|avances?[^.]*(no (cuentan|se incluyen|suman)|excluid)/,
    );
    expect(description).not.toContain(
      'solo cuenta el gasto propio (egresos ordinarios)',
    );
  });

  it('CA-RF18-33 la descripción general explica que el gasto por categoría suma las compras y el balance no hasta el pago', () => {
    const description = plain(document.info.description);

    // Las tres ideas en la misma regla (la misma frase): gasto por categoría con compras; balance solo con el pago.
    expect(description).toMatch(
      /gasto por categoria[^.]*compras con tarjeta|compras con tarjeta[^.]*gasto por categoria/,
    );
    expect(description).toMatch(
      /balance[^.]*pago de (la )?tarjeta|pago de (la )?tarjeta[^.]*balance/,
    );
  });
});
