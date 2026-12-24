/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from './swagger.js';

// Issue #117, CA-RF50-12 y CA-RF51-15: `swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber que
// el campo y el endpoint deban existir.
const modules = import.meta.glob(['../categories/*.controller.ts', '../transactions/*.controller.ts'], {
  eager: true,
}) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

const PATH = '/transactions/last-payment-method';

describe('Swagger de los datos de uso (issue #117)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers }).useMocker(() => ({})).compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  /** Sigue un `$ref` (o el primer `allOf`) hasta el esquema real. */
  const resolve = (node: any): any => {
    const inner = node?.allOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };
  const operation = () => {
    const found = (document.paths[PATH] as any)?.get;
    expect(found, `GET ${PATH} no está documentada`).toBeDefined();
    return found;
  };

  it('CA-RF50-12 usageCount es obligatorio, numérico, con descripción y ejemplo', () => {
    const category = (document.components!.schemas as any).CategoryResponseDto;
    const property = category.properties.usageCount;

    expect(category.required).toContain('usageCount');
    expect(['integer', 'number']).toContain(property?.type);
    expect(Number.isInteger(property?.example)).toBe(true);
    expect(property?.description).toMatch(/tarjeta/i);
    expect(property?.description).toMatch(/avance/i);
  });

  it('CA-RF51-15 el endpoint exige sesión, documenta type y las respuestas 200, 400, 401 y 500', () => {
    const { security, parameters, responses } = operation();
    const type = parameters.find((p: any) => p.name === 'type');

    expect(security?.length).toBeGreaterThan(0);
    expect(type).toMatchObject({ in: 'query', required: true });
    expect([...resolve(type.schema).enum].sort()).toEqual(['EXPENSE', 'INCOME']);
    expect(Object.keys(responses)).toEqual(expect.arrayContaining(['200', '400', '401', '500']));
  });

  it('CA-RF51-15 el 200 documenta paymentMethod y cardId, que pueden ser null', () => {
    const schema = resolve(operation().responses['200'].content['application/json'].schema);
    const { paymentMethod, cardId } = schema.properties;

    for (const property of [paymentMethod, cardId]) {
      expect(property?.nullable).toBe(true);
      expect(property.description?.trim()).toBeTruthy();
      expect(property).toHaveProperty('example');
    }
    expect(paymentMethod.enum ?? resolve(paymentMethod).enum).toContain('CREDIT_CARD');
  });
});
