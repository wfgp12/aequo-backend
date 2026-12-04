/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { construirConfigSwagger } from '../common/swagger.js';

// Paquete 4.2.2: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber qué debe
// existir. Los controladores del módulo se descubren, así esta prueba falla por lo que falta y no por un import.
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
  parameters?: Array<{ in?: string; name?: string }>;
  responses: Record<string, any>;
}

const CODIGOS = ['SIN_META', 'GASTOS_SUPERAN_INGRESO', 'META_EN_RIESGO', 'CATEGORIA_DISPARADA', 'META_CUBIERTA'];

describe('Swagger de GET /ahorro/recomendaciones (RF-46, 4.2.2)', () => {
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

  const operacion = () => documento.paths['/ahorro/recomendaciones']?.get as Operacion | undefined;
  /** El esquema, siguiendo su `$ref` (directo o dentro de `allOf`) si lo tiene. */
  const resolver = (esquema: any): any => {
    const ref: string | undefined = esquema?.$ref ?? esquema?.allOf?.[0]?.$ref;
    return ref ? (documento.components?.schemas as any)?.[ref.split('/').pop() ?? ''] : esquema;
  };
  const respuesta200 = () => resolver(operacion()?.responses['200']?.content?.['application/json']?.schema);
  const recomendacion = () => resolver(respuesta200()?.properties?.recomendaciones?.items);
  const documentado = (campo: { description?: string; example?: unknown } | undefined, nombre: string) => {
    expect(campo?.description?.trim(), `${nombre}: sin descripción`).toBeTruthy();
    expect(campo?.example, `${nombre}: sin ejemplo`).toBeDefined();
  };

  it('CA-RF46-61 documenta la ruta con la etiqueta ahorro, una descripción detallada y sus respuestas', () => {
    const op = operacion();

    expect(op, 'GET /ahorro/recomendaciones no está documentado').toBeDefined();
    expect(op?.tags).toContain('ahorro');
    expect(op?.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining(['200', '400', '401', '500']));
  });

  it('CA-RF46-61 documenta el parámetro mes y el header X-Zona-Horaria', () => {
    const parametros = operacion()?.parameters ?? [];

    expect(parametros.some((p) => p.in === 'query' && p.name === 'mes')).toBe(true);
    expect(parametros.some((p) => p.in === 'header' && p.name === 'X-Zona-Horaria')).toBe(true);
    expect(parametros.some((p) => p.in === 'header' && p.name === 'Idempotency-Key')).toBe(false);
  });

  it('CA-RF46-61 la descripción explica de dónde salen las cifras, el umbral y la lista vacía', () => {
    const descripcion = operacion()?.description ?? '';

    expect(descripcion).toContain('/ahorro/progreso');
    expect(descripcion).toContain('/reportes/categorias');
    expect(descripcion).toContain('ADR-014');
    expect(descripcion).toContain('30 %');
    expect(descripcion).toMatch(/mes anterior/i);
    expect(descripcion).toMatch(/\[\]|vacía/i);
    for (const codigo of CODIGOS) expect(descripcion, `la descripción no menciona ${codigo}`).toContain(codigo);
  });

  it('CA-RF46-61 la respuesta documenta periodo y recomendaciones con descripción y ejemplo', () => {
    const esquema = respuesta200();

    expect(Object.keys(esquema?.properties ?? {}).sort()).toEqual(['periodo', 'recomendaciones']);
    documentado(esquema?.properties?.periodo, 'periodo');
    expect(esquema?.properties?.recomendaciones?.type).toBe('array');
    expect(esquema?.properties?.recomendaciones?.description?.trim()).toBeTruthy();
  });

  it('CA-RF46-61 cada recomendación documenta codigo, mensaje y datos con descripción y ejemplo', () => {
    const esquema = recomendacion();

    expect(Object.keys(esquema?.properties ?? {}).sort()).toEqual(['codigo', 'datos', 'mensaje']);
    for (const nombre of ['codigo', 'mensaje', 'datos']) documentado(esquema?.properties?.[nombre], nombre);
  });

  it('CA-RF46-61 codigo documenta los cinco valores de CodigoRecomendacion', () => {
    const codigo = recomendacion()?.properties?.codigo;
    const valores: string[] = codigo?.enum ?? resolver(codigo)?.enum ?? [];

    expect([...valores].sort()).toEqual([...CODIGOS].sort());
  });

  // Paquete 3.1.5 (amplía CA-RF46-61): el gasto por categoría incluye las compras con tarjeta.
  const plano = (texto: string | undefined) =>
    (texto ?? '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();

  it('CA-RF46-75 la descripción del endpoint dice que el gasto por categoría incluye las compras con tarjeta', () => {
    const descripcion = plano(operacion()?.description);

    expect(descripcion).toContain('compras con tarjeta');
    expect(descripcion).toMatch(/avances?/);
    expect(descripcion).toContain('valor completo');
    expect(descripcion).toContain('/reportes/categorias');
    // Las compras no cambian el ahorro del mes (no son egresos hasta que se paga la tarjeta).
    expect(descripcion).toMatch(/compras[^.]*(no (cambian|afectan|modifican|restan)|sin (cambiar|afectar))[^.]*ahorrodelmes|ahorrodelmes[^.]*compras[^.]*(no|sin)/);
    // La frase vieja («No incluye ... compras con tarjeta») ya no vale.
    expect(descripcion).not.toMatch(/no incluye[^.]*compras con tarjeta/);
  });

  it('CA-RF46-75 la etiqueta ahorro recoge que el gasto por categoría incluye las compras con tarjeta', () => {
    const etiqueta = plano(documento.tags?.find((t) => t.name === 'ahorro')?.description);

    expect(etiqueta).toContain('compras con tarjeta');
    expect(etiqueta).toMatch(/gasto por categoria[^.]*compras con tarjeta|compras con tarjeta[^.]*gasto por categoria/);
  });
});
