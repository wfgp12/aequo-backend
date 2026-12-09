import { once } from 'node:events';
import type request from 'supertest';
import type {
  ColeccionEnMemoria,
  Operacion,
} from '../comun/coleccion-memoria.js';
import type { EntornoDeudas } from './arnes-deudas.js';

/** Vueltas del bucle de eventos sin ninguna operación en la base para dar a una petición por detenida (esperando). */
const VUELTAS_QUIETAS = 100;
const VUELTAS_MAXIMAS = 5000;

const vuelta = () => new Promise<void>((resolver) => setImmediate(resolver));

/**
 * Envía la petición y espera a que llegue al servidor, o a que termine si falla antes de llegar. `termino` pasa a
 * `true` cuando hay respuesta (o error).
 */
export async function lanzar(e: EntornoDeudas, peticion: () => request.Test) {
  const llegada = once(e.app.getHttpServer(), 'request');
  let termino = false;
  // `then` es lo que envía una petición de supertest.
  const respuesta = peticion()
    .then((r) => r)
    .finally(() => (termino = true));
  // Si falla más tarde, el error sale al esperar `respuesta`; mientras tanto no cuenta como rechazo sin atender.
  respuesta.catch(() => undefined);
  await Promise.race([llegada, respuesta]);
  return {
    respuesta,
    get termino() {
      return termino;
    },
  };
}

/** Cede el turno hasta que `listo` sea cierto o la base lleve un rato sin operaciones (nadie avanza). */
export async function esperarHasta(
  operaciones: () => number,
  listo: () => boolean,
) {
  for (
    let total = 0, quietas = 0;
    !listo() && quietas < VUELTAS_QUIETAS && total < VUELTAS_MAXIMAS;
    total++
  ) {
    const antes = operaciones();
    await vuelta();
    quietas = operaciones() === antes ? quietas + 1 : 0;
  }
}

/**
 * Cruza dos peticiones de forma determinista y sin esperas por tiempo: detiene `primera` justo antes de su primera
 * `operacion` sobre `coleccion`, lanza `segunda` y suelta `primera` cuando `segunda` ya respondió o ya no avanza en la
 * base (está esperando a la primera). Así sirve tanto si se atienden entrelazadas como si se atienden en fila.
 */
export async function cruzar(
  e: EntornoDeudas,
  punto: { coleccion: ColeccionEnMemoria; operacion: Operacion },
  primera: () => request.Test,
  segunda: () => request.Test,
) {
  const [respuestaPrimera, respuestaSegunda] = await cruzarVarias(
    e,
    punto,
    primera,
    [segunda],
  );
  return [respuestaPrimera, respuestaSegunda] as const;
}

/**
 * Como `cruzar`, pero con varias peticiones mientras la primera está detenida: se lanzan en el orden dado (cada una
 * llega al servidor antes de lanzar la siguiente) y la primera se suelta cuando todas respondieron o ya no avanzan.
 * Devuelve las respuestas de la primera y luego las de cada una de `segundas`, en ese orden.
 */
export async function cruzarVarias(
  e: EntornoDeudas,
  punto: { coleccion: ColeccionEnMemoria; operacion: Operacion },
  primera: () => request.Test,
  segundas: (() => request.Test)[],
) {
  let operaciones = 0;
  let detenida = false;
  let soltar!: () => void;
  let avisar!: () => void;
  const compuerta = new Promise<void>((resolver) => (soltar = resolver));
  const enElPunto = new Promise<void>((resolver) => (avisar = resolver));
  for (const coleccion of [e.deudas, e.transacciones]) {
    coleccion.alOperar = async (operacion) => {
      operaciones++;
      if (
        detenida ||
        coleccion !== punto.coleccion ||
        operacion !== punto.operacion
      )
        return;
      detenida = true;
      avisar();
      await compuerta;
    };
  }

  // `then` es lo que envía una petición de supertest.
  const respuestaPrimera = primera().then((r) => r);
  await Promise.race([enElPunto, respuestaPrimera]);

  const lanzadas: Awaited<ReturnType<typeof lanzar>>[] = [];
  try {
    for (const segunda of segundas) lanzadas.push(await lanzar(e, segunda));
    await esperarHasta(
      () => operaciones,
      () => lanzadas.every((lanzada) => lanzada.termino),
    );
  } finally {
    // También si una de las otras falla: la primera no puede quedar detenida.
    soltar();
  }

  const respuestas = await Promise.all([
    respuestaPrimera,
    ...lanzadas.map((lanzada) => lanzada.respuesta),
  ]);
  // Si la primera nunca pasa por ese punto, la prueba no estaría cruzando nada: que se note.
  expect(detenida, 'la primera petición no pasó por el punto de cruce').toBe(
    true,
  );
  return respuestas;
}

/** Una parada de `detenerEn`: `llego` se cumple cuando la operación se detiene; `soltar` la deja seguir. */
export interface Parada {
  llego: Promise<void>;
  readonly ocurrio: boolean;
  soltar(): void;
}

/**
 * Detiene, justo antes de ejecutarse, cada vez indicada de `operacion` sobre `coleccion` (1 = la primera desde que se
 * llama). Sirve cuando hay que detener más de una petición, o una que no es la primera en llegar. `operaciones` cuenta
 * todas las de deudas y transacciones, para `esperarHasta`; `soltarTodas` va en un `finally` para no dejar nada detenido.
 */
export function detenerEn(
  e: EntornoDeudas,
  punto: { coleccion: ColeccionEnMemoria; operacion: Operacion },
  veces: number[],
) {
  let operaciones = 0;
  let vistas = 0;
  const paradas = veces.map(() => {
    let avisar!: () => void;
    let soltar!: () => void;
    let ocurrio = false;
    const llego = new Promise<void>((resolver) => (avisar = resolver));
    const compuerta = new Promise<void>((resolver) => (soltar = resolver));
    return {
      llego,
      soltar,
      get ocurrio() {
        return ocurrio;
      },
      async detener() {
        ocurrio = true;
        avisar();
        await compuerta;
      },
    };
  });
  for (const coleccion of [e.deudas, e.transacciones]) {
    coleccion.alOperar = async (operacion) => {
      operaciones++;
      if (coleccion !== punto.coleccion || operacion !== punto.operacion)
        return;
      const indice = veces.indexOf(++vistas);
      if (indice >= 0) await paradas[indice].detener();
    };
  }
  return {
    paradas: paradas as Parada[],
    operaciones: () => operaciones,
    soltarTodas: () => paradas.forEach((parada) => parada.soltar()),
  };
}
