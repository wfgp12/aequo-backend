import { type Doc, useDebtsEnvironment } from '../../test/debts/debts-harness.js';
import { waitUntil, launch } from '../../test/debts/cross-requests.js';

// Corrección del 6.1.2 (RF-34): deshacer la deuda recién creada no puede dejar huérfano el préstamo de otra petición.
describe('Deudas: dos préstamos cruzados de un acreedor nuevo y falla un guardado (integración)', () => {
  const e = useDebtsEnvironment();

  const FIRST_AMOUNT = 500000;
  const SECOND_AMOUNT = 200000;

  type Who = 'first' | 'second';
  type Point = Who | 'deleted';

  /**
   * Controla los dos préstamos: cada punto (guardar el préstamo de cada petición, o borrar una deuda) tiene una
   * compuerta, cerrada solo si se pide, y se puede hacer fallar el guardado de cualquiera de los dos. Las peticiones se
   * distinguen por su monto. Nada espera por tiempo: si una petición está esperando a la otra, la base se queda quieta y
   * la prueba sigue.
   */
  const control = (closed: Point[], fail: Who[]) => {
    let operations = 0;
    const arrived = new Set<Point>();
    const gates = new Map<Point, { opened: Promise<void>; open: () => void }>();
    for (const point of ['first', 'second', 'deleted'] as const) {
      let open!: () => void;
      const opened = new Promise<void>((resolve) => (open = resolve));
      gates.set(point, { opened, open });
      if (!closed.includes(point)) open();
    }
    const pass = (point: Point) => {
      arrived.add(point);
      return gates.get(point)!.opened;
    };

    const toFail = new Set(fail);
    const originalCreate = e.transactions.create.bind(e.transactions);
    vi.spyOn(e.transactions, 'create').mockImplementation(async (data: Doc) => {
      operations++;
      const who: Who = data.amount === FIRST_AMOUNT ? 'first' : 'second';
      await pass(who);
      if (toFail.has(who)) throw new Error('Fallo simulado al guardar el préstamo');
      return originalCreate(data);
    });
    e.transactions.onOperation = () => void operations++;
    e.debts.onOperation = async (operation) => {
      operations++;
      if (operation === 'delete') await pass('deleted');
    };

    return {
      reached: (point: Point) => arrived.has(point),
      open: (point: Point) => gates.get(point)!.open(),
      waitUntil: (done: () => boolean) => waitUntil(() => operations, done),
      withoutFailures: () => toFail.clear(),
    };
  };

  const first = (changes: Doc = {}) => () =>
    e.register(e.baseLoan({ amount: FIRST_AMOUNT, date: '2026-11-10', ...changes }));
  const second = () =>
    e.register(e.baseLoan({ creditor: 'juan pérez', amount: SECOND_AMOUNT, date: '2026-11-11' }));

  /** Queda exactamente una deuda, la de la respuesta del segundo, con exactamente su préstamo. */
  const onlySecond = (body: Doc) => {
    expect(e.debts.docs.map((debt) => String(debt._id))).toEqual([body.debt.id]);
    expect(String(e.debts.docs[0].creditor).toLocaleLowerCase('es')).toBe('juan pérez');
    expect(e.transactions.docs.map((t) => [t.amount, String(t.debtId)])).toEqual([[SECOND_AMOUNT, body.debt.id]]);
  };

  it('CA-RF34-36 si el primero falla después de que el segundo guardó, la deuda se queda con el préstamo del segundo', async () => {
    const crossing = control(['first'], ['first']);
    const a = await launch(e, first({ interestType: 'RATE', interestValue: 0.02 }));
    await crossing.waitUntil(() => crossing.reached('first'));
    const b = await launch(e, second);
    await crossing.waitUntil(() => b.finished);
    // Si la solución hace esperar al segundo detrás del primero, este orden no puede darse: entonces solo se exigen
    // las condiciones que valen en cualquier orden (D2).
    const secondSavedFirst = e.transactions.docs.length === 1;
    crossing.open('first');
    const [failed, saved] = await Promise.all([a.response, b.response]);

    expect([failed.status, saved.status]).toEqual([500, 201]);
    onlySecond(saved.body);
    if (!secondSavedFirst) return;
    expect(saved.body.debtCreated).toBe(false);
    expect(e.debts.docs[0]).toMatchObject({ creditor: 'Juan Pérez', interestType: 'RATE', interestValue: 0.02 });
    const { body } = await e.list();
    expect(body.items).toHaveLength(1);
    expect(body.items[0].borrowed).toBe(SECOND_AMOUNT);
    expect(body.items[0].loans.map((p: Doc) => p.id)).toEqual([saved.body.loan.id]);
  });

  it('CA-RF34-37 el primero falla cuando el segundo ya encontró la deuda y va a guardar: no queda huérfano', async () => {
    const crossing = control(['first', 'second'], ['first']);
    const a = await launch(e, first());
    await crossing.waitUntil(() => crossing.reached('first'));
    const b = await launch(e, second);
    await crossing.waitUntil(() => crossing.reached('second'));
    crossing.open('first');
    await crossing.waitUntil(() => a.finished);
    crossing.open('second');
    const [failed, saved] = await Promise.all([a.response, b.response]);

    expect([failed.status, saved.status]).toEqual([500, 201]);
    onlySecond(saved.body);
  });

  it('CA-RF34-37 el segundo llega mientras el primero está deshaciendo la deuda: no queda huérfano', async () => {
    const crossing = control(['deleted'], ['first']);
    const a = await launch(e, first());
    await crossing.waitUntil(() => crossing.reached('deleted') || a.finished);
    const b = await launch(e, second);
    await crossing.waitUntil(() => b.finished);
    crossing.open('deleted');
    const [failed, saved] = await Promise.all([a.response, b.response]);

    expect([failed.status, saved.status]).toEqual([500, 201]);
    onlySecond(saved.body);
  });

  it.each<[Who, Who]>([
    ['first', 'second'],
    ['second', 'first'],
  ])('CA-RF34-38 si fallan los dos (se suelta antes el %s que el %s), no queda nada', async (before, after) => {
    const crossing = control(['first', 'second'], ['first', 'second']);
    const a = await launch(e, first());
    await crossing.waitUntil(() => crossing.reached('first'));
    const b = await launch(e, second);
    await crossing.waitUntil(() => crossing.reached('second'));
    const launched = { first: a, second: b };
    crossing.open(before);
    await crossing.waitUntil(() => launched[before].finished);
    crossing.open(after);
    const responses = await Promise.all([a.response, b.response]);

    expect(responses.map((r) => r.status)).toEqual([500, 500]);
    expect(e.debts.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);

    crossing.withoutFailures();
    const later = await first()();

    expect(later.status).toBe(201);
    expect(later.body.debtCreated).toBe(true);
    expect(e.debts.docs).toHaveLength(1);
    expect(e.transactions.docs).toHaveLength(1);
  });
});
