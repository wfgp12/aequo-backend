import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';
import { CardsController } from './cards.controller.js';

// Paquetes 105 y 107 (RF-48), CA-RF48-77: la documentación de las rutas que devuelven o reciben una tarjeta. La lista de
// revisión del criterio (frases completas) NO es una prueba: aquí solo se comprueba lo estructural y las palabras clave.
const CARD_FIELDS = [
  'availableCredit',
  'createdAt',
  'creditLimit',
  'cutoffDay',
  'effectiveAnnualRate',
  'id',
  'interestFreeSingleInstallment',
  'name',
  'nextPayment',
  'paymentDay',
  'totalDebt',
  'updatedAt',
];
const NULLABLE = ['availableCredit', 'creditLimit', 'cutoffDay', 'nextPayment', 'paymentDay'];

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) => (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

describe('Swagger de la deuda, el cupo y el próximo pago de la tarjeta (paquetes 105 y 107)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers: [CardsController] }).useMocker(() => ({})).compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const OPERATIONS = [
    { name: 'GET /cards', path: '/cards', method: 'get' },
    { name: 'POST /cards', path: '/cards', method: 'post' },
    { name: 'GET /cards/:id', path: '/cards/{id}', method: 'get' },
    { name: 'PATCH /cards/:id', path: '/cards/{id}', method: 'patch' },
  ] as const;

  const operation = ({ name, path, method }: (typeof OPERATIONS)[number]) => {
    const found = (document.paths[path] as any)?.[method];
    expect(found, `${name} no está documentada`).toBeDefined();
    return found;
  };

  const schemaOf = (node: any): any => {
    const inner = node?.items ?? node?.allOf?.[0] ?? node?.oneOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };

  const cardSchema = () => {
    const list = schemaOf(operation(OPERATIONS[0]).responses['200'].content['application/json'].schema);
    return schemaOf(list.properties.items);
  };

  it.each(OPERATIONS)('CA-RF48-77 $name documenta el header X-Time-Zone', (target) => {
    const headers = (operation(target).parameters ?? []).filter((p: any) => p.in === 'header').map((p: any) => p.name);

    expect(headers).toContain('X-Time-Zone');
  });

  it('CA-RF48-77 la tarjeta documenta sus doce propiedades con descripción y ejemplo, las anulables como nullable', () => {
    const schema = cardSchema();

    expect(Object.keys(schema.properties).sort()).toEqual(CARD_FIELDS);
    for (const [field, property] of Object.entries<any>(schema.properties)) {
      const resolved = property.$ref || property.allOf ? schemaOf(property) : property;
      expect(property.description?.trim() || resolved?.description?.trim(), `${field} sin descripción`).toBeTruthy();
      if (field !== 'nextPayment') expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
    for (const field of NULLABLE) expect(schema.properties[field].nullable, `${field} no es nullable`).toBe(true);
  });

  it('CA-RF48-77 nextPayment es un objeto anidado con amount y date documentados', () => {
    const documented = cardSchema().properties?.nextPayment;
    expect(documented, 'nextPayment no está documentada en la tarjeta').toBeDefined();
    const nested = schemaOf(documented);

    expect(Object.keys(nested?.properties ?? {}).sort()).toEqual(['amount', 'date']);
    for (const [field, property] of Object.entries<any>(nested.properties)) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
  });

  it.each([OPERATIONS[1], OPERATIONS[3]])(
    'CA-RF48-77 el cuerpo de $name documenta creditLimit, cutoffDay y paymentDay como opcionales con mínimo y máximo',
    (target) => {
      const body = schemaOf(operation(target).requestBody.content['application/json'].schema);

      for (const field of ['creditLimit', 'cutoffDay', 'paymentDay']) {
        const property = body.properties?.[field];
        expect(property, `${field} no está en el cuerpo`).toBeDefined();
        expect(body.required ?? []).not.toContain(field);
        expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
        expect(property.example, `${field} sin ejemplo`).toBeDefined();
      }
      expect([body.properties?.creditLimit?.minimum, body.properties?.creditLimit?.maximum]).toEqual([0, 999999999999]);
      for (const field of ['cutoffDay', 'paymentDay']) {
        expect([body.properties?.[field]?.minimum, body.properties?.[field]?.maximum]).toEqual([1, 31]);
      }
    },
  );

  it('CA-RF48-77 la descripción general lista GET /cards y GET /debt-summary entre las rutas que aceptan X-Time-Zone', () => {
    const line = plain(document.info.description)
      .split('\n')
      .find((text) => text.includes('zona horaria:'));

    expect(line, 'no se encontró el párrafo de la zona horaria').toBeDefined();
    expect(line).toMatch(/get \/cards(?![\w/-])/);
    expect(line).toContain('get /debt-summary');
  });

  it.each(['deuda', 'cupo', 'corte', 'pago', 'cuota', 'interes', 'null'])('CA-RF48-77 la documentación contiene «%s»', (stem) => {
    // Solo lo nuevo de este paquete: la descripción de las seis propiedades nuevas de la tarjeta.
    const properties = cardSchema().properties ?? {};
    const newProperties = ['totalDebt', 'availableCredit', 'nextPayment', 'creditLimit', 'cutoffDay', 'paymentDay']
      .map((field) => properties[field]?.description ?? '')
      .join(' ');

    expect(plain(newProperties)).toContain(stem);
  });
});
