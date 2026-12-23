/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Issue #106 (RF-43, CA-RF43-54): el rango de `GET /indicators` documentado en Swagger. `src/common/swagger.spec.ts` y
// `indicators-swagger.spec.ts` revisan lo que ya existe; esta prueba exige lo que añade el rango: los parámetros `from`
// y `to`, las claves opcionales `period`, `from` y `to` de la respuesta (D10 a: un solo DTO) y las reglas que el cliente
// debe conocer. Los controladores del módulo se descubren, así la prueba falla por lo que falta.
const modules = import.meta.glob(['./*.controller.ts'], { eager: true }) as Record<string, Record<string, unknown>>;
const controllers = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' && Reflect.getMetadata('path', value) !== undefined,
  );

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) => (text ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

const FIELDS = [
  'borrowedMoney',
  'committedPercentage',
  'deductedContributions',
  'expenses',
  'from',
  'netOwnIncome',
  'ownIncome',
  'period',
  'savedPercentage',
  'savings',
  'to',
];

describe('Swagger del rango de los indicadores (issue #106)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers }).useMocker(() => ({})).compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = () => {
    const found = (document.paths['/indicators'] as any)?.get;
    expect(found, 'GET /indicators no está documentada').toBeDefined();
    return found;
  };

  const resolve = (node: any): any => {
    const inner = node?.items ?? node?.allOf?.[0] ?? node;
    const ref: string | undefined = inner?.$ref;
    return ref ? (document.components!.schemas as any)[ref.split('/').pop()!] : inner;
  };

  const queryParam = (name: string) => (operation().parameters ?? []).find((p: any) => p.in === 'query' && p.name === name);

  describe('los parámetros', () => {
    it.each(['from', 'to'])('CA-RF43-54 documenta el parámetro opcional %s con descripción y ejemplo YYYY-MM-DD', (name) => {
      const parameter = queryParam(name);

      expect(parameter, `falta el parámetro ${name}`).toBeDefined();
      expect(parameter.required).not.toBe(true);
      expect(parameter.description?.trim()).toBeTruthy();
      expect(String(parameter.example ?? parameter.schema?.example)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });

    it('CA-RF43-54 la descripción de from y to dice que van juntos, que se incluyen ambos extremos, que no se combinan con month y que from no es posterior a to', () => {
      const text = plain(`${queryParam('from')?.description} ${queryParam('to')?.description}`);

      expect(text).toMatch(/junto/);
      expect(text).toMatch(/incluid|inclusive|ambos/);
      expect(text).toMatch(/month/);
      expect(text).toMatch(/posterior/);
    });

    it('CA-RF43-54 mantiene el parámetro month documentado', () => {
      expect(queryParam('month')?.description?.trim()).toBeTruthy();
    });
  });

  describe('la respuesta', () => {
    const schema = () => resolve(operation().responses['200'].content['application/json'].schema);

    it('CA-RF43-54 con un solo DTO documenta las once claves (period, from, to y las ocho cifras), cada una con descripción y ejemplo', () => {
      const body = schema();

      expect(sorted(Object.keys(body.properties))).toEqual(FIELDS);
      for (const [field, property] of Object.entries<any>(body.properties)) {
        expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
        expect(property.example, `${field} sin ejemplo`).toBeDefined();
      }
    });

    it('CA-RF43-54 period, from y to son opcionales (cada petición trae unos u otros) y los dos porcentajes son anulables', () => {
      const body = schema();

      for (const optional of ['period', 'from', 'to']) {
        expect(body.required ?? [], `${optional} debería ser opcional`).not.toContain(optional);
      }
      for (const required of ['ownIncome', 'deductedContributions', 'netOwnIncome', 'borrowedMoney', 'expenses', 'savings']) {
        expect(body.required ?? [], `${required} debería ser obligatoria`).toContain(required);
      }
      expect(body.properties.committedPercentage.nullable).toBe(true);
      expect(body.properties.savedPercentage.nullable).toBe(true);
    });

    it('CA-RF43-54 la descripción de period, from y to dice qué petición trae cuál', () => {
      const { properties } = schema();

      expect(plain(properties.period.description)).toMatch(/month|mes/);
      expect(plain(properties.from.description)).toMatch(/rango|from/);
      expect(plain(properties.to.description)).toMatch(/rango|to/);
    });
  });

  describe('la descripción explica lo que el cliente necesita saber del rango', () => {
    const description = () => plain(`${operation().summary}. ${operation().description}`);
    // Una misma oración (sin punto de por medio) debe cumplir todos los patrones: una palabra suelta no basta.
    const sentenceWith = (text: string, patterns: RegExp[]) =>
      text.split(/[!?\n]|\.(?=\s|$)/).some((sentence) => patterns.every((pattern) => pattern.test(sentence)));

    const topics: [string, RegExp[]][] = [
      ['con from y to se calculan las mismas cifras sobre el rango', [/rango/, /from/, /calcul|mismas cifras|mismos indicadores|mismos/]],
      ['la respuesta trae from y to en lugar de period', [/from/, /period/, /en lugar de|en vez de|sin period|no (trae|incluye|lleva|devuelve)|reemplaza|ni period/]],
      ['los préstamos, los avances y el dinero recibido nunca son ingreso propio en un rango', [/rango/, /prestamo|avance|dinero recibido|borrowed_money/, /nunca|no (es|son|forma|suma|cuenta|entra)/, /ingreso propio/]],
      ['los egresos de un rango incluyen los pagos de tarjeta por la fecha del pago', [/rango/, /pagos? de (la )?tarjeta/, /fecha/]],
      ['los egresos de un rango incluyen los abonos a deudas', [/rango/, /abonos?|deudas?/, /egresos|expenses|incluy|cuent/]],
      ['los porcentajes son sobre el ingreso propio neto de todo el rango', [/porcentaje/, /todo el rango|rango completo|rango entero|neto del rango|conjunto del rango/]],
      ['los porcentajes no son el promedio de los meses', [/promedio/, /porcentaje/]],
      ['los aportes se aplican mes por mes dentro del rango', [/aporte/, /mes por mes|cada mes|por (cada )?(mes|tramo)/, /rango/]],
      ['un mes cortado por el rango descuenta como mucho el ingreso de su tramo, sin prorrateo', [/aporte|descuent/, /tramo|parcial|cortado|no cubre/, /prorrate|proporcion|ingreso|total/]],
      ['dos rangos que parten un mes descuentan cada uno el total y su suma no es el mes', [/dos rangos|rangos que (parten|dividen|cortan)|parten un mes|partir un mes|divid/, /aporte|total|descuent/, /no (es|son|se|coincide|suma)|cada (uno|rango)|dos veces|no son aditiv/]],
      ['X-Time-Zone no influye en un rango', [/x-time-zone|zona/, /rango/, /no (influye|afecta|cambia|mueve|tiene efecto|se usa|se aplica|importa)|sin efecto|ignor/]],
      ['el rango no puede abarcar más de 120 meses', [/120/, /meses/, /rango|from|abarc/]],
      ['from y to se envían juntos', [/from/, /juntos|ambos|los dos/]],
      ['month no se combina con from ni to', [/month/, /combin|mezcl|junto con|a la vez|al mismo tiempo/, /from|rango/]],
      ['from no puede ser posterior a to', [/from/, /posterior/]],
    ];

    it.each(topics)('CA-RF43-54 explica que %s', (_topic, patterns) => {
      const text = description();
      expect(sentenceWith(text, patterns), text).toBe(true);
    });

    it('CA-RF43-54 la descripción del 400 menciona los errores del rango y el tope de 120 meses', () => {
      const text = plain(operation().responses['400'].description);

      expect(text).toMatch(/from|rango/);
      expect(text).toMatch(/120/);
    });
  });

  describe('la descripción general (src/common/swagger.ts)', () => {
    it('CA-RF43-54 dice que GET /indicators también acepta from y to (un rango)', () => {
      const sentences = plain(document.info.description).split(/[!?\n]|\.(?=\s|$)/);

      expect(
        sentences.some(
          (sentence) => sentence.includes('/indicators') && /\bfrom\b/.test(sentence) && /\bto\b/.test(sentence) && /rango/.test(sentence),
        ),
        'la descripción general no dice que /indicators acepta from y to',
      ).toBe(true);
    });
  });
});
