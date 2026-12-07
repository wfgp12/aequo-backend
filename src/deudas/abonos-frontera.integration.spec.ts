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

  // Cambio por propuesta A (2026-12-06): con saldo resultante de exactamente −0,50 el abono se acepta y la deuda queda
  // saldada; solo un saldo menor que −0,50 se rechaza (CA-RF37-38).
  describe('CA-RF37-33 un abono que dejaría el saldo en −0,50 exacto se acepta y salda la deuda', () => {
    it.each<[string, number, Doc, number[]]>([
      ['ya pasa: préstamo 1,51, abono 2,01', 1.51, {}, [2.01]],
      [
        'ya pasa: préstamo 26.982,33 con monto fijo 655,52, abono 27.638,35',
        26982.33,
        { tipoInteres: 'MONTO_FIJO', valorInteres: 655.52 },
        [27638.35],
      ],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,70, abonos 80.015.430,24 y 31.147.764,80 y luego 888.836.805,16',
        999999999.7,
        {},
        [80015430.24, 31147764.8, 888836805.16],
      ],
      ['falla hoy: préstamo 0,50, abono 1,00', 0.5, {}, [1]],
      ['falla hoy: préstamo 1.000,20, abono 1.000,70', 1000.2, {}, [1000.7]],
      [
        'falla hoy (límite de D1): préstamo 999.999.999,20, abono 999.999.999,70',
        999999999.2,
        {},
        [999999999.7],
      ],
      // Trampas: la coma flotante deja −0,5000000000000001 (o peor); basta redondear a millonésimas para decidir.
      ['falla hoy (ruido): préstamo 0,57, abono 1,07', 0.57, {}, [1.07]],
      ['falla hoy (ruido): préstamo 0,60, abono 1,10', 0.6, {}, [1.1]],
      ['falla hoy (ruido): préstamo 1.023,63, abono 1.024,13', 1023.63, {}, [1024.13]],
    ])(
      'CA-RF37-33 %s: responde 201 con saldo −0,5 y la deuda queda saldada',
      async (_caso, prestamo, interes, abonos) => {
        const deudaId = await deudaCon(prestamo, interes);
        const previos = abonos.slice(0, -1);
        if (previos.length > 0)
          expect((await abonarEnOrden(deudaId, previos)).status).toBe(201);

        const { status, body } = await e.abonar(
          deudaId,
          abono(abonos[abonos.length - 1]),
        );

        expect(status).toBe(201);
        expect(body.deuda.saldo).toBeCloseTo(-0.5, 6);
        expect(body.deuda.saldada).toBe(true);
        expect(guardada(deudaId).saldada).toBe(true);
        const lista = await e.listarAbonos(deudaId);
        expect(lista.body.items).toHaveLength(abonos.length);
      },
    );
  });

  describe('CA-RF37-38 un abono que dejaría el saldo por debajo de −0,50 se rechaza', () => {
    it.each<[string, number, number]>([
      ['préstamo 0,50, abono 1,01 (−0,51)', 0.5, 1.01],
      ['préstamo 1.000,20, abono 1.000,71 (−0,51)', 1000.2, 1000.71],
      ['préstamo 1.023,63, abono 1.024,14 (−0,51)', 1023.63, 1024.14],
      [
        'préstamo 999.999.999,20, abono 999.999.999,71 (−0,51, límite de D1)',
        999999999.2,
        999999999.71,
      ],
      ['préstamo 500.000, abono 500.001 (−1)', 500000, 500001],
    ])(
      'CA-RF37-38 ya pasa: %s responde 409 (el abono supera el saldo) y no guarda nada',
      async (_caso, prestamo, monto) => {
        const deudaId = await deudaCon(prestamo);
        const antes = e.foto();

        const { status, body } = await e.abonar(deudaId, abono(monto));

        expect(status).toBe(409);
        expect(body).toMatchObject({
          statusCode: 409,
          message: MENSAJES.abonoExcedeSaldo,
        });
        expect(e.foto()).toEqual(antes);
        expect(guardada(deudaId).saldada).toBe(false);
      },
    );

    it('CA-RF37-38 falla hoy: tras saldar con −0,50, un abono de 0,01 responde 409 DEUDA_SALDADA y no guarda nada', async () => {
      const deudaId = await deudaCon(0.5);
      expect((await e.abonar(deudaId, abono(1))).status).toBe(201);
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, abono(0.01));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MENSAJES.deudaSaldada,
      });
      expect(e.foto()).toEqual(antes);
    });
  });

  // Ventana de decisión con Math.round sobre millonésimas, con valores que la API sí produce: la tasa admite 10
  // decimales (interés = 1000 × tasa tras un mes cumplido).
  describe('CA-RF37-39 el borde del redondeo a millonésimas, con interés por tasa', () => {
    it.each<[string, number, number, number, 201 | 409, boolean | null]>([
      ['falla hoy', 0.0004999996, 1001, -0.5000004, 201, true],
      ['ya pasa', 0.0004999994, 1001, -0.5000006, 409, null],
      ['falla hoy', 0.0004999996, 1000, 0.4999996, 201, false],
      ['ya pasa', 0.0004999994, 1000, 0.4999994, 201, true],
    ])(
      'CA-RF37-39 %s: tasa %s y abono %s (saldo %s) responde %s',
      async (_hoy, tasa, monto, saldo, estado, saldada) => {
        const deudaId = await e.sembrarDeuda({
          tipoInteres: 'TASA',
          valorInteres: tasa,
        });
        await e.sembrarPrestamo(deudaId, {
          monto: 1000,
          fecha: dia('2026-10-10'),
        });
        const antes = e.foto();

        const { status, body } = await e.abonar(deudaId, abono(monto));

        expect(status).toBe(estado);
        if (estado === 409) {
          expect(body).toMatchObject({
            statusCode: 409,
            message: MENSAJES.abonoExcedeSaldo,
          });
          expect(e.foto()).toEqual(antes);
          return;
        }
        expect(body.deuda.saldo).toBeCloseTo(saldo, 6);
        expect(body.deuda.saldada).toBe(saldada);
        expect(guardada(deudaId).saldada).toBe(saldada);
      },
    );
  });

  describe('CA-RF37-40 GET /deudas tras un abono que deja −0,50: saldada y sin sumar al total adeudado', () => {
    it('CA-RF37-40 falla hoy: la deuda sale saldada con saldo −0,5 y el totalAdeudado es 0', async () => {
      const deudaId = await deudaCon(0.5);
      expect((await e.abonar(deudaId, abono(1))).status).toBe(201);

      const listado = await e.listar();

      expect(listado.status).toBe(200);
      expect(listado.body.items).toHaveLength(1);
      expect(listado.body.items[0].saldada).toBe(true);
      expect(listado.body.items[0].saldo).toBeCloseTo(-0.5, 6);
      expect(listado.body.totalAdeudado).toBe(0);
    });
  });

  describe('CA-RF37-41 eliminar el abono que dejó la deuda en −0,50 la reabre con saldo 0,50', () => {
    it('CA-RF37-41 (a) falla hoy: con el abono registrado por la API, responde 204 y la deuda se reabre con saldo 0,5', async () => {
      const deudaId = await deudaCon(0.5);
      const abonado = await e.abonar(deudaId, abono(1));
      expect(abonado.status).toBe(201);

      const { status } = await e.eliminarAbono(deudaId, abonado.body.abono.id);

      expect(status).toBe(204);
      expect(guardada(deudaId).saldada).toBe(false);
      const listado = await e.listar();
      expect(listado.body.items[0].saldada).toBe(false);
      expect(listado.body.items[0].saldo).toBeCloseTo(0.5, 6);
      expect(listado.body.totalAdeudado).toBeCloseTo(0.5, 6);
    });

    it('CA-RF37-41 (b) ya pasa: con el abono guardado así en la base, responde 204 y la deuda se reabre con saldo 0,5', async () => {
      const deudaId = await deudaCon(0.5, { saldada: true });
      const abonoId = await e.sembrarAbono(deudaId, undefined, {
        monto: 1,
        fecha: dia('2026-11-15'),
      });

      const { status } = await e.eliminarAbono(deudaId, abonoId);

      expect(status).toBe(204);
      expect(guardada(deudaId).saldada).toBe(false);
      const listado = await e.listar();
      expect(listado.body.items[0].saldo).toBeCloseTo(0.5, 6);
      expect(listado.body.totalAdeudado).toBeCloseTo(0.5, 6);
    });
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
