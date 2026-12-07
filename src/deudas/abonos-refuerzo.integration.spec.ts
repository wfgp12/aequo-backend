import { dia, type Doc, MENSAJES, usarEntornoDeudas } from '../../test/deudas/arnes-deudas.js';

// Refuerzo del 6.2.1 (Stryker de `deudas.service.ts`): fronteras exactas, el OR de «ya saldada», que las escrituras de
// `saldada` solo toquen la deuda del abono y el orden de los empates.
describe('Abonos: refuerzo de fronteras, estado de la deuda y orden (integración)', () => {
  const e = usarEntornoDeudas();

  /** Una deuda sin interés con un préstamo de $500.000: saldo 500.000. */
  const deudaCon = async (datos: Doc = {}) => {
    const deudaId = await e.sembrarDeuda(datos);
    await e.sembrarPrestamo(deudaId);
    return deudaId;
  };
  const guardada = (deudaId: string) => e.deudas.docs.find((deuda) => String(deuda._id) === deudaId) as Doc;

  describe('CA-RF37-29 fronteras exactas de la tolerancia de medio peso', () => {
    it('un abono que deja exactamente 0,5 responde 201 y la deuda sigue activa', async () => {
      const deudaId = await deudaCon();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 499999.5 }));

      expect(status).toBe(201);
      expect(body.deuda.saldo).toBe(0.5);
      expect(body.deuda.saldada).toBe(false);
      expect(guardada(deudaId).saldada).toBe(false);
    });

    // Cambio por propuesta A (2026-12-06): antes esperaba 409 ABONO_EXCEDE_SALDO; −0,5 exacto ahora se acepta y salda.
    it('un abono que dejaría exactamente −0,5 responde 201 con saldo −0,5 y salda la deuda', async () => {
      const deudaId = await deudaCon();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 500000.5 }));

      expect(status).toBe(201);
      expect(body.deuda.saldo).toBe(-0.5);
      expect(body.deuda.saldada).toBe(true);
      expect(guardada(deudaId).saldada).toBe(true);
    });
  });

  describe('CA-RF37-30 «ya saldada» por el estado guardado o por el saldo', () => {
    it('una deuda marcada saldada con saldo pendiente de 500.000 no recibe abonos', async () => {
      const deudaId = await deudaCon({ saldada: true });
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 100 }));

      expect(status).toBe(409);
      expect(body).toMatchObject({ statusCode: 409, message: MENSAJES.deudaSaldada });
      expect(e.foto()).toEqual(antes);
    });

    it('una deuda no marcada saldada pero con saldo 0 no recibe abonos', async () => {
      const deudaId = await deudaCon();
      await e.sembrarAbono(deudaId, undefined, { monto: 500000 });
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 100 }));

      expect(status).toBe(409);
      expect(body).toMatchObject({ statusCode: 409, message: MENSAJES.deudaSaldada });
      expect(e.foto()).toEqual(antes);
    });
  });

  describe('CA-RF37-31 las escrituras de saldada solo tocan la deuda del abono', () => {
    /** «Primera» y «Segunda», ambas saldadas por un abono de 500000; devuelve el abono de la segunda. */
    const dosSaldadas = async () => {
      const primera = await deudaCon({ acreedor: 'Primera', saldada: true });
      await e.sembrarAbono(primera, undefined, { monto: 500000 });
      const segunda = await deudaCon({ acreedor: 'Segunda', saldada: true });
      const abono = await e.sembrarAbono(segunda, undefined, { monto: 500000 });
      return { primera, segunda, abono };
    };

    it('un abono que salda la segunda deuda no marca la primera', async () => {
      const primera = await deudaCon({ acreedor: 'Primera' });
      const segunda = await deudaCon({ acreedor: 'Segunda' });

      const { status } = await e.abonar(segunda, e.abonoBase({ monto: 500000 }));

      expect(status).toBe(201);
      expect(guardada(segunda).saldada).toBe(true);
      expect(guardada(primera).saldada).toBe(false);
    });

    it('eliminar el abono que saldó la segunda deuda la reabre y no toca la primera', async () => {
      const { primera, segunda, abono } = await dosSaldadas();

      const { status } = await e.eliminarAbono(segunda, abono);

      expect(status).toBe(204);
      expect(guardada(segunda).saldada).toBe(false);
      expect(guardada(primera).saldada).toBe(true);
    });

    it('si falla el borrado del abono tras reabrir, la segunda deuda vuelve a saldada, el abono sigue y responde 500', async () => {
      const { primera, segunda, abono } = await dosSaldadas();
      const antes = e.foto();
      e.transacciones.fallaEscritura = true;

      const { status } = await e.eliminarAbono(segunda, abono);

      expect(status).toBe(500);
      expect(e.foto()).toEqual(antes);
      expect(guardada(segunda).saldada).toBe(true);
      expect(guardada(primera).saldada).toBe(true);
    });

    it('si falla el borrado de un abono que no reabría nada, responde 500 y la deuda no cambia', async () => {
      await deudaCon({ acreedor: 'Primera', saldada: true });
      const segunda = await deudaCon({ acreedor: 'Segunda' });
      const abono = await e.sembrarAbono(segunda);
      const antes = e.foto();
      e.transacciones.fallaEscritura = true;

      const { status } = await e.eliminarAbono(segunda, abono);

      expect(status).toBe(500);
      expect(e.foto()).toEqual(antes);
      expect(guardada(segunda).saldada).toBe(false);
    });
  });

  describe('CA-RF38-12 orden de los empates en los listados', () => {
    const fijarCreacion = (id: string, iso: string) => {
      (e.transacciones.docs.find((t) => String(t._id) === id) as Doc).createdAt = new Date(iso);
    };

    /**
     * Tres movimientos de la misma fecha: `reciente` se registró primero pero tiene la hora de registro más reciente;
     * `uno` y `otro` tienen exactamente la misma hora y `otro` se guardó después (id mayor).
     */
    const empates = async (sembrar: () => Promise<string>) => {
      const reciente = await sembrar();
      const uno = await sembrar();
      const otro = await sembrar();
      fijarCreacion(reciente, '2026-11-20T10:00:10.000Z');
      fijarCreacion(uno, '2026-11-20T10:00:00.000Z');
      fijarCreacion(otro, '2026-11-20T10:00:00.000Z');
      return [reciente, otro, uno];
    };

    it('los abonos salen por hora de registro más reciente y, a igual hora, el de id mayor primero', async () => {
      const deudaId = await deudaCon();
      const esperado = await empates(() =>
        e.sembrarAbono(deudaId, undefined, { monto: 1000, fecha: dia('2026-11-20'), descripcion: 'Cuota' }),
      );

      const { status, body } = await e.listarAbonos(deudaId);

      expect(status).toBe(200);
      expect(body.items.map((abono: Doc) => abono.id)).toEqual(esperado);
    });

    it('los préstamos salen por hora de registro más reciente y, a igual hora, el de id mayor primero', async () => {
      const deudaId = await e.sembrarDeuda();
      const esperado = await empates(() => e.sembrarPrestamo(deudaId, { monto: 1000, fecha: dia('2026-11-20') }));

      const { status, body } = await e.listar();

      expect(status).toBe(200);
      expect(body.items[0].prestamos.map((prestamo: Doc) => prestamo.id)).toEqual(esperado);
    });
  });
});
