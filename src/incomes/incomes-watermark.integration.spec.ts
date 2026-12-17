import {
  crossAtWrite,
  expectError,
  type IncomesEnvironment,
  OTHER_USER_ID,
  USER_ID,
  useIncomesEnvironment,
  uuid,
} from '../../test/incomes/incomes-harness.js';

// Refuerzo del paquete 7.2.1 (RF-44), a partir del reporte de mutación del servicio. Comprueba lo que las pruebas de
// generación no distinguían: que el avance del mes de cada ingreso toca solo a ese ingreso, solo mientras siga activo
// y sin retroceder, que una edición o una reactivación que se cruza con otra petición no pisa lo que la otra hizo y
// que el seguimiento de la categoría solo mueve lo que acaba de crear la generación en curso.
//
// «El mes quedó atendido» se comprueba por su efecto observable (D47): una transacción generada que el usuario elimina
// no vuelve a aparecer. Si el avance de un ingreso no se hizo, o retrocedió, esa transacción reaparece.
describe('Ingresos recurrentes: avance de meses, reactivación y categoría (integración)', () => {
  const e = useIncomesEnvironment();

  const MAX_WRITES = 30;
  const LONG = 60_000;
  const MONTHS = ['2026-12', '2027-01', '2027-02'];

  const month = (doc: Record<string, any>) => (doc.date as Date).toISOString().slice(0, 7);
  const of = (description: string, userId = USER_ID) => e.incomes(userId).filter((doc) => doc.description === description);

  /** Recorre n = 1, 2, 3… hasta que `step` devuelve `false`; si llega a MAX_WRITES sin terminar, falla. */
  const sweep = async (step: (n: number) => Promise<boolean>): Promise<number> => {
    for (let n = 1; n <= MAX_WRITES; n++) {
      if (!(await step(n))) return n - 1;
    }
    throw new Error(`La barrida llegó a ${MAX_WRITES} escrituras sin terminar: no cubrió todos los entrelazados`);
  };

  /**
   * Elimina por la API todo lo generado del usuario y vuelve a generar: si cada mes quedó atendido, no se crea nada.
   * Devuelve las transacciones que reaparecieron.
   */
  const regeneratedAfterDeletingAll = async (token?: string) => {
    const userId = token === e.otherToken ? OTHER_USER_ID : USER_ID;
    for (const doc of e.incomes(userId)) {
      expect((await e.deleteTransaction(String(doc._id), { token })).status).toBe(204);
    }
    const response = await e.generate({ token, key: uuid() });
    expect(response.status).toBe(201);
    return response.body.items as Record<string, any>[];
  };

  /** Detiene la próxima escritura de la colección (la primera que no sea una lectura) hasta llamar a `release`. */
  const holdNextWrite = (collection: IncomesEnvironment['recurringIncomes']) => {
    let release!: () => void;
    let notify!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const reached = new Promise<void>((resolve) => (notify = resolve));
    collection.onOperation = async (operation) => {
      if (operation === 'read') return;
      collection.onOperation = undefined;
      notify();
      await gate;
    };
    return { reached, release };
  };

  /** Lanza la petición y espera a que quede detenida en su escritura (o a que termine sin llegar a ella: falla). */
  const startHeld = async (hold: ReturnType<typeof holdNextWrite>, req: () => Promise<unknown> | PromiseLike<unknown>) => {
    let finished = false;
    const response = Promise.resolve(req()).finally(() => (finished = true)) as Promise<{ status: number; body: any }>;
    response.catch(() => undefined);
    await Promise.race([hold.reached, response]);
    expect(finished, 'la petición terminó sin pasar por la escritura que debía detenerse').toBe(false);
    return { response };
  };

  describe('el avance de un ingreso no toca a los demás (D47)', () => {
    it('CA-RF44-19 con tres ingresos de dos usuarios, cada generación atiende solo los suyos y lo eliminado no reaparece', async () => {
      // El del otro usuario se crea primero: es el primero que encontraría un avance sin filtrar por ingreso.
      e.todayIs('2026-12-10');
      await e.register({ description: 'Salario C' }, { token: e.otherToken });
      await e.register({ description: 'Salario A' });
      await e.register({ description: 'Salario B' });
      e.todayIs('2027-02-20');

      const mine = await e.generate({ key: uuid() });
      expect(mine.status).toBe(201);
      expect(mine.body.items).toHaveLength(6);
      // Generar los del usuario A no adelanta ni atrasa el ingreso del otro usuario: sus tres meses siguen pendientes.
      expect(e.incomes(OTHER_USER_ID)).toEqual([]);
      const others = await e.generate({ token: e.otherToken, key: uuid() });
      expect(others.status).toBe(201);
      expect(others.body.items.map((item: { date: string }) => item.date)).toEqual([
        '2026-12-15',
        '2027-01-15',
        '2027-02-15',
      ]);

      // Cada ingreso quedó atendido hasta febrero: lo que se elimina no vuelve.
      expect(await regeneratedAfterDeletingAll()).toEqual([]);
      expect(await regeneratedAfterDeletingAll(e.otherToken)).toEqual([]);
    });
  });

  describe('generaciones que se cruzan no hacen retroceder el avance (D47)', () => {
    it(
      'CA-RF44-14 con otra generación completa mientras la primera está detenida en cada escritura, lo eliminado después no reaparece',
      async () => {
        const reached = await sweep(async (n) => {
          e.reset();
          e.todayIs('2026-12-10');
          await e.register({ description: 'Salario A' });
          await e.register({ description: 'Salario B' });
          e.todayIs('2027-02-20');

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [() => e.generate({ key: uuid() })]);
          if (!result.reached) return false;

          for (const response of result.responses) expect(response.status, `n=${n}`).toBe(201);
          expect(e.incomes().map(month).sort(), `n=${n}`).toEqual([...MONTHS, ...MONTHS].sort());
          expect(await regeneratedAfterDeletingAll(), `n=${n}: reaparecieron meses ya atendidos`).toEqual([]);
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );
  });

  describe('desactivar o eliminar mientras se genera: la generación en curso se detiene (D49)', () => {
    type Variant = {
      name: string;
      change: (id: string) => () => ReturnType<IncomesEnvironment['edit']>;
      status: number;
    };
    const variants: Variant[] = [
      { name: 'desactivarlo', change: (id) => () => e.edit(id, { active: false }), status: 200 },
      { name: 'eliminarlo', change: (id) => () => e.remove(id), status: 204 },
    ];

    it.each(variants)(
      'CA-RF44-38 al $name mientras se genera, en cada escritura, no se siguen creando sus meses y el otro ingreso termina completo',
      async ({ change, status }) => {
        const reached = await sweep(async (n) => {
          e.reset();
          e.todayIs('2026-12-10');
          const a = await e.register({ description: 'Salario A' });
          await e.register({ description: 'Salario B' });
          e.todayIs('2027-02-20');
          let before = -1;

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [
            () => {
              before = of('Salario A').length;
              return change(a.id)();
            },
          ]);
          if (!result.reached) return false;

          expect(result.responses[0].status, `n=${n}: la generación`).toBe(201);
          expect(result.responses[1].status, `n=${n}: el cambio`).toBe(status);
          // A lo sumo la transacción que ya estaba en camino: después del cambio no se crea ningún mes más de ese ingreso.
          expect(of('Salario A').length, `n=${n}: meses creados después del cambio`).toBeLessThanOrEqual(before + 1);
          // El otro ingreso no se ve afectado.
          expect(of('Salario B').map(month), `n=${n}`).toEqual(MONTHS);

          // Una generación posterior no crea nada del ingreso cambiado y lo atendido del otro no reaparece.
          const countA = of('Salario A').length;
          const after = await e.generate({ key: uuid() });
          expect(after.status).toBe(201);
          expect(of('Salario A'), `n=${n}`).toHaveLength(countA);
          expect(of('Salario B').map(month), `n=${n}`).toEqual(MONTHS);
          expect(await regeneratedAfterDeletingAll(), `n=${n}`).toEqual([]);
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );
  });

  describe('reactivar (D48)', () => {
    it('CA-RF44-30 editar sin active un ingreso inactivo no mueve su mes de inicio, aunque la edición use otra zona horaria', async () => {
      e.todayIs('2026-12-10');
      const { id } = await e.register();
      e.todayIs('2027-01-20');
      expect((await e.generate()).status).toBe(201);
      expect((await e.edit(id, { active: false })).status).toBe(200);

      // En Kiritimati (UTC+14) ya es el 16 de marzo: si la edición contara como reactivación, el inicio pasaría a abril.
      e.todayIs('2027-03-15T11:00:00.000Z');
      const edited = await e.edit(id, { amount: 4000000 }, { zone: 'Pacific/Kiritimati' });
      expect(edited.status).toBe(200);
      expect(edited.body).toMatchObject({ amount: 4000000, active: false });

      // Se reactiva el 15 de marzo en UTC: ese día aún cuenta y marzo se genera.
      e.todayIs('2027-03-15T12:00:00.000Z');
      expect((await e.edit(id, { active: true })).status).toBe(200);
      const items = (await e.generate()).body.items;
      expect(items.map((item: { date: string }) => item.date)).toEqual(['2027-03-15']);
    });

    it('CA-RF44-30 una reactivación que se cruza con otra y con una generación no hace retroceder el mes ya atendido', async () => {
      e.todayIs('2026-12-10');
      const { id } = await e.register();
      e.todayIs('2027-01-20');
      expect((await e.generate()).status).toBe(201);
      expect((await e.edit(id, { active: false })).status).toBe(200);

      // La primera reactivación lee el ingreso inactivo y queda detenida justo antes de escribir.
      e.todayIs('2027-03-10');
      const hold = holdNextWrite(e.recurringIncomes);
      const { response: first } = await startHeld(hold, () => e.edit(id, { active: true }));
      // Mientras tanto otra reactivación se completa y una generación atiende marzo.
      expect((await e.edit(id, { active: true })).status).toBe(200);
      e.todayIs('2027-03-15');
      const generation = await e.generate({ key: uuid() });
      expect(generation.body.items.map((item: { date: string }) => item.date)).toEqual(['2027-03-15']);

      hold.release();
      const released = await first;
      expect(released.status).toBe(200);
      expect(released.body.active).toBe(true);
      // Marzo sigue atendido: lo que se elimina no vuelve.
      expect(await regeneratedAfterDeletingAll()).toEqual([]);
    });
  });

  describe('editar un ingreso que se elimina entre la lectura y la escritura (D53)', () => {
    it.each([
      ['un cambio de monto', false, { amount: 4000000 }],
      ['una reactivación', true, { active: true }],
    ])('CA-RF44-39 %s responde 404 y no recrea ni crea nada', async (_case, inactive, changes) => {
      e.todayIs('2026-12-10');
      const { id } = await e.register();
      if (inactive) {
        expect((await e.edit(id, { active: false })).status).toBe(200);
        e.todayIs('2027-03-10');
      }

      const hold = holdNextWrite(e.recurringIncomes);
      const { response: edit } = await startHeld(hold, () => e.edit(id, changes));
      expect((await e.remove(id)).status).toBe(204);
      hold.release();

      expectError(await edit, 404, 'RECURRING_INCOME_NOT_FOUND');
      expect(e.recurringIncomes.docs).toEqual([]);
      expect(e.transactions.docs).toEqual([]);
      expect((await e.list()).body.items).toEqual([]);
    });
  });

  describe('seguimiento de la categoría (D51)', () => {
    /** Una categoría personal de ingresos del usuario A. */
    const category = (name: string) => e.seedCategory(name, 'INCOME', USER_ID);
    const categoryOf = (docs: Record<string, any>[]) => docs.map((doc) => String(doc.categoryId));

    it('CA-RF44-33 dos ingresos de categorías distintas generan cada uno en la suya', async () => {
      const own = await category('Mi salario');
      e.todayIs('2026-12-10');
      await e.register({ description: 'Salario A', categoryId: own.id });
      await e.register({ description: 'Salario B', categoryId: e.salary.id });
      e.todayIs('2027-02-20');

      expect((await e.generate()).status).toBe(201);

      expect(categoryOf(of('Salario A'))).toEqual([own.id, own.id, own.id]);
      expect(categoryOf(of('Salario B'))).toEqual([e.salary.id, e.salary.id, e.salary.id]);
    });

    it(
      'CA-RF44-26 cambiar la categoría de un ingreso mientras se genera no cambia lo generado antes ni lo de otro ingreso',
      async () => {
        const x = await category('Salario X');
        const y = await category('Salario Y');
        const reached = await sweep(async (n) => {
          e.reset();
          e.todayIs('2026-12-10');
          const a = await e.register({ description: 'Salario A', categoryId: x.id });
          await e.register({ description: 'Salario B', categoryId: x.id });
          // Diciembre se genera antes del cambio, para los dos.
          e.todayIs('2026-12-20');
          expect((await e.generate()).status).toBe(201);
          e.todayIs('2027-02-20');

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [
            () => e.edit(a.id, { categoryId: y.id }),
          ]);
          if (!result.reached) return false;

          expect(result.responses[0].status, `n=${n}`).toBe(201);
          expect(result.responses[1].status, `n=${n}`).toBe(200);
          expect(categoryOf(of('Salario B')), `n=${n}: el otro ingreso no cambia`).toEqual([x.id, x.id, x.id]);
          const december = of('Salario A').find((doc) => month(doc) === '2026-12');
          expect(String(december?.categoryId), `n=${n}: lo generado antes del cambio no cambia`).toBe(x.id);
          for (const doc of of('Salario A')) expect([x.id, y.id], `n=${n}`).toContain(String(doc.categoryId));

          // Una generación posterior ya usa la categoría nueva para lo que falte, y diciembre no se mueve.
          expect(of('Salario A')).toHaveLength(3);
          expect(String(of('Salario A').find((doc) => month(doc) === '2026-12')?.categoryId)).toBe(x.id);
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );

    it(
      'CA-RF44-26 una transacción que el usuario recategorizó mientras se genera no la pisa el seguimiento',
      async () => {
        const x = await category('Salario X');
        const y = await category('Salario Y');
        const z = await category('Salario Z');
        const reached = await sweep(async (n) => {
          e.reset();
          e.todayIs('2026-12-10');
          const a = await e.register({ description: 'Salario A', categoryId: x.id });
          e.todayIs('2027-02-20');
          let edited: string | undefined;

          const result = await crossAtWrite(e, n, () => e.generate({ key: uuid() }), [
            () => e.edit(a.id, { categoryId: y.id }),
            () => {
              // Una de las ya creadas (si hay alguna) pasa a la categoría Z por la API de transacciones.
              const created = e.transactions.docs[0];
              edited = created ? String(created._id) : undefined;
              return created ? e.editTransaction(edited!, { categoryId: z.id }) : e.list();
            },
          ]);
          if (!result.reached) return false;

          for (const response of result.responses) expect(response.status, `n=${n}`).toBeLessThan(300);
          if (edited) {
            const doc = e.transactions.docs.find((item) => String(item._id) === edited);
            expect(String(doc?.categoryId), `n=${n}: la recategorizada conserva Z`).toBe(z.id);
          }
          return true;
        });

        expect(reached).toBeGreaterThan(1);
      },
      LONG,
    );
  });
});
