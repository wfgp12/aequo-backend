import {
  type Doc,
  dia,
  MENSAJES,
  usarEntornoDeudas,
} from '../../test/deudas/arnes-deudas.js';

// Paquete 6.2.4 (RF-37): la frontera de medio peso con montos en centavos. El saldo se calcula en coma flotante y no
// puede decidir mal por el ruido de los decimales: dentro de una millonésima de peso, el saldo se trata como igual a la
// frontera (D1). Lo devuelto no se redondea. Las filas marcadas «ya pasa» son de no regresión; las «falla» son el fallo.
describe('Abonos: la frontera de medio peso con centavos (integración)', () => {
  const e = usarEntornoDeudas();

  beforeEach(() => e.fijarHoy('2026-11-27T12:00:00Z'));

  /** Una deuda de «Juan Pérez» con un préstamo del 2026-11-10 (sin interés salvo que se indique). */
  const deudaCon = async (prestamo: number, datos: Doc = {}) => {
    const deudaId = await e.sembrarDeuda(datos);
    await e.sembrarPrestamo(deudaId, {
      monto: prestamo,
      fecha: dia('2026-11-10'),
    });
    return deudaId;
  };
  const guardada = (deudaId: string) =>
    e.deudas.docs.find((deuda) => String(deuda._id) === deudaId) as Doc;
  const abono = (monto: number) => e.abonoBase({ monto, fecha: '2026-11-15' });
  /** Registra los abonos previos por la API (todos se aceptan) y devuelve la respuesta del último abono. */
  const abonarEnOrden = async (deudaId: string, montos: number[]) => {
    let respuesta!: Awaited<ReturnType<typeof e.abonar>>;
    for (const monto of montos)
      respuesta = await e.abonar(deudaId, abono(monto));
    return respuesta;
  };

  describe('CA-RF37-32 un saldo restante de exactamente 0,50 deja la deuda activa', () => {
    const MONTO_FIJO = (valorInteres: number) => ({
      tipoInteres: 'MONTO_FIJO',
      valorInteres,
    });

    it.each<[string, number, Doc, number[]]>([
      ['falla hoy: préstamo 0,70, abono 0,20', 0.7, {}, [0.2]],
      [
        'falla hoy: préstamo 22.294,26, abonos 3.505,40 y 18.788,36',
        22294.26,
        {},
        [3505.4, 18788.36],
      ],
      [
        'falla hoy: préstamo 15.290,13 con monto fijo 957,82, abono 16.247,45',
        15290.13,
        MONTO_FIJO(957.82),
        [16247.45],
      ],
      ['ya pasa: préstamo 1.700,70, abono 1.700,20', 1700.7, {}, [1700.2]],
      [
        'ya pasa: préstamo 1.000.000,70, abono 1.000.000,20',
        1000000.7,
        {},
        [1000000.2],
      ],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,70, abono 999.999.999,20',
        999999999.7,
        {},
        [999999999.2],
      ],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,70, abonos 500.000.000,10 y 499.999.999,10',
        999999999.7,
        {},
        [500000000.1, 499999999.1],
      ],
    ])(
      'CA-RF37-32 %s: responde 201 con saldo 0,5 y la deuda sigue activa',
      async (_caso, prestamo, interes, abonos) => {
        const deudaId = await deudaCon(prestamo, interes);

        const { status, body } = await abonarEnOrden(deudaId, abonos);

        expect(status).toBe(201);
        expect(body.deuda.saldo).toBeCloseTo(0.5, 6);
        expect(body.deuda.saldada).toBe(false);
        expect(guardada(deudaId).saldada).toBe(false);
        const listado = await e.listar();
        expect(listado.body.items[0].saldo).toBeCloseTo(0.5, 6);
        expect(listado.body.totalAdeudado).toBeCloseTo(0.5, 6);
      },
    );
  });

  describe('CA-RF37-33 un abono que dejaría el saldo en −0,50 se rechaza', () => {
    it.each<[string, number, Doc, number[]]>([
      ['falla hoy: préstamo 1,51, abono 2,01', 1.51, {}, [2.01]],
      [
        'falla hoy: préstamo 26.982,33 con monto fijo 655,52, abono 27.638,35',
        26982.33,
        { tipoInteres: 'MONTO_FIJO', valorInteres: 655.52 },
        [27638.35],
      ],
      [
        'falla hoy (límite de D1): préstamo 999.999.999,70, abonos 80.015.430,24 y 31.147.764,80 y luego 888.836.805,16',
        999999999.7,
        {},
        [80015430.24, 31147764.8, 888836805.16],
      ],
      ['ya pasa: préstamo 0,50, abono 1,00', 0.5, {}, [1]],
      ['ya pasa: préstamo 1.000,20, abono 1.000,70', 1000.2, {}, [1000.7]],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,20, abono 999.999.999,70',
        999999999.2,
        {},
        [999999999.7],
      ],
    ])(
      'CA-RF37-33 %s: responde 409 (el abono supera el saldo) y no guarda nada',
      async (_caso, prestamo, interes, abonos) => {
        const deudaId = await deudaCon(prestamo, interes);
        const previos = abonos.slice(0, -1);
        if (previos.length > 0)
          expect((await abonarEnOrden(deudaId, previos)).status).toBe(201);
        const antes = e.foto();

        const { status, body } = await e.abonar(
          deudaId,
          abono(abonos[abonos.length - 1]),
        );

        expect(status).toBe(409);
        expect(body).toMatchObject({
          statusCode: 409,
          message: MENSAJES.abonoExcedeSaldo,
        });
        expect(e.foto()).toEqual(antes);
        expect(guardada(deudaId).saldada).toBe(false);
      },
    );
  });

  describe('CA-RF37-34 a cada lado de la frontera, con centavos', () => {
    it.each<[number, number, number, number, boolean | null]>([
      [0.69, 0.2, 0.49, 201, true],
      [0.71, 0.2, 0.51, 201, false],
      [0.5, 0.99, -0.49, 201, true],
      [0.5, 1.01, -0.51, 409, null],
    ])(
      'CA-RF37-34 préstamo %s y abono %s (saldo %s): responde %s',
      async (prestamo, monto, saldo, estado, saldada) => {
        const deudaId = await deudaCon(prestamo);
        const antes = e.foto();

        const { status, body } = await e.abonar(deudaId, abono(monto));

        expect(status).toBe(estado);
        if (estado === 409) {
          expect(body).toMatchObject({ message: MENSAJES.abonoExcedeSaldo });
          expect(e.foto()).toEqual(antes);
          return;
        }
        expect(body.deuda.saldo).toBeCloseTo(saldo, 6);
        expect(body.deuda.saldada).toBe(saldada);
        expect(guardada(deudaId).saldada).toBe(saldada);
      },
    );
  });

  describe('CA-RF37-35 con saldo exactamente 0,50 la deuda no está «ya saldada»', () => {
    /** Préstamo 0,70 y abono 0,20 guardados en la base con `saldada` `false`: saldo 0,50. */
    const conMedioPeso = async () => {
      const deudaId = await deudaCon(0.7);
      await e.sembrarAbono(deudaId, undefined, {
        monto: 0.2,
        fecha: dia('2026-11-15'),
      });
      return deudaId;
    };

    it('CA-RF37-35 un abono de 0,10 a la deuda con saldo 0,50 responde 201 y la salda', async () => {
      const deudaId = await conMedioPeso();

      const { status, body } = await e.abonar(deudaId, abono(0.1));

      expect(status).toBe(201);
      expect(body.deuda.saldo).toBeCloseTo(0.4, 6);
      expect(body.deuda.saldada).toBe(true);
      expect(guardada(deudaId).saldada).toBe(true);
    });

    it('CA-RF37-35 un abono de 0,50 a la deuda con saldo 0,50 responde 201 con saldo 0 y la salda', async () => {
      const deudaId = await conMedioPeso();

      const { status, body } = await e.abonar(deudaId, abono(0.5));

      expect(status).toBe(201);
      expect(body.deuda.saldo).toBeCloseTo(0, 6);
      expect(body.deuda.saldada).toBe(true);
      expect(guardada(deudaId).saldada).toBe(true);
    });

    it('CA-RF37-35 con saldo 0,49 y la deuda sin marcar saldada, un abono de 0,10 responde 409 DEUDA_SALDADA', async () => {
      const deudaId = await deudaCon(0.69);
      await e.sembrarAbono(deudaId, undefined, {
        monto: 0.2,
        fecha: dia('2026-11-15'),
      });
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, abono(0.1));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MENSAJES.deudaSaldada,
      });
      expect(e.foto()).toEqual(antes);
    });
  });

  describe('CA-RF37-36 eliminar un abono: se reabre con 0,50 restantes, no con menos', () => {
    /** Préstamo y dos abonos guardados así con `saldada` `true`; devuelve la deuda y los dos abonos. */
    const saldada = async (
      prestamo: number,
      primero: number,
      segundo: number,
    ) => {
      const deudaId = await deudaCon(prestamo, { saldada: true });
      const a = await e.sembrarAbono(deudaId, undefined, {
        monto: primero,
        fecha: dia('2026-11-15'),
      });
      const b = await e.sembrarAbono(deudaId, undefined, {
        monto: segundo,
        fecha: dia('2026-11-16'),
      });
      return { deudaId, a, b };
    };

    it('CA-RF37-36 al eliminar el abono de 0,50 de una deuda de 0,70 con abonos de 0,20 y 0,50, responde 204 y se reabre con saldo 0,5', async () => {
      const { deudaId, b } = await saldada(0.7, 0.2, 0.5);

      const { status } = await e.eliminarAbono(deudaId, b);

      expect(status).toBe(204);
      expect(guardada(deudaId).saldada).toBe(false);
      const listado = await e.listar();
      expect(listado.body.items[0].saldo).toBeCloseTo(0.5, 6);
    });

    it('CA-RF37-36 al eliminar el abono de 0,20 de esa misma deuda (queda 0,20), responde 204 y sigue saldada', async () => {
      const { deudaId, a } = await saldada(0.7, 0.2, 0.5);

      const { status } = await e.eliminarAbono(deudaId, a);

      expect(status).toBe(204);
      expect(guardada(deudaId).saldada).toBe(true);
    });

    it('CA-RF37-36 al eliminar el abono de 0,49 de una deuda de 0,69 con abonos de 0,20 y 0,49 (queda 0,49), responde 204 y sigue saldada', async () => {
      const { deudaId, b } = await saldada(0.69, 0.2, 0.49);

      const { status } = await e.eliminarAbono(deudaId, b);

      expect(status).toBe(204);
      expect(guardada(deudaId).saldada).toBe(true);
    });
  });

  describe('CA-RF37-37 lo devuelto no se redondea', () => {
    it('CA-RF37-37 un saldo con más de 6 decimales se devuelve tal cual, en la respuesta del abono y en GET /deudas', async () => {
      // Tasa mensual de 1,23456789 %: un mes cumplido sobre 1000 son 12,3456789 de interés.
      const deudaId = await e.sembrarDeuda({
        tipoInteres: 'TASA',
        valorInteres: 0.0123456789,
      });
      await e.sembrarPrestamo(deudaId, {
        monto: 1000,
        fecha: dia('2026-10-10'),
      });

      const { status, body } = await e.abonar(
        deudaId,
        e.abonoBase({ monto: 1000, fecha: '2026-11-15' }),
      );
      const listado = await e.listar();

      expect(status).toBe(201);
      expect(body.deuda.saldada).toBe(false);
      for (const deuda of [body.deuda, listado.body.items[0]]) {
        expect(deuda.saldo).toBeCloseTo(12.3456789, 9);
        expect(deuda.intereses).toBeCloseTo(12.3456789, 9);
        expect(deuda.prestado).toBe(1000);
        expect(deuda.abonado).toBe(1000);
      }
    });
  });
});
