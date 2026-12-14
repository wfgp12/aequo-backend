import { once } from 'node:events';
import type request from 'supertest';
import type { InMemoryCollection, Operation } from '../common/in-memory-collection.js';
import type { DebtsEnvironment } from './debts-harness.js';

/** Vueltas del bucle de eventos sin ninguna operación en la base para dar a una petición por detenida (esperando). */
const IDLE_TURNS = 100;
const MAX_TURNS = 5000;

const turn = () => new Promise<void>((resolve) => setImmediate(resolve));

/**
 * Envía la petición y espera a que llegue al servidor, o a que termine si falla antes de llegar. `finished` pasa a
 * `true` cuando hay respuesta (o error).
 */
export async function launch(e: Pick<DebtsEnvironment, 'app'>, req: () => request.Test) {
  const arrival = once(e.app.getHttpServer(), 'request');
  let finished = false;
  // `then` es lo que envía una petición de supertest.
  const response = req()
    .then((r) => r)
    .finally(() => (finished = true));
  // Si falla más tarde, el error sale al esperar `response`; mientras tanto no cuenta como rechazo sin atender.
  response.catch(() => undefined);
  await Promise.race([arrival, response]);
  return {
    response,
    get finished() {
      return finished;
    },
  };
}

/** Cede el turno hasta que `done` sea cierto o la base lleve un rato sin operaciones (nadie avanza). */
export async function waitUntil(operations: () => number, done: () => boolean) {
  for (let total = 0, idle = 0; !done() && idle < IDLE_TURNS && total < MAX_TURNS; total++) {
    const before = operations();
    await turn();
    idle = operations() === before ? idle + 1 : 0;
  }
}

/**
 * Cruza dos peticiones de forma determinista y sin esperas por tiempo: detiene `first` justo antes de su primera
 * `operation` sobre `collection`, lanza `second` y suelta `first` cuando `second` ya respondió o ya no avanza en la
 * base (está esperando a la primera). Así sirve tanto si se atienden entrelazadas como si se atienden en fila.
 */
export async function cross(
  e: DebtsEnvironment,
  point: { collection: InMemoryCollection; operation: Operation },
  first: () => request.Test,
  second: () => request.Test,
) {
  const [firstResponse, secondResponse] = await crossMany(e, point, first, [second]);
  return [firstResponse, secondResponse] as const;
}

/**
 * Como `cross`, pero con varias peticiones mientras la primera está detenida: se lanzan en el orden dado (cada una
 * llega al servidor antes de lanzar la siguiente) y la primera se suelta cuando todas respondieron o ya no avanzan.
 * Devuelve las respuestas de la primera y luego las de cada una de `others`, en ese orden.
 */
export async function crossMany(
  e: Pick<DebtsEnvironment, 'app'>,
  point: { collection: InMemoryCollection; operation: Operation },
  first: () => request.Test,
  others: (() => request.Test)[],
  // Las colecciones cuyas operaciones se observan; por defecto, las de deudas.
  collections: InMemoryCollection[] = [(e as DebtsEnvironment).debts, (e as DebtsEnvironment).transactions],
) {
  let operations = 0;
  let stopped = false;
  let release!: () => void;
  let notify!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const atPoint = new Promise<void>((resolve) => (notify = resolve));
  for (const collection of collections) {
    collection.onOperation = async (operation) => {
      operations++;
      if (stopped || collection !== point.collection || operation !== point.operation) return;
      stopped = true;
      notify();
      await gate;
    };
  }

  // `then` es lo que envía una petición de supertest.
  const firstResponse = first().then((r) => r);
  await Promise.race([atPoint, firstResponse]);

  const launched: Awaited<ReturnType<typeof launch>>[] = [];
  try {
    for (const other of others) launched.push(await launch(e, other));
    await waitUntil(
      () => operations,
      () => launched.every((l) => l.finished),
    );
  } finally {
    // También si una de las otras falla: la primera no puede quedar detenida.
    release();
  }

  const responses = await Promise.all([firstResponse, ...launched.map((l) => l.response)]);
  // Si la primera nunca pasa por ese punto, la prueba no estaría cruzando nada: que se note.
  expect(stopped, 'la primera petición no pasó por el punto de cruce').toBe(true);
  return responses;
}

/** Una parada de `stopAt`: `reached` se cumple cuando la operación se detiene; `release` la deja seguir. */
export interface Stop {
  reached: Promise<void>;
  readonly happened: boolean;
  release(): void;
}

/**
 * Detiene, justo antes de ejecutarse, cada vez indicada de `operation` sobre `collection` (1 = la primera desde que se
 * llama). Sirve cuando hay que detener más de una petición, o una que no es la primera en llegar. `operations` cuenta
 * todas las de deudas y transacciones, para `waitUntil`; `releaseAll` va en un `finally` para no dejar nada detenido.
 */
export function stopAt(
  e: DebtsEnvironment,
  point: { collection: InMemoryCollection; operation: Operation },
  times: number[],
) {
  let operations = 0;
  let seen = 0;
  const stops = times.map(() => {
    let notify!: () => void;
    let release!: () => void;
    let happened = false;
    const reached = new Promise<void>((resolve) => (notify = resolve));
    const gate = new Promise<void>((resolve) => (release = resolve));
    return {
      reached,
      release,
      get happened() {
        return happened;
      },
      async stop() {
        happened = true;
        notify();
        await gate;
      },
    };
  });
  for (const collection of [e.debts, e.transactions]) {
    collection.onOperation = async (operation) => {
      operations++;
      if (collection !== point.collection || operation !== point.operation) return;
      const index = times.indexOf(++seen);
      if (index >= 0) await stops[index].stop();
    };
  }
  return {
    stops: stops as Stop[],
    operations: () => operations,
    releaseAll: () => stops.forEach((s) => s.release()),
  };
}
