import { type Doc, dia, MENSAJES, mensajeMencionaCampo, usarEntornoDeudas } from '../../test/deudas/arnes-deudas.js';

// Paquete 6.2.1 (RF-37, RF-38): el saldo que deja un abono, cuándo la deuda queda saldada y cuándo se rechaza. Las reglas
// del cálculo son las de 6.1.3 (`saldo-deuda.ts`); sin contrastar con la hoja de cálculo del promotor.
const TASA = { tipoInteres: 'TASA', valorInteres: 0.02 };

const comprobarCifras = (deuda: Doc, [prestado, intereses, abonado, saldo]: number[]) => {
  expect(deuda.prestado, 'prestado').toBeCloseTo(prestado, 6);
  expect(deuda.intereses, 'intereses').toBeCloseTo(intereses, 6);
  expect(deuda.abonado, 'abonado').toBeCloseTo(abonado, 6);
  expect(deuda.saldo, 'saldo').toBeCloseTo(saldo, 6);
};

describe('Abonos: saldo, deuda saldada y exceso (integración)', () => {
  const e = usarEntornoDeudas();

  /** La deuda base (sin interés, préstamo de $500.000 del 2026-11-10): saldo 500.000. */
  const deudaBase = async () => {
    const deudaId = await e.sembrarDeuda();
    await e.sembrarPrestamo(deudaId);
    return deudaId;
  };
  const deudaConTasa = async (monto: number, fecha: string, interes: Doc = TASA) => {
    const deudaId = await e.sembrarDeuda(interes);
    await e.sembrarPrestamo(deudaId, { monto, fecha: dia(fecha) });
    return deudaId;
  };
  /** Una deuda marcada saldada, con su préstamo y un abono por el total. */
  const deudaSaldada = async () => {
    const deudaId = await e.sembrarDeuda({ saldada: true });
    await e.sembrarPrestamo(deudaId);
    await e.sembrarAbono(deudaId, undefined, { monto: 500000 });
    return deudaId;
  };
  const guardada = (deudaId: string) => e.deudas.docs.find((deuda) => String(deuda._id) === deudaId) as Doc;

  describe('con el reloj en 2026-11-27', () => {
    beforeEach(() => e.fijarHoy('2026-11-27T12:00:00Z'));

    it('CA-RF37-05 varios abonos reducen el saldo hasta saldar la deuda en el último', async () => {
      const deudaId = await deudaBase();

      const respuestas = [];
      for (const monto of [100000, 150000, 250000]) respuestas.push(await e.abonar(deudaId, e.abonoBase({ monto })));
      const listado = await e.listar();

      expect(respuestas.map((r) => r.status)).toEqual([201, 201, 201]);
      expect(respuestas.map((r) => r.body.deuda.saldo)).toEqual([400000, 250000, 0]);
      expect(respuestas.map((r) => r.body.deuda.saldada)).toEqual([false, false, true]);
      expect(listado.body.items[0]).toMatchObject({
        abonado: 500000,
        saldo: 0,
        saldada: true,
      });
      expect(listado.body.totalAdeudado).toBe(0);
    });

    it('CA-RF37-06 un abono que deja el saldo en cero marca la deuda como saldada', async () => {
      const deudaId = await deudaBase();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 500000 }));

      expect(status).toBe(201);
      expect(body.deuda.saldo).toBe(0);
      expect(body.deuda.saldada).toBe(true);
      expect(guardada(deudaId).saldada).toBe(true);
    });

    it('CA-RF37-08 un abono no puede superar el saldo; uno por el saldo exacto sí', async () => {
      const deudaId = await deudaBase();
      const antes = e.foto();

      const poco = await e.abonar(deudaId, e.abonoBase({ monto: 500001 }));
      const mucho = await e.abonar(deudaId, e.abonoBase({ monto: 600000 }));

      for (const respuesta of [poco, mucho]) {
        expect(respuesta.status).toBe(409);
        expect(respuesta.body).toMatchObject({
          statusCode: 409,
          message: MENSAJES.abonoExcedeSaldo,
        });
      }
      expect(e.foto()).toEqual(antes);
      expect(guardada(deudaId).saldada).toBe(false);

      const exacto = await e.abonar(deudaId, e.abonoBase({ monto: 500000 }));
      expect(exacto.status).toBe(201);
    });

    it.each([100, 0.01])('CA-RF37-09 una deuda saldada no recibe un abono de %s', async (monto) => {
      const deudaId = await deudaSaldada();
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto }));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MENSAJES.deudaSaldada,
      });
      expect(e.foto()).toEqual(antes);
    });

    it('CA-RF37-18 si falla marcar la deuda como saldada, responde 500 y el abono no se queda', async () => {
      const deudaId = await deudaBase();
      const antes = e.foto();
      e.deudas.fallaEscritura = true;

      const { status } = await e.abonar(deudaId, e.abonoBase({ monto: 500000 }));

      expect(status).toBe(500);
      expect(e.foto()).toEqual(antes);
      expect(guardada(deudaId).saldada).toBe(false);
    });
  });

  it('CA-RF37-04 con interés, el saldo sale del cálculo de 6.1.3 (A1 y A2)', async () => {
    e.fijarHoy('2026-03-10T12:00:00Z');
    const deudaId = await deudaConTasa(1000000, '2026-01-10');

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 520000, fecha: '2026-02-10' }));
    const listado = await e.listar();

    expect(status).toBe(201);
    comprobarCifras(body.deuda, [1000000, 30000, 520000, 510000]);
    expect(body.deuda.saldada).toBe(false);
    comprobarCifras(listado.body.items[0], [1000000, 30000, 520000, 510000]);

    e.fijarHoy('2026-08-10T12:00:00Z');
    const agosto = await e.listar();

    comprobarCifras(agosto.body.items[0], [1000000, 80000, 520000, 560000]);
  });

  describe('CA-RF37-07 tolerancia de medio peso (caso T7: saldo 348.332,985 el 2026-04-15)', () => {
    const T7 = { tipoInteres: 'TASA', valorInteres: 0.015 };

    it.each([
      [348332.48, false, 0.505],
      [348332.49, true, 0.495],
      [348333.48, true, -0.495],
    ])('un abono de %s responde 201, saldada %s y saldo %s sin redondear', async (monto, saldada, saldo) => {
      e.fijarHoy('2026-04-15T12:00:00Z');
      const deudaId = await deudaConTasa(333333, '2026-01-15', T7);

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto, fecha: '2026-04-15' }));

      expect(status).toBe(201);
      expect(body.deuda.saldada).toBe(saldada);
      expect(body.deuda.saldo).toBeCloseTo(saldo, 6);
      expect(guardada(deudaId).saldada).toBe(saldada);
    });

    it('un abono de 348333,49 deja −0,505: responde 409 y no guarda nada', async () => {
      e.fijarHoy('2026-04-15T12:00:00Z');
      const deudaId = await deudaConTasa(333333, '2026-01-15', T7);
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 348333.49, fecha: '2026-04-15' }));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MENSAJES.abonoExcedeSaldo,
      });
      expect(e.foto()).toEqual(antes);
    });
  });

  describe('CA-RF37-15 «hoy» es el día del cliente (préstamo de 1.000.000 al 2 % el 2026-01-10; son las 03:00 UTC del 10 de febrero)', () => {
    const abono = { monto: 1020000, fecha: '2026-02-10' };
    const preparar = async () => {
      e.fijarHoy('2026-02-10T03:00:00Z');
      return deudaConTasa(1000000, '2026-01-10');
    };

    it('sin header ya es 10 de febrero: el interés es 20.000 y el abono salda la deuda', async () => {
      const deudaId = await preparar();

      const { status, body } = await e.abonar(deudaId, abono);

      expect(status).toBe(201);
      expect(body.deuda.intereses).toBeCloseTo(20000, 6);
      expect(body.deuda.saldo).toBeCloseTo(0, 6);
      expect(body.deuda.saldada).toBe(true);
    });

    it('en America/Bogota todavía es 9 de febrero: sin interés el abono pasa del saldo y responde 409', async () => {
      const deudaId = await preparar();
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, abono, {
        zona: 'America/Bogota',
      });

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MENSAJES.abonoExcedeSaldo,
      });
      expect(e.foto()).toEqual(antes);
    });

    it('una zona inválida responde 400 y no guarda nada', async () => {
      const deudaId = await preparar();
      const antes = e.foto();

      const { status, body } = await e.abonar(deudaId, abono, {
        zona: 'Zona/Invalida',
      });

      expect(status).toBe(400);
      expect(mensajeMencionaCampo(body, 'X-Zona-Horaria')).toBe(true);
      expect(e.foto()).toEqual(antes);
    });
  });

  it('CA-RF38-11 GET /deudas refleja los abonos registrados (las tres deudas de CA-RF38-04 el 2026-04-10)', async () => {
    e.fijarHoy('2026-04-10T12:00:00Z');
    const ana = await e.sembrarDeuda({ acreedor: 'Ana', ...TASA });
    await e.sembrarPrestamo(ana, { monto: 1000000, fecha: dia('2026-01-10') });
    await e.sembrarPrestamo(ana, { monto: 500000, fecha: dia('2026-02-25') });
    const pedro = await e.sembrarDeuda({ acreedor: 'Pedro' });
    await e.sembrarPrestamo(pedro, { monto: 500000, fecha: dia('2026-01-10') });
    await e.sembrarPrestamo(pedro, { monto: 200000, fecha: dia('2026-02-25') });
    await e.sembrarAbono(pedro, undefined, {
      monto: 150000,
      fecha: dia('2026-03-10'),
    });
    const zoe = await e.sembrarDeuda({
      acreedor: 'Zoe',
      saldada: true,
      ...TASA,
    });
    await e.sembrarPrestamo(zoe, { monto: 1000000, fecha: dia('2026-01-10') });
    await e.sembrarAbono(zoe, undefined, {
      monto: 1100000,
      fecha: dia('2026-02-10'),
    });
    const antes = await e.listar();
    expect(antes.body.totalAdeudado).toBeCloseTo(2120000, 6);

    const registro = await e.abonar(pedro, e.abonoBase({ monto: 550000, fecha: '2026-04-10' }));
    const { status, body } = await e.listar();

    expect(registro.status).toBe(201);
    expect(status).toBe(200);
    const [anaDespues, pedroDespues, zoeDespues] = body.items;
    comprobarCifras(pedroDespues, [700000, 0, 700000, 0]);
    expect(pedroDespues.saldada).toBe(true);
    expect(anaDespues).toEqual(antes.body.items[0]);
    expect(zoeDespues).toEqual(antes.body.items[2]);
    expect(body.totalAdeudado).toBeCloseTo(1570000, 6);
  });
});
