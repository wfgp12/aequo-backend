/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Paquete 7.3.1 (RF-43, CA-RF43-28): `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no
// puede saber que la ruta exista ni qué debe decir. Los controladores del módulo (`src/indicators/*.controller.ts`) se
// descubren, así la prueba falla por lo que falta. También se carga el de aportes, cuya descripción cambia.
const modules = import.meta.glob(['./*.controller.ts', '../incomes/contributions.controller.ts'], { eager: true }) as Record<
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
const sorted = (list: string[]) => [...list].sort((a, b) => a.localeCompare(b));

const INDICATORS = { name: 'GET /indicators', path: '/indicators', method: 'get' } as const;
const SUMMARY = { name: 'GET /contributions/summary', path: '/contributions/summary', method: 'get' } as const;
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

describe('Swagger de los indicadores (paquete 7.3.1)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({ controllers }).useMocker(() => ({})).compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = ({ name, path, method }: { name: string; path: string; method: 'get' }) => {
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

  it('CA-RF43-28 GET /indicators tiene la etiqueta indicators, resumen, descripción extensa, sesión y sus respuestas 200, 400, 401 y 500', () => {
    const op = operation(INDICATORS);

    expect(op.tags).toContain('indicators');
    expect(op.summary?.trim()).toBeTruthy();
    expect(op.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(op.security?.length ?? 0).toBeGreaterThan(0);
    for (const status of ['200', '400', '401', '500']) {
      expect(op.responses[status]?.description, `falta la respuesta ${status}`).toBeTruthy();
    }
  });

  it('CA-RF43-28 documenta X-Time-Zone y no documenta Idempotency-Key (es una lectura)', () => {
    const headers = (operation(INDICATORS).parameters ?? []).filter((p: any) => p.in === 'header').map((p: any) => p.name);

    expect(headers).toContain('X-Time-Zone');
    expect(headers).not.toContain('Idempotency-Key');
  });

  it('CA-RF43-28 documenta el parámetro month con descripción y ejemplo', () => {
    const month = (operation(INDICATORS).parameters ?? []).find((p: any) => p.in === 'query' && p.name === 'month');

    expect(month, 'falta el parámetro month').toBeDefined();
    expect(month.description?.trim()).toBeTruthy();
    expect(month.example ?? month.schema?.example).toBeDefined();
  });

  it('CA-RF43-28 documenta cada una de las once claves de la respuesta (period, from y to opcionales) con descripción y ejemplo, y los porcentajes como anulables', () => {
    const schema = resolve(operation(INDICATORS).responses['200'].content['application/json'].schema);

    expect(sorted(Object.keys(schema.properties))).toEqual(FIELDS);
    for (const [field, property] of Object.entries<any>(schema.properties)) {
      expect(property.description?.trim(), `${field} sin descripción`).toBeTruthy();
      expect(property.example, `${field} sin ejemplo`).toBeDefined();
    }
    expect(schema.properties.committedPercentage.nullable).toBe(true);
    expect(schema.properties.savedPercentage.nullable).toBe(true);
  });

  describe('la descripción explica lo que el cliente necesita saber', () => {
    const description = () => plain(`${operation(INDICATORS).summary}. ${operation(INDICATORS).description}`);
    /** Hay una misma oración (sin punto de por medio) que cumple todos los patrones: una palabra suelta no basta. */
    // Los puntos de los números (`2.000.000`) y de las versiones (`7.3.1`) no cortan la oración: solo un punto seguido de espacio.
    const sentenceWith = (text: string, patterns: RegExp[]) =>
      text.split(/[!?\n]|\.(?=\s|$)/).some((sentence) => patterns.every((pattern) => pattern.test(sentence)));

    const topics: [string, RegExp[]][] = [
      ['los préstamos, los avances y el dinero recibido van aparte y nunca son ingreso propio', [/prestamo|avance|dinero recibido|borrowed_money/, /aparte|separad|nunca|no (es|son|forma|suma|cuenta|se suma|hace parte|forma parte)/, /ingreso propio/]],
      ['qué es el porcentaje comprometido: egresos sobre el ingreso propio neto', [/comprometid/, /egresos|expenses/, /ingreso propio neto|netownincome|neto/]],
      ['qué es el porcentaje ahorrado y el ahorro del mes', [/ahorrad|savings|ahorro/, /ingreso propio neto|netownincome|neto/, /egresos|expenses/]],
      ['expenses incluye los pagos de tarjeta y los abonos a deudas', [/expenses|egresos/, /pagos? de (la )?tarjeta/, /abonos?|deuda/]],
      ['una compra con tarjeta no cuenta el día de la compra', [/compra/, /tarjeta/, /no (cuenta|suma|afecta|se cuenta|es un egreso|se considera|es egreso)|hasta (su|el) pago|solo (cuenta|suma) (el|con el) pago/]],
      ['las cuotas de una compra no suben el porcentaje comprometido hasta el pago de la tarjeta', [/cuota/, /comprometid/, /pago/]],
      ['los dos porcentajes suman 100', [/porcentaje/, /suman(?: siempre)? 100|100 en total|suma(?: siempre)? 100|(dan|son|dando) 100|complement/]],
      ['el comprometido puede pasar de 100 y el ahorrado ser negativo', [/100/, /negativ/, /(puede|pueden|podra|podran) (pasar|superar|ser|exceder)|supera|mas de 100|sin tope|sin limite/]],
      ['los porcentajes son null sin ingreso propio', [/null/, /sin ingreso propio|ingreso propio (neto )?(es )?(cero|0)|sin base|no hay base|no hay ingreso/]],
      ['no se redondea y el cliente redondea al presentar', [/redonde/, /cliente|presentar|mostrar/]],
      ['sin month se usa el mes actual en la zona del header', [/mes actual/, /x-time-zone|zona/]],
      ['con aportes activos el ahorro es neto y difiere de monthSavings', [/monthsavings|savings\/progress|progreso/, /aporte/, /distint|difier|diferent|no (coincide|es igual|es el mismo)|menor/]],
      ['con aportes activos availableMoney ya no es savings más el dinero recibido', [/availablemoney/, /aporte|neto/]],
      ['si el usuario registra también el pago real de la PILA los aportes se cuentan dos veces', [/pila/, /dos veces|doble|duplic|por partida doble/]],
    ];

    it.each(topics)('CA-RF43-28 explica que %s', (_topic, patterns) => {
      const text = description();
      expect(sentenceWith(text, patterns), text).toBe(true);
    });
  });

  describe('la descripción general (src/common/swagger.ts) y la de los aportes', () => {
    const general = () => plain(document.info.description);

    it('CA-RF43-28 la descripción general menciona GET /indicators', () => {
      expect(general()).toContain('/indicators');
    });

    it('CA-RF43-28 la nota de los aportes dice que ningún otro endpoint los resta aparte de /contributions/summary y /indicators', () => {
      const sentences = general().split(/[!?\n]|\.(?=\s|$)/);

      expect(
        sentences.some(
          (sentence) =>
            /ningun otro|ninguna otra|no (los )?(resta|descuenta)/.test(sentence) &&
            /aporte/.test(sentence) &&
            sentence.includes('/indicators'),
        ),
        'la descripción general no dice que /indicators también consume el ingreso propio neto de los aportes',
      ).toBe(true);
    });

    it('CA-RF43-28 describe la etiqueta indicators', () => {
      const tag = document.tags?.find(({ name }) => name === 'indicators');

      expect(tag?.description?.trim(), 'falta la etiqueta indicators').toBeTruthy();
    });

    it('CA-RF43-28 el resumen de aportes ya no dice que es el único endpoint que descuenta los aportes ni «solo aquí»', () => {
      const text = plain(`${operation(SUMMARY).summary}. ${operation(SUMMARY).description}`);

      expect(text).not.toMatch(/unico endpoint que (descuenta|resta)/);
      // Tampoco «solo aquí se descuentan los aportes»: ya no es solo en el resumen.
      expect(text).not.toMatch(/solo aqui/);
    });
  });
});
