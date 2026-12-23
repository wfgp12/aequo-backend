/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 105 (RF-48), CA-RF48-76: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede
// saber que la ruta exista ni qué debe decir. Los controladores del módulo (`src/debt-summary/*.controller.ts`) se
// descubren, así la prueba falla por lo que falta. La lista de revisión del criterio (frases completas) NO es una prueba:
// aquí solo se comprueba lo estructural y las palabras clave.
const modules = import.meta.glob('./*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) => (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

describe('Swagger del resumen de deuda (paquete 105)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers }).useMocker(() => ({})).compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = () => {
    const found = (document.paths['/debt-summary'] as any)?.get;
    expect(found, 'GET /debt-summary no está documentada').toBeDefined();
    return found;
  };

  const resolve = (node: any): any => {
    const inner = node?.items ?? node?.allOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };

  it('CA-RF48-76 tiene etiqueta (con descripción), resumen, descripción extensa, sesión y sus respuestas 200, 400, 401 y 500 (sin 404)', () => {
    const op = operation();

    expect(op.tags?.length).toBeGreaterThan(0);
    const tag = document.tags?.find(({ name }) => name === op.tags[0]);
    expect(tag?.description?.trim(), `la etiqueta ${op.tags[0]} no tiene descripción en src/common/swagger.ts`).toBeTruthy();
    expect(op.summary?.trim()).toBeTruthy();
    expect(op.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(op.security?.length ?? 0).toBeGreaterThan(0);
    for (const status of ['200', '400', '401', '500']) {
      expect(op.responses[status]?.description, `falta la respuesta ${status}`).toBeTruthy();
    }
    expect(op.responses['404']).toBeUndefined();
  });

  it('CA-RF48-76 documenta X-Time-Zone y no documenta Idempotency-Key (es una lectura)', () => {
    const headers = (operation().parameters ?? []).filter((p: any) => p.in === 'header').map((p: any) => p.name);

    expect(headers).toContain('X-Time-Zone');
    expect(headers).not.toContain('Idempotency-Key');
  });

  it('CA-RF48-76 documenta cards, loans y total con descripción y ejemplo', () => {
    const schema = resolve(operation().responses['200'].content['application/json'].schema);

    expect(Object.keys(schema.properties).sort()).toEqual(['cards', 'loans', 'total']);
    for (const [field, property] of Object.entries<any>(schema.properties)) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
  });

  it.each(['interes', 'cargo fijo', 'cuota', 'hoy', 'zona', 'redonde', 'no se guarda'])(
    'CA-RF48-76 la descripción contiene «%s»',
    (stem) => {
      const text = plain(`${operation().summary}. ${operation().description}`);

      expect(text).toContain(stem);
    },
  );
});
