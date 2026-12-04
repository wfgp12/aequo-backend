import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { AhorroModule } from '../../src/ahorro/ahorro.module.js';
import { MetaAhorro } from '../../src/ahorro/meta-ahorro.schema.js';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Categoria } from '../../src/categorias/categoria.schema.js';
import { ErroresModule } from '../../src/common/errores.module.js';
import { crearValidationPipe } from '../../src/common/validation-pipe.js';
import { Idempotencia } from '../../src/idempotencia/idempotencia.schema.js';
import { ReportesModule } from '../../src/reportes/reportes.module.js';
import { Transaccion } from '../../src/transacciones/transaccion.schema.js';
import { TransaccionesModule } from '../../src/transacciones/transacciones.module.js';
import { Usuario } from '../../src/usuarios/usuario.schema.js';
import { ComprasEnMemoria } from '../tarjetas/colecciones-compras.js';
import {
  IdempotenciasEnMemoria,
  MetasEnMemoria,
  OTRO_USUARIO_ID,
  SECRETO_JWT,
  USUARIO_ID,
  type DatosDeMeta,
} from './arnes-metas.js';
import { agregacion, CategoriasEnMemoria, dia, type Doc, TransaccionesEnMemoria } from './colecciones-memoria.js';

/**
 * Arnés de las pruebas de integración del progreso hacia la meta y del ahorro acumulado (paquete 4.3.1): la aplicación
 * real de Nest con el guard de sesión real, el ValidationPipe estricto y MongoDB reemplazado por colecciones en memoria
 * (metas, transacciones, categorías y claves de idempotencia). Incluye los módulos de ahorro, transacciones y reportes
 * para poder comparar el progreso con `GET /reportes/periodo` y editar metas por la API.
 *
 * Las colecciones de transacciones y categorías están en `colecciones-memoria.ts` (compartidas con `arnes-metas.ts`);
 * aquí las metas ganan además `aggregate`, para que el servicio pueda leer con `find` o con `aggregate`. Vive en test/
 * (no es producción).
 */

export { MENSAJES, OTRO_USUARIO_ID, SECRETO_JWT, USUARIO_ID } from './arnes-metas.js';
export { dia } from './colecciones-memoria.js';

const ObjectId = mongoose.Types.ObjectId;
export const TERCER_USUARIO_ID = '665f1c2e9b1d4a0012ab3500';

/** Las metas en memoria del arnés del CRUD, más `aggregate`. */
export class MetasConAgregacion extends MetasEnMemoria {
  aggregate(etapas: Doc[]) {
    return agregacion(this.registros, etapas);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación de prueba y atajos
// ---------------------------------------------------------------------------------------------------------------------


/** `toBeCloseTo` con 4 decimales por defecto: los montos conservan la precisión completa, pero el orden de las operaciones no importa. */
export const cerca = (actual: unknown, esperado: number, decimales = 4) => {
  expect(typeof actual).toBe('number');
  expect(actual as number).toBeCloseTo(esperado, decimales);
};

export interface OpcionesDePeticion {
  /** `null` = sin sesión; por defecto, la del usuario A. */
  token?: string | null;
  /** Valor del header `X-Zona-Horaria`. */
  zona?: string;
}

export interface EntornoProgreso {
  app: INestApplication;
  metas: MetasConAgregacion;
  transacciones: TransaccionesEnMemoria;
  /** Categorías en memoria: las generales («Otros») y las que agregue la prueba. */
  categorias: CategoriasEnMemoria;
  /** Compras con tarjeta en memoria (`comprascredito`), para comprobar que no cambian el gasto por categoría. */
  compras: ComprasEnMemoria;
  /** Token del usuario A (USUARIO_ID). Se vuelve a emitir con `hoyEs`. */
  token: string;
  /** Token del usuario B (OTRO_USUARIO_ID). */
  tokenOtro: string;
  /** Emite un token para cualquier usuario. */
  tokenDe(usuarioId: string): string;
  /** `GET /ahorro/progreso` con la query opcional (`'mes=2026-11'`). */
  progreso(consulta?: string, opciones?: OpcionesDePeticion): request.Test;
  /** `GET /ahorro/acumulado` con la query opcional (`'hasta=2026-09'`). */
  acumulado(consulta?: string, opciones?: OpcionesDePeticion): request.Test;
  /** `GET /ahorro/recomendaciones` con la query opcional (`'mes=2026-11'`). */
  recomendaciones(consulta?: string, opciones?: OpcionesDePeticion): request.Test;
  /** `GET /reportes/categorias` con la query opcional. */
  reporteCategorias(consulta?: string, opciones?: OpcionesDePeticion): request.Test;
  /** `GET /reportes/periodo` con la query opcional. */
  reporte(consulta?: string, opciones?: OpcionesDePeticion): request.Test;
  /** `PATCH /ahorro/metas/:id`. */
  editarMeta(id: string, cuerpo: unknown, opciones?: OpcionesDePeticion): request.Test;
  /** `DELETE /ahorro/metas/:id`. */
  eliminarMeta(id: string, opciones?: OpcionesDePeticion): request.Test;
  /** Inserta una meta directo en la base y devuelve su id. */
  sembrarMeta(datos?: DatosDeMeta, usuarioId?: string): Promise<string>;
  /** El documento guardado de la meta con ese id. */
  metaGuardada(id: string): Doc | undefined;
  /** Fija "hoy" (solo `Date`) y vuelve a emitir las sesiones para que sean coherentes con el reloj simulado. */
  hoyEs(iso: string): void;
  ingreso(fecha: string, monto: number, usuarioId?: string): Doc;
  egreso(fecha: string, monto: number, usuarioId?: string): Doc;
  /** Egreso ordinario de una categoría (el id que devolvió `categoria`; un id inexistente simula una categoría que ya no se encuentra). */
  egresoEn(categoriaId: string, fecha: string, monto: number, usuarioId?: string): Doc;
  /** Agrega una categoría personal (`usuarioId` por defecto el del usuario A) y devuelve su id. */
  categoria(nombre: string, usuarioId?: string): string;
  /**
   * Inserta una compra con tarjeta `COMPRA` (campos reales del esquema `comprascredito`, 12 cuotas) en esa categoría (el
   * id que devolvió `categoria`; un id inexistente simula una categoría que ya no se encuentra). Es asíncrona: `await`.
   */
  compraEn(categoriaId: string, fecha: string, valor: number, usuarioId?: string): Promise<Doc>;
  /** Inserta un avance en efectivo: su compra `AVANCE` en la categoría de respaldo («Otros») y su transacción `DINERO_RECIBIDO`. Asíncrona. */
  avance(fecha: string, valor: number, usuarioId?: string): Promise<Doc>;
  pagoTarjeta(fecha: string, monto: number, usuarioId?: string): Doc;
  abonoDeuda(fecha: string, monto: number, usuarioId?: string): Doc;
  dineroRecibido(fecha: string, monto: number, usuarioId?: string): Doc;
  /** Siembra el "mes base" de los criterios (2026-11): ingreso propio 3.000.000, egresos 2.700.000, ahorro del mes 300.000. */
  sembrarMesBase(usuarioId?: string): void;
}

/**
 * Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`).
 * Con `conErrores`, la aplicación incluye `ErroresModule` y responde los errores con el formato estándar (`code`, `action`).
 */
export function usarEntornoProgreso({ conErrores = false } = {}): EntornoProgreso {
  const entorno = {} as EntornoProgreso;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', SECRETO_JWT);
    const metas = new MetasConAgregacion();
    const transacciones = new TransaccionesEnMemoria();
    const categorias = new CategoriasEnMemoria();
    const compras = new ComprasEnMemoria();
    const modulo = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        AhorroModule,
        TransaccionesModule,
        ReportesModule,
        ...(conErrores ? [ErroresModule] : []),
      ],
    })
      .overrideProvider(getModelToken(Usuario.name))
      .useValue({})
      .overrideProvider(getModelToken(MetaAhorro.name))
      .useValue(metas)
      .overrideProvider(getModelToken(Transaccion.name))
      .useValue(transacciones)
      // 5.2.3: CategoriasModule registra también el modelo CompraCredito (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CompraCredito'))
      .useValue(compras)
      .overrideProvider(getModelToken(Categoria.name))
      .useValue(categorias)
      .overrideProvider(getModelToken(Idempotencia.name))
      .useValue(new IdempotenciasEnMemoria())
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    const app = modulo.createNestApplication({ logger: false });
    app.useGlobalPipes(crearValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre. Si no, supertest levanta uno por petición y el primero que
    // termina lo cierra: con peticiones simultáneas, las demás se cortan (ECONNRESET en Linux; en Windows no se nota).
    await app.listen(0);

    const tokens = app.get(TokenService);
    const conSesion = (peticion: request.Test, { token, zona }: OpcionesDePeticion = {}) => {
      if (token !== null) peticion.set('Authorization', `Bearer ${token ?? entorno.token}`);
      if (zona !== undefined) peticion.set('X-Zona-Horaria', zona);
      return peticion;
    };
    const ruta = (base: string, consulta: string) => `${base}${consulta ? `?${consulta}` : ''}`;
    const movimiento = (usuarioId: string, fecha: string, monto: number, cambios: Doc) =>
      transacciones.agregar(usuarioId, { monto, fecha: dia(fecha), ...cambios });

    Object.assign(entorno, {
      app,
      metas,
      transacciones,
      categorias,
      compras,
      token: tokens.generar(USUARIO_ID),
      tokenOtro: tokens.generar(OTRO_USUARIO_ID),
      tokenDe: (usuarioId: string) => tokens.generar(usuarioId),
      progreso: (consulta = '', opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).get(ruta('/ahorro/progreso', consulta)), opciones),
      acumulado: (consulta = '', opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).get(ruta('/ahorro/acumulado', consulta)), opciones),
      recomendaciones: (consulta = '', opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).get(ruta('/ahorro/recomendaciones', consulta)), opciones),
      reporteCategorias: (consulta = '', opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).get(ruta('/reportes/categorias', consulta)), opciones),
      reporte: (consulta = '', opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).get(ruta('/reportes/periodo', consulta)), opciones),
      editarMeta: (id: string, cuerpo: unknown, opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).patch(`/ahorro/metas/${id}`), opciones).send(cuerpo as object),
      eliminarMeta: (id: string, opciones?: OpcionesDePeticion) =>
        conSesion(request(app.getHttpServer()).delete(`/ahorro/metas/${id}`), opciones),
      sembrarMeta: async (datos: DatosDeMeta = {}, usuarioId = USUARIO_ID) => {
        const { tipoMeta = 'PORCENTAJE', valorObjetivo = 20, periodo = '2026-11', ahorroReal } = datos;
        const meta = await metas.create({
          usuarioId,
          tipoMeta,
          valorObjetivo,
          periodo: new Date(`${periodo}-01T00:00:00Z`),
          ...(ahorroReal === undefined ? {} : { ahorroReal }),
        });
        return meta.id;
      },
      metaGuardada: (id: string) => metas.docs.find((registro) => String(registro._id) === id),
      hoyEs: (iso: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(iso));
        entorno.token = tokens.generar(USUARIO_ID);
        entorno.tokenOtro = tokens.generar(OTRO_USUARIO_ID);
      },
      ingreso: (fecha: string, monto: number, usuarioId = USUARIO_ID) =>
        movimiento(usuarioId, fecha, monto, { tipo: 'INGRESO' }),
      egreso: (fecha: string, monto: number, usuarioId = USUARIO_ID) =>
        movimiento(usuarioId, fecha, monto, { tipo: 'EGRESO' }),
      egresoEn: (categoriaId: string, fecha: string, monto: number, usuarioId = USUARIO_ID) =>
        movimiento(usuarioId, fecha, monto, { tipo: 'EGRESO', categoriaId: new ObjectId(categoriaId) }),
      categoria: (nombre: string, usuarioId = USUARIO_ID) => {
        const _id = new ObjectId();
        categorias.docs.push({ _id, usuarioId: new ObjectId(usuarioId), nombre, tipo: 'EGRESO', esPredeterminada: false });
        return _id.toString();
      },
      compraEn: (categoriaId: string, fecha: string, valor: number, usuarioId = USUARIO_ID) =>
        compras.create({
          usuarioId,
          tarjetaId: new ObjectId(),
          categoriaId: new ObjectId(categoriaId),
          tipo: 'COMPRA',
          descripcion: 'Compra con tarjeta',
          valor,
          cuotas: 12,
          fecha: dia(fecha),
          primerPago: dia(`${fecha.slice(0, 7)}-01`),
          tasaEAAplicada: 0.2921,
          cuotaUnicaSinInteres: false,
        }),
      avance: async (fecha: string, valor: number, usuarioId = USUARIO_ID) => {
        const transaccion = entorno.dineroRecibido(fecha, valor, usuarioId);
        return compras.create({
          usuarioId,
          tarjetaId: new ObjectId(),
          categoriaId: categorias.docs[0]._id,
          tipo: 'AVANCE',
          descripcion: 'Avance en efectivo',
          valor,
          cuotas: 6,
          fecha: dia(fecha),
          primerPago: dia(`${fecha.slice(0, 7)}-01`),
          tasaEAAplicada: 0.2921,
          cuotaUnicaSinInteres: false,
          transaccionId: transaccion._id,
        });
      },
      pagoTarjeta: (fecha: string, monto: number, usuarioId = USUARIO_ID) =>
        movimiento(usuarioId, fecha, monto, {
          tipo: 'EGRESO',
          metodoPago: 'TRANSFERENCIA',
          clasificacionFlujo: 'PAGO_TARJETA',
          tarjetaId: new ObjectId(),
        }),
      abonoDeuda: (fecha: string, monto: number, usuarioId = USUARIO_ID) =>
        movimiento(usuarioId, fecha, monto, {
          tipo: 'EGRESO',
          clasificacionFlujo: 'ABONO_DEUDA',
          deudaId: new ObjectId(),
        }),
      dineroRecibido: (fecha: string, monto: number, usuarioId = USUARIO_ID) =>
        movimiento(usuarioId, fecha, monto, {
          tipo: 'INGRESO',
          clasificacionFlujo: 'DINERO_RECIBIDO',
          deudaId: new ObjectId(),
        }),
      sembrarMesBase: (usuarioId = USUARIO_ID) => {
        entorno.ingreso('2026-11-01', 2_800_000, usuarioId);
        entorno.ingreso('2026-11-15', 200_000, usuarioId);
        entorno.dineroRecibido('2026-11-08', 500_000, usuarioId);
        entorno.egreso('2026-11-03', 1_200_000, usuarioId);
        entorno.egreso('2026-11-10', 600_000, usuarioId);
        entorno.pagoTarjeta('2026-11-20', 700_000, usuarioId);
        entorno.abonoDeuda('2026-11-22', 200_000, usuarioId);
      },
    });
  });

  afterEach(async () => {
    await entorno.app?.close();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  return entorno;
}
