/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 7.2.2 (RF-45): `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber
// que las rutas existan ni qué deben decir. Los controladores del módulo (`src/incomes/*.controller.ts`) se
// descubren, así la prueba falla por lo que falta.
const modules = import.meta.glob('./*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) => (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

type Route = { name: string; path: string; method: 'get' | 'put'; headers: string[] };
const GET_SETTINGS: Route = { name: 'GET /contributions/settings', path: '/contributions/settings', method: 'get', headers: [] };
const PUT_SETTINGS: Route = { name: 'PUT /contributions/settings', path: '/contributions/settings', method: 'put', headers: [] };
const SUMMARY: Route = { name: 'GET /contributions/summary', path: '/contributions/summary', method: 'get', headers: ['X-Time-Zone'] };
const ROUTES = [GET_SETTINGS, PUT_SETTINGS, SUMMARY];
const RESPONSES = ['200', '400', '401', '500'];

describe('Swagger de los aportes (paquete 7.2.2)', () => {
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
  const successSchema = (route: Route) => resolve(operation(route).responses['200'].content['application/json'].schema);

  it.each(ROUTES)('CA-RF45-30 $name tiene la etiqueta contributions, resumen, descripción extensa, sesión y sus respuestas', (route) => {
    const op = operation(route);

    expect(op.tags).toContain('contributions');
    expect(op.summary?.trim()).toBeTruthy();
    expect(op.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(op.security?.length ?? 0).toBeGreaterThan(0);
    for (const status of RESPONSES) {
      expect(op.responses[status]?.description, `falta la respuesta ${status}`).toBeTruthy();
    }
  });

  it.each(ROUTES)('CA-RF45-30 $name documenta sus headers', (route) => {
    const headers = (operation(route).parameters ?? []).filter((p: any) => p.in === 'header').map((p: any) => p.name);

    for (const header of route.headers) expect(headers, `falta el header ${header}`).toContain(header);
  });

  it('CA-RF45-30 el PUT no documenta Idempotency-Key (reemplazar es inofensivo repetir)', () => {
    const headers = (operation(PUT_SETTINGS).parameters ?? []).filter((p: any) => p.in === 'header').map((p: any) => p.name);

    expect(headers).not.toContain('Idempotency-Key');
  });

  it('CA-RF45-30 el resumen documenta el parámetro month con descripción y ejemplo', () => {
    const month = (operation(SUMMARY).parameters ?? []).find((p: any) => p.in === 'query' && p.name === 'month');

    expect(month, 'falta el parámetro month').toBeDefined();
    expect(month.description?.trim()).toBeTruthy();
    expect(month.example ?? month.schema?.example).toBeDefined();
  });

  it('CA-RF45-30 documenta cada campo de la configuración, con updatedAt anulable y con ejemplo', () => {
    for (const schema of [successSchema(GET_SETTINGS), successSchema(PUT_SETTINGS)]) {
      expect(sorted(Object.keys(schema.properties))).toEqual([
        'active',
        'arlPercentage',
        'contributionBase',
        'healthPercentage',
        'pensionPercentage',
        'updatedAt',
      ]);
      for (const [field, property] of Object.entries<any>(schema.properties)) {
        expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
        expect(property.example, `${field} sin ejemplo`).toBeDefined();
      }
      expect(schema.properties.updatedAt.nullable).toBe(true);
    }
  });

  it('CA-RF45-30 documenta los cinco campos que se envían al guardar', () => {
    const body = resolve(operation(PUT_SETTINGS).requestBody.content['application/json'].schema);

    expect(sorted(Object.keys(body.properties))).toEqual([
      'active',
      'arlPercentage',
      'contributionBase',
      'healthPercentage',
      'pensionPercentage',
    ]);
    for (const [field, property] of Object.entries<any>(body.properties)) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
  });

  it('CA-RF45-30 documenta cada campo del resumen del mes', () => {
    const schema = successSchema(SUMMARY);

    expect(sorted(Object.keys(schema.properties))).toEqual([
      'active',
      'arl',
      'deducted',
      'health',
      'netOwnIncome',
      'ownIncome',
      'pension',
      'period',
      'total',
    ]);
    for (const [field, property] of Object.entries<any>(schema.properties)) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
  });

  describe('la descripción explica lo que el cliente necesita saber', () => {
    const description = (route: Route) => plain(`${operation(route).summary}. ${operation(route).description}`);
    /** Hay una misma oración (sin punto de por medio) que cumple todos los patrones: una palabra suelta no basta. */
    // Los puntos y comas de los números (`0,522`, `2.000.000`) no cortan la oración: solo un punto seguido de espacio.
    const sentenceWith = (text: string, patterns: RegExp[]) =>
      text.split(/[!?\n]|\.(?=\s|$)/).some((sentence) => patterns.every((pattern) => pattern.test(sentence)));

    const topics: [string, Route, RegExp[]][] = [
      ['los aportes se calculan al consultar y solo se descuentan en este resumen', SUMMARY, [/calcul/, /consult|lectura|leer/, /resumen|ingreso propio neto/]],
      ['cada concepto es la base por su porcentaje', SUMMARY, [/base/, /porcentaje/, /salud|pension|arl/]],
      ['lo descontado nunca supera el ingreso propio', SUMMARY, [/\bnunca\b|no (supera|excede|pasa)|como maximo|tope/, /ingreso propio/, /descont|deduc|aport/]],
      ['un mes sin ingreso propio no descuenta nada', SUMMARY, [/\bsin ingreso|no (hay|tiene) ingreso|ingreso propio (es )?(cero|0)\b/, /\bcero\b|\b0\b|\bnada\b|no (se )?descuent/]],
      ['no se redondea y el cliente redondea al presentar', SUMMARY, [/redonde/, /cliente|presentar|mostrar/]],
      ['sin configuración guardada responde los valores iniciales', GET_SETTINGS, [/\bsin\b|\bnunca\b|todavia no|no (ha|hay)/, /valores iniciales|por defecto|desactivad|\bceros?\b/]],
      ['la configuración se aplica a todos los meses, también los pasados', PUT_SETTINGS, [/todos los meses|cada mes|cualquier mes/, /pasado|anterior|ya (vivido|transcurrido)/]],
      ['el PUT reemplaza y no necesita Idempotency-Key', PUT_SETTINGS, [/reemplaz/, /no (necesita|requiere|lleva|usa|envia)|\bsin (la )?(clave|cabecera|header)|idempotency-key.*\bno\b/, /idempotency-key|clave de idempotencia/]],
    ];

    it.each(topics)('CA-RF45-30 explica que %s', (_topic, route, patterns) => {
      const text = description(route);
      expect(sentenceWith(text, patterns), text).toBe(true);
    });
  });

  describe('la descripción general (src/common/swagger.ts)', () => {
    const general = () => plain(document.info.description);

    it('CA-RF45-30 menciona /contributions/summary y el ingreso propio neto', () => {
      expect(general()).toContain('/contributions/summary');
      expect(general()).toContain('ingreso propio neto');
    });

    it('CA-RF45-30 explica que ningún otro endpoint descuenta los aportes', () => {
      const sentences = general().split(/[.!?\n]/);

      expect(
        sentences.some((sentence) => /ningun otro|ninguna otra|no (los )?(resta|descuenta)/.test(sentence) && /aporte/.test(sentence)),
        'la descripción general no dice que ningún otro endpoint descuenta los aportes',
      ).toBe(true);
    });

    it('CA-RF45-30 describe la etiqueta contributions', () => {
      const tag = document.tags?.find(({ name }) => name === 'contributions');

      expect(tag?.description?.trim(), 'falta la etiqueta contributions').toBeTruthy();
    });
  });
});
