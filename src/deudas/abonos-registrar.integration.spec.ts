import { randomUUID } from 'node:crypto';
import {
  CLAVES_DE_UN_ABONO,
  CLAVES_DE_UNA_DEUDA_CON_CIFRAS,
  MENSAJES,
  mensajeDeCampo,
  mensajeMencionaCampo,
  OTRO_USUARIO_ID,
  USUARIO_ID,
  usarEntornoDeudas,
} from '../../test/deudas/arnes-deudas.js';

const INEXISTENTE = '665f1c2e9b1d4a0012ab3499';

// Paquete 6.2.1 (RF-37): registrar abonos a una deuda. Integración: guard de sesión real y MongoDB simulado.
// Escenario base: la deuda «Juan Pérez», sin interés, con un préstamo de $500.000 del 2026-11-10; «hoy» es 2026-11-27.
describe('POST /deudas/:deudaId/abonos: registrar un abono (integración)', () => {
  const e = usarEntornoDeudas();

  beforeEach(() => e.fijarHoy('2026-11-27T12:00:00Z'));

  /** La deuda base: saldo 500.000. */
  const deudaBase = async () => {
    const deudaId = await e.sembrarDeuda();
    await e.sembrarPrestamo(deudaId);
    return deudaId;
  };
  const abonosGuardados = () => e.transacciones.docs.filter((t) => t.clasificacionFlujo === 'ABONO_DEUDA');

  it('CA-RF37-01 un abono válido se registra y devuelve el saldo nuevo', async () => {
    const deudaId = await deudaBase();

    const { status, body } = await e.abonar(deudaId, e.abonoBase());

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(['abono', 'deuda']);
    expect(Object.keys(body.abono).sort()).toEqual(CLAVES_DE_UN_ABONO);
    expect(body.abono).toMatchObject({
      monto: 100000,
      fecha: '2026-11-15',
      descripcion: 'Abono a deuda',
    });
    expect(Object.keys(body.deuda).sort()).toEqual(CLAVES_DE_UNA_DEUDA_CON_CIFRAS);
    expect(body.deuda).toMatchObject({
      id: deudaId,
      acreedor: 'Juan Pérez',
      saldada: false,
      prestado: 500000,
      intereses: 0,
      abonado: 100000,
      saldo: 400000,
    });
  });

  it('CA-RF37-02 se guarda como un egreso ABONO_DEUDA asociado a la deuda', async () => {
    const deudaId = await deudaBase();

    const { status, body } = await e.abonar(deudaId, e.abonoBase());

    expect(status).toBe(201);
    expect(e.transacciones.docs).toHaveLength(2);
    expect(abonosGuardados()).toHaveLength(1);
    const abono = abonosGuardados()[0];
    expect(String(abono._id)).toBe(body.abono.id);
    expect(String(abono.usuarioId)).toBe(USUARIO_ID);
    expect(abono.tipo).toBe('EGRESO');
    expect(abono.clasificacionFlujo).toBe('ABONO_DEUDA');
    expect(abono.monto).toBe(100000);
    expect(abono.fecha.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    expect(abono.metodoPago).toBe('EFECTIVO');
    expect(abono.categoriaId).toBeNull();
    expect(abono.tarjetaId).toBeNull();
    expect(String(abono.deudaId)).toBe(deudaId);
  });

  it('CA-RF37-03 afecta el balance del mes sin ser egreso propio ni gasto por categoría', async () => {
    await e.sembrarTransaccion({ tipo: 'INGRESO', monto: 3000000 });
    await e.sembrarTransaccion({ monto: 500000 });
    const deudaId = await deudaBase();
    const antes = await e.periodo('mes=2026-11');
    const categoriasAntes = await e.categoriasReporte('mes=2026-11');
    expect(antes.body).toMatchObject({
      abonosDeuda: 0,
      balance: 2500000,
      dineroRecibido: 500000,
    });

    const { status } = await e.abonar(deudaId, e.abonoBase());
    const despues = await e.periodo('mes=2026-11');
    const categoriasDespues = await e.categoriasReporte('mes=2026-11');

    expect(status).toBe(201);
    expect(despues.body.abonosDeuda).toBe(100000);
    expect(despues.body.balance).toBe(2400000);
    expect(despues.body.dineroDisponible).toBe(antes.body.dineroDisponible - 100000);
    expect(despues.body.ingresos).toBe(antes.body.ingresos);
    expect(despues.body.egresos).toBe(antes.body.egresos);
    expect(despues.body.dineroRecibido).toBe(antes.body.dineroRecibido);
    expect(categoriasDespues.body).toEqual(categoriasAntes.body);
  });

  it.each([0.01, 123.45, 500000])('CA-RF37-10 acepta el monto %s y lo conserva exacto', async (monto) => {
    const deudaId = await deudaBase();

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto }));

    expect(status).toBe(201);
    expect(body.abono.monto).toBe(monto);
    expect(abonosGuardados()[0].monto).toBe(monto);
  });

  it('CA-RF37-10 acepta el monto máximo, 999999999999, en una deuda de ese tamaño', async () => {
    const deudaId = await e.sembrarDeuda();
    await e.sembrarPrestamo(deudaId, { monto: 999999999999 });

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto: 999999999999 }));

    expect(status).toBe(201);
    expect(body.abono.monto).toBe(999999999999);
    expect(body.deuda.saldada).toBe(true);
  });

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['cero', 0],
    ['negativo', -1],
    ['con 3 decimales', 10.001],
    ['sobre el máximo', 1000000000000],
    ['en texto', '100000'],
  ])('CA-RF37-10 un monto %s responde 400 y no guarda nada', async (_caso, monto) => {
    const deudaId = await deudaBase();
    const antes = e.foto();

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ monto }));

    expect(status).toBe(400);
    expect(mensajeDeCampo(body, 'monto')).toBe(true);
    expect(e.foto()).toEqual(antes);
  });

  it.each(['2026-11-10', '2026-11-30', '2020-01-31'])(
    'CA-RF37-11 acepta la fecha %s, la guarda a medianoche UTC y el abono cuenta de inmediato',
    async (fecha) => {
      const deudaId = await deudaBase();

      const { status, body } = await e.abonar(deudaId, e.abonoBase({ fecha }));

      expect(status).toBe(201);
      expect(body.abono.fecha).toBe(fecha);
      expect(abonosGuardados()[0].fecha.toISOString()).toBe(`${fecha}T00:00:00.000Z`);
      expect(body.deuda).toMatchObject({ abonado: 100000, saldo: 400000 });
    },
  );

  it.each([
    ['ausente', undefined],
    ['null', null],
    ['que no existe', '2026-02-30'],
    ['en otro formato', '15-11-2026'],
    ['con hora', '2026-11-15T15:00:00Z'],
  ])('CA-RF37-11 una fecha %s responde 400 y no guarda nada', async (_caso, fecha) => {
    const deudaId = await deudaBase();
    const antes = e.foto();

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ fecha }));

    expect(status).toBe(400);
    expect(mensajeDeCampo(body, 'fecha')).toBe(true);
    expect(e.foto()).toEqual(antes);
  });

  it.each([
    ['con espacios en los extremos', '  Cuota de noviembre  ', 'Cuota de noviembre'],
    ['de 200 caracteres', 'x'.repeat(200), 'x'.repeat(200)],
  ])('CA-RF37-12 una descripción %s se acepta y se recorta', async (_caso, descripcion, guardada) => {
    const deudaId = await deudaBase();

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ descripcion }));

    expect(status).toBe(201);
    expect(body.abono.descripcion).toBe(guardada);
    expect(abonosGuardados()[0].descripcion).toBe(guardada);
  });

  it.each([
    ['null', null],
    ['vacía', ''],
    ['de solo espacios', '   '],
    ['numérica', 123],
    ['de 201 caracteres', 'x'.repeat(201)],
  ])('CA-RF37-12 una descripción %s responde 400 y no guarda nada', async (_caso, descripcion) => {
    const deudaId = await deudaBase();
    const antes = e.foto();

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ descripcion }));

    expect(status).toBe(400);
    expect(mensajeDeCampo(body, 'descripcion')).toBe(true);
    expect(e.foto()).toEqual(antes);
  });

  it.each([
    ['metodoPago', 'EFECTIVO'],
    ['tipo', 'EGRESO'],
    ['clasificacionFlujo', 'ABONO_DEUDA'],
    ['categoriaId', '665f1c2e9b1d4a0012ab34aa'],
    ['deudaId', '665f1c2e9b1d4a0012ab34aa'],
    ['usuarioId', '665f1c2e9b1d4a0012ab34ff'],
    ['saldada', true],
    ['sobrante', 'x'],
  ])('CA-RF37-13 enviar %s responde 400 y no guarda nada', async (campo, valor) => {
    const deudaId = await deudaBase();
    const antes = e.foto();

    const { status, body } = await e.abonar(deudaId, e.abonoBase({ [campo]: valor }));

    expect(status).toBe(400);
    expect(mensajeMencionaCampo(body, campo)).toBe(true);
    expect(e.foto()).toEqual(antes);
  });

  it('CA-RF37-13 sin sesión o con una inválida responde 401 y no guarda nada', async () => {
    const deudaId = await deudaBase();
    const antes = e.foto();

    const sinSesion = await e.abonar(deudaId, e.abonoBase(), { token: null });
    const invalida = await e.abonar(deudaId, e.abonoBase(), {
      token: 'token-que-no-es-valido',
    });

    expect(sinSesion.status).toBe(401);
    expect(invalida.status).toBe(401);
    expect(e.foto()).toEqual(antes);
  });

  it('CA-RF37-14 a una deuda de otro usuario o inexistente responde 404 «Deuda no encontrada»; un id inválido, 400', async () => {
    await deudaBase();
    const deB = await e.sembrarDeuda({ acreedor: 'Banco de B' }, OTRO_USUARIO_ID);
    await e.sembrarPrestamo(deB, {}, OTRO_USUARIO_ID);
    const antes = e.foto();

    const ajena = await e.abonar(deB, e.abonoBase());
    const inexistente = await e.abonar(INEXISTENTE, e.abonoBase());
    const invalido = await e.abonar('abc', e.abonoBase());

    for (const respuesta of [ajena, inexistente]) {
      expect(respuesta.status).toBe(404);
      expect(respuesta.body).toMatchObject({
        statusCode: 404,
        message: MENSAJES.deudaNoEncontrada,
      });
    }
    expect(invalido.status).toBe(400);
    expect(mensajeDeCampo(invalido.body, 'deudaId')).toBe(true);
    expect(e.foto()).toEqual(antes);
  });

  it('CA-RF37-16 repetir con la misma clave devuelve la misma respuesta y no duplica; otro cuerpo da 422', async () => {
    const deudaId = await deudaBase();
    const clave = randomUUID();

    const primera = await e.abonar(deudaId, e.abonoBase(), { clave });
    const repetida = await e.abonar(deudaId, e.abonoBase(), { clave });
    const otroCuerpo = await e.abonar(deudaId, e.abonoBase({ monto: 200000 }), {
      clave,
    });

    expect(primera.status).toBe(201);
    expect(repetida.status).toBe(201);
    expect(repetida.body).toEqual(primera.body);
    expect(repetida.headers['idempotent-replayed']).toBe('true');
    expect(otroCuerpo.status).toBe(422);
    expect(abonosGuardados()).toHaveLength(1);
    expect(repetida.body.deuda.saldo).toBe(400000);
  });

  it('CA-RF37-16 con la clave obligatoria, sin el header responde 400 y no guarda nada', async () => {
    const deudaId = await deudaBase();
    const antes = e.foto();
    vi.stubEnv('IDEMPOTENCIA_OBLIGATORIA', 'true');

    const { status } = await e.abonar(deudaId, e.abonoBase());

    expect(status).toBe(400);
    expect(e.foto()).toEqual(antes);
  });

  it('CA-RF37-17 si falla el guardado, responde 500 y la deuda y sus transacciones siguen como estaban', async () => {
    const deudaId = await deudaBase();
    const antes = e.foto();
    e.transacciones.fallaEscritura = true;

    const { status } = await e.abonar(deudaId, e.abonoBase());

    expect(status).toBe(500);
    expect(e.foto()).toEqual(antes);
  });

  it('CA-RF37-21 el abono se ve en /transacciones pero no se edita ni se elimina desde allí', async () => {
    const deudaId = await deudaBase();
    const registro = await e.abonar(deudaId, e.abonoBase());
    expect(registro.status).toBe(201);
    const id: string = registro.body.abono.id;
    const antes = e.foto();

    const listado = await e.listarTransacciones();
    const edicion = await e.editarTransaccion(id, { monto: 1 });
    const borrado = await e.eliminarTransaccion(id);

    const item = listado.body.items.find((transaccion: { id: string }) => transaccion.id === id);
    expect(item).toMatchObject({
      clasificacionFlujo: 'ABONO_DEUDA',
      tipo: 'EGRESO',
    });
    expect(edicion.status).toBe(409);
    expect(borrado.status).toBe(409);
    expect(e.foto()).toEqual(antes);
  });
});
