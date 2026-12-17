/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 7.2.1: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber que las
// rutas existan ni qué deben decir. Los controladores del módulo se descubren, así la prueba falla por lo que falta.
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

type Route = { name: string; path: string; method: 'get' | 'post' | 'patch' | 'delete'; responses: string[]; headers: string[] };
const ROUTES: Route[] = [
  {
    name: 'POST /recurring-incomes',
    path: '/recurring-incomes',
    method: 'post',
    responses: ['201', '400', '401', '404', '409', '422', '500'],
    headers: ['Idempotency-Key', 'X-Time-Zone'],
  },
  { name: 'GET /recurring-incomes', path: '/recurring-incomes', method: 'get', responses: ['200', '400', '401', '500'], headers: [] },
  {
    name: 'PATCH /recurring-incomes/:id',
    path: '/recurring-incomes/{id}',
    method: 'patch',
    responses: ['200', '400', '401', '404', '500'],
    headers: ['X-Time-Zone'],
  },
  {
    name: 'DELETE /recurring-incomes/:id',
    path: '/recurring-incomes/{id}',
    method: 'delete',
    responses: ['204', '400', '401', '404', '500'],
    headers: [],
  },
  {
    name: 'POST /recurring-incomes/generation',
    path: '/recurring-incomes/generation',
    method: 'post',
    responses: ['201', '400', '401', '409', '422', '500'],
    headers: ['Idempotency-Key', 'X-Time-Zone'],
  },
];

describe('Swagger de los ingresos recurrentes (paquete 7.2.1)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers }).useMocker(() => ({})).compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = ({ name, path, method }: Route) => {
    const found = (document.paths[path] as any)?.[method];
    expect(found, `${name} no está documentada`).toBeDefined();
    return found;
  };

  /** El esquema de un nodo, siguiendo `$ref`, `allOf` y los elementos de una lista. */
  const resolve = (node: any): any => {
    const inner = node?.items ?? node?.allOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };
  const propertiesOf = (node: any) => resolve(node).properties;
  const successSchema = (route: Route) => {
    const status = route.responses[0];
    return operation(route).responses[status].content['application/json'].schema;
  };

  it.each(ROUTES)('CA-RF44-37 $name tiene etiqueta, resumen, descripción extensa, sesión y sus respuestas', (route) => {
    const op = operation(route);

    expect(op.tags?.length ?? 0).toBeGreaterThan(0);
    expect(op.summary?.trim()).toBeTruthy();
    expect(op.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    // `@ApiBearerAuth()` del controlador.
    expect(op.security?.length ?? 0).toBeGreaterThan(0);
    for (const status of route.responses) {
      expect(op.responses[status]?.description, `falta la respuesta ${status}`).toBeTruthy();
    }
  });

  it.each(ROUTES)('CA-RF44-37 $name documenta sus headers', (route) => {
    const op = operation(route);
    const headers = (op.parameters ?? []).filter((p: any) => p.in === 'header').map((p: any) => p.name);

    for (const header of route.headers) expect(headers, `falta el header ${header}`).toContain(header);
  });

  it('CA-RF44-37 documenta cada campo del ingreso recurrente y de la respuesta de la generación', () => {
    const recurring = resolve(successSchema(ROUTES[0]));
    const list = propertiesOf(successSchema(ROUTES[1])).items;
    const generation = propertiesOf(successSchema(ROUTES[4]));

    expect(sorted(Object.keys(recurring.properties))).toEqual([
      'active',
      'amount',
      'categoryId',
      'createdAt',
      'dayOfMonth',
      'description',
      'id',
      'paymentMethod',
      'updatedAt',
    ]);
    expect(sorted(Object.keys(propertiesOf(list)))).toEqual(sorted(Object.keys(recurring.properties)));
    expect(Object.keys(generation)).toEqual(['items']);
    for (const [field, property] of Object.entries<any>(recurring.properties)) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
  });

  it('CA-RF44-37 documenta los campos que se envían al registrar y al editar', () => {
    const create = resolve(operation(ROUTES[0]).requestBody.content['application/json'].schema);
    const edit = resolve(operation(ROUTES[2]).requestBody.content['application/json'].schema);

    expect(sorted(Object.keys(create.properties))).toEqual(['amount', 'categoryId', 'dayOfMonth', 'description', 'paymentMethod']);
    expect(sorted(Object.keys(edit.properties))).toEqual([
      'active',
      'amount',
      'categoryId',
      'dayOfMonth',
      'description',
      'paymentMethod',
    ]);
    for (const [field, property] of [...Object.entries<any>(create.properties), ...Object.entries<any>(edit.properties)]) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
  });

  describe('la descripción explica lo que el cliente necesita saber', () => {
    const description = (route: Route) => plain(`${operation(route).summary}. ${operation(route).description}`);
    /** Hay una misma oración (sin punto de por medio) que cumple todos los patrones: una palabra suelta no basta. */
    const sentenceWith = (text: string, patterns: RegExp[]) =>
      text.split(/[.!?\n]/).some((sentence) => patterns.every((pattern) => pattern.test(sentence)));

    const [create, , , , generation] = ROUTES;
    const topics: [string, Route, RegExp[]][] = [
      ['la generación se llama al abrir la app', generation, [/abrir la (app|aplicacion)|abre la (app|aplicacion)/, /generacion|genera/]],
      [
        'la generación se llama antes de editar, desactivar y eliminar (los tres momentos en la misma oración)',
        generation,
        [/antes de/, /editar|modificar/, /desactivar/, /eliminar|borrar/],
      ],
      ['el primer mes: el mes en curso si su día no pasó, si no el siguiente', generation, [/primer mes/, /en curso|actual/, /siguiente|proximo/]],
      ['los meses cortos caen en el último día', generation, [/ultimo dia/, /mes(es)? (corto|de menos)|febrero|31/]],
      ['los meses sin abrir la app se generan todos', generation, [/sin abrir|pendientes|vencidos|atrasados/, /todos|cada mes|uno por mes/]],
      ['una transacción eliminada no se genera de nuevo', generation, [/elimin/, /no se (vuelve a|regenera|genera de nuevo|crea de nuevo|recrea)/]],
      ['desactivar detiene la generación', generation, [/desactiv/, /detiene|deja de|no genera|no crea/]],
      ['«hoy» se toma en la zona horaria del usuario', generation, [/hoy/, /zona horaria|x-time-zone/]],
      [
        'al registrar con hoy como día efectivo, avisa que registrarlo a mano además duplica el mes',
        create,
        [/a mano|manual/, /duplic|dos veces/],
      ],
    ];

    it.each(topics)('CA-RF44-37 explica que %s', (_topic, route, patterns) => {
      const text = description(route);
      expect(sentenceWith(text, patterns), text).toBe(true);
    });
  });
});
