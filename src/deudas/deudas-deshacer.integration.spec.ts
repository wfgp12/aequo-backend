import { type Doc, usarEntornoDeudas } from '../../test/deudas/arnes-deudas.js';
import { esperarHasta, lanzar } from '../../test/deudas/cruzar-peticiones.js';

// Corrección del 6.1.2 (RF-34): deshacer la deuda recién creada no puede dejar huérfano el préstamo de otra petición.
describe('Deudas: dos préstamos cruzados de un acreedor nuevo y falla un guardado (integración)', () => {
  const e = usarEntornoDeudas();

  const MONTO_PRIMERO = 500000;
  const MONTO_SEGUNDO = 200000;

  type Quien = 'primero' | 'segundo';
  type Punto = Quien | 'borrado';

  /**
   * Controla los dos préstamos: cada punto (guardar el préstamo de cada petición, o borrar una deuda) tiene una
   * compuerta, cerrada solo si se pide, y se puede hacer fallar el guardado de cualquiera de los dos. Las peticiones se
   * distinguen por su monto. Nada espera por tiempo: si una petición está esperando a la otra, la base se queda quieta y
   * la prueba sigue.
   */
  const controlar = (cerradas: Punto[], fallan: Quien[]) => {
    let operaciones = 0;
    const llegaron = new Set<Punto>();
    const compuertas = new Map<Punto, { abierta: Promise<void>; abrir: () => void }>();
    for (const punto of ['primero', 'segundo', 'borrado'] as const) {
      let abrir!: () => void;
      const abierta = new Promise<void>((resolver) => (abrir = resolver));
      compuertas.set(punto, { abierta, abrir });
      if (!cerradas.includes(punto)) abrir();
    }
    const pasar = (punto: Punto) => {
      llegaron.add(punto);
      return compuertas.get(punto)!.abierta;
    };

    const aFallar = new Set(fallan);
    const crear = e.transacciones.create.bind(e.transacciones);
    vi.spyOn(e.transacciones, 'create').mockImplementation(async (datos: Doc) => {
      operaciones++;
      const quien: Quien = datos.monto === MONTO_PRIMERO ? 'primero' : 'segundo';
      await pasar(quien);
      if (aFallar.has(quien)) throw new Error('Fallo simulado al guardar el préstamo');
      return crear(datos);
    });
    e.transacciones.alOperar = () => void operaciones++;
    e.deudas.alOperar = async (operacion) => {
      operaciones++;
      if (operacion === 'borrar') await pasar('borrado');
    };

    return {
      llego: (punto: Punto) => llegaron.has(punto),
      abrir: (punto: Punto) => compuertas.get(punto)!.abrir(),
      esperarHasta: (listo: () => boolean) => esperarHasta(() => operaciones, listo),
      sinFallos: () => aFallar.clear(),
    };
  };

  const primero = (cambios: Doc = {}) => () =>
    e.registrar(e.prestamoBase({ monto: MONTO_PRIMERO, fecha: '2026-11-10', ...cambios }));
  const segundo = () =>
    e.registrar(e.prestamoBase({ acreedor: 'juan pérez', monto: MONTO_SEGUNDO, fecha: '2026-11-11' }));

  /** Queda exactamente una deuda, la de la respuesta del segundo, con exactamente su préstamo. */
  const soloElSegundo = (body: Doc) => {
    expect(e.deudas.docs.map((deuda) => String(deuda._id))).toEqual([body.deuda.id]);
    expect(String(e.deudas.docs[0].acreedor).toLocaleLowerCase('es')).toBe('juan pérez');
    expect(e.transacciones.docs.map((t) => [t.monto, String(t.deudaId)])).toEqual([[MONTO_SEGUNDO, body.deuda.id]]);
  };

  it('CA-RF34-36 si el primero falla después de que el segundo guardó, la deuda se queda con el préstamo del segundo', async () => {
    const cruce = controlar(['primero'], ['primero']);
    const a = await lanzar(e, primero({ tipoInteres: 'TASA', valorInteres: 0.02 }));
    await cruce.esperarHasta(() => cruce.llego('primero'));
    const b = await lanzar(e, segundo);
    await cruce.esperarHasta(() => b.termino);
    // Si la solución hace esperar al segundo detrás del primero, este orden no puede darse: entonces solo se exigen
    // las condiciones que valen en cualquier orden (D2).
    const elSegundoGuardoAntes = e.transacciones.docs.length === 1;
    cruce.abrir('primero');
    const [fallida, guardada] = await Promise.all([a.respuesta, b.respuesta]);

    expect([fallida.status, guardada.status]).toEqual([500, 201]);
    soloElSegundo(guardada.body);
    if (!elSegundoGuardoAntes) return;
    expect(guardada.body.deudaCreada).toBe(false);
    expect(e.deudas.docs[0]).toMatchObject({ acreedor: 'Juan Pérez', tipoInteres: 'TASA', valorInteres: 0.02 });
    const { body } = await e.listar();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].prestado).toBe(MONTO_SEGUNDO);
    expect(body.items[0].prestamos.map((p: Doc) => p.id)).toEqual([guardada.body.prestamo.id]);
  });

  it('CA-RF34-37 el primero falla cuando el segundo ya encontró la deuda y va a guardar: no queda huérfano', async () => {
    const cruce = controlar(['primero', 'segundo'], ['primero']);
    const a = await lanzar(e, primero());
    await cruce.esperarHasta(() => cruce.llego('primero'));
    const b = await lanzar(e, segundo);
    await cruce.esperarHasta(() => cruce.llego('segundo'));
    cruce.abrir('primero');
    await cruce.esperarHasta(() => a.termino);
    cruce.abrir('segundo');
    const [fallida, guardada] = await Promise.all([a.respuesta, b.respuesta]);

    expect([fallida.status, guardada.status]).toEqual([500, 201]);
    soloElSegundo(guardada.body);
  });

  it('CA-RF34-37 el segundo llega mientras el primero está deshaciendo la deuda: no queda huérfano', async () => {
    const cruce = controlar(['borrado'], ['primero']);
    const a = await lanzar(e, primero());
    await cruce.esperarHasta(() => cruce.llego('borrado') || a.termino);
    const b = await lanzar(e, segundo);
    await cruce.esperarHasta(() => b.termino);
    cruce.abrir('borrado');
    const [fallida, guardada] = await Promise.all([a.respuesta, b.respuesta]);

    expect([fallida.status, guardada.status]).toEqual([500, 201]);
    soloElSegundo(guardada.body);
  });

  it.each<[Quien, Quien]>([
    ['primero', 'segundo'],
    ['segundo', 'primero'],
  ])('CA-RF34-38 si fallan los dos (se suelta antes el %s que el %s), no queda nada', async (antes, despues) => {
    const cruce = controlar(['primero', 'segundo'], ['primero', 'segundo']);
    const a = await lanzar(e, primero());
    await cruce.esperarHasta(() => cruce.llego('primero'));
    const b = await lanzar(e, segundo);
    await cruce.esperarHasta(() => cruce.llego('segundo'));
    const lanzadas = { primero: a, segundo: b };
    cruce.abrir(antes);
    await cruce.esperarHasta(() => lanzadas[antes].termino);
    cruce.abrir(despues);
    const respuestas = await Promise.all([a.respuesta, b.respuesta]);

    expect(respuestas.map((r) => r.status)).toEqual([500, 500]);
    expect(e.deudas.docs).toHaveLength(0);
    expect(e.transacciones.docs).toHaveLength(0);

    cruce.sinFallos();
    const posterior = await primero()();

    expect(posterior.status).toBe(201);
    expect(posterior.body.deudaCreada).toBe(true);
    expect(e.deudas.docs).toHaveLength(1);
    expect(e.transacciones.docs).toHaveLength(1);
  });
});
