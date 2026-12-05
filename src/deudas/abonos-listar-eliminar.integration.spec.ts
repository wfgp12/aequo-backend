import {
  CLAVES_DE_UN_ABONO,
  type Doc,
  dia,
  MENSAJES,
  mensajeDeCampo,
  OTRO_USUARIO_ID,
  usarEntornoDeudas,
} from '../../test/deudas/arnes-deudas.js';

const INEXISTENTE = '665f1c2e9b1d4a0012ab3499';

// Paquete 6.2.1 (RF-37, RF-38): historial de abonos de una deuda y deshacer un abono mal registrado.
describe('GET y DELETE /deudas/:deudaId/abonos (integración)', () => {
  const e = usarEntornoDeudas();

  beforeEach(() => e.fijarHoy('2026-11-27T12:00:00Z'));

  const deudaBase = async (datos: Doc = {}) => {
    const deudaId = await e.sembrarDeuda(datos);
    await e.sembrarPrestamo(deudaId);
    return deudaId;
  };
  const guardada = (deudaId: string) => e.deudas.docs.find((deuda) => String(deuda._id) === deudaId) as Doc;

  describe('GET /deudas/:deudaId/abonos', () => {
    it('CA-RF38-09 lista los abonos de la deuda, del más reciente al más antiguo, con la forma acordada', async () => {
      const deudaId = await deudaBase();
      const viejo = await e.sembrarAbono(deudaId, undefined, {
        monto: 100000,
        fecha: dia('2026-11-15'),
        descripcion: 'Primera cuota',
      });
      const medio = await e.sembrarAbono(deudaId, undefined, {
        monto: 50000,
        fecha: dia('2026-11-20'),
        descripcion: 'Segunda cuota',
      });
      const ultimo = await e.sembrarAbono(deudaId, undefined, {
        monto: 30000,
        fecha: dia('2026-11-20'),
        descripcion: 'Tercera cuota',
      });
      const otraDeuda = await deudaBase({ acreedor: 'Otra persona' });
      await e.sembrarAbono(otraDeuda, undefined, {
        descripcion: 'De otra deuda',
      });
      const deB = await e.sembrarDeuda({ acreedor: 'Banco de B' }, OTRO_USUARIO_ID);
      await e.sembrarPrestamo(deB, {}, OTRO_USUARIO_ID);
      await e.sembrarAbono(deB, OTRO_USUARIO_ID, { descripcion: 'De B' });

      const { status, body } = await e.listarAbonos(deudaId);

      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(['items']);
      expect(body.items.map((abono: Doc) => abono.id)).toEqual([ultimo, medio, viejo]);
      for (const abono of body.items) expect(Object.keys(abono).sort()).toEqual(CLAVES_DE_UN_ABONO);
      expect(body.items).toMatchObject([
        { monto: 30000, fecha: '2026-11-20', descripcion: 'Tercera cuota' },
        { monto: 50000, fecha: '2026-11-20', descripcion: 'Segunda cuota' },
        { monto: 100000, fecha: '2026-11-15', descripcion: 'Primera cuota' },
      ]);
    });

    it('CA-RF38-10 una deuda sin abonos responde items vacío', async () => {
      const deudaId = await deudaBase();

      const { status, body } = await e.listarAbonos(deudaId);

      expect(status).toBe(200);
      expect(body).toEqual({ items: [] });
    });

    it('CA-RF38-10 una deuda ajena o inexistente responde 404; un id inválido, 400; sin sesión, 401', async () => {
      const deudaId = await deudaBase();
      const deB = await e.sembrarDeuda({ acreedor: 'Banco de B' }, OTRO_USUARIO_ID);
      await e.sembrarPrestamo(deB, {}, OTRO_USUARIO_ID);
      await e.sembrarAbono(deB, OTRO_USUARIO_ID);

      const ajena = await e.listarAbonos(deB);
      const inexistente = await e.listarAbonos(INEXISTENTE);
      const invalido = await e.listarAbonos('abc');
      const sinSesion = await e.listarAbonos(deudaId, { token: null });
      const invalida = await e.listarAbonos(deudaId, {
        token: 'token-que-no-es-valido',
      });

      for (const respuesta of [ajena, inexistente]) {
        expect(respuesta.status).toBe(404);
        expect(respuesta.body).toMatchObject({
          statusCode: 404,
          message: MENSAJES.deudaNoEncontrada,
        });
      }
      expect(invalido.status).toBe(400);
      expect(mensajeDeCampo(invalido.body, 'deudaId')).toBe(true);
      expect(sinSesion.status).toBe(401);
      expect(invalida.status).toBe(401);
    });
  });

  describe('DELETE /deudas/:deudaId/abonos/:abonoId', () => {
    it('CA-RF37-22 elimina un abono, devuelve el saldo y el balance del mes; repetirlo responde 404', async () => {
      await e.sembrarTransaccion({ tipo: 'INGRESO', monto: 3000000 });
      const deudaId = await deudaBase();
      const antes = await e.periodo('mes=2026-11');
      const registro = await e.abonar(deudaId, e.abonoBase());
      expect(registro.status).toBe(201);
      const abonoId: string = registro.body.abono.id;

      const primera = await e.eliminarAbono(deudaId, abonoId);
      const repetida = await e.eliminarAbono(deudaId, abonoId);
      const listado = await e.listar();
      const despues = await e.periodo('mes=2026-11');

      expect(primera.status).toBe(204);
      expect(e.transacciones.docs.some((t) => String(t._id) === abonoId)).toBe(false);
      expect(listado.body.items[0]).toMatchObject({
        abonado: 0,
        saldo: 500000,
      });
      expect(despues.body.abonosDeuda).toBe(antes.body.abonosDeuda);
      expect(despues.body.balance).toBe(antes.body.balance);
      expect(repetida.status).toBe(404);
      expect(repetida.body).toMatchObject({
        statusCode: 404,
        message: MENSAJES.abonoNoEncontrado,
      });
    });

    it('CA-RF37-23 eliminar el abono que saldó la deuda la reabre; si el saldo sigue bajo 0,5, sigue saldada', async () => {
      const primera = await e.sembrarDeuda({
        acreedor: 'Primera',
        saldada: true,
      });
      await e.sembrarPrestamo(primera);
      const total = await e.sembrarAbono(primera, undefined, { monto: 500000 });
      const segunda = await e.sembrarDeuda({
        acreedor: 'Segunda',
        saldada: true,
      });
      await e.sembrarPrestamo(segunda);
      await e.sembrarAbono(segunda, undefined, { monto: 499999.99 });
      const centavo = await e.sembrarAbono(segunda, undefined, { monto: 0.01 });

      const reabre = await e.eliminarAbono(primera, total);
      const sigue = await e.eliminarAbono(segunda, centavo);
      const listado = await e.listar();

      expect(reabre.status).toBe(204);
      expect(guardada(primera).saldada).toBe(false);
      expect(listado.body.items[0]).toMatchObject({
        id: primera,
        saldada: false,
      });
      expect(listado.body.items[0].saldo).toBeCloseTo(500000, 6);
      expect(sigue.status).toBe(204);
      expect(guardada(segunda).saldada).toBe(true);
    });

    it('CA-RF37-24 no reabre una deuda si ya hay otra activa con esa persona: responde 409 y no borra nada', async () => {
      const saldada = await e.sembrarDeuda({ saldada: true });
      await e.sembrarPrestamo(saldada);
      const abono = await e.sembrarAbono(saldada, undefined, { monto: 500000 });
      const activa = await e.sembrarDeuda({ acreedor: 'juan pérez' });
      await e.sembrarPrestamo(activa);
      const antes = e.foto();

      const { status, body } = await e.eliminarAbono(saldada, abono);

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MENSAJES.deudaActivaExistente,
      });
      expect(e.foto()).toEqual(antes);
      expect(guardada(saldada).saldada).toBe(true);
    });

    /** Dos deudas de A con préstamo y abono, un egreso ordinario de A y una deuda de B con préstamo y abono. */
    const escenario = async () => {
      const primera = await e.sembrarDeuda({ acreedor: 'Primera' });
      const prestamoDePrimera = await e.sembrarPrestamo(primera);
      const abonoDePrimera = await e.sembrarAbono(primera);
      const segunda = await e.sembrarDeuda({ acreedor: 'Segunda' });
      await e.sembrarPrestamo(segunda);
      const abonoDeSegunda = await e.sembrarAbono(segunda);
      const egreso = await e.sembrarTransaccion();
      const ajena = await e.sembrarDeuda({ acreedor: 'Ajena' }, OTRO_USUARIO_ID);
      await e.sembrarPrestamo(ajena, {}, OTRO_USUARIO_ID);
      const abonoAjeno = await e.sembrarAbono(ajena, OTRO_USUARIO_ID);
      return {
        primera,
        prestamoDePrimera,
        abonoDePrimera,
        abonoDeSegunda,
        egreso,
        ajena,
        abonoAjeno,
      };
    };
    type Escenario = Awaited<ReturnType<typeof escenario>>;
    type Ruta = (s: Escenario) => [string, string];

    it.each<[string, Ruta, string]>([
      ['el abono de la deuda de otro usuario', (s) => [s.ajena, s.abonoAjeno], MENSAJES.deudaNoEncontrada],
      ['una deuda inexistente', (s) => [INEXISTENTE, s.abonoDePrimera], MENSAJES.deudaNoEncontrada],
      ['el abono ajeno bajo una deuda propia', (s) => [s.primera, s.abonoAjeno], MENSAJES.abonoNoEncontrado],
      ['el abono de otra deuda propia', (s) => [s.primera, s.abonoDeSegunda], MENSAJES.abonoNoEncontrado],
      ['el id de un préstamo', (s) => [s.primera, s.prestamoDePrimera], MENSAJES.abonoNoEncontrado],
      ['un egreso ordinario', (s) => [s.primera, s.egreso], MENSAJES.abonoNoEncontrado],
      ['un abono inexistente', (s) => [s.primera, INEXISTENTE], MENSAJES.abonoNoEncontrado],
    ])('CA-RF37-25 eliminar %s responde 404 y no borra nada', async (_caso, ruta, mensaje) => {
      const sembrado = await escenario();
      const antes = e.foto();

      const { status, body } = await e.eliminarAbono(...ruta(sembrado));

      expect(status).toBe(404);
      expect(body).toMatchObject({ statusCode: 404, message: mensaje });
      expect(e.foto()).toEqual(antes);
    });

    it.each([
      ['deudaId', 'abc', INEXISTENTE],
      ['abonoId', INEXISTENTE, 'abc'],
    ])('CA-RF37-25 un %s inválido responde 400', async (campo, deudaId, abonoId) => {
      const { status, body } = await e.eliminarAbono(deudaId, abonoId);

      expect(status).toBe(400);
      expect(mensajeDeCampo(body, campo)).toBe(true);
    });

    it('CA-RF37-25 sin sesión responde 401 y no borra nada', async () => {
      const { primera, abonoDePrimera } = await escenario();
      const antes = e.foto();

      const sinSesion = await e.eliminarAbono(primera, abonoDePrimera, {
        token: null,
      });
      const invalida = await e.eliminarAbono(primera, abonoDePrimera, {
        token: 'token-que-no-es-valido',
      });

      expect(sinSesion.status).toBe(401);
      expect(invalida.status).toBe(401);
      expect(e.foto()).toEqual(antes);
    });

    it('CA-RF37-26 si falla reabrir la deuda, responde 500 y el abono y la deuda siguen como estaban', async () => {
      const deudaId = await e.sembrarDeuda({ saldada: true });
      await e.sembrarPrestamo(deudaId);
      const abono = await e.sembrarAbono(deudaId, undefined, { monto: 500000 });
      const antes = e.foto();
      e.deudas.fallaEscritura = true;

      const { status } = await e.eliminarAbono(deudaId, abono);

      expect(status).toBe(500);
      expect(e.foto()).toEqual(antes);
      expect(guardada(deudaId).saldada).toBe(true);
    });
  });

  describe('eliminar préstamos de una deuda con abonos', () => {
    it('CA-RF34-39 ningún préstamo de una deuda con abonos se elimina; sin abonos, sí', async () => {
      const deudaId = await e.sembrarDeuda();
      const grande = await e.sembrarPrestamo(deudaId);
      const chico = await e.sembrarPrestamo(deudaId, {
        monto: 200000,
        fecha: dia('2026-11-20'),
      });
      const abono = await e.sembrarAbono(deudaId);
      const antes = e.foto();

      const primero = await e.eliminar(deudaId, grande);
      const segundo = await e.eliminar(deudaId, chico);

      for (const respuesta of [primero, segundo]) {
        expect(respuesta.status).toBe(409);
        expect(respuesta.body).toMatchObject({
          statusCode: 409,
          message: MENSAJES.prestamoConAbonos,
        });
      }
      expect(e.foto()).toEqual(antes);

      expect((await e.eliminarAbono(deudaId, abono)).status).toBe(204);
      expect((await e.eliminar(deudaId, chico)).status).toBe(204);
      expect((await e.eliminar(deudaId, grande)).status).toBe(204);
    });
  });
});
