import { cuerpoDeError, type Metodo, usarEntornoErrores } from '../../test/errores/arnes-errores.js';

// Paquete 6.2.1 (RF-37): los errores nuevos de los abonos llevan `code` y `action` (contratos/errores.md; D6). Con el
// arnés de errores, que sí monta `ErroresModule`.
const INEXISTENTE = '665f1c2e9b1d4a0012ab0000';
const ACTUALIZA = 'Actualiza la lista: puede que ya se haya eliminado';
const abono = (monto: number) => ({ monto, fecha: '2026-11-15' });

describe('Errores de los abonos: code y action (integración)', () => {
  const e = usarEntornoErrores();

  interface Fila {
    code: string;
    status: number;
    action: string;
    mensaje: string;
    /** Siembra lo necesario y devuelve la petición que provoca el error. */
    preparar(): Promise<[Metodo, string, unknown?]>;
  }

  const sembrarAbono = (deudaId: string, monto = 100000) =>
    e.sembrarTransaccion({
      monto,
      categoriaId: null,
      clasificacionFlujo: 'ABONO_DEUDA',
      deudaId,
    });

  const filas: Fila[] = [
    {
      code: 'ABONO_NO_ENCONTRADO',
      status: 404,
      action: ACTUALIZA,
      mensaje: 'Abono no encontrado',
      preparar: async () => {
        const deuda = await e.sembrarDeuda();
        await e.sembrarPrestamo(deuda);
        return ['delete', `/deudas/${deuda}/abonos/${INEXISTENTE}`];
      },
    },
    {
      code: 'ABONO_EXCEDE_SALDO',
      status: 409,
      action: 'Abona como máximo el saldo pendiente',
      mensaje: 'El abono supera el saldo de la deuda',
      preparar: async () => {
        const deuda = await e.sembrarDeuda();
        await e.sembrarPrestamo(deuda);
        return ['post', `/deudas/${deuda}/abonos`, abono(600000)];
      },
    },
    {
      code: 'DEUDA_SALDADA',
      status: 409,
      action: 'Esta deuda ya está saldada: no necesita más abonos',
      mensaje: 'La deuda ya está saldada',
      preparar: async () => {
        const deuda = await e.sembrarDeuda({ saldada: true });
        await e.sembrarPrestamo(deuda);
        await sembrarAbono(deuda, 500000);
        return ['post', `/deudas/${deuda}/abonos`, abono(100)];
      },
    },
    {
      code: 'DEUDA_ACTIVA_EXISTENTE',
      status: 409,
      action: 'Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda',
      mensaje: 'Ya tienes otra deuda activa con esa persona: no se puede reabrir esta',
      preparar: async () => {
        const saldada = await e.sembrarDeuda({ saldada: true });
        await e.sembrarPrestamo(saldada);
        const pagado = await sembrarAbono(saldada, 500000);
        await e.sembrarPrestamo(await e.sembrarDeuda({ acreedor: 'juan pérez' }));
        return ['delete', `/deudas/${saldada}/abonos/${pagado}`];
      },
    },
    {
      code: 'DEUDA_CON_ABONOS',
      status: 409,
      action: 'Elimina primero sus abonos',
      mensaje: 'No puedes eliminar un préstamo de una deuda con abonos',
      preparar: async () => {
        const deuda = await e.sembrarDeuda();
        const prestamo = await e.sembrarPrestamo(deuda);
        await e.sembrarPrestamo(deuda, { monto: 200000 });
        await sembrarAbono(deuda);
        return ['delete', `/deudas/${deuda}/prestamos/${prestamo}`];
      },
    },
  ];

  it.each(filas)('CA-RF37-28 $code ($status) trae code, action y mensaje', async (fila) => {
    const [metodo, ruta, cuerpo] = await fila.preparar();
    const antes = e.foto();

    const { status, body } = await e.enviar(metodo, ruta, cuerpo);

    expect(status).toBe(fila.status);
    expect(body).toStrictEqual(cuerpoDeError(fila.status, fila.mensaje, fila.code, fila.action));
    expect(e.foto()).toEqual(antes);
  });
});
