import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';
import { CardsController } from './cards.controller.js';

type PropertyShape = {
  description?: string;
  example?: unknown;
  $ref?: string;
  items?: { $ref?: string };
};
type SchemaShape = { properties?: Record<string, PropertyShape> };

// Paquete 5.3.6 (RF-31): el campo nuevo `details` debe quedar documentado. `src/common/swagger.spec.ts` revisa que toda
// propiedad que exista tenga descripción y ejemplo, pero no puede saber que `details` debe existir: esta prueba sí.
describe('Swagger del detalle por compra de la proyección', () => {
  let stored: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({
      controllers: [CardsController],
    })
      .useMocker(() => ({}))
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    stored = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const schemaShape = (name: string) =>
    stored.components?.schemas?.[name] as SchemaShape;

  const refName = (ref?: string) => ref?.split('/').pop() as string;

  it('CA-RF31-17 el esquema de la respuesta documenta `details` y el elemento documenta sus seis campos', () => {
    const details = schemaShape('ProjectionResponseDto').properties?.details;

    expect(details, 'ProjectionResponseDto.details no está documentado').toBeDefined();
    expect(details?.description?.trim()).toBeTruthy();
    expect(details?.example).toBeDefined();
    const element = schemaShape(refName(details?.items?.$ref));
    expect(element, 'el elemento del detalle no es un esquema propio').toBeDefined();
    expect(Object.keys(element.properties ?? {}).sort()).toEqual([
      'description',
      'installment',
      'installmentNumber',
      'purchaseId',
      'totalInstallments',
      'type',
    ]);
    for (const [name, property] of Object.entries(element.properties ?? {})) {
      expect(property.description?.trim(), `${name}: falta description`).toBeTruthy();
      expect(property.example, `${name}: falta example`).toBeDefined();
    }
  });

  it('CA-RF31-18 las filas de la proyección no documentan `details`', () => {
    expect(schemaShape('ProjectionMonthDto').properties).not.toHaveProperty('details');
  });

  it('la descripción de la ruta explica el detalle y la de la etiqueta `cards` lo menciona', () => {
    const operation = (
      stored.paths['/cards/{cardId}/projection'] as {
        get: { description?: string };
      }
    ).get;
    const description = operation.description ?? '';

    expect(description).toContain('details');
    for (const idea of ['installmentNumber', 'purchaseId', 'cargos fijos'])
      expect(description).toContain(idea);
    const label = stored.tags?.find((t) => t.name === 'cards');
    expect(label?.description ?? '').toContain('details');
  });
});
