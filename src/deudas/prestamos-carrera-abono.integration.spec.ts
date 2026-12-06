import { randomUUID } from 'node:crypto';
import {
  type Doc,
  dia,
  MENSAJES,
  usarEntornoDeudas,
} from '../../test/deudas/arnes-deudas.js';
import { cruzar, cruzarVarias } from '../../test/deudas/cruzar-peticiones.js';

// Paquete 6.2.4 (RF-35): un préstamo al mismo acreedor que llega mientras un abono salda la deuda. El resultado debe ser
// el de alguna ejecución una detrás de otra y nunca una deuda `saldada` con saldo positivo (D2); el préstamo se compara
// con la deuda tal como está en su turno (D3). Se cruzan las peticiones con `cruzar` (patrón de CA-RF37-19 y 20).
describe('Préstamos y abonos a la vez sobre la misma deuda (integración)', () => {
  const e = usarEntornoDeudas();

  beforeEach(() => e.fijarHoy('2026-11-27T12:00:00Z'));

  /** Deuda de «Juan Pérez» con un préstamo de 500.000 del 2026-11-10 y sin abonos. */
  const deudaBase = async (datos: Doc = {}) => {
    const deudaId = await e.sembrarDeuda(datos);
    await e.sembrarPrestamo(deudaId, {
      monto: 500000,
      fecha: dia('2026-11-10'),
    });
    return deudaId;
  };
  const prestamoNuevo = (cambios: Record<string, unknown> = {}) =>
    e.prestamoBase({ monto: 200000, fecha: '2026-11-20', ...cambios });
  const abonoQueSalda = () =>
    e.abonoBase({ monto: 500000, fecha: '2026-11-25' });
  const clave = () => ({ clave: randomUUID() });
  const guardada = (deudaId: string) =>
    e.deudas.docs.find((deuda) => String(deuda._id) === deudaId) as Doc;

  /**
   * El abono (el primero) se detiene justo antes de marcar la deuda `saldada` y, mientras tanto, llegan los préstamos:
   * ya leyeron la deuda como activa y esperan su turno en la fila. Devuelve la respuesta del abono y las de los préstamos.
   */
  const abonoSaldaPrimero = (
    deudaId: string,
    prestamos: (() => ReturnType<typeof e.registrar>)[],
  ) =>
    cruzarVarias(
      e,
      { coleccion: e.deudas, operacion: 'actualizar' },
      () => e.abonar(deudaId, abonoQueSalda(), clave()),
      prestamos,
    );

  /** Ninguna deuda queda `saldada` con saldo positivo y ninguna transacción apunta a una deuda que no existe. */
  const estadoCoherente = async () => {
    const { body } = await e.listar();
    for (const deuda of body.items)
      if (deuda.saldada) expect(deuda.saldo).toBeLessThan(0.5);
    const ids = new Set(e.deudas.docs.map((deuda) => String(deuda._id)));
    for (const t of e.transacciones.docs)
      expect(ids.has(String(t.deudaId))).toBe(true);
    return body;
  };

  describe('CA-RF35-07 el abono salda primero y el préstamo ya había leído la deuda activa', () => {
    it('CA-RF35-07 el préstamo abre una deuda nueva y la saldada queda como historial', async () => {
      const deudaId = await deudaBase();

      const [abono, prestamo] = await abonoSaldaPrimero(deudaId, [
        () => e.registrar(prestamoNuevo(), clave()),
      ]);

      expect(abono.status).toBe(201);
      expect(abono.body.deuda.saldo).toBeCloseTo(0, 6);
      expect(abono.body.deuda.saldada).toBe(true);
      expect(prestamo.status).toBe(201);
      expect(prestamo.body.deudaCreada).toBe(true);
      expect(prestamo.body.deuda.id).not.toBe(deudaId);
      expect(prestamo.body.deuda.saldada).toBe(false);

      const body = await estadoCoherente();
      expect(body.items).toHaveLength(2);
      const vieja = body.items.find((deuda: Doc) => deuda.id === deudaId);
      const nueva = body.items.find(
        (deuda: Doc) => deuda.id === prestamo.body.deuda.id,
      );
      expect(vieja).toMatchObject({
        saldada: true,
        prestado: 500000,
        abonado: 500000,
      });
      expect(vieja.saldo).toBeCloseTo(0, 6);
      expect(nueva).toMatchObject({
        saldada: false,
        prestado: 200000,
        saldo: 200000,
      });
      expect(nueva.prestamos.map((p: Doc) => p.id)).toEqual([
        prestamo.body.prestamo.id,
      ]);
      expect(vieja.prestamos).toHaveLength(1);
      expect(body.totalAdeudado).toBe(200000);
    });

    it('CA-RF35-07 tras la carrera, eliminar el abono de la saldada responde 409 DEUDA_ACTIVA_EXISTENTE y nada cambia', async () => {
      const deudaId = await deudaBase();
      const [abono] = await abonoSaldaPrimero(deudaId, [
        () => e.registrar(prestamoNuevo(), clave()),
      ]);
      const antes = e.foto();

      const { status, body } = await e.eliminarAbono(
        deudaId,
        abono.body.abono.id,
      );

      expect(status).toBe(409);
      expect(body).toMatchObject({ message: MENSAJES.deudaActivaExistente });
      expect(e.foto()).toEqual(antes);
      expect(guardada(deudaId).saldada).toBe(true);
    });

    it('CA-RF35-07 si falla guardar el préstamo que abre la deuda nueva, responde 500, no queda la deuda nueva y la saldada no cambia', async () => {
      const deudaId = await deudaBase();

      const [abono, prestamo] = await abonoSaldaPrimero(deudaId, [
        () => {
          // El abono ya guardó su transacción: solo falla la del préstamo.
          e.transacciones.fallaEscritura = true;
          return e.registrar(prestamoNuevo(), clave());
        },
      ]);
      e.transacciones.fallaEscritura = false;

      expect(abono.status).toBe(201);
      expect(prestamo.status).toBe(500);
      expect(e.deudas.docs).toHaveLength(1);
      expect(guardada(deudaId).saldada).toBe(true);
      expect(
        e.transacciones.docs.filter((t) => String(t.deudaId) === deudaId),
      ).toHaveLength(2);
      expect(e.transacciones.docs).toHaveLength(2);
    });
  });

  describe('CA-RF35-08 el préstamo entra primero y el abono se decide con él', () => {
    /** El préstamo (el primero) se detiene justo antes de guardar su transacción; el abono espera su turno. */
    const prestamoPrimero = (deudaId: string, monto: number) =>
      cruzar(
        e,
        { coleccion: e.transacciones, operacion: 'crear' },
        () => e.registrar(prestamoNuevo(), clave()),
        () =>
          e.abonar(
            deudaId,
            e.abonoBase({ monto, fecha: '2026-11-25' }),
            clave(),
          ),
      );

    it('CA-RF35-08 con un abono de 500000: el préstamo se suma y el abono deja saldo 200000, deuda activa', async () => {
      const deudaId = await deudaBase();

      const [prestamo, abono] = await prestamoPrimero(deudaId, 500000);

      expect(prestamo.status).toBe(201);
      expect(prestamo.body.deudaCreada).toBe(false);
      expect(prestamo.body.deuda.id).toBe(deudaId);
      expect(abono.status).toBe(201);
      expect(abono.body.deuda.saldo).toBe(200000);
      expect(abono.body.deuda.saldada).toBe(false);
      const body = await estadoCoherente();
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        saldada: false,
        prestado: 700000,
        abonado: 500000,
        saldo: 200000,
      });
    });

    it('CA-RF35-08 con un abono de 700000 (que sin el préstamo pasaría del saldo): la deuda queda saldada y eliminar el abono la reabre', async () => {
      const deudaId = await deudaBase();

      const [prestamo, abono] = await prestamoPrimero(deudaId, 700000);

      expect(prestamo.status).toBe(201);
      expect(prestamo.body.deudaCreada).toBe(false);
      expect(abono.status).toBe(201);
      expect(abono.body.deuda.saldo).toBeCloseTo(0, 6);
      expect(abono.body.deuda.saldada).toBe(true);
      const body = await estadoCoherente();
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        saldada: true,
        prestado: 700000,
        abonado: 700000,
      });

      const eliminado = await e.eliminarAbono(deudaId, abono.body.abono.id);

      expect(eliminado.status).toBe(204);
      expect(guardada(deudaId).saldada).toBe(false);
      expect((await e.listar()).body.items[0].saldo).toBe(700000);
    });
  });

  describe('CA-RF35-09 con otro interés, el préstamo se compara con la deuda tal como está en su turno', () => {
    const conTasa = { tipoInteres: 'TASA', valorInteres: 0.02 };
    const sinInteres = () => prestamoNuevo({ tipoInteres: 'SIN_INTERES' });

    it('CA-RF35-09 si el abono la salda primero, el préstamo abre una deuda nueva sin interés y la saldada no cambia', async () => {
      const deudaId = await deudaBase(conTasa);

      const [abono, prestamo] = await abonoSaldaPrimero(deudaId, [
        () => e.registrar(sinInteres(), clave()),
      ]);

      expect(abono.status).toBe(201);
      expect(abono.body.deuda.saldada).toBe(true);
      expect(prestamo.status).toBe(201);
      expect(prestamo.body.deudaCreada).toBe(true);
      expect(prestamo.body.deuda).toMatchObject({
        tipoInteres: 'SIN_INTERES',
        valorInteres: 0,
        saldada: false,
      });
      expect(prestamo.body.deuda.id).not.toBe(deudaId);
      expect(guardada(deudaId)).toMatchObject({
        tipoInteres: 'TASA',
        valorInteres: 0.02,
        saldada: true,
      });
      const body = await estadoCoherente();
      const nueva = body.items.find(
        (deuda: Doc) => deuda.id === prestamo.body.deuda.id,
      );
      expect(nueva.saldo).toBe(200000);
    });

    it('CA-RF35-09 el mismo préstamo enviado solo, sobre la deuda en su estado inicial, responde 409 DEUDA_INTERES_DISTINTO', async () => {
      await deudaBase(conTasa);
      const antes = e.foto();

      const { status, body } = await e.registrar(sinInteres());

      expect(status).toBe(409);
      expect(body).toMatchObject({ message: MENSAJES.otroInteres });
      expect(e.foto()).toEqual(antes);
    });
  });

  describe('CA-RF35-10 dos préstamos a la vez mientras un abono salda la deuda', () => {
    it('CA-RF35-10 ambos responden 201: uno abre la deuda nueva y el otro se suma a ella, sin 409', async () => {
      const deudaId = await deudaBase();

      const [abono, primero, segundo] = await abonoSaldaPrimero(deudaId, [
        () => e.registrar(prestamoNuevo({ fecha: '2026-11-20' }), clave()),
        () => e.registrar(prestamoNuevo({ fecha: '2026-11-21' }), clave()),
      ]);

      expect(abono.status).toBe(201);
      expect(abono.body.deuda.saldada).toBe(true);
      expect([primero.status, segundo.status]).toEqual([201, 201]);
      expect(
        [primero.body.deudaCreada, segundo.body.deudaCreada].sort(),
      ).toEqual([false, true]);
      expect(primero.body.deuda.id).toBe(segundo.body.deuda.id);
      expect(primero.body.deuda.id).not.toBe(deudaId);

      const body = await estadoCoherente();
      expect(body.items).toHaveLength(2);
      const vieja = body.items.find((deuda: Doc) => deuda.id === deudaId);
      const activa = body.items.find(
        (deuda: Doc) => deuda.id === primero.body.deuda.id,
      );
      expect(vieja).toMatchObject({
        saldada: true,
        prestado: 500000,
        abonado: 500000,
      });
      expect(vieja.saldo).toBeCloseTo(0, 6);
      expect(activa).toMatchObject({
        saldada: false,
        prestado: 400000,
        saldo: 400000,
      });
      expect(activa.prestamos).toHaveLength(2);
      expect(body.totalAdeudado).toBe(400000);
    });
  });
});
