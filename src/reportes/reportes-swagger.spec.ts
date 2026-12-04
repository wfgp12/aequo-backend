/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { construirConfigSwagger } from '../common/swagger.js';

// Paquete 3.1.5: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado (etiqueta, resumen, descripción,
// errores, descripción y ejemplo en cada propiedad), pero no puede saber qué debe decir. Esta prueba exige que la
// documentación de los reportes diga que el gasto por categoría incluye las compras con tarjeta (no los avances).
// Los controladores del módulo se descubren, así la prueba falla por lo que falta y no por un import.
const modulos = import.meta.glob('./*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controladores = Object.values(modulos)
  .flatMap((exportado) => Object.values(exportado))
  .filter(
    (valor): valor is new (...args: never[]) => unknown =>
      typeof valor === 'function' && Reflect.getMetadata('path', valor) !== undefined,
  );

interface Operacion {
  tags?: string[];
  description?: string;
  responses: Record<string, any>;
}

/** Minúsculas y sin tildes, para comparar texto sin depender de cómo se escribió. */
const plano = (texto: string | undefined) =>
  (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

describe('Swagger de los reportes con compras con tarjeta (paquete 3.1.5)', () => {
  let documento: OpenAPIObject;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ controllers: controladores })
      .useMocker(() => ({}))
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    await app.init();
    documento = SwaggerModule.createDocument(app, construirConfigSwagger());
    await app.close();
  });

  const operacion = (ruta: string) => documento.paths[ruta]?.get as Operacion | undefined;
  const esquema = (nombre: string): any => (documento.components?.schemas as any)?.[nombre];
  const descripcionDe = (ruta: string) => plano(operacion(ruta)?.description);
  const tag = (nombre: string) => documento.tags?.find((t) => t.name === nombre)?.description;

  it('CA-RF18-32 la descripción de GET /reportes/categorias explica las compras con tarjeta', () => {
    const descripcion = descripcionDe('/reportes/categorias');

    expect(operacion('/reportes/categorias'), 'GET /reportes/categorias no está documentado').toBeDefined();
    expect(descripcion).toContain('compras con tarjeta');
    expect(descripcion).toContain('valor completo');
    expect(descripcion).toMatch(/no la cuota/);
    expect(descripcion).toMatch(/mes de (la compra|su fecha)/);
    expect(descripcion).toMatch(/avances?/);
    expect(descripcion).toContain('dinero recibido');
    expect(descripcion).toMatch(/pagos? de tarjeta/);
    expect(descripcion).toContain('adr-014');
    // El total ya no es igual a `egresos` del resumen y la descripción vieja («por ahora solo transacciones») no debe quedar.
    expect(descripcion).toMatch(/ya no (es|son) igual|no es igual|no coincide/);
    expect(descripcion).not.toContain('por ahora solo suma transacciones');
  });

  it('CA-RF18-32 total y categorias de la respuesta de categorías mencionan las compras con tarjeta', () => {
    const respuesta = esquema('CategoriasRespuestaDto');

    expect(respuesta, 'CategoriasRespuestaDto no está documentado').toBeDefined();
    expect(plano(respuesta.properties?.total?.description)).toContain('compras con tarjeta');
    expect(plano(respuesta.properties?.categorias?.description)).toContain('compras con tarjeta');
    expect(respuesta.properties?.total?.description).not.toContain('Es igual a `egresos`');
  });

  it('CA-RF16-19 la descripción de GET /reportes/comparacion explica el tipo categoria con compras', () => {
    const descripcion = descripcionDe('/reportes/comparacion');

    expect(operacion('/reportes/comparacion'), 'GET /reportes/comparacion no está documentado').toBeDefined();
    expect(descripcion).toContain('compras con tarjeta');
    expect(descripcion).toMatch(/avances?/);
    expect(descripcion).toMatch(/(solo|unicamente) (tienen? |con )?compras/);
    expect(descripcion).toContain('flujo de caja');
    expect(descripcion).toMatch(/(no (las )?(incluyen|incluye|cuentan|cuenta))[^.]*compras|compras[^.]*(no (las )?(incluyen|incluye|cuentan|cuenta))/);
    // La regla vieja («el conjunto de meses es el mismo para los tres tipos») ya no vale.
    expect(descripcion).not.toContain('mismo para los tres tipos');
  });

  it('CA-RF16-19 total y categorias del elemento de la comparación mencionan las compras con tarjeta', () => {
    const periodo = esquema('PeriodoComparacionDto');

    expect(periodo, 'PeriodoComparacionDto no está documentado').toBeDefined();
    expect(plano(periodo.properties?.total?.description)).toContain('compras con tarjeta');
    expect(plano(periodo.properties?.categorias?.description)).toContain('compras con tarjeta');
  });

  it('CA-RF18-33 la etiqueta reportes recoge las compras con tarjeta y deja de decir que solo cuenta egresos ordinarios', () => {
    const descripcion = plano(tag('reportes'));

    expect(descripcion, 'la etiqueta reportes no tiene descripción').not.toBe('');
    // La mención vieja («las compras con tarjeta afectan el balance cuando se paga») no basta: debe decir lo del gasto por categoría.
    expect(descripcion).toMatch(/categoria[^.]*(incluy|cuent|suma)[a-z]* (tambien )?(las )?compras con tarjeta|compras con tarjeta[^.]*(incluy|cuent|suma)[a-z]*[^.]*categoria/);
    expect(descripcion).toMatch(/(no (cuentan|incluyen|suman)|excluy[a-z]*)[^.]*avances?|avances?[^.]*(no (cuentan|se incluyen|suman)|excluid)/);
    expect(descripcion).not.toContain('solo cuenta el gasto propio (egresos ordinarios)');
  });

  it('CA-RF18-33 la descripción general explica que el gasto por categoría suma las compras y el balance no hasta el pago', () => {
    const descripcion = plano(documento.info.description);

    // Las tres ideas en la misma regla (la misma frase): gasto por categoría con compras; balance solo con el pago.
    expect(descripcion).toMatch(/gasto por categoria[^.]*compras con tarjeta|compras con tarjeta[^.]*gasto por categoria/);
    expect(descripcion).toMatch(/balance[^.]*pago de (la )?tarjeta|pago de (la )?tarjeta[^.]*balance/);
  });
});
