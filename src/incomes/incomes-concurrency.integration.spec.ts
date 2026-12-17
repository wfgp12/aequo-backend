import {
  crossAtWrite,
  expectError,
  failWritesFrom,
  type IncomesEnvironment,
  USER_ID,
  useIncomesEnvironment,
  uuid,
} from '../../test/incomes/incomes-harness.js';

// Paquete 7.2.1 (RF-44): son cifras de dinero. Un mes nunca se genera dos veces, aunque lleguen varias generaciones a la
// vez, aunque se edite, desactive o elimine el ingreso mientras se genera, aunque se elimine su categoría o aunque
// falle una escritura. Los cruces se recorren escritura por escritura (`crossAtWrite`, `failWritesFrom`): una prueba
// cubre todos los entrelazados posibles.
describe('Ingresos recurrentes: concurrencia y fallos (integración)', () => {
  const e = useIncomesEnvironment();

  /** Más escrituras que cualquier generación de estas pruebas. */
  const MAX_WRITES = 30;
  const LONG = 60_000;
  const MONTHS = ['2026-12', '2027-01', '2027-02'];

  const month = (doc: Record<string, any>) => (doc.date as Date).toISOString().slice(0, 7);

  /**
   * Recorre n = 1, 2, 3… hasta que `step` devuelve `false` (ya no hay una escritura n). Si llega a MAX_WRITES sin
   * terminar, la prueba falla: una barrida incompleta no cubre todos los entrelazados. Devuelve cuántas n recorrió.
   */
  const sweep = async (step: (n: number) => Promise<boolean>): Promise<number> => {
    for (let n = 1; n <= MAX_WRITES; n++) {
      if (!(await step(n))) return n - 1;
    }
    throw new Error(`La barrida llegó a ${MAX_WRITES} escrituras sin terminar: no cubrió todos los entrelazados`);
  };

  /** Dos ingresos recurrentes de la misma categoría, creados el 2026-12-10 y con tres meses vencidos el 2027-02-20. */
  const setupTwo = async () => {
    e.todayIs('2026-12-10');
    const a = await e.register({ description: 'Salario A' });
    const b = await e.register({ description: 'Salario B' });
    e.todayIs('2027-02-20');
    return { a, b };
  };
  /** Un ingreso recurrente con tres meses vencidos. */
  const setupOne = async (changes: Record<string, unknown> = {}) => {
    e.todayIs('2026-12-10');
    const income = await e.register(changes);
    e.todayIs('2027-02-20');
    return income;
  };

  /** Por cada mes, exactamente una transacción de cada ingreso (A y B). */
  const expectEachIncomeOncePerMonth = () => {
    const docs = e.incomes();
    expect(docs).toHaveLength(MONTHS.length * 2);
    for (const name of MONTHS) {
      const ofMonth = docs.filter((doc) => month(doc) === name);
      expect(ofMonth.map((doc) => doc.description).sort(), `mes ${name}`).toEqual(['Salario A', 'Salario B']);
    }
  };

  describe('varias generaciones a la vez', () => {
    it('CA-RF44-14 cuatro generaciones simultáneas, con y sin clave, dejan una transacción de cada ingreso por mes', async () => {
      await setupTwo();

      const responses = await Promise.all([
        e.generate({ key: uuid() }),
        e.generate({ key: uuid() }),
        e.generate(),
        e.generate(),
      ]);

      for (const response of responses) expect(response.status, JSON.stringify(response.body)).toBe(201);
      expectEachIncomeOncePerMonth();
      const ids = responses.flatMap((response) => response.body.items.map((item: { id: string }) => item.id));
      expect(new Set(ids).size).toBe(6);
      expect(ids).toHaveLength(6);
    });

    it(
      'CA-RF44-14 detenida una generación en cada una de sus escrituras, otras dos terminan y no se repite ningún mes',
      async () => {
        const reached = await sweep(async (n) => {
          e.reset();
          await setupTwo();

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [
            () => e.generate(),
            () => e.generate({ key: uuid() }),
          ]);
          if (!result.reached) return false;

          for (const response of result.responses) expect(response.status, `n=${n}`).toBe(201);
          expectEachIncomeOncePerMonth();
          const ids = result.responses.flatMap((r) => r.body.items.map((item: { id: string }) => item.id));
          expect(new Set(ids).size, `n=${n}: las respuestas no repiten ninguna transacción`).toBe(6);
          expect(ids, `n=${n}: entre las tres entregan las seis`).toHaveLength(6);
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );
  });

  describe('un fallo no duplica ni pierde meses (D55)', () => {
    /** Los valores que debe tener cada transacción: los del ingreso antes de editarlo o los de después. */
    const VALUES: Record<string, { amount: number; day: string }> = {
      'Salario A': { amount: 3500000, day: '15' },
      'Salario B': { amount: 3500000, day: '15' },
      'Nuevo A': { amount: 4000000, day: '10' },
      'Nuevo B': { amount: 4100000, day: '10' },
    };

    const expectExactlyOnePerIncomeAndMonth = () => {
      const docs = e.incomes();
      expect(docs).toHaveLength(6);
      for (const name of MONTHS) {
        const ofMonth = docs.filter((doc) => month(doc) === name);
        expect(ofMonth, `mes ${name}`).toHaveLength(2);
        for (const letter of ['A', 'B']) {
          expect(
            ofMonth.filter((doc) => [`Salario ${letter}`, `Nuevo ${letter}`].includes(doc.description)),
            `mes ${name}, ingreso ${letter}`,
          ).toHaveLength(1);
        }
      }
      for (const doc of docs) {
        const expected = VALUES[doc.description];
        expect(expected, `descripción ${doc.description}`).toBeDefined();
        expect({ amount: doc.amount, day: doc.date.toISOString().slice(8, 10) }, doc.description).toEqual(expected);
      }
    };

    const modes: [string, boolean][] = [
      ['solo esa escritura falla', true],
      ['esa escritura y todas las siguientes fallan', false],
    ];

    it.each(modes)(
      'CA-RF44-22 si %s, repetir la generación (con la misma clave) deja una transacción por ingreso y mes',
      async (_mode, only) => {
        const failed = await sweep(async (n) => {
          e.reset();
          await setupTwo();
          const key = uuid();
          const failure = failWritesFrom(e, n, only);
          const response = await e.generate({ key });
          failure.restore();
          if (!failure.triggered()) {
            expect(response.status).toBe(201);
            return false;
          }

          expectError(response, 500, 'INTERNAL_ERROR');
          const retry = await e.generate({ key });
          expect(retry.status, `n=${n}`).toBe(201);
          expectExactlyOnePerIncomeAndMonth();
          return true;
        });

        expect(failed).toBeGreaterThan(1);
      },
      LONG,
    );

    it.each(modes)(
      'CA-RF44-22 si %s y entre el fallo y la repetición se cambian el monto, la descripción y el día, sigue habiendo una por ingreso y mes',
      async (_mode, only) => {
        const failed = await sweep(async (n) => {
          e.reset();
          const { a, b } = await setupTwo();
          const failure = failWritesFrom(e, n, only);
          const response = await e.generate();
          failure.restore();
          if (!failure.triggered()) return false;
          expectError(response, 500, 'INTERNAL_ERROR');

          // Lo ya creado no se reconoce por su contenido: con valores distintos sigue sin repetirse.
          expect((await e.edit(a.id, { amount: 4000000, description: 'Nuevo A', dayOfMonth: 10 })).status).toBe(200);
          expect((await e.edit(b.id, { amount: 4100000, description: 'Nuevo B', dayOfMonth: 10 })).status).toBe(200);
          const retry = await e.generate();

          expect(retry.status, `n=${n}`).toBe(201);
          expectExactlyOnePerIncomeAndMonth();
          return true;
        });

        expect(failed).toBeGreaterThan(1);
      },
      LONG,
    );
  });

  describe('generar mientras se edita, desactiva o elimina (D49)', () => {
    type Variant = {
      name: string;
      change: (id: string) => () => ReturnType<IncomesEnvironment['edit']>;
      status: number;
      /** Lo que debe quedar en la lista al final. */
      expectList: (items: Record<string, unknown>[]) => void;
      /** Si una generación posterior sigue creando lo que falte (true) o ya no crea nada (false). */
      completes: boolean;
    };
    const variants: Variant[] = [
      {
        name: 'cambiar el monto',
        change: (id) => () => e.edit(id, { amount: 4000000 }),
        status: 200,
        expectList: (items) => expect(items.map((item) => item.amount)).toEqual([4000000]),
        completes: true,
      },
      {
        name: 'cambiar el día',
        change: (id) => () => e.edit(id, { dayOfMonth: 10 }),
        status: 200,
        expectList: (items) => expect(items.map((item) => item.dayOfMonth)).toEqual([10]),
        completes: true,
      },
      {
        name: 'desactivarlo',
        change: (id) => () => e.edit(id, { active: false }),
        status: 200,
        expectList: (items) => expect(items.map((item) => item.active)).toEqual([false]),
        completes: false,
      },
      {
        name: 'eliminarlo',
        change: (id) => () => e.remove(id),
        status: 204,
        expectList: (items) => expect(items).toEqual([]),
        completes: false,
      },
    ];

    it.each(variants)(
      'CA-RF44-38 al $name mientras se genera, en cada escritura, no se pierde el cambio ni se repite ningún mes',
      async ({ change, status, expectList, completes }) => {
        const reached = await sweep(async (n) => {
          e.reset();
          const { id } = await setupOne();

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [change(id)]);
          if (!result.reached) return false;
          const [generation, changed] = result.responses;

          expect(generation.status, `n=${n}: la generación`).toBe(201);
          expect(changed.status, `n=${n}: el cambio`).toBe(status);
          // El cambio no se pierde.
          expectList((await e.list()).body.items);
          // Ningún mes se repite.
          const months = e.incomes().map(month);
          expect(new Set(months).size, `n=${n}`).toBe(months.length);
          const created = e.transactions.docs.length;
          expect(created).toBeLessThanOrEqual(MONTHS.length);

          // Después, una generación nueva completa lo que falte si sigue activo y no crea nada si no.
          const after = await e.generate({ key: uuid() });
          expect(after.status, `n=${n}`).toBe(201);
          const monthsAfter = e.incomes().map(month);
          expect(new Set(monthsAfter).size, `n=${n}`).toBe(monthsAfter.length);
          if (completes) expect(e.incomes()).toHaveLength(MONTHS.length);
          else expect(e.incomes(), `n=${n}: no crea más`).toHaveLength(created);
          // Uno eliminado no reaparece.
          expectList((await e.list()).body.items);
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );

    /** Con el cambio primero: se detiene el PATCH justo antes de su escritura y la generación corre entera. */
    const patches: [string, Record<string, unknown>, (items: Record<string, unknown>[]) => void][] = [
      ['el monto', { amount: 4000000 }, (items) => expect(items.map((item) => item.amount)).toEqual([4000000])],
      ['el día', { dayOfMonth: 10 }, (items) => expect(items.map((item) => item.dayOfMonth)).toEqual([10])],
      [
        'active: true sobre uno ya activo',
        { active: true },
        (items) => expect(items.map((item) => item.active)).toEqual([true]),
      ],
    ];

    it.each(patches)(
      'CA-RF44-38 con el PATCH de %s detenido en su escritura mientras se genera, no se pierde el cambio ni se repite ningún mes',
      async (_case, body, expectList) => {
        const reached = await sweep(async (n) => {
          e.reset();
          const { id } = await setupOne();

          const result = await crossAtWrite(e, n, () => e.edit(id, body), [() => e.generate({ key: uuid() })]);
          if (!result.reached) return false;
          const [changed, generation] = result.responses;

          expect(changed.status, `n=${n}: el cambio`).toBe(200);
          expect(generation.status, `n=${n}: la generación`).toBe(201);
          expectList((await e.list()).body.items);
          // Un mes por transacción: ninguno repetido, tampoco en la generación siguiente, que completa lo que falte.
          const months = e.incomes().map(month);
          expect(new Set(months).size, `n=${n}`).toBe(months.length);
          const after = await e.generate({ key: uuid() });
          expect(after.status, `n=${n}`).toBe(201);
          expect(e.incomes().map(month), `n=${n}`).toEqual(MONTHS);
          return true;
        });

        expect(reached).toBeGreaterThan(0);
      },
      LONG,
    );
  });

  describe('generar mientras se elimina su categoría (D51)', () => {
    it(
      'CA-RF44-33 eliminada la categoría en cada escritura de la generación, nada queda apuntando a ella y sigue un mes por ingreso',
      async () => {
        const reached = await sweep(async (n) => {
          e.reset();
          e.categories.records = e.categories.records.filter((category) => category.userId === null);
          e.todayIs('2026-12-10');
          const own = await e.seedCategory('Mi salario', 'INCOME', USER_ID);
          await e.register({ categoryId: own.id });
          e.todayIs('2027-02-20');

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [() => e.deleteCategory(own.id)]);
          if (!result.reached) return false;
          const [generation, deletion] = result.responses;

          expect(generation.status, `n=${n}: la generación`).toBe(201);
          expect(deletion.status, `n=${n}: el borrado`).toBe(204);
          const referencing = (collection: { docs: Record<string, unknown>[] }) =>
            collection.docs.filter((doc) => String(doc.categoryId) === own.id);
          expect(referencing(e.transactions), `n=${n}: transacciones`).toEqual([]);
          expect(referencing(e.recurringIncomes), `n=${n}: ingresos recurrentes`).toEqual([]);

          const again = await e.generate({ key: uuid() });
          expect(again.status).toBe(201);
          expect(e.incomes().map(month), `n=${n}`).toEqual(MONTHS);
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );
  });
});
