import { OTHER_USER_ID, USER_ID, useIncomesEnvironment, uuid } from '../../test/incomes/incomes-harness.js';

// Paquete 7.2.1 (RF-44): la generación mensual de los ingresos recurrentes. Cada prueba parte de «hoy» fijado con
// `todayIs`; el ingreso recurrente base se crea el 2026-12-10 (su mes de inicio es diciembre).
describe('Ingresos recurrentes: generación mensual (integración)', () => {
  const e = useIncomesEnvironment();

  const generated = async (day: string, options?: { zone?: string; key?: string }) => {
    e.todayIs(day);
    const response = await e.generate(options);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.items as Record<string, unknown>[];
  };
  const dates = (items: Record<string, unknown>[]) => items.map((item) => item.date);

  beforeEach(() => e.todayIs('2026-12-10'));

  it('CA-RF44-10 genera el ingreso el día indicado como una transacción ordinaria de ingreso', async () => {
    await e.register();
    e.todayIs('2026-12-15');

    const response = await e.generate();

    expect(response.status).toBe(201);
    expect(response.body.items).toHaveLength(1);
    expect(response.body.items[0]).toMatchObject({
      type: 'INCOME',
      flowType: 'REGULAR',
      amount: 3500000,
      date: '2026-12-15',
      categoryId: e.salary.id,
      paymentMethod: 'TRANSFER',
      description: 'Salario',
    });
    expect(e.transactions.docs).toHaveLength(1);
    expect(e.transactions.docs[0]).toMatchObject({ type: 'INCOME', flowType: 'REGULAR', amount: 3500000 });
    expect(String(e.transactions.docs[0].userId)).toBe(USER_ID);
  });

  it('CA-RF44-10 con dos ingresos de días distintos devuelve la fecha más antigua primero, no el orden de creación', async () => {
    e.todayIs('2026-12-05');
    await e.register({ description: 'Prima', dayOfMonth: 20 });
    await e.register({ description: 'Salario', dayOfMonth: 10 });

    const items = await generated('2026-12-25');

    expect(items.map((item) => [item.description, item.date])).toEqual([
      ['Salario', '2026-12-10'],
      ['Prima', '2026-12-20'],
    ]);
  });

  it('CA-RF44-10 con varios meses y varios ingresos las fechas salen en orden ascendente', async () => {
    e.todayIs('2026-12-05');
    await e.register({ description: 'Prima', dayOfMonth: 20 });
    await e.register({ description: 'Salario', dayOfMonth: 10 });

    const items = await generated('2027-01-25');

    expect(dates(items)).toEqual(['2026-12-10', '2026-12-20', '2027-01-10', '2027-01-20']);
  });

  it('CA-RF44-10 cada transacción devuelta tiene la misma forma que la de POST /transactions y que la de GET /transactions', async () => {
    await e.register();
    e.todayIs('2026-12-15');
    const manual = await e.send('post', '/transactions', {
      type: 'INCOME',
      amount: 3500000,
      date: '2026-12-15',
      categoryId: e.salary.id,
      paymentMethod: 'TRANSFER',
      description: 'Salario',
    });
    expect(manual.status).toBe(201);

    const items = await generated('2026-12-15');
    const listed = (await e.listTransactions()).body.items as Record<string, unknown>[];

    expect(Object.keys(items[0]).sort()).toEqual(Object.keys(manual.body).sort());
    expect(items[0].category).toEqual({
      id: e.salary.id,
      name: 'Salario',
      type: 'INCOME',
      isDefault: true,
      systemKey: 'SALARY',
      icon: 'TAG',
    });
    expect(listed.find((item) => item.id === items[0].id)).toEqual(items[0]);
  });

  it('CA-RF44-10 la transacción lleva el método de pago del ingreso recurrente', async () => {
    await e.register({ paymentMethod: 'CASH' });

    const items = await generated('2026-12-15');

    expect(items[0]).toMatchObject({ paymentMethod: 'CASH' });
  });

  it('CA-RF44-11 no genera antes de su día', async () => {
    await e.register();

    const items = await generated('2026-12-14');

    expect(items).toEqual([]);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it('CA-RF44-11 genera con la fecha de su día, no la de hoy', async () => {
    await e.register();

    const items = await generated('2026-12-18');

    expect(dates(items)).toEqual(['2026-12-15']);
  });

  describe('cuenta como cualquier otro ingreso (ADR-014)', () => {
    beforeEach(async () => {
      await e.register();
      await generated('2026-12-15');
    });

    it('CA-RF44-12 suma al ingreso y al balance del reporte del mes', async () => {
      const response = await e.period('2026-12');

      expect(response.status).toBe(200);
      expect(response.body.income).toBe(3500000);
      expect(response.body.balance).toBe(3500000);
    });

    it('CA-RF44-12 es el ingreso propio del progreso del ahorro del mes', async () => {
      const response = await e.progress('2026-12');

      expect(response.status).toBe(200);
      expect(response.body.ownIncome).toBe(3500000);
    });

    it('CA-RF44-12 aparece en GET /transactions', async () => {
      const response = await e.listTransactions();

      expect(response.status).toBe(200);
      expect(response.body.items).toHaveLength(1);
      expect(response.body.items[0]).toMatchObject({ type: 'INCOME', amount: 3500000, date: '2026-12-15' });
    });

    it('CA-RF44-12 se edita y se elimina en /transactions como cualquier otra', async () => {
      const [{ id }] = (await e.listTransactions()).body.items;

      const edited = await e.editTransaction(id, { amount: 3600000 });
      const removed = await e.deleteTransaction(id);

      expect(edited.status).toBe(200);
      expect(edited.body.amount).toBe(3600000);
      expect(removed.status).toBe(204);
      expect(e.transactions.docs).toHaveLength(0);
    });
  });

  describe('una sola vez por mes', () => {
    it('CA-RF44-13 llamar otra vez en el mismo mes, con otra clave o sin ella, no crea nada', async () => {
      await e.register();
      await generated('2026-12-15', { key: uuid() });

      const again = await e.generate({ key: uuid() });
      const withoutKey = await e.generate();

      expect(again.status).toBe(201);
      expect(again.body).toEqual({ items: [] });
      expect(withoutKey.status).toBe(201);
      expect(withoutKey.body).toEqual({ items: [] });
      expect(e.transactions.docs).toHaveLength(1);
    });

    it('CA-RF44-13 repetir la primera llamada con su misma clave devuelve la misma respuesta sin crear nada', async () => {
      await e.register();
      e.todayIs('2026-12-15');
      const key = uuid();
      const first = await e.generate({ key });

      const replay = await e.generate({ key });

      expect(replay.status).toBe(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body).toEqual(first.body);
      expect(first.body.items).toHaveLength(1);
      expect(e.transactions.docs).toHaveLength(1);
    });

    it('CA-RF44-13 una generación que no tenía nada pendiente responde 201 con items vacío', async () => {
      const response = await e.generate();

      expect(response.status).toBe(201);
      expect(response.body).toEqual({ items: [] });
    });
  });

  it('CA-RF44-15 con meses sin abrir la app genera todos los vencidos, en orden y cada uno con su fecha', async () => {
    await e.register();

    const items = await generated('2027-03-15');

    expect(dates(items)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15', '2027-03-15']);
    expect(e.incomeDates()).toEqual(['2026-12-15', '2027-01-15', '2027-02-15', '2027-03-15']);
  });

  it('CA-RF44-15 sin generar durante 15 meses crea las 15, una por mes y en orden (sin tope, D46)', async () => {
    await e.register();

    const items = await generated('2028-02-15');

    const expected = [
      '2026-12-15',
      ...Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}-15`),
      '2028-01-15',
      '2028-02-15',
    ];
    expect(expected).toHaveLength(15);
    expect(dates(items)).toEqual(expected);
    expect(e.incomeDates()).toEqual(expected);
    expect(e.transactions.docs).toHaveLength(15);
  });

  it('CA-RF44-15 el mes en curso no se genera mientras no llegue su día', async () => {
    await e.register();

    const items = await generated('2027-03-14');

    expect(dates(items)).toEqual(['2026-12-15', '2027-01-15', '2027-02-15']);
  });

  describe('meses cortos (D44)', () => {
    it('CA-RF44-16 con día 31 cada mes cae en su último día y el día no se queda en 28', async () => {
      e.todayIs('2027-01-01');
      await e.register({ dayOfMonth: 31 });

      const items = await generated('2027-04-30');

      expect(dates(items)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    });

    it.each([29, 30, 31])('CA-RF44-16 con día %i febrero de un año bisiesto cae el 29', async (dayOfMonth) => {
      e.todayIs('2028-01-01');
      await e.register({ dayOfMonth });

      const items = await generated('2028-02-29');

      expect(dates(items)).toEqual([`2028-01-${dayOfMonth}`, '2028-02-29']);
    });

    it('CA-RF44-16 con día 31 no genera febrero el día 27', async () => {
      e.todayIs('2027-01-01');
      await e.register({ dayOfMonth: 31 });

      const items = await generated('2027-02-27');

      expect(dates(items)).toEqual(['2027-01-31']);
    });
  });

  it('CA-RF44-17 el cambio de año genera solo el mes de enero, con su fecha', async () => {
    await e.register();
    await generated('2026-12-15');

    const items = await generated('2027-01-15');

    expect(dates(items)).toEqual(['2027-01-15']);
    expect(e.incomeDates()).toEqual(['2026-12-15', '2027-01-15']);
  });

  describe('«hoy» es el de la zona del usuario (D44)', () => {
    it('CA-RF44-18 el 31 de diciembre en Bogotá todavía no es enero; sin el header (UTC) sí', async () => {
      e.todayIs('2026-12-20T12:00:00.000Z');
      await e.register({ dayOfMonth: 1 });
      e.todayIs('2027-01-01T03:00:00.000Z');

      const bogota = await e.generate({ zone: 'America/Bogota' });
      const utc = await e.generate();

      expect(bogota.status).toBe(201);
      expect(bogota.body).toEqual({ items: [] });
      expect(dates(utc.body.items)).toEqual(['2027-01-01']);
    });

    it('CA-RF44-18 volver a llamar desde otra zona no crea otro ni quita el creado', async () => {
      e.todayIs('2026-12-20T12:00:00.000Z');
      await e.register({ dayOfMonth: 1 });
      e.todayIs('2027-01-01T03:00:00.000Z');
      await e.generate();

      const bogota = await e.generate({ zone: 'America/Bogota' });
      const tokyo = await e.generate({ zone: 'Asia/Tokyo' });

      expect(bogota.body).toEqual({ items: [] });
      expect(tokyo.body).toEqual({ items: [] });
      expect(e.incomeDates()).toEqual(['2027-01-01']);
    });

    it('CA-RF44-18 con una zona adelantada el día llega antes', async () => {
      e.todayIs('2026-12-20T12:00:00.000Z');
      await e.register({ dayOfMonth: 1 });

      const items = await generated('2026-12-31T20:00:00.000Z', { zone: 'Asia/Tokyo' });

      expect(dates(items)).toEqual(['2027-01-01']);
    });
  });

  it('CA-RF44-19 cada usuario genera solo los suyos y los del otro siguen pendientes', async () => {
    await e.register({ description: 'Salario A' });
    await e.register({ description: 'Salario B' }, { token: e.otherToken });
    e.todayIs('2026-12-15');

    const first = await e.generate();
    const afterFirst = e.incomes(OTHER_USER_ID);
    const second = await e.generate({ token: e.otherToken });

    expect(first.body.items.map((item: { description: string }) => item.description)).toEqual(['Salario A']);
    expect(afterFirst).toHaveLength(0);
    expect(second.body.items.map((item: { description: string }) => item.description)).toEqual(['Salario B']);
    expect(e.incomes(USER_ID)).toHaveLength(1);
    expect(e.incomes(OTHER_USER_ID)).toHaveLength(1);
  });

  describe('un mes generado no se vuelve a generar (D47)', () => {
    const edits: [string, (id: string) => Promise<unknown>][] = [
      ['la elimina', (id) => e.deleteTransaction(id)],
      ['cambia su monto', (id) => e.editTransaction(id, { amount: 1 })],
      ['cambia su categoría', (id) => e.editTransaction(id, { categoryId: e.otherIncome.id })],
      ['la pasa a otro mes', (id) => e.editTransaction(id, { date: '2026-11-20' })],
      ['la pasa a egreso', (id) => e.editTransaction(id, { type: 'EXPENSE', categoryId: e.home.id })],
    ];

    it.each(edits)('CA-RF44-20 si el usuario %s no se crea otra de diciembre y enero sale normal', async (_case, change) => {
      await e.register();
      const [december] = await generated('2026-12-15');
      await change(december.id as string);
      const before = e.transactions.docs.length;

      const same = await e.generate();
      const january = await generated('2027-01-15');

      expect(same.status).toBe(201);
      expect(same.body).toEqual({ items: [] });
      expect(dates(january)).toEqual(['2027-01-15']);
      expect(e.transactions.docs).toHaveLength(before + 1);
    });
  });

  it('CA-RF44-21 un ingreso manual igual no impide la generación: no se deduplica por contenido', async () => {
    await e.register();
    e.todayIs('2026-12-15');
    const manual = await e.send('post', '/transactions', {
      type: 'INCOME',
      amount: 3500000,
      date: '2026-12-15',
      categoryId: e.salary.id,
      paymentMethod: 'TRANSFER',
      description: 'Salario',
    });
    expect(manual.status).toBe(201);

    const items = await generated('2026-12-15');

    expect(dates(items)).toEqual(['2026-12-15']);
    expect(e.incomes()).toHaveLength(2);
  });
});
