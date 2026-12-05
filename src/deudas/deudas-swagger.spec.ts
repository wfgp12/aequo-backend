/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { construirConfigSwagger } from '../common/swagger.js';
import { ReportesController } from '../reportes/reportes.controller.js';

// Paquete 6.1.2: `src/common/swagger.spec.ts` revisa que lo que exista esté documentado, pero no puede saber qué debe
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
  responses: Record<string, unknown>;
}

describe('Swagger de las deudas y los préstamos', () => {
  let documento: OpenAPIObject;

  beforeAll(async () => {
    const modulo = await Test.createTestingModule({ controllers: [...controladores, ReportesController] })
      .useMocker(() => ({}))
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    await app.init();
    documento = SwaggerModule.createDocument(app, construirConfigSwagger());
    await app.close();
  });

  const operacion = (metodo: 'get' | 'post' | 'delete', ruta: string) =>
    documento.paths[ruta]?.[metodo] as Operacion | undefined;

  it.each([
    ['post', '/deudas/prestamos', ['201', '400', '401', '409', '422', '500']],
    ['get', '/deudas', ['200', '401', '500']],
    ['delete', '/deudas/{deudaId}/prestamos/{prestamoId}', ['204', '400', '401', '404', '409', '500']],
  ] as const)('CA-RF34-33 documenta %s %s con la etiqueta deudas y sus respuestas', (metodo, ruta, codigos) => {
    const op = operacion(metodo, ruta);

    expect(op, `${metodo.toUpperCase()} ${ruta} no está documentado`).toBeDefined();
    expect(op?.tags).toContain('deudas');
    expect(op?.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining([...codigos]));
  });

  it('CA-RF34-33 la etiqueta deudas tiene descripción general', () => {
    const etiqueta = documento.tags?.find((tag) => tag.name === 'deudas');

    expect(etiqueta?.description?.trim()).toBeTruthy();
  });

  it('CA-RF34-33 el POST documenta Idempotency-Key y los seis campos del cuerpo', () => {
    const op = operacion('post', '/deudas/prestamos') as (Operacion & { requestBody?: any }) | undefined;

    expect(op?.parameters?.some((p) => p.in === 'header' && p.name === 'Idempotency-Key')).toBe(true);
    const ref: string | undefined = op?.requestBody?.content?.['application/json']?.schema?.$ref;
    const esquema = documento.components?.schemas?.[ref?.split('/').pop() ?? ''] as
      | { properties?: Record<string, unknown> }
      | undefined;
    expect(Object.keys(esquema?.properties ?? {}).sort()).toEqual([
      'acreedor',
      'descripcion',
      'fecha',
      'monto',
      'tipoInteres',
      'valorInteres',
    ]);
  });

  it('CA-RF34-33 el GET documenta la respuesta como un objeto con el arreglo items', () => {
    const op = operacion('get', '/deudas') as { responses: Record<string, any> } | undefined;
    // El esquema puede ir en línea (como en los demás listados) o en un DTO propio.
    let esquema: any = op?.responses['200']?.content?.['application/json']?.schema;
    if (esquema?.$ref) esquema = documento.components?.schemas?.[esquema.$ref.split('/').pop()];

    expect(esquema?.properties?.items?.type).toBe('array');
  });

  /** El esquema, siguiendo su `$ref` si lo tiene. */
  const resolver = (esquema: any): any =>
    esquema?.$ref ? (documento.components?.schemas as any)?.[esquema.$ref.split('/').pop()] : esquema;
  const respuestaDelListado = () => {
    const op = operacion('get', '/deudas') as { responses: Record<string, any> } | undefined;
    return resolver(op?.responses['200']?.content?.['application/json']?.schema);
  };
  const documentado = (campo: { description?: string; example?: unknown } | undefined, nombre: string) => {
    expect(campo?.description?.trim(), `${nombre}: sin descripción`).toBeTruthy();
    expect(campo?.example, `${nombre}: sin ejemplo`).toBeDefined();
  };

  it('CA-RF38-08 el GET documenta el header X-Zona-Horaria y el 400', () => {
    const op = operacion('get', '/deudas');

    expect(op?.parameters?.some((p) => p.in === 'header' && p.name === 'X-Zona-Horaria')).toBe(true);
    expect(Object.keys(op?.responses ?? {})).toContain('400');
  });

  it('CA-RF38-08 el GET documenta totalAdeudado', () => {
    documentado(respuestaDelListado()?.properties?.totalAdeudado, 'totalAdeudado');
  });

  it.each(['prestado', 'intereses', 'abonado', 'saldo'])('CA-RF38-08 cada deuda del listado documenta %s', (nombre) => {
    const deuda = resolver(respuestaDelListado()?.properties?.items?.items);

    documentado(deuda?.properties?.[nombre], nombre);
  });

  // Paquete 6.2.1 (RF-37, RF-38): los endpoints de los abonos.
  const RUTA_ABONOS = '/deudas/{deudaId}/abonos';
  const RUTA_ABONO = '/deudas/{deudaId}/abonos/{abonoId}';
  const esquemaDe = (respuesta: any) => resolver(respuesta?.content?.['application/json']?.schema);
  const tieneHeader = (op: Operacion | undefined, nombre: string) =>
    op?.parameters?.some((p) => p.in === 'header' && p.name === nombre) ?? false;

  it.each([
    ['post', RUTA_ABONOS, ['201', '400', '401', '404', '409', '422', '500']],
    ['get', RUTA_ABONOS, ['200', '400', '401', '404', '500']],
    ['delete', RUTA_ABONO, ['204', '400', '401', '404', '409', '500']],
  ] as const)('CA-RF37-27 documenta %s %s con la etiqueta deudas y sus respuestas', (metodo, ruta, codigos) => {
    const op = operacion(metodo, ruta);

    expect(op, `${metodo.toUpperCase()} ${ruta} no está documentado`).toBeDefined();
    expect(op?.tags).toContain('deudas');
    expect(op?.description?.length ?? 0).toBeGreaterThanOrEqual(80);
    expect(Object.keys(op?.responses ?? {})).toEqual(expect.arrayContaining([...codigos]));
  });

  it('CA-RF37-27 el POST documenta Idempotency-Key, X-Zona-Horaria y los tres campos del cuerpo', () => {
    const op = operacion('post', RUTA_ABONOS) as (Operacion & { requestBody?: any }) | undefined;

    expect(tieneHeader(op, 'Idempotency-Key')).toBe(true);
    expect(tieneHeader(op, 'X-Zona-Horaria')).toBe(true);
    const esquema = resolver(op?.requestBody?.content?.['application/json']?.schema);
    expect(Object.keys(esquema?.properties ?? {}).sort()).toEqual(['descripcion', 'fecha', 'monto']);
    for (const campo of ['monto', 'fecha', 'descripcion']) documentado(esquema?.properties?.[campo], campo);
  });

  it('CA-RF37-27 el POST documenta la respuesta con abono y deuda, esta con las cifras', () => {
    const op = operacion('post', RUTA_ABONOS) as { responses: Record<string, any> } | undefined;
    const esquema = esquemaDe(op?.responses['201']);

    expect(Object.keys(esquema?.properties ?? {}).sort()).toEqual(['abono', 'deuda']);
    const abono = resolver(esquema?.properties?.abono);
    for (const campo of ['id', 'monto', 'fecha', 'descripcion', 'creadaEn']) {
      documentado(abono?.properties?.[campo], `abono.${campo}`);
    }
    const deuda = resolver(esquema?.properties?.deuda);
    for (const campo of ['saldada', 'prestado', 'intereses', 'abonado', 'saldo']) {
      documentado(deuda?.properties?.[campo], `deuda.${campo}`);
    }
  });

  it('CA-RF37-27 la descripción del POST explica la tolerancia de saldada, los efectos en el balance y que no hay edición', () => {
    const descripcion = operacion('post', RUTA_ABONOS)?.description ?? '';

    expect(descripcion).toMatch(/saldada/i);
    expect(descripcion).toMatch(/medio peso|0[,.]5/i);
    expect(descripcion).toMatch(/balance/i);
    expect(descripcion).toMatch(/edici[oó]n|edit/i);
  });

  it('CA-RF37-27 el DELETE documenta X-Zona-Horaria y el GET del historial no lo usa', () => {
    expect(tieneHeader(operacion('delete', RUTA_ABONO), 'X-Zona-Horaria')).toBe(true);
    expect(tieneHeader(operacion('get', RUTA_ABONOS), 'X-Zona-Horaria')).toBe(false);
  });

  it('CA-RF37-27 el GET documenta la respuesta como un objeto con el arreglo items de abonos', () => {
    const op = operacion('get', RUTA_ABONOS) as { responses: Record<string, any> } | undefined;
    const esquema = esquemaDe(op?.responses['200']);

    expect(esquema?.properties?.items?.type).toBe('array');
    const abono = resolver(esquema?.properties?.items?.items);
    for (const campo of ['id', 'monto', 'fecha', 'descripcion', 'creadaEn']) {
      documentado(abono?.properties?.[campo], `abono.${campo}`);
    }
  });

  it('CA-RF34-16 el resumen del periodo documenta dineroDisponible', () => {
    const esquema = documento.components?.schemas?.PeriodoRespuestaDto as {
      properties?: Record<string, { description?: string; example?: unknown }>;
    };
    const campo = esquema.properties?.dineroDisponible;

    expect(campo?.description?.trim()).toBeTruthy();
    expect(campo?.example).toBeDefined();
  });
});
