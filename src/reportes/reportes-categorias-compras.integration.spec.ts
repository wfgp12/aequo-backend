import mongoose from 'mongoose';
import { cerca, type Doc, OTRO_USUARIO_ID, USUARIO_ID, usarEntornoEvolucion } from '../../test/reportes/arnes-evolucion.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * Compras con tarjeta en el gasto por categoría (paquete 3.1.5): `GET /reportes/categorias`. ADR-014: las compras de
 * `comprascredito` cuentan por su categoría, por su valor completo y en el mes de su `fecha`; los avances, los pagos de
 * tarjeta y los abonos no. Integración con el guard de sesión real y MongoDB simulado. Criterios en
 * `criterios/03-reportes.md`, paquete 3.1.5 (CA-RF18-16 a 31, CA-RF13-13 y CA-RF18-08 modificado).
 */
describe('GET /reportes/categorias con compras con tarjeta (integración: guard de sesión real y MongoDB simulado)', () => {
  const entorno = usarEntornoEvolucion();

  const octubre = () => entorno.reporteCategorias('mes=2026-10');
  /** `[nombre, total, porcentaje]` de cada entrada, en el orden de la respuesta. */
  const resumen = (body: Doc) => body.categorias.map((c: Doc) => [c.nombre, c.total, c.porcentaje]);

  it('CA-RF18-16 una compra suma por su categoría con su valor completo, no la cuota', async () => {
    await entorno.compra('2026-10-10', 1_254_700, entorno.hogar, undefined, { cuotas: 12, tasaEAAplicada: 0.2921 });

    const { status, body } = await octubre();

    expect(status).toBe(200);
    expect(body.total).toBe(1_254_700);
    expect(body.categorias).toEqual([
      { categoriaId: entorno.hogar._id.toString(), nombre: 'Hogar', total: 1_254_700, porcentaje: 100 },
    ]);
    // Ni la cuota de referencia ni los intereses son gasto por categoría.
    expect(body.total).not.toBeCloseTo(119_802.13, 2);
  });

  it('CA-RF18-17 el gasto directo y las compras de la misma categoría son una sola entrada', async () => {
    const { alimentacion, transporte } = entorno;
    entorno.egreso('2026-10-05', 45_000, undefined, alimentacion);
    entorno.egreso('2026-10-06', 80_000, undefined, alimentacion);
    await entorno.compra('2026-10-07', 75_000, alimentacion);
    entorno.egreso('2026-10-08', 50_000, undefined, transporte);

    const { body } = await octubre();

    expect(body.total).toBe(250_000);
    expect(body.categorias).toHaveLength(2);
    expect(resumen(body)).toEqual([
      ['Alimentación', 200_000, 80],
      ['Transporte', 50_000, 20],
    ]);
  });

  it('CA-RF18-18 el orden y los porcentajes consideran las dos fuentes', async () => {
    const salud = entorno.categoria('Salud');
    entorno.egreso('2026-10-05', 100_000, undefined, entorno.hogar);
    await entorno.compra('2026-10-06', 300_000, salud);
    await entorno.compra('2026-10-07', 100_000, entorno.transporte);

    const { body } = await octubre();

    expect(body.total).toBe(500_000);
    expect(resumen(body)).toEqual([
      ['Salud', 300_000, 60],
      ['Hogar', 100_000, 20],
      ['Transporte', 100_000, 20],
    ]);
  });

  it('CA-RF18-19 varias compras, de varias tarjetas, se suman', async () => {
    await entorno.compra('2026-10-05', 40_000, entorno.alimentacion);
    await entorno.compra('2026-10-06', 60_000, entorno.alimentacion);
    await entorno.compra('2026-10-07', 100_000, entorno.alimentacion);

    const { body } = await octubre();

    expect(new Set(entorno.compras.docs.map((c) => String(c.tarjetaId))).size).toBeGreaterThan(1);
    expect(body.categorias).toHaveLength(1);
    expect(resumen(body)).toEqual([['Alimentación', 200_000, 100]]);
  });

  it('CA-RF18-20 un mes con solo compras responde con ellas', async () => {
    const salud = entorno.categoria('Salud');
    await entorno.compra('2026-10-05', 300_000, entorno.hogar);
    await entorno.compra('2026-10-06', 100_000, salud);

    const { status, body } = await octubre();

    expect(status).toBe(200);
    expect(entorno.transacciones.docs).toHaveLength(0);
    expect(body.total).toBe(400_000);
    expect(resumen(body)).toEqual([
      ['Hogar', 300_000, 75],
      ['Salud', 100_000, 25],
    ]);
  });

  it('CA-RF18-21 los avances no cuentan: son dinero recibido, no gasto', async () => {
    await entorno.avance('2026-10-04', 500_000);
    await entorno.compra('2026-10-05', 80_000, entorno.hogar);
    await entorno.avance('2026-11-04', 500_000);

    const conCompra = await octubre();
    const soloAvance = await entorno.reporteCategorias('mes=2026-11');

    expect(conCompra.body.total).toBe(80_000);
    expect(resumen(conCompra.body)).toEqual([['Hogar', 80_000, 100]]);
    // La categoría de respaldo del avance no aparece en ningún caso.
    expect(conCompra.body.categorias.some((c: Doc) => c.categoriaId === entorno.categoriaEgreso._id.toString())).toBe(false);
    expect(soloAvance.body.total).toBe(0);
    expect(soloAvance.body.categorias).toEqual([]);
  });

  it('CA-RF18-22 el pago de la tarjeta y el abono siguen sin contar, y la compra no se cuenta dos veces', async () => {
    await entorno.compra('2026-10-10', 1_254_700, entorno.hogar);
    entorno.pagoTarjeta('2026-10-12', 119_802.13);
    entorno.abonoDeuda('2026-10-14', 200_000);
    entorno.ingreso('2026-10-01', 3_000_000);
    entorno.dineroRecibido('2026-10-03', 1_000_000);
    entorno.pagoTarjeta('2026-11-05', 119_802.13);

    const delMes = await octubre();
    const siguiente = await entorno.reporteCategorias('mes=2026-11');

    expect(delMes.body.total).toBe(1_254_700);
    expect(resumen(delMes.body)).toEqual([['Hogar', 1_254_700, 100]]);
    expect(siguiente.body.total).toBe(0);
    expect(siguiente.body.categorias).toEqual([]);
  });

  it('CA-RF18-23 la compra cuenta en el mes de su fecha, no en el de primerPago ni en el de cada cuota', async () => {
    await entorno.compra('2026-11-10', 1_200_000, entorno.hogar, undefined, {
      cuotas: 12,
      primerPago: new Date('2026-12-01T00:00:00.000Z'),
    });

    const respuestas = await Promise.all(
      ['2026-10', '2026-11', '2026-12', '2027-01'].map((mes) => entorno.reporteCategorias(`mes=${mes}`)),
    );

    expect(respuestas.map(({ body }) => body.total)).toEqual([0, 1_200_000, 0, 0]);
    expect(resumen(respuestas[1].body)).toEqual([['Hogar', 1_200_000, 100]]);
    for (const i of [0, 2, 3]) expect(respuestas[i].body.categorias).toEqual([]);
  });

  it('CA-RF18-24 una compra cuya categoría no se encuentra no se pierde', async () => {
    await entorno.compra('2026-10-05', 30_000);
    entorno.egreso('2026-10-06', 70_000, undefined, entorno.hogar);

    const { status, body } = await octubre();

    expect(status).toBe(200);
    expect(body.total).toBe(100_000);
    expect(body.categorias.map((c: Doc) => [c.categoriaId, c.nombre, c.total])).toEqual([
      [entorno.hogar._id.toString(), 'Hogar', 70_000],
      [null, 'Sin categoría', 30_000],
    ]);
  });

  it('CA-RF18-25 el gasto sin categoría de las dos fuentes es una sola entrada', async () => {
    await entorno.compra('2026-10-05', 20_000, { _id: new ObjectId() });
    entorno.egreso('2026-10-06', 10_000, undefined, { _id: new ObjectId() });

    const { body } = await octubre();

    expect(body.total).toBe(30_000);
    expect(body.categorias).toEqual([{ categoriaId: null, nombre: 'Sin categoría', total: 30_000, porcentaje: 100 }]);
  });

  it('CA-RF18-26 las compras de otro usuario no cuentan', async () => {
    const personalDelOtro = entorno.categoria('Mascotas', 'EGRESO', OTRO_USUARIO_ID);
    await entorno.compra('2026-10-05', 9_000_000, entorno.hogar, OTRO_USUARIO_ID);
    await entorno.compra('2026-10-06', 7_000_000, personalDelOtro, OTRO_USUARIO_ID);
    await entorno.compra('2026-10-07', 50_000, entorno.hogar, USUARIO_ID);

    const { body } = await octubre();

    expect(body.total).toBe(50_000);
    expect(resumen(body)).toEqual([['Hogar', 50_000, 100]]);
  });

  it('CA-RF18-27 los bordes del mes con compras: primer y último día, febrero bisiesto', async () => {
    for (const fecha of ['2026-08-31', '2026-09-01', '2026-09-30', '2026-10-01', '2028-02-29', '2028-03-01']) {
      await entorno.compra(fecha, 1000, entorno.hogar);
    }

    const septiembre = await entorno.reporteCategorias('mes=2026-09');
    const bisiesto = await entorno.reporteCategorias('mes=2028-02');

    expect(septiembre.body.desde).toBe('2026-09-01');
    expect(septiembre.body.hasta).toBe('2026-09-30');
    expect(septiembre.body.total).toBe(2000);
    expect(bisiesto.body.hasta).toBe('2028-02-29');
    expect(bisiesto.body.total).toBe(1000);
  });

  it('CA-RF18-28 un rango desde/hasta con compras incluye ambos extremos', async () => {
    for (const fecha of ['2026-10-09', '2026-10-10', '2026-10-15', '2026-10-20', '2026-10-21']) {
      await entorno.compra(fecha, 1000, entorno.hogar);
    }
    entorno.egreso('2026-10-20', 1000, undefined, entorno.hogar);

    const rango = await entorno.reporteCategorias('desde=2026-10-10&hasta=2026-10-20');
    const unDia = await entorno.reporteCategorias('desde=2026-10-15&hasta=2026-10-15');

    expect(rango.body.total).toBe(4000);
    expect(unDia.body.total).toBe(1000);
  });

  it('CA-RF13-13 el mes actual por defecto, con compras, sigue la zona horaria', async () => {
    // En UTC es el 1 de noviembre de 2026, 01:00; en Bogotá, el 31 de octubre, 8:00 p. m.
    entorno.hoyEs('2026-11-01T01:00:00.000Z');
    await entorno.compra('2026-10-20', 10_000, entorno.hogar);
    await entorno.compra('2026-11-05', 20_000, entorno.hogar);

    const bogota = await entorno.reporteCategorias('', { zona: 'America/Bogota' });
    const utc = await entorno.reporteCategorias('');

    expect(bogota.body.desde).toBe('2026-10-01');
    expect(bogota.body.total).toBe(10_000);
    expect(utc.body.desde).toBe('2026-11-01');
    expect(utc.body.total).toBe(20_000);
  });

  it('CA-RF18-29 la precisión es completa con las dos fuentes, sin redondear', async () => {
    entorno.egreso('2026-10-05', 100.1, undefined, entorno.alimentacion);
    await entorno.compra('2026-10-06', 200.2, entorno.alimentacion);
    // Tres categorías de 100.000: una por compra, una por egreso y una mitad y mitad.
    await entorno.compra('2026-11-05', 100_000, entorno.hogar);
    entorno.egreso('2026-11-06', 100_000, undefined, entorno.alimentacion);
    await entorno.compra('2026-11-07', 50_000, entorno.transporte);
    entorno.egreso('2026-11-08', 50_000, undefined, entorno.transporte);

    const decimales = await octubre();
    const iguales = await entorno.reporteCategorias('mes=2026-11');

    expect(decimales.body.categorias).toHaveLength(1);
    cerca(decimales.body.categorias[0].total, 300.3);
    expect(Number.isInteger(decimales.body.categorias[0].total)).toBe(false);
    expect(iguales.body.categorias).toHaveLength(3);
    for (const entrada of iguales.body.categorias) {
      expect(entrada.total).toBe(100_000);
      cerca(entrada.porcentaje, 33.3333);
    }
    cerca(
      iguales.body.categorias.reduce((suma: number, c: Doc) => suma + c.porcentaje, 0),
      100,
    );
  });

  it('CA-RF18-31 la forma de la respuesta no cambia: ningún campo distingue la fuente', async () => {
    entorno.egreso('2026-10-05', 40_000, undefined, entorno.hogar);
    await entorno.compra('2026-10-06', 60_000, entorno.alimentacion);

    const { status, body } = await octubre();

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(['categorias', 'desde', 'hasta', 'total']);
    expect(body.categorias).toHaveLength(2);
    for (const entrada of body.categorias) {
      expect(Object.keys(entrada).sort()).toEqual(['categoriaId', 'nombre', 'porcentaje', 'total']);
      expect(typeof entrada.categoriaId).toBe('string');
    }
  });

  it('CA-RF18-08 (modificado) el total es la suma de las entradas y es egresos más las compras del mes', async () => {
    const mascotas = entorno.categoria('Mascotas', 'EGRESO', USUARIO_ID);
    entorno.egreso('2026-10-05', 45_000, undefined, entorno.alimentacion);
    entorno.egreso('2026-10-06', 80_000, undefined, entorno.alimentacion);
    entorno.egreso('2026-10-07', 120_000.5, undefined, entorno.transporte);
    entorno.egreso('2026-10-08', 30_000, undefined, mascotas);
    entorno.ingreso('2026-10-01', 3_000_000);
    entorno.dineroRecibido('2026-10-10', 1_000_000);
    entorno.pagoTarjeta('2026-10-15', 119_802.13);
    entorno.abonoDeuda('2026-10-18', 200_000);
    await entorno.compra('2026-10-09', 150_000, entorno.hogar);
    await entorno.compra('2026-10-11', 25_000.25, entorno.transporte);
    await entorno.avance('2026-10-12', 500_000);

    const porCategoria = await octubre();
    const resumenDelMes = await entorno.periodo('mes=2026-10');

    const suma = porCategoria.body.categorias.reduce((acumulado: number, c: Doc) => acumulado + c.total, 0);
    cerca(porCategoria.body.total, suma);
    cerca(porCategoria.body.total, resumenDelMes.body.egresos + 150_000 + 25_000.25);
    // El resumen no incluye las compras: su `egresos` ya no es igual al total por categoría.
    cerca(resumenDelMes.body.egresos, 45_000 + 80_000 + 120_000.5 + 30_000);
    expect(porCategoria.body.total).not.toBeCloseTo(resumenDelMes.body.egresos, 2);
    expect(Object.keys(resumenDelMes.body).sort()).toEqual([
      'abonosDeuda',
      'balance',
      'desde',
      'dineroDisponible',
      'dineroRecibido',
      'egresos',
      'hasta',
      'ingresos',
      'pagosTarjeta',
    ]);
  });
});
