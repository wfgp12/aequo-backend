/// <reference types="vite/client" />
import { type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import { construirConfigSwagger } from './swagger.js';

// Paquete 8.3.8: Swagger documenta `code` y `action` en cada respuesta de error y la descripción general, el catálogo.
const modulos = import.meta.glob('../**/*.controller.ts', { eager: true }) as Record<string, Record<string, unknown>>;
const controladores = Object.values(modulos)
  .flatMap((exportado) => Object.values(exportado))
  .filter(
    (valor): valor is new (...args: never[]) => unknown =>
      typeof valor === 'function' && Reflect.getMetadata('path', valor) !== undefined,
  );

const CATALOGO = [
  'VALIDACION',
  'SESION_INVALIDA',
  'TOKEN_GOOGLE_INVALIDO',
  'RUTA_NO_ENCONTRADA',
  'ERROR_HTTP',
  'ERROR_INTERNO',
  'CATEGORIA_NO_ENCONTRADA',
  'TRANSACCION_NO_ENCONTRADA',
  'META_NO_ENCONTRADA',
  'TARJETA_NO_ENCONTRADA',
  'CARGO_NO_ENCONTRADO',
  'COMPRA_NO_ENCONTRADA',
  'PAGO_NO_ENCONTRADO',
  'DEUDA_NO_ENCONTRADA',
  'PRESTAMO_NO_ENCONTRADO',
  'CATEGORIA_PREDETERMINADA',
  'CATEGORIA_DUPLICADA',
  'META_DUPLICADA',
  'META_CON_AHORRO',
  'TARJETA_DUPLICADA',
  'TARJETA_CON_COMPRAS',
  'TARJETA_CON_PAGOS',
  'TRANSACCION_DE_OTRO_MODULO',
  'DEUDA_INTERES_DISTINTO',
  'DEUDA_REGISTRO_SIMULTANEO',
  'DEUDA_CON_ABONOS',
  'ABONO_NO_ENCONTRADO',
  'ABONO_EXCEDE_SALDO',
  'DEUDA_SALDADA',
  'DEUDA_ACTIVA_EXISTENTE',
  'IDEMPOTENCIA_EN_PROCESO',
  'IDEMPOTENCIA_CLAVE_REUTILIZADA',
];

type Esquema = {
  $ref?: string;
  required?: string[];
  properties?: Record<string, { description?: string; example?: unknown }>;
};

describe('Swagger de las respuestas de error', () => {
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

  /** Lo que le falta al esquema de una respuesta de error. */
  const faltantes = (respuesta: { content?: Record<string, { schema?: Esquema }> }): string[] => {
    let esquema = respuesta.content?.['application/json']?.schema;
    if (esquema?.$ref) esquema = documento.components?.schemas?.[esquema.$ref.split('/').pop() ?? ''] as Esquema;
    if (!esquema?.properties) return ['el esquema'];
    const { properties, required = [] } = esquema;
    const faltan = ['statusCode', 'error', 'message', 'code', 'action'].filter((nombre) => !properties[nombre]);
    for (const nombre of ['code', 'action']) {
      const propiedad = properties[nombre];
      if (propiedad && !propiedad.description?.trim()) faltan.push(`description de ${nombre}`);
      if (propiedad && propiedad.example === undefined) faltan.push(`example de ${nombre}`);
    }
    if (properties.code && !required.includes('code')) faltan.push('code obligatorio');
    if (required.includes('action')) faltan.push('action opcional');
    return faltan;
  };

  it('CA-ERR-11 cada respuesta de error documenta statusCode, error, message, code y action', () => {
    const errores = Object.entries(documento.paths).flatMap(([ruta, metodos]) =>
      Object.entries(metodos).flatMap(([metodo, operacion]) =>
        Object.entries((operacion as { responses: Record<string, object> }).responses)
          .filter(([codigo]) => !codigo.startsWith('2'))
          .map(([codigo, respuesta]) => ({ nombre: `${metodo.toUpperCase()} ${ruta} ${codigo}`, respuesta })),
      ),
    );

    expect(errores.length).toBeGreaterThan(0);
    const incompletas = errores
      .map(({ nombre, respuesta }) => ({ nombre, faltan: faltantes(respuesta) }))
      .filter(({ faltan }) => faltan.length > 0)
      .map(({ nombre, faltan }) => `${nombre}: ${faltan.join(', ')}`);
    expect(incompletas).toEqual([]);
  });

  it.each(['code', 'action', ...CATALOGO])('CA-ERR-12 la descripción general menciona %s', (texto) => {
    expect(documento.info.description).toMatch(new RegExp(`\\b${texto}\\b`));
  });

  const lineasDeLaDescripcion = () => (documento.info.description ?? '').split('\n');

  it('CA-ERR-14 la garantía de «sin detalles del fallo» cubre todo 5xx', () => {
    const garantias = lineasDeLaDescripcion().filter((linea) => /detalles del fallo/i.test(linea));

    expect(garantias.length).toBeGreaterThan(0);
    for (const garantia of garantias) expect(garantia).toContain('5xx');
  });

  it('CA-ERR-14 el 401 se afirma de las rutas protegidas que existen y una que no existe es 404', () => {
    const convencion = lineasDeLaDescripcion().find((linea) => linea.includes('Todas las rutas exigen sesión'));

    expect(convencion).toMatch(/protegidas[^.]*exist/i);
    expect(convencion).toContain('401');
    expect(convencion).toContain('404');
    expect(convencion).toContain('RUTA_NO_ENCONTRADA');
  });

  it('CA-ERR-14 la convención de zona horaria nombra todos los endpoints que aceptan X-Zona-Horaria', () => {
    type Operacion = { parameters?: Array<{ in: string; name: string }> };
    const conZona = Object.entries(documento.paths)
      .flatMap(([ruta, metodos]) =>
        Object.entries(metodos as Record<string, Operacion>)
          .filter(([, op]) => op.parameters?.some((p) => p.in === 'header' && p.name === 'X-Zona-Horaria'))
          .map(([metodo]) => `${metodo.toUpperCase()} ${ruta}`),
      )
      .sort();
    expect(conZona).toEqual([
      'DELETE /deudas/{deudaId}/abonos/{abonoId}',
      'GET /ahorro/progreso',
      'GET /ahorro/recomendaciones',
      'GET /deudas',
      'GET /reportes/categorias',
      'GET /reportes/periodo',
      'GET /tarjetas/{tarjetaId}/proyeccion',
      'POST /deudas/{deudaId}/abonos',
      'POST /tarjetas/{tarjetaId}/avances',
      'POST /tarjetas/{tarjetaId}/compras',
      'POST /tarjetas/{tarjetaId}/pagos',
    ]);

    const convenciones = (documento.info.description ?? '').split('## Convenciones')[1] ?? '';
    const zona = convenciones.split(/\n(?=- )/).find((punto) => punto.includes('Zona horaria')) ?? '';
    // Basta el último tramo de cada ruta que no sea un parámetro: la descripción puede abreviar (`…/avances`, `…/abonos`).
    const ultimoTramo = (endpoint: string) =>
      `/${endpoint
        .split('/')
        .filter((tramo) => !tramo.startsWith('{'))
        .pop()}`;
    const sinNombrar = conZona.filter((endpoint) => !zona.includes(ultimoTramo(endpoint)));

    expect(sinNombrar).toEqual([]);
    for (const dato of [/mes actual/, /fecha/, /interés/, /UTC/, /400/]) expect(zona).toMatch(dato);
  });
});
