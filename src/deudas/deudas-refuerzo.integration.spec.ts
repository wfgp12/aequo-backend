import { randomUUID } from 'node:crypto';
import {
  type Doc,
  MENSAJES,
  error409,
  usarEntornoDeudas,
} from '../../test/deudas/arnes-deudas.js';
import {
  detenerEn,
  esperarHasta,
  lanzar,
} from '../../test/deudas/cruzar-peticiones.js';

// Paquete 6.2.3 (refuerzo, Stryker de `deudas.service.ts`): el tipo de interés al sumar, la fila de escrituras con
// tres peticiones y el desempate de las deudas en el listado.
describe('Deudas: refuerzo del 6.2.3 (integración)', () => {
  const e = usarEntornoDeudas();

  const deudaDe = (id: string) =>
    e.deudas.docs.find((deuda) => String(deuda._id) === id) as Doc;

  /** Una deuda activa de A con «Juan Pérez», el interés dado y un préstamo; devuelve su id. */
  const deudaConPrestamo = async (interes: Doc) => {
    const deudaId = await e.sembrarDeuda(interes);
    await e.sembrarPrestamo(deudaId);
    return deudaId;
  };

  describe('RF-36: interés al sumar un préstamo', () => {
    const casos: Array<[string, Doc, Doc]> = [
      [
        'MONTO_FIJO 0,02 en una de TASA 0,02',
        { tipoInteres: 'TASA', valorInteres: 0.02 },
        { tipoInteres: 'MONTO_FIJO', valorInteres: 0.02 },
      ],
      [
        'TASA 1 en una de MONTO_FIJO 1',
        { tipoInteres: 'MONTO_FIJO', valorInteres: 1 },
        { tipoInteres: 'TASA', valorInteres: 1 },
      ],
    ];

    it.each(casos)(
      'CA-RF36-21 al sumar con el mismo valor y otro tipo (%s) responde 409 y no guarda nada',
      async (_caso, guardado, enviado) => {
        const deudaId = await deudaConPrestamo(guardado);
        const antes = e.foto();

        const { status, body } = await e.registrar(e.prestamoBase(enviado));

        expect(status).toBe(409);
        expect(body).toEqual(error409(MENSAJES.otroInteres));
        expect(e.foto()).toEqual(antes);
        expect(deudaDe(deudaId)).toMatchObject(guardado);
      },
    );

    it.each(casos)(
      'CA-RF36-21 el mismo cuerpo (%s) a una persona sin deuda responde 201',
      async (_caso, guardado, enviado) => {
        await deudaConPrestamo(guardado);

        const { status, body } = await e.registrar(
          e.prestamoBase({ acreedor: 'Otra persona', ...enviado }),
        );

        expect(status).toBe(201);
        expect(body.deudaCreada).toBe(true);
        expect(body.deuda).toMatchObject(enviado);
      },
    );

    it('CA-RF36-22 solo tipoInteres SIN_INTERES sobre una deuda sin intereses se suma a ella', async () => {
      const sinInteres = { tipoInteres: 'SIN_INTERES', valorInteres: 0 };
      const deudaId = await deudaConPrestamo(sinInteres);

      const { status, body } = await e.registrar(
        e.prestamoBase({ tipoInteres: 'SIN_INTERES' }),
      );

      expect(status).toBe(201);
      expect(body.deudaCreada).toBe(false);
      expect(body.deuda).toMatchObject({ id: deudaId, ...sinInteres });
      expect(e.deudas.docs).toHaveLength(1);
      expect(deudaDe(deudaId)).toMatchObject(sinInteres);
      expect(
        e.transacciones.docs.filter((t) => String(t.deudaId) === deudaId),
      ).toHaveLength(2);
    });
  });

  describe('RF-37: escrituras seguidas sobre la misma deuda', () => {
    it('CA-RF37-42 tres abonos seguidos se atienden de uno en uno: el tercero espera al segundo y se rechaza', async () => {
      const deudaId = await deudaConPrestamo({});
      const abonar = (monto: number) => () =>
        e.abonar(deudaId, e.abonoBase({ monto }), { clave: randomUUID() });
      // Se detienen la creación del primer abono y la siguiente (la del segundo, que ya leyó el saldo).
      const { paradas, operaciones, soltarTodas } = detenerEn(
        e,
        { coleccion: e.transacciones, operacion: 'crear' },
        [1, 2],
      );
      const [delPrimero, delSegundo] = paradas;

      try {
        const primero = await lanzar(e, abonar(100000));
        await Promise.race([delPrimero.llego, primero.respuesta]);
        expect(
          delPrimero.ocurrio,
          'el primer abono no se detuvo en su guardado',
        ).toBe(true);

        // El segundo llega mientras se atiende el primero y queda en la fila de la deuda.
        const segundo = await lanzar(e, abonar(300000));
        await esperarHasta(operaciones, () => segundo.termino);
        expect(segundo.termino).toBe(false);
        delPrimero.soltar();

        const respuestaPrimero = await primero.respuesta;
        expect(respuestaPrimero.status).toBe(201);
        expect(respuestaPrimero.body.deuda.saldo).toBe(400000);

        // El primero ya respondió y el segundo está detenido en su guardado: entonces llega el tercero.
        await Promise.race([delSegundo.llego, segundo.respuesta]);
        expect(
          delSegundo.ocurrio && !segundo.termino,
          'el segundo abono no se detuvo en su guardado',
        ).toBe(true);
        const tercero = await lanzar(e, abonar(300000));
        await esperarHasta(operaciones, () => tercero.termino);
        expect(tercero.termino).toBe(false);
        delSegundo.soltar();

        const [respuestaSegundo, respuestaTercero] = await Promise.all([
          segundo.respuesta,
          tercero.respuesta,
        ]);
        expect(respuestaSegundo.status).toBe(201);
        expect(respuestaSegundo.body.deuda.saldo).toBe(100000);
        expect(respuestaTercero.status).toBe(409);
        expect(respuestaTercero.body).toEqual(
          error409(MENSAJES.abonoExcedeSaldo),
        );
      } finally {
        soltarTodas();
      }

      const abonos = e.transacciones.docs.filter(
        (t) => t.clasificacionFlujo === 'ABONO_DEUDA',
      );
      expect(abonos.map((t) => t.monto).sort()).toEqual([100000, 300000]);
      expect(deudaDe(deudaId).saldada).toBe(false);
      const { body } = await e.listar();
      expect(body.items[0]).toMatchObject({
        id: deudaId,
        abonado: 400000,
        saldo: 100000,
        saldada: false,
      });
    });
  });

  describe('RF-34: orden de las deudas', () => {
    it('CA-RF34-40 a igual acreedor y hora de registro, sale primero la deuda de id mayor', async () => {
      const activa = await e.sembrarDeuda({ acreedor: 'Ana' });
      const saldada = await e.sembrarDeuda({ acreedor: 'Ana', saldada: true });
      const misma = new Date('2026-11-01T10:00:00.000Z');
      deudaDe(activa).createdAt = misma;
      deudaDe(saldada).createdAt = misma;

      const { status, body } = await e.listar();

      expect(status).toBe(200);
      expect(body.items.map((deuda: Doc) => deuda.id)).toEqual([
        saldada,
        activa,
      ]);
    });
  });
});
