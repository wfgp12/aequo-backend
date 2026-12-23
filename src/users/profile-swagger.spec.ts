/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 108 (RF-49), CA-RF49-13 y 14: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no
// puede saber que el campo exista ni qué debe decir. Se descubren los controladores de `users` y de `auth`; así la prueba
// falla por lo que falta. La lista de revisión del criterio (frases completas) NO es una prueba: aquí solo se comprueba lo
// estructural y las palabras clave.
const modules = import.meta.glob(['../users/*.controller.ts', '../auth/*.controller.ts'], { eager: true }) as Record<
  string,
  Record<string, unknown>
>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) => (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

describe('Swagger del perfil del usuario (paquete 108)', () => {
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
    const inner = node?.items ?? node?.allOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };
  const responseSchema = (path: string, method: string, status: string) => {
    const operation = (document.paths[path] as any)?.[method];
    expect(operation, `${method.toUpperCase()} ${path} no está documentada`).toBeDefined();
    return resolve(operation.responses[status].content['application/json'].schema);
  };

  it('CA-RF49-13 el esquema del usuario del login tiene las cinco propiedades de siempre y no transactionCount', () => {
    const login = responseSchema('/auth/login', 'post', '200');
    const user = resolve(login.properties.user);

    expect(Object.keys(user.properties).sort()).toEqual(['email', 'id', 'memberSince', 'name', 'photoUrl']);
    expect(user.properties).not.toHaveProperty('transactionCount');
  });

  it('CA-RF49-13 la respuesta 200 de GET /users/me documenta las seis propiedades', () => {
    const profile = responseSchema('/users/me', 'get', '200');

    expect(Object.keys(profile.properties).sort()).toEqual([
      'email',
      'id',
      'memberSince',
      'name',
      'photoUrl',
      'transactionCount',
    ]);
  });

  it('CA-RF49-14 transactionCount tiene descripción y ejemplo entero, es numérico y obligatorio', () => {
    const profile = responseSchema('/users/me', 'get', '200');
    const property = profile.properties.transactionCount;

    expect(property?.description?.trim(), 'transactionCount sin description').toBeTruthy();
    expect(Number.isInteger(property?.example), 'transactionCount sin un example entero').toBe(true);
    expect(['integer', 'number']).toContain(property?.type);
    expect(profile.required).toContain('transactionCount');
  });

  it.each([
    ['movimiento o transacci', (text: string) => text.includes('movimiento') || text.includes('transacci')],
    ['tarjeta', (text: string) => text.includes('tarjeta')],
    ['no se guarda', (text: string) => text.includes('no se guarda')],
    ['calcula', (text: string) => text.includes('calcula')],
  ])('CA-RF49-14 el texto del endpoint y del campo contiene «%s»', (_stem, contains) => {
    const operation = (document.paths['/users/me'] as any)?.get;
    const property = responseSchema('/users/me', 'get', '200').properties.transactionCount;
    const text = plain(`${operation?.summary}. ${operation?.description}. ${property?.description}`);

    expect(contains(text)).toBe(true);
  });
});
