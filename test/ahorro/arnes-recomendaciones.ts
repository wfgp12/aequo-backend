import type { EntornoProgreso } from './arnes-progreso.js';
import { USUARIO_ID } from './arnes-progreso.js';

/**
 * Ayudas de las pruebas de `GET /ahorro/recomendaciones` (paquete 4.2.2). El arnés es el del progreso
 * (`usarEntornoProgreso({ conErrores: true })`: aplicación real con guard de sesión, ValidationPipe estricto y formato
 * estándar de errores, y MongoDB en memoria); aquí solo se agrega la siembra del «mes base» con categorías. Vive en test/.
 */

/** Una recomendación como la devuelve la API. */
export interface RecomendacionHttp {
  codigo: string;
  mensaje: string;
  datos: Record<string, any>;
}

/** Los códigos de la lista, en el orden en que llegan. */
export const codigosDe = (body: { recomendaciones: RecomendacionHttp[] }) => body.recomendaciones.map((r) => r.codigo);

/** La recomendación con ese código (o `undefined`). */
export const recomendacion = (body: { recomendaciones: RecomendacionHttp[] }, codigo: string) =>
  body.recomendaciones.find((r) => r.codigo === codigo);

/**
 * El «mes base» de 4.2.2: el de 4.3.1 (2026-11, ingreso propio 3.000.000, egresos 2.700.000, ahorro del mes 300.000)
 * con el arriendo (1.200.000) en la categoría personal `Arriendo` y el mercado (600.000) en la categoría `Mercado`.
 * Octubre de 2026 queda sin movimientos. Devuelve los ids de las dos categorías.
 */
export function sembrarMesBaseConCategorias(entorno: EntornoProgreso, usuarioId = USUARIO_ID) {
  const arriendo = entorno.categoria('Arriendo', usuarioId);
  const mercado = entorno.categoria('Mercado', usuarioId);
  entorno.ingreso('2026-11-01', 2_800_000, usuarioId);
  entorno.ingreso('2026-11-15', 200_000, usuarioId);
  entorno.dineroRecibido('2026-11-08', 500_000, usuarioId);
  entorno.egresoEn(arriendo, '2026-11-03', 1_200_000, usuarioId);
  entorno.egresoEn(mercado, '2026-11-10', 600_000, usuarioId);
  entorno.pagoTarjeta('2026-11-20', 700_000, usuarioId);
  entorno.abonoDeuda('2026-11-22', 200_000, usuarioId);
  return { arriendo, mercado };
}

export const MENSAJE_SIN_META =
  'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.';
