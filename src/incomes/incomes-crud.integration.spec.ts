import {
  expectError,
  MISSING_ID,
  OTHER_USER_ID,
  RECURRING_INCOME_KEYS,
  USER_ID,
  useIncomesEnvironment,
  uuid,
} from '../../test/incomes/incomes-harness.js';

// Paquete 7.2.1 (RF-44, CU-26): registrar, consultar, editar y eliminar ingresos recurrentes.
describe('Ingresos recurrentes: CRUD (integración)', () => {
  const e = useIncomesEnvironment();

  beforeEach(() => e.todayIs('2026-12-10'));

  describe('registrar', () => {
    it('CA-RF44-01 registra un ingreso recurrente con sus valores y sin crear ninguna transacción', async () => {
      const response = await e.create(e.base({ description: '  Salario  ' }));

      expect(response.status).toBe(201);
      expect(Object.keys(response.body).sort()).toEqual(RECURRING_INCOME_KEYS);
      expect(response.body).toMatchObject({
        categoryId: e.salary.id,
        description: 'Salario',
        amount: 3500000,
        dayOfMonth: 15,
        paymentMethod: 'TRANSFER',
        active: true,
      });
      expect(response.body.id).toMatch(/^[0-9a-f]{24}$/);
      expect(e.recurringIncomes.docs).toHaveLength(1);
      expect(String(e.recurringIncomes.docs[0].userId)).toBe(USER_ID);
      expect(e.transactions.docs).toHaveLength(0);
    });

    it.each(['CASH', 'DEBIT', 'TRANSFER'])('CA-RF44-01 conserva el método de pago %s', async (paymentMethod) => {
      const response = await e.create(e.base({ paymentMethod }));

      expect(response.status).toBe(201);
      expect(response.body.paymentMethod).toBe(paymentMethod);
    });

    it('CA-RF44-02 repetir el POST con la misma Idempotency-Key devuelve la primera respuesta y no crea otro', async () => {
      const key = uuid();
      const first = await e.create(e.base(), { key });

      const replay = await e.create(e.base(), { key });

      expect(replay.status).toBe(201);
      expect(replay.headers['idempotent-replayed']).toBe('true');
      expect(replay.body).toEqual(first.body);
      expect(e.recurringIncomes.docs).toHaveLength(1);
    });

    it('CA-RF44-02 con otra clave se crea un segundo ingreso igual (no hay unicidad)', async () => {
      await e.create(e.base(), { key: uuid() });

      const second = await e.create(e.base(), { key: uuid() });

      expect(second.status).toBe(201);
      expect(second.headers['idempotent-replayed']).toBeUndefined();
      expect(e.recurringIncomes.docs).toHaveLength(2);
    });

    it('CA-RF44-02 dos iguales sin clave tampoco chocan: no hay 409 por duplicado', async () => {
      expect((await e.create(e.base())).status).toBe(201);
      expect((await e.create(e.base())).status).toBe(201);
      expect(e.recurringIncomes.docs).toHaveLength(2);
    });
  });

  describe('datos inválidos (D53)', () => {
    const invalid: [string, Record<string, unknown>][] = [
      ['sin categoryId', { categoryId: undefined }],
      ['sin description', { description: undefined }],
      ['sin amount', { amount: undefined }],
      ['sin dayOfMonth', { dayOfMonth: undefined }],
      ['amount 0', { amount: 0 }],
      ['amount negativo', { amount: -1 }],
      ['amount sobre el máximo', { amount: 1000000000000 }],
      ['amount con 3 decimales', { amount: 10.123 }],
      ['amount de texto', { amount: 'abc' }],
      ['dayOfMonth 0', { dayOfMonth: 0 }],
      ['dayOfMonth 32', { dayOfMonth: 32 }],
      ['dayOfMonth negativo', { dayOfMonth: -1 }],
      ['dayOfMonth decimal', { dayOfMonth: 1.5 }],
      ['dayOfMonth de texto', { dayOfMonth: '15' }],
      ['description vacía', { description: '' }],
      ['description solo de espacios', { description: '     ' }],
      ['description de 101 caracteres', { description: 'x'.repeat(101) }],
      ['paymentMethod con tarjeta de crédito', { paymentMethod: 'CREDIT_CARD' }],
      ['paymentMethod desconocido', { paymentMethod: 'BITCOIN' }],
      ['categoryId que no es un id', { categoryId: 'no-es-un-id' }],
      ['categoryId null', { categoryId: null }],
      ['description null', { description: null }],
      ['amount null', { amount: null }],
      ['dayOfMonth null', { dayOfMonth: null }],
      ['paymentMethod null', { paymentMethod: null }],
      ['un campo sobrante: userId', { userId: OTHER_USER_ID }],
      ['un campo sobrante: type', { type: 'EXPENSE' }],
      ['active en el POST', { active: false }],
    ];

    it.each(invalid)('CA-RF44-03 POST con %s responde 400 y no guarda nada', async (_case, changes) => {
      const response = await e.create(e.base(changes));

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.recurringIncomes.docs).toHaveLength(0);
    });

    it('CA-RF44-03 POST con una categoría de egresos responde 400 y no guarda nada', async () => {
      const response = await e.create(e.base({ categoryId: e.home.id }));

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.recurringIncomes.docs).toHaveLength(0);
    });

    it.each(invalid.filter(([, changes]) => !('active' in changes) && !Object.values(changes).includes(undefined)))(
      'CA-RF44-03 PATCH con %s responde 400 y no cambia nada',
      async (_case, changes) => {
        const { id } = await e.register();
        const before = e.state();

        const response = await e.edit(id, changes);

        expectError(response, 400, 'VALIDATION_ERROR');
        expect(e.state()).toEqual(before);
      },
    );

    it.each([
      ['un cuerpo vacío', {}],
      ['active de texto', { active: 'si' }],
      ['active null', { active: null }],
    ])('CA-RF44-03 PATCH con %s responde 400 y no cambia nada', async (_case, body) => {
      const { id } = await e.register();
      const before = e.state();

      const response = await e.edit(id, body);

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.state()).toEqual(before);
    });

    it('CA-RF44-03 PATCH con una categoría de egresos responde 400 y no cambia nada', async () => {
      const { id } = await e.register();
      const before = e.state();

      const response = await e.edit(id, { categoryId: e.home.id });

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.state()).toEqual(before);
    });

    it.each([
      ['amount 0,01', { amount: 0.01 }],
      ['amount 999999999999', { amount: 999999999999 }],
      ['dayOfMonth 1', { dayOfMonth: 1 }],
      ['dayOfMonth 31', { dayOfMonth: 31 }],
      ['description de 100 caracteres', { description: 'x'.repeat(100) }],
    ])('CA-RF44-03 acepta %s', async (_case, changes) => {
      const response = await e.create(e.base(changes));

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject(changes);
    });
  });

  describe('límites aceptados también al editar (D53)', () => {
    it.each([
      ['amount 0,01', { amount: 0.01 }],
      ['amount 999999999999', { amount: 999999999999 }],
      ['dayOfMonth 1', { dayOfMonth: 1 }],
      ['dayOfMonth 31', { dayOfMonth: 31 }],
      ['description de 100 caracteres', { description: 'x'.repeat(100) }],
    ])('CA-RF44-03 PATCH acepta %s', async (_case, changes) => {
      const { id } = await e.register();

      const response = await e.edit(id, changes);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject(changes);
    });
  });

  describe('categoría (D53)', () => {
    it('CA-RF44-04 POST con una categoría inexistente responde 404 CATEGORY_NOT_FOUND y no guarda nada', async () => {
      const response = await e.create(e.base({ categoryId: MISSING_ID }));

      expectError(response, 404, 'CATEGORY_NOT_FOUND');
      expect(e.recurringIncomes.docs).toHaveLength(0);
    });

    it('CA-RF44-04 POST con una categoría de otro usuario responde 404 CATEGORY_NOT_FOUND y no guarda nada', async () => {
      const others = await e.seedCategory('Ventas', 'INCOME', OTHER_USER_ID);

      const response = await e.create(e.base({ categoryId: others.id }));

      expectError(response, 404, 'CATEGORY_NOT_FOUND');
      expect(e.recurringIncomes.docs).toHaveLength(0);
    });

    it('CA-RF44-04 acepta una categoría de ingresos propia', async () => {
      const own = await e.seedCategory('Freelance', 'INCOME', USER_ID);

      const response = await e.create(e.base({ categoryId: own.id }));

      expect(response.status).toBe(201);
      expect(response.body.categoryId).toBe(own.id);
    });

    it.each([
      ['inexistente', async () => MISSING_ID],
      ['de otro usuario', async () => (await e.seedCategory('Ventas', 'INCOME', OTHER_USER_ID)).id as string],
    ])('CA-RF44-04 PATCH con una categoría %s responde 404 CATEGORY_NOT_FOUND y no cambia nada', async (_case, pick) => {
      const { id } = await e.register();
      const categoryId = await pick();
      const before = e.state();

      const response = await e.edit(id, { categoryId });

      expectError(response, 404, 'CATEGORY_NOT_FOUND');
      expect(e.state()).toEqual(before);
    });
  });

  describe('zona horaria', () => {
    it('CA-RF44-05 una zona inválida responde 400 en el POST, el PATCH y la generación, sin crear ni cambiar nada', async () => {
      const { id } = await e.register();
      e.todayIs('2026-12-16');
      const before = e.state();

      const responses = [
        await e.create(e.base(), { zone: 'Marte/Olimpo' }),
        await e.edit(id, { amount: 4000000 }, { zone: 'Marte/Olimpo' }),
        await e.edit(id, { active: true }, { zone: 'Marte/Olimpo' }),
        await e.generate({ zone: 'Marte/Olimpo' }),
      ];

      for (const response of responses) expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.state()).toEqual(before);
    });
  });

  describe('consultar', () => {
    it('CA-RF44-06 lista solo los propios, activos e inactivos, del más antiguo al más reciente', async () => {
      const first = await e.register({ description: 'Salario' });
      vi.setSystemTime(new Date('2026-12-10T12:00:01.000Z'));
      const second = await e.register({ description: 'Arriendo recibido', dayOfMonth: 1 });
      vi.setSystemTime(new Date('2026-12-10T12:00:02.000Z'));
      const third = await e.register({ description: 'Bono', dayOfMonth: 30 });
      await e.edit(second.id, { active: false });
      await e.create(e.base({ description: 'De otro' }), { token: e.otherToken });
      // La base devuelve en el orden en que guarda: si el servicio no ordena, esto lo delata.
      e.recurringIncomes.records.reverse();

      const response = await e.list();

      expect(response.status).toBe(200);
      expect(Object.keys(response.body)).toEqual(['items']);
      expect(response.body.items.map((item: { id: string }) => item.id)).toEqual([first.id, second.id, third.id]);
      expect(response.body.items.map((item: { active: boolean }) => item.active)).toEqual([true, false, true]);
      for (const item of response.body.items) expect(Object.keys(item).sort()).toEqual(RECURRING_INCOME_KEYS);
    });

    it('CA-RF44-06 sin ingresos recurrentes devuelve { items: [] }', async () => {
      const response = await e.list();

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ items: [] });
    });

    it('CA-RF44-06 con cualquier parámetro de consulta responde 400', async () => {
      const response = await e.send('get', '/recurring-incomes?active=true');

      expectError(response, 400, 'VALIDATION_ERROR');
    });
  });

  describe('editar', () => {
    it.each<[string, Record<string, any>]>([
      ['amount', { amount: 4000000 }],
      ['description', { description: '  Aporte  ' }],
      ['categoryId', { categoryId: '__otherIncome__' }],
      ['dayOfMonth', { dayOfMonth: 20 }],
      ['paymentMethod', { paymentMethod: 'CASH' }],
      ['active', { active: false }],
    ])('CA-RF44-07 editar solo %s cambia solo eso y no toca ninguna transacción', async (_field, changes) => {
      const created = await e.register();
      const sent = changes.categoryId ? { categoryId: e.otherIncome.id } : changes;
      const transactionsBefore = e.state().transactions;

      const response = await e.edit(created.id, sent);

      expect(response.status).toBe(200);
      const expected = { ...created, ...sent, ...(sent.description ? { description: 'Aporte' } : {}) };
      expect({ ...response.body, updatedAt: undefined }).toEqual({ ...expected, updatedAt: undefined });
      expect(e.state().transactions).toEqual(transactionsBefore);
      expect(e.transactions.docs).toHaveLength(0);
    });

    it('CA-RF44-07 editar varios campos a la vez cambia todos', async () => {
      const created = await e.register();

      const response = await e.edit(created.id, { amount: 4100000, dayOfMonth: 5, active: false });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ amount: 4100000, dayOfMonth: 5, active: false, description: 'Salario' });
    });
  });

  describe('eliminar', () => {
    it('CA-RF44-08 elimina el ingreso recurrente, conserva las transacciones ya generadas y no genera más', async () => {
      const { id } = await e.register();
      e.todayIs('2027-01-15');
      expect((await e.generate()).body.items).toHaveLength(2);
      const transactions = e.state().transactions;

      const response = await e.remove(id);

      expect(response.status).toBe(204);
      expect(e.state().transactions).toEqual(transactions);
      expect((await e.list()).body).toEqual({ items: [] });
      e.todayIs('2027-03-15');
      const next = await e.generate();
      expect(next.status).toBe(201);
      expect(next.body).toEqual({ items: [] });
      expect(e.state().transactions).toEqual(transactions);
    });

    it('CA-RF44-08 repetir el DELETE responde 404 RECURRING_INCOME_NOT_FOUND', async () => {
      const { id } = await e.register();
      await e.remove(id);

      const response = await e.remove(id);

      expectError(response, 404, 'RECURRING_INCOME_NOT_FOUND');
    });
  });

  describe('de otro usuario o inexistente', () => {
    it.each([
      ['PATCH', (id: string) => e.edit(id, { amount: 1 })],
      ['DELETE', (id: string) => e.remove(id)],
    ])('CA-RF44-09 %s sobre el de otro usuario responde 404 RECURRING_INCOME_NOT_FOUND y no cambia nada', async (_method, act) => {
      const others = await e.register({}, { token: e.otherToken });
      const before = e.state();

      const response = await act(others.id);

      expectError(response, 404, 'RECURRING_INCOME_NOT_FOUND');
      expect(e.state()).toEqual(before);
    });

    it.each([
      ['PATCH', (id: string) => e.edit(id, { amount: 1 })],
      ['DELETE', (id: string) => e.remove(id)],
    ])('CA-RF44-09 %s sobre uno inexistente responde 404 RECURRING_INCOME_NOT_FOUND', async (_method, act) => {
      await e.register();
      const before = e.state();

      const response = await act(MISSING_ID);

      expectError(response, 404, 'RECURRING_INCOME_NOT_FOUND');
      expect(e.state()).toEqual(before);
    });

    it.each([
      ['PATCH', (id: string) => e.edit(id, { amount: 1 })],
      ['DELETE', (id: string) => e.remove(id)],
    ])('CA-RF44-09 %s con un id mal formado responde 400', async (_method, act) => {
      const response = await act('no-es-un-id');

      expectError(response, 400, 'VALIDATION_ERROR');
    });
  });

  describe('orden de los errores del PATCH (D53)', () => {
    it('CA-RF44-39 con el cuerpo inválido sobre un ingreso inexistente responde 400', async () => {
      const response = await e.edit(MISSING_ID, { amount: -5 });

      expectError(response, 400, 'VALIDATION_ERROR');
    });

    it.each([
      ['inexistente', async () => MISSING_ID],
      ['de egresos', async () => e.home.id as string],
    ])(
      'CA-RF44-39 con el cuerpo válido y una categoría %s sobre un ingreso de otro usuario o inexistente responde 404 del ingreso',
      async (_case, pick) => {
        const others = await e.register({}, { token: e.otherToken });
        const categoryId = await pick();
        const before = e.state();

        const onOthers = await e.edit(others.id, { categoryId });
        const onMissing = await e.edit(MISSING_ID, { categoryId });

        expectError(onOthers, 404, 'RECURRING_INCOME_NOT_FOUND');
        expectError(onMissing, 404, 'RECURRING_INCOME_NOT_FOUND');
        expect(e.state()).toEqual(before);
      },
    );

    it('CA-RF44-39 sobre uno propio, una categoría inexistente o de otro usuario responde 404 de la categoría y una de egresos, 400', async () => {
      const { id } = await e.register();
      const others = await e.seedCategory('Ventas', 'INCOME', OTHER_USER_ID);
      const before = e.state();

      expectError(await e.edit(id, { categoryId: MISSING_ID }), 404, 'CATEGORY_NOT_FOUND');
      expectError(await e.edit(id, { categoryId: others.id }), 404, 'CATEGORY_NOT_FOUND');
      expectError(await e.edit(id, { categoryId: e.home.id }), 400, 'VALIDATION_ERROR');
      expect(e.state()).toEqual(before);
    });
  });

  describe('acceso', () => {
    const routes: [string, (token: string | null) => Promise<{ status: number; body: Record<string, unknown> }>][] = [
      ['POST /recurring-incomes', (token) => e.create(e.base(), { token })],
      ['GET /recurring-incomes', (token) => e.list({ token })],
      ['PATCH /recurring-incomes/:id', (token) => e.edit(MISSING_ID, { amount: 1 }, { token })],
      ['DELETE /recurring-incomes/:id', (token) => e.remove(MISSING_ID, { token })],
      ['POST /recurring-incomes/generation', (token) => e.generate({ token })],
    ];

    it.each(routes)('CA-RF44-35 %s sin token responde 401 INVALID_SESSION', async (_route, call) => {
      const response = await call(null);

      expectError(response, 401, 'INVALID_SESSION');
    });

    it.each(routes)('CA-RF44-35 %s con un token inválido responde 401 INVALID_SESSION', async (_route, call) => {
      const response = await call('esto-no-es-un-jwt');

      expectError(response, 401, 'INVALID_SESSION');
    });

    it('CA-RF44-35 sin sesión no se crea ni se cambia nada', async () => {
      const { id } = await e.register();
      const before = e.state();

      for (const [, call] of routes) await call(null);

      expect(e.state()).toEqual(before);
      expect(id).toBeTruthy();
    });
  });
});
