/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 7.1.3: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber que la ruta
// exista ni qué debe decir. Los controladores del módulo se descubren, así la prueba falla por lo que falta.
const modules = import.meta.glob('./*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) =>
  (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

describe('Swagger de GET /budgets/summary (paquete 7.1.3)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers })
      .useMocker(() => ({}))
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = () => {
    const found = document.paths['/budgets/summary']?.get as any;
    expect(found, 'GET /budgets/summary no está documentado').toBeDefined();
    return found;
  };

  /** El esquema de un nodo, siguiendo `$ref`, `allOf` y los elementos de una lista. */
  const resolve = (node: any): any => {
    const inner = node?.items ?? node?.allOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };
  const propertiesOf = (node: any) => resolve(node).properties;
  const keys = (node: any) => sorted(Object.keys(propertiesOf(node)));

  it('CA-RF41-16 tiene etiqueta, resumen, sesión, el parámetro period y las respuestas 200, 400, 401 y 500', () => {
    const op = operation();

    expect(op.tags).toContain('budgets');
    expect(op.summary?.trim()).toBeTruthy();
    expect(op.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    // `@ApiBearerAuth()` del controlador.
    expect(op.security?.length ?? 0).toBeGreaterThan(0);
    const period = op.parameters.find((parameter: any) => parameter.name === 'period');
    expect(period).toMatchObject({ in: 'query', required: true });
    for (const status of ['200', '400', '401', '500']) {
      expect(op.responses[status]?.description, `falta la respuesta ${status}`).toBeTruthy();
    }
  });

  it('CA-RF41-16 documenta cada campo de la respuesta', () => {
    const response = operation().responses['200'].content['application/json'].schema;
    const fields = propertiesOf(response);

    expect(keys(response)).toEqual(['categories', 'pending', 'period', 'totals']);
    expect(keys(fields.pending)).toEqual(['byCard', 'cards', 'obligations', 'total']);
    expect(keys(propertiesOf(fields.pending).byCard)).toEqual(['cardId', 'estimated', 'name', 'paid', 'pending']);
    expect(keys(fields.categories)).toEqual([
      'actual',
      'budgeted',
      'categoryId',
      'difference',
      'name',
      'percentage',
      'projected',
      'systemKey',
    ]);
    expect(keys(fields.totals)).toEqual(['actual', 'budgeted', 'projected']);
    for (const field of ['budgeted', 'difference', 'percentage']) {
      expect(propertiesOf(fields.categories)[field].nullable, `${field} admite null`).toBe(true);
    }
  });

  it.each([
    ['las obligaciones sin pagar', /obligacion(es)?/],
    ['los cargos fijos de las tarjetas', /cargos? fijos?/],
    ['la frontera de medio peso', /medio peso|0[,.]5/],
    ['lo proyectado', /proyect/],
    ['las compras con tarjeta', /compras? con ((la|las|una) )?tarjetas?/],
    ['que no cuentan los avances', /avances?/],
    ['que no cuentan los abonos a deudas', /abonos?/],
    ['que no cuentan los pagos de tarjeta', /pagos? (de|a) ((la|las|una) )?tarjetas?/],
    ['«Sin categoría»', /sin categoria/],
    ['los null de una categoría sin presupuesto', /null/],
    ['que un pago cuenta en el mes de su fecha', /mes de su fecha|mes de la fecha del pago/],
    ['la consecuencia en diciembre', /diciembre/],
    ['la consecuencia en enero', /enero/],
  ])('CA-RF41-16 la descripción explica %s', (_topic, pattern) => {
    expect(plain(operation().description)).toMatch(pattern);
  });
});
