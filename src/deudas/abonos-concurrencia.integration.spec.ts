import { randomUUID } from 'node:crypto';
import { MENSAJES, usarEntornoDeudas } from '../../test/deudas/arnes-deudas.js';
import { cruzar } from '../../test/deudas/cruzar-peticiones.js';

// Paquete 6.2.1 (RF-37): los abonos pasan por la misma fila por deuda que los préstamos, así dos escrituras simultáneas
// sobre una deuda dejan los datos como los dejaría alguna ejecución una detrás de otra.
describe('Abonos: escrituras simultáneas sobre la misma deuda (integración)', () => {
  const e = usarEntornoDeudas();

  const deudaConUnPrestamo = async () => {
    const deudaId = await e.sembrarDeuda();
    const prestamoId = await e.sembrarPrestamo(deudaId);
    return { deudaId, prestamoId };
  };
  const abonosGuardados = () => e.transacciones.docs.filter((t) => t.clasificacionFlujo === 'ABONO_DEUDA');

  /** Ninguna transacción apunta a una deuda que no existe. */
  const sinHuerfanos = () => {
    const deudas = new Set(e.deudas.docs.map((deuda) => String(deuda._id)));
    for (const transaccion of e.transacciones.docs) expect(deudas.has(String(transaccion.deudaId))).toBe(true);
  };

  it('CA-RF37-19 dos abonos de 300.000 a una deuda de 500.000: uno entra y el otro se rechaza', async () => {
    const { deudaId } = await deudaConUnPrestamo();

    // El primero ya calculó el saldo y va a guardar su abono cuando llega el segundo.
    const [primero, segundo] = await cruzar(
      e,
      { coleccion: e.transacciones, operacion: 'crear' },
      () =>
        e.abonar(deudaId, e.abonoBase({ monto: 300000 }), {
          clave: randomUUID(),
        }),
      () =>
        e.abonar(deudaId, e.abonoBase({ monto: 300000, fecha: '2026-11-16' }), {
          clave: randomUUID(),
        }),
    );

    expect([primero.status, segundo.status]).toEqual([201, 409]);
    expect(abonosGuardados()).toHaveLength(1);
    const { body } = await e.listar();
    expect(body.items[0].saldo).toBe(200000);
  });

  it('CA-RF37-20 un abono mientras se elimina el único préstamo: el abono entra y el borrado se rechaza', async () => {
    const { deudaId, prestamoId } = await deudaConUnPrestamo();

    // El abono ya revisó la deuda y va a guardarse cuando llega el borrado.
    const [abono, borrado] = await cruzar(
      e,
      { coleccion: e.transacciones, operacion: 'crear' },
      () => e.abonar(deudaId, e.abonoBase()),
      () => e.eliminar(deudaId, prestamoId),
    );

    expect([abono.status, borrado.status]).toEqual([201, 409]);
    sinHuerfanos();
    expect(e.deudas.docs).toHaveLength(1);
    expect(e.transacciones.docs).toHaveLength(2);
  });

  it('CA-RF37-20 eliminar el único préstamo mientras se abona: se borra todo y el abono no queda sin deuda', async () => {
    const { deudaId, prestamoId } = await deudaConUnPrestamo();

    // El borrado ya revisó que no hay abonos y va a quitar el préstamo cuando llega el abono.
    const [borrado, abono] = await cruzar(
      e,
      { coleccion: e.transacciones, operacion: 'borrar' },
      () => e.eliminar(deudaId, prestamoId),
      () => e.abonar(deudaId, e.abonoBase()),
    );

    expect([borrado.status, abono.status]).toEqual([204, 404]);
    expect(abono.body).toMatchObject({ message: MENSAJES.deudaNoEncontrada });
    sinHuerfanos();
    expect(e.deudas.docs).toHaveLength(0);
    expect(e.transacciones.docs).toHaveLength(0);
  });
});
