/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { buildSwaggerConfig } from '../common/swagger.js';

// Issue #132: qué debe decir la documentación del gasto por medio de pago (`criteria/14-payment-method-report.md`).
// `src/common/swagger.spec.ts` ya revisa que todo lo que exista esté documentado.
const modules = import.meta.glob('./*.controller.ts', {
  eager: true,
}) as Record<string, Record<string, unknown>>;
const controllerClasses = Object.values(modules)
  .flatMap((exported) => Object.values(exported))
  .filter(
    (value): value is new (...args: never[]) => unknown =>
      typeof value === 'function' &&
      Reflect.getMetadata('path', value) !== undefined,
  );

interface Operation {
  description?: string;
  security?: Record<string, unknown>[];
  parameters?: { name: string; in: string; schema?: { enum?: string[] } }[];
  responses: Record<string, { description?: string }>;
}

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plain = (text: string | undefined) =>
  (text ?? '')
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

/** Oraciones (punto o punto y coma, o salto de línea) de una descripción ya normalizada. */
const sentencesOf = (description: string) =>
  description.split(/[.;](?=\s|$)|\n/);

const NEGATION = /\bno (se )?(cuentan?|suman?|incluyen?)\b/;

describe('Swagger del gasto por medio de pago (issue #132)', () => {
  let document: OpenAPIObject;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({
      controllers: controllerClasses,
    })
      .useMocker(() => ({}))
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    await app.init();
    document = SwaggerModule.createDocument(app, buildSwaggerConfig());
    await app.close();
  });

  const operation = (route: string) =>
    document.paths[route]?.get as Operation | undefined;

  it('CA-RF18-49 GET /reports/payment-methods exige sesión y documenta parámetros y respuestas', () => {
    const found = operation('/reports/payment-methods');

    expect(found, 'GET /reports/payment-methods no existe').toBeDefined();
    expect(found?.security?.length).toBeGreaterThan(0);
    expect(found?.parameters?.map((p) => p.name).sort()).toEqual([
      'X-Time-Zone',
      'from',
      'month',
      'to',
    ]);
    expect(Object.keys(found?.responses ?? {}).sort()).toEqual([
      '200',
      '400',
      '401',
      '500',
    ]);
  });

  it('CA-RF18-49 la descripción de GET /reports/payment-methods explica qué cuenta', () => {
    const description = plain(
      operation('/reports/payment-methods')?.description,
    );

    for (const idea of [
      'compras con tarjeta',
      'valor completo',
      'ingresos',
      'prestamo',
      'avance',
      'abono',
      'intereses',
      'expenses',
      '/reports/period',
    ])
      expect(description).toContain(idea);
    expect(description).toMatch(/mes de (la compra|su fecha)/);
    expect(description).toMatch(/pagos? de tarjeta/);
    expect(description).toMatch(/cargos? fijos?/);
    expect(description).toMatch(/no (se )?(cuentan|suman|incluyen|incluye)/);
    expect(description).toContain('debtpayments');
    expect(
      sentencesOf(description).filter(
        (sentence) =>
          sentence.includes('abono') &&
          sentence.includes('intereses') &&
          !NEGATION.test(sentence),
      ),
      'falta decir que los abonos cuentan, con sus intereses',
    ).not.toHaveLength(0);
  });

  it('CA-RF18-50 la etiqueta reports recoge la distribución y la comparación por medio de pago', () => {
    const description = plain(
      document.tags?.find((tag) => tag.name === 'reports')?.description,
    );

    expect(description).toMatch(/(distribucion|gasto)[^.]*medio de pago/);
    expect(description).toMatch(
      /compara[a-z]*[^.]*medio de pago|medio de pago[^.]*compara/,
    );
    expect(description).toMatch(
      /medio de pago[^.]*compras con tarjeta|compras con tarjeta[^.]*medio de pago/,
    );
  });

  it('CA-RF18-50 la descripción general dice que el gasto por medio de pago suma las compras y el balance no hasta el pago', () => {
    const description = plain(document.info.description);
    // Por oración: la regla del gasto por categoría que ya existe no nombra el medio de pago.
    const sentences = sentencesOf(description);

    expect(
      sentences.filter(
        (sentence) =>
          sentence.includes('gasto') &&
          sentence.includes('medio de pago') &&
          sentence.includes('compras con tarjeta') &&
          /mes de (la compra|su fecha)/.test(sentence),
      ),
      'falta la regla del gasto por medio de pago con el mes de la compra',
    ).not.toHaveLength(0);
    expect(
      sentences.filter(
        (sentence) =>
          sentence.includes('medio de pago') &&
          sentence.includes('abono') &&
          !NEGATION.test(sentence),
      ),
      'falta decir que el gasto por medio de pago incluye los abonos',
    ).not.toHaveLength(0);
    expect(description).toMatch(
      /balance[^.]*pago de (la )?tarjeta|pago de (la )?tarjeta[^.]*balance/,
    );
  });

  it('CA-RF18-50 la lista de tipos de la comparación en la descripción general incluye payment-method', () => {
    const lists = plain(document.info.description)
      .split(/\.(?=\s|$)|\n/)
      .filter(
        (sentence) =>
          sentence.includes('income-expenses') && sentence.includes('category'),
      );

    expect(lists).not.toHaveLength(0);
    for (const list of lists) expect(list).toContain('payment-method');
  });

  it('CA-RF16-27 la comparación documenta el tipo payment-method', () => {
    const found = operation('/reports/comparison');
    const type = found?.parameters?.find((p) => p.name === 'type');
    const description = plain(found?.description);
    const period = (document.components?.schemas as any)?.ComparisonPeriodDto;

    expect(type?.schema?.enum).toContain('payment-method');
    expect(period?.properties?.paymentMethods?.description).toBeTruthy();
    expect(description).toContain('paymentmethods');
    // Los meses que aparecen dependen de las compras con tarjeta.
    expect(description).toContain('payment-method');
    expect(description).toContain('compras');
    // Ya no es un ejemplo de valor rechazado, y el 400 lo lista entre los válidos.
    expect(description).not.toMatch(/por ejemplo[^)\n]*payment-method/);
    expect(found?.responses['400']?.description).toContain('payment-method');
  });
});
