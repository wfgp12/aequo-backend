import { useIncomesEnvironment } from '../../test/incomes/incomes-harness.js';

// Paquete 7.2.1 (RF-44): el mes de inicio (D45), los cambios (D49, D50), desactivar y reactivar (D48).
describe('Ingresos recurrentes: primer mes, cambios, desactivar y reactivar (integración)', () => {
  const e = useIncomesEnvironment();

  const generated = async (day: string, options?: { zone?: string }) => {
    e.todayIs(day);
    const response = await e.generate(options);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.items as Record<string, unknown>[];
  };
  const dates = (items: Record<string, unknown>[]) => items.map((item) => item.date);
  /** Registra un ingreso recurrente «hoy» (`day`). */
  const registerOn = (day: string, changes: Record<string, unknown> = {}, options?: { zone?: string }) => {
    e.todayIs(day);
    return e.register(changes, options);
  };

  describe('primer mes (D45)', () => {
    it('CA-RF44-23 creado antes de su día genera el de ese mes', async () => {
      await registerOn('2026-12-10');

      expect(await generated('2026-12-14')).toEqual([]);
      expect(dates(await generated('2026-12-15'))).toEqual(['2026-12-15']);
    });

    it('CA-RF44-23 creado el mismo día de su día genera el de ese mes ese mismo día', async () => {
      await registerOn('2026-12-15');

      expect(dates(await generated('2026-12-15'))).toEqual(['2026-12-15']);
      expect(e.transactions.docs).toHaveLength(1);
    });

    it('CA-RF44-23 crear no genera por sí mismo', async () => {
      await registerOn('2026-12-15');

      expect(e.transactions.docs).toHaveLength(0);
    });

    it('CA-RF44-23 creado después de su día no genera nunca el de ese mes: el primero es enero', async () => {
      await registerOn('2026-12-16');

      expect(await generated('2026-12-16')).toEqual([]);
      expect(await generated('2026-12-31')).toEqual([]);
      expect(dates(await generated('2027-02-15'))).toEqual(['2027-01-15', '2027-02-15']);
    });

    it('CA-RF44-24 con día 31 creado el 28 de febrero genera febrero ese día', async () => {
      await registerOn('2027-02-28', { dayOfMonth: 31 });

      expect(dates(await generated('2027-02-28'))).toEqual(['2027-02-28']);
    });

    it('CA-RF44-24 con día 31 creado el 30 de abril genera abril ese día', async () => {
      await registerOn('2027-04-30', { dayOfMonth: 31 });

      expect(dates(await generated('2027-04-30'))).toEqual(['2027-04-30']);
    });

    it('CA-RF44-25 la zona horaria decide el primer mes: en Bogotá todavía es el 15', async () => {
      const instant = '2026-12-16T03:00:00.000Z';
      await registerOn(instant, {}, { zone: 'America/Bogota' });

      expect(dates(await generated(instant, { zone: 'America/Bogota' }))).toEqual(['2026-12-15']);
    });

    it('CA-RF44-25 el mes de inicio queda fijado al crear: generar después sin header en ese mismo instante sigue dando el 15 de diciembre', async () => {
      const instant = '2026-12-16T03:00:00.000Z';
      await registerOn(instant, {}, { zone: 'America/Bogota' });

      expect(dates(await generated(instant))).toEqual(['2026-12-15']);
    });

    it('CA-RF44-25 sin el header (UTC) ya es el 16 y el primero es enero', async () => {
      const instant = '2026-12-16T03:00:00.000Z';
      await registerOn(instant);

      expect(await generated(instant)).toEqual([]);
      expect(dates(await generated('2027-01-15'))).toEqual(['2027-01-15']);
    });
  });

  describe('cambios en lo que aún no se genera', () => {
    it('CA-RF44-26 los valores nuevos aplican al mes siguiente y el generado no cambia', async () => {
      const { id } = await registerOn('2026-12-10');
      await generated('2026-12-15');
      const december = e.state().transactions;

      const edited = await e.edit(id, {
        amount: 4000000,
        description: 'Aporte',
        categoryId: e.otherIncome.id,
        paymentMethod: 'CASH',
      });
      const january = await generated('2027-01-15');

      expect(edited.status).toBe(200);
      expect(january).toHaveLength(1);
      expect(january[0]).toMatchObject({
        amount: 4000000,
        description: 'Aporte',
        categoryId: e.otherIncome.id,
        paymentMethod: 'CASH',
        date: '2027-01-15',
      });
      expect(e.state().transactions.slice(0, 1)).toEqual(december);
    });

    it('CA-RF44-27 cambiar el día antes de generar usa el día nuevo aunque ya haya pasado', async () => {
      const { id } = await registerOn('2026-12-10');
      await e.edit(id, { dayOfMonth: 5 });

      expect(dates(await generated('2026-12-10'))).toEqual(['2026-12-05']);
    });

    it('CA-RF44-27 con diciembre ya generado, cambiar el día no repite diciembre y enero usa el día nuevo', async () => {
      const { id } = await registerOn('2026-12-10');
      await generated('2026-12-15');

      await e.edit(id, { dayOfMonth: 20 });
      e.todayIs('2026-12-16');
      const same = await e.generate();

      expect(same.body).toEqual({ items: [] });
      expect(dates(await generated('2026-12-25'))).toEqual([]);
      expect(dates(await generated('2027-01-20'))).toEqual(['2027-01-20']);
      expect(e.incomes()).toHaveLength(2);
    });

    it('CA-RF44-27 el día nuevo no hace volver al mes anterior al de inicio', async () => {
      const { id } = await registerOn('2026-12-20');
      await e.edit(id, { dayOfMonth: 25 });

      expect(await generated('2026-12-25')).toEqual([]);
      expect(dates(await generated('2027-01-25'))).toEqual(['2027-01-25']);
    });
  });

  describe('meses ya vencidos sin generar (D49)', () => {
    it('CA-RF44-28 editar el monto antes de generar hace que los meses atrasados lleven el monto nuevo', async () => {
      const { id } = await registerOn('2026-12-10');
      e.todayIs('2027-02-20');

      await e.edit(id, { amount: 4000000 });
      const items = await generated('2027-02-20');

      expect(dates(items)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
      expect(items.map((item) => item.amount)).toEqual([4000000, 4000000, 4000000]);
      expect(e.transactions.docs).toHaveLength(3);
    });

    it('CA-RF44-28 desactivar antes de generar no crea nada, tampoco después de reactivar', async () => {
      const { id } = await registerOn('2026-12-10');
      e.todayIs('2027-02-20');

      await e.edit(id, { active: false });
      expect(await generated('2027-02-20')).toEqual([]);
      await e.edit(id, { active: true });

      expect(await generated('2027-02-20')).toEqual([]);
      expect(e.transactions.docs).toHaveLength(0);
    });

    it('CA-RF44-28 eliminar antes de generar no crea nada', async () => {
      const { id } = await registerOn('2026-12-10');
      e.todayIs('2027-02-20');

      await e.remove(id);

      expect(await generated('2027-02-20')).toEqual([]);
      expect(e.transactions.docs).toHaveLength(0);
      expect((await e.list()).body).toEqual({ items: [] });
    });
  });

  describe('desactivar y reactivar (D48)', () => {
    it('CA-RF44-29 desactivar detiene la generación de ese ingreso y los demás siguen', async () => {
      const a = await registerOn('2026-12-10', { description: 'Salario A' });
      await e.register({ description: 'Salario B' });
      await generated('2026-12-15');

      const first = await e.edit(a.id, { active: false });
      const repeated = await e.edit(a.id, { active: false });
      const items = await generated('2027-01-15');

      expect(first.status).toBe(200);
      expect(repeated.status).toBe(200);
      expect(items.map((item) => item.description)).toEqual(['Salario B']);
      const listed = (await e.list()).body.items as { description: string; active: boolean }[];
      expect(listed.find((item) => item.description === 'Salario A')?.active).toBe(false);
    });

    it('CA-RF44-30 reactivar el 10 de marzo no rellena enero ni febrero: solo genera marzo', async () => {
      const { id } = await registerOn('2026-12-10');
      await generated('2026-12-15');
      await e.edit(id, { active: false });

      e.todayIs('2027-03-10');
      await e.edit(id, { active: true });

      expect(dates(await generated('2027-03-15'))).toEqual(['2027-03-15']);
      expect(e.incomeDates()).toEqual(['2026-12-15', '2027-03-15']);
    });

    it('CA-RF44-30 reactivar el 16 de marzo (el día ya pasó) empieza en abril', async () => {
      const { id } = await registerOn('2026-12-10');
      await generated('2026-12-15');
      await e.edit(id, { active: false });

      e.todayIs('2027-03-16');
      await e.edit(id, { active: true });

      expect(await generated('2027-03-20')).toEqual([]);
      expect(dates(await generated('2027-04-15'))).toEqual(['2027-04-15']);
    });

    it('CA-RF44-30 reactivar nunca deja un mes de inicio anterior al que ya tenía', async () => {
      const { id } = await registerOn('2026-12-20');
      await e.edit(id, { dayOfMonth: 25 });
      await e.edit(id, { active: false });
      await e.edit(id, { active: true });

      expect(await generated('2026-12-25')).toEqual([]);
      expect(dates(await generated('2027-01-25'))).toEqual(['2027-01-25']);
    });

    it('CA-RF44-31 desactivar y reactivar antes del día y sin haber generado: diciembre se genera el 15', async () => {
      const { id } = await registerOn('2026-12-10');

      await e.edit(id, { active: false });
      await e.edit(id, { active: true });

      expect(dates(await generated('2026-12-15'))).toEqual(['2026-12-15']);
    });

    it.each(['2026-12-15', '2026-12-16'])(
      'CA-RF44-31 desactivar y reactivar el %s con diciembre ya generado no crea un segundo diciembre',
      async (reactivation) => {
        const { id } = await registerOn('2026-12-10');
        await generated('2026-12-15');

        e.todayIs(reactivation);
        await e.edit(id, { active: false });
        await e.edit(id, { active: true });

        expect(await generated(reactivation)).toEqual([]);
        expect(await generated('2026-12-20')).toEqual([]);
        expect(e.incomes()).toHaveLength(1);
      },
    );

    it('CA-RF44-32 enviar active: true a uno ya activo no mueve el mes de inicio', async () => {
      const { id } = await registerOn('2026-12-10');
      e.todayIs('2027-02-20');

      const response = await e.edit(id, { active: true });
      const items = await generated('2027-02-20');

      expect(response.status).toBe(200);
      expect(dates(items)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
    });
  });
});
