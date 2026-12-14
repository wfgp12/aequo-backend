/// <reference types="vite/client" />
import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from './swagger.js';

// Estándar de documentación: esta prueba descubre TODOS los controladores del proyecto y falla si algún
// endpoint o DTO nuevo queda sin documentar (un endpoint sin decorar no aparece en Swagger sin avisar).
const modules = import.meta.glob('../**/*.controller.ts', { eager: true }) as Record<
  string,
  Record<string, unknown>
>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

const operations = (document: OpenAPIObject) =>
  Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, op]) => ({
      name: `${method.toUpperCase()} ${path}`,
      op: op as {
        tags?: string[];
        summary?: string;
        description?: string;
        parameters?: Array<{ in?: string; name?: string }>;
        responses: Record<string, { description?: string }>;
      },
    })),
  );

describe('Documentación Swagger', () => {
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

  it('descubre controladores y publica endpoints', () => {
    expect(controllers.length).toBeGreaterThan(0);
    expect(operations(document).length).toBeGreaterThan(0);
  });

  it('cada endpoint tiene etiqueta, resumen y una descripción detallada', () => {
    for (const { name, op } of operations(document)) {
      expect(op.tags?.length, `${name}: falta @ApiTags`).toBeGreaterThan(0);
      expect(op.summary?.trim(), `${name}: falta summary en @ApiOperation`).toBeTruthy();
      expect(
        (op.description ?? '').length,
        `${name}: la description de @ApiOperation es muy corta (mínimo 80 caracteres)`,
      ).toBeGreaterThanOrEqual(80);
    }
  });

  it('cada endpoint documenta su respuesta exitosa y al menos un error, todas con descripción', () => {
    for (const { name, op } of operations(document)) {
      const statusCodes = Object.keys(op.responses);
      expect(statusCodes.some((c) => c.startsWith('2')), `${name}: falta respuesta 2xx`).toBe(true);
      expect(statusCodes.some((c) => !c.startsWith('2')), `${name}: falta documentar algún error (4xx/5xx)`).toBe(true);
      for (const [statusCode, response] of Object.entries(op.responses)) {
        expect(
          (response.description ?? '').length,
          `${name} ${statusCode}: falta description en la respuesta`,
        ).toBeGreaterThan(15);
      }
    }
  });

  it('cada propiedad de cada DTO tiene descripción y ejemplo', () => {
    const schemas = document.components?.schemas ?? {};
    for (const [schema, definition] of Object.entries(schemas)) {
      const properties = ('properties' in definition ? definition.properties : {}) ?? {};
      for (const [property, data] of Object.entries(properties)) {
        const d = data as { description?: string; example?: unknown; $ref?: string; allOf?: unknown[]; items?: { $ref?: string } };
        // Un $ref apunta a otro DTO, que ya se valida por su cuenta; solo exigimos descripción.
        expect(d.description?.trim(), `${schema}.${property}: falta description en @ApiProperty`).toBeTruthy();
        if (!d.$ref && !d.allOf && !d.items?.$ref) {
          expect(d.example, `${schema}.${property}: falta example en @ApiProperty`).toBeDefined();
        }
      }
    }
  });

  it('CA-RF40-46 registrar una obligación advierte sobre las cuotas de préstamos con personas', () => {
    expect(document.paths['/fixed-obligations']?.post?.description ?? '').toMatch(/préstamos con personas/i);
  });

  it('cada petición que crea datos (POST con respuesta 201) documenta el header Idempotency-Key', () => {
    for (const { name, op } of operations(document)) {
      if (name.startsWith('POST') && op.responses['201']) {
        const hasHeader = op.parameters?.some((p) => p.in === 'header' && p.name === 'Idempotency-Key');

        expect(hasHeader, `${name}: falta @Idempotent() (deduplicación de peticiones)`).toBe(true);
      }
    }
  });
});
