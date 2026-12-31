/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// RF-52 (issue #125): `swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber que `icon` deba
// existir.
const modules = import.meta.glob(['./*.controller.ts', '../transactions/*.controller.ts'], {
  eager: true,
}) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

const KEYS = [
  'CLOTHING',
  'EDUCATION',
  'FOOD',
  'GIFT',
  'HEALTH',
  'HOME',
  'LEISURE',
  'OTHER_EXPENSES',
  'OTHER_INCOME',
  'PET',
  'PHONE',
  'SALARY',
  'TAG',
  'TRANSPORT',
  'TRAVEL',
];

describe('Swagger del icono de las categorías (RF-52)', () => {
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
  const json = (path: string, method: string, status?: string) => {
    const operation = (document.paths[path] as any)[method];
    const container = status ? operation.responses[status] : operation.requestBody;
    return resolve(container.content['application/json'].schema);
  };
  const expectIcon = (schema: any, where: string) => {
    const icon = schema.properties.icon;
    expect(icon, where).toBeDefined();
    expect([...(icon.enum ?? resolve(icon).enum)].sort(), where).toEqual(KEYS);
    expect(icon.description?.trim(), where).toBeTruthy();
    expect(KEYS, where).toContain(icon.example);
    expect(icon.nullable, where).toBeFalsy();
  };

  it('CA-RF52-24 icon está documentado en los cuerpos y en las respuestas; name es opcional en la edición', () => {
    const create = json('/categories', 'post');
    const update = json('/categories/{id}', 'patch');
    for (const [schema, where] of [
      [create, 'alta'],
      [update, 'edición'],
    ]) {
      expectIcon(schema, where);
      expect(schema.required ?? [], where).not.toContain('icon');
    }
    expect(update.required ?? []).not.toContain('name');
    expect(create.required).toContain('name');

    const list = json('/categories', 'get', '200');
    for (const [schema, where] of [
      [json('/categories', 'post', '201'), 'respuesta del alta'],
      [json('/categories/{id}', 'patch', '200'), 'respuesta de la edición'],
      [resolve(list.properties.items.items), 'listado'],
      [resolve(json('/transactions', 'post', '201').properties.category), 'dentro de un movimiento'],
    ]) {
      expectIcon(schema, where);
      expect(schema.required, where).toContain('icon');
    }
  });
});
