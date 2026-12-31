import { MISSING_ID, OTHER_USER_ID, USER_ID, useIncomesEnvironment } from '../../test/incomes/incomes-harness.js';

// RF-52 (issue #125): el icono de las categorías en la API. Criterios en `criteria/13-category-icon.md`.
const KEYS = [
  'TAG',
  'FOOD',
  'TRANSPORT',
  'HOME',
  'HEALTH',
  'SALARY',
  'OTHER_EXPENSES',
  'OTHER_INCOME',
  'PET',
  'GIFT',
  'EDUCATION',
  'TRAVEL',
  'CLOTHING',
  'PHONE',
  'LEISURE',
];
/** El documento guardado no tiene el campo `icon`. */
const ABSENT = Symbol('sin icon');

type Doc = Record<string, any>;

describe('Icono de las categorías (RF-52)', () => {
  const e = useIncomesEnvironment({ withBudgets: true });

  const record = (category: Doc) => e.categories.records.find((r) => String(r._id) === String(category.id))!;
  /** Siembra una categoría y deja en la base exactamente ese `icon` (o ninguno), aunque el esquema no lo admita. */
  const seed = async (name: string, icon: unknown = ABSENT, userId: string | null = USER_ID, type: 'EXPENSE' | 'INCOME' = 'EXPENSE') => {
    const category = await e.seedCategory(name, type, userId);
    if (icon === ABSENT) delete record(category).icon;
    else record(category).icon = icon;
    return category;
  };
  const post = (body: unknown) => e.send('post', '/categories', body);
  const patch = (id: string, body: unknown) => e.send('patch', `/categories/${id}`, body);
  const listed = async () => {
    const response = await e.send('get', '/categories');
    expect(response.status).toBe(200);
    return response.body.items as Doc[];
  };
  const messageOf = (response: { body: Doc }) => [response.body.message].flat().join(' | ');
  const spend = async (categoryId: string, amount = 1000, date = '2026-12-01') => {
    const response = await e.send('post', '/transactions', {
      type: 'EXPENSE',
      amount,
      date,
      categoryId,
      paymentMethod: 'CASH',
    });
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body as Doc;
  };

  describe('alta', () => {
    it('CA-RF52-01 sin icon queda TAG, en la respuesta y guardado', async () => {
      const { status, body } = await post({ name: 'Mascotas', type: 'EXPENSE' });

      expect(status).toBe(201);
      expect(body.icon).toBe('TAG');
      expect(record(body).icon).toBe('TAG');
    });

    it('CA-RF52-02 admite las quince claves, en egresos o ingresos', async () => {
      const sent: Record<string, string> = {};
      for (const [index, icon] of KEYS.entries()) {
        const name = `Categoría ${icon}`;
        const { status, body } = await post({ name, type: index % 2 ? 'INCOME' : 'EXPENSE', icon });

        expect({ status, icon: body.icon }, icon).toEqual({ status: 201, icon });
        expect(record(body).icon).toBe(icon);
        sent[name] = icon;
      }

      const icons = Object.fromEntries((await listed()).map((c) => [c.name, c.icon]));

      expect(icons).toMatchObject(sent);
    });

    it.each(['UNICORN', 'food', ' FOOD ', '', 5, ['FOOD'], null])(
      'CA-RF52-03 responde 400 y no crea nada con icon %j',
      async (icon) => {
        const count = e.categories.records.length;

        const rejected = await post({ name: 'Mascotas', type: 'EXPENSE', icon });

        expect(rejected.status).toBe(400);
        expect(messageOf(rejected)).toContain('icon');
        expect(e.categories.records).toHaveLength(count);
        // El campo existe: lo rechazado es el valor, no que `icon` sea desconocido.
        expect((await post({ name: 'Mascotas', type: 'EXPENSE', icon: 'PET' })).status).toBe(201);
      },
    );
  });

  describe('edición', () => {
    it('CA-RF52-04 cambia solo el icono', async () => {
      const pets = await seed('Mascotas', 'TAG');
      await spend(pets.id);

      const { status, body } = await patch(pets.id, { icon: 'PET' });

      expect(status).toBe(200);
      expect(body).toEqual({
        id: pets.id,
        name: 'Mascotas',
        type: 'EXPENSE',
        isDefault: false,
        systemKey: null,
        icon: 'PET',
        entries: 1,
        usageCount: 1,
      });
      expect(record(pets)).toMatchObject({ name: 'Mascotas', icon: 'PET' });
    });

    it('CA-RF52-05 cambiar solo el nombre conserva el icono', async () => {
      const pets = await seed('Mascotas', 'PET');

      const { status, body } = await patch(pets.id, { name: 'Veterinario' });

      expect(status).toBe(200);
      expect(body).toMatchObject({ name: 'Veterinario', icon: 'PET' });
      expect(record(pets)).toMatchObject({ name: 'Veterinario', icon: 'PET' });
    });

    it('CA-RF52-06 cambia nombre e icono a la vez', async () => {
      const pets = await seed('Mascotas', 'TAG');

      const { status, body } = await patch(pets.id, { name: 'Viajes', icon: 'TRAVEL' });

      expect(status).toBe(200);
      expect(body).toMatchObject({ name: 'Viajes', icon: 'TRAVEL' });
      expect(record(pets)).toMatchObject({ name: 'Viajes', icon: 'TRAVEL' });
    });

    it('CA-RF52-07 sin nombre ni icono responde 400 y no cambia nada', async () => {
      const pets = await seed('Mascotas', 'PET');

      const response = await patch(pets.id, {});

      expect(response.status).toBe(400);
      expect(Array.isArray(response.body.message)).toBe(true);
      expect(messageOf(response)).toContain('name');
      expect(messageOf(response)).toContain('icon');
      expect(record(pets)).toMatchObject({ name: 'Mascotas', icon: 'PET' });
    });

    it.each<[Doc, string]>([
      [{ icon: 'UNICORN' }, 'icon'],
      [{ name: 'Nuevo', icon: 'UNICORN' }, 'icon'],
      [{ icon: null }, 'icon'],
      [{ name: 'Nuevo', icon: null }, 'icon'],
      [{ name: null }, 'name'],
      [{ name: null, icon: 'FOOD' }, 'name'],
      [{ name: '  ', icon: 'FOOD' }, 'name'],
      [{ type: 'INCOME' }, 'type'],
      [{ icon: 'FOOD', type: 'INCOME' }, 'type'],
    ])('CA-RF52-08 con %j responde 400 y no cambia nada', async (changes, field) => {
      const pets = await seed('Mascotas', 'PET');

      const rejected = await patch(pets.id, changes);

      expect(rejected.status).toBe(400);
      expect(messageOf(rejected)).toContain(field);
      expect(record(pets)).toMatchObject({ name: 'Mascotas', type: 'EXPENSE', icon: 'PET' });
      // El campo `icon` existe: un cambio válido sí pasa.
      expect((await patch(pets.id, { icon: 'FOOD' })).status).toBe(200);
    });

    it('CA-RF52-09 un nombre repetido responde 409 y tampoco cambia el icono', async () => {
      await seed('Alimentación', 'FOOD', null);
      const pets = await seed('Mascotas', 'PET');

      const { status, body } = await patch(pets.id, { name: 'Alimentacion', icon: 'FOOD' });

      expect(status).toBe(409);
      expect(body.message).toBe('Ya existe una categoría con ese nombre');
      expect(record(pets)).toMatchObject({ name: 'Mascotas', icon: 'PET' });
    });

    it('CA-RF52-10 cambiar solo el icono no revalida el nombre', async () => {
      await seed('Alimentación', 'FOOD', null);
      const own = await seed('Alimentación', 'TAG');

      const { status, body } = await patch(own.id, { icon: 'FOOD' });

      expect(status).toBe(200);
      expect(body.icon).toBe('FOOD');
    });

    it('CA-RF52-11 las generales no se pueden editar, tampoco el icono', async () => {
      const general = await seed('Alimentación', 'FOOD', null);

      const { status, body } = await patch(general.id, { icon: 'PET' });

      expect(status).toBe(403);
      expect(body.message).toBe('Las categorías generales no se pueden modificar');
      expect(record(general).icon).toBe('FOOD');
    });

    it('CA-RF52-12 una categoría ajena o inexistente responde 404', async () => {
      const foreign = await seed('Gimnasio', 'TAG', OTHER_USER_ID);

      for (const id of [foreign.id, MISSING_ID]) {
        const { status, body } = await patch(id, { icon: 'PET' });

        expect({ status, message: body.message }).toEqual({ status: 404, message: 'Categoría no encontrada' });
      }
      expect(record(foreign).icon).toBe('TAG');
    });
  });

  describe('respuestas', () => {
    it('CA-RF52-13 GET /categories trae el icon guardado de cada una', async () => {
      await seed('Alimentación', 'FOOD', null);
      await seed('Mascotas', 'PET');
      await seed('Freelance', 'GIFT', USER_ID, 'INCOME');

      const items = await listed();

      for (const item of items) {
        expect(Object.keys(item).sort()).toEqual([
          'entries',
          'icon',
          'id',
          'isDefault',
          'name',
          'systemKey',
          'type',
          'usageCount',
        ]);
        expect(KEYS).toContain(item.icon);
      }
      const icons = Object.fromEntries(items.map((c) => [c.name, c.icon]));
      expect(icons).toMatchObject({ Alimentación: 'FOOD', Mascotas: 'PET', Freelance: 'GIFT' });
    });

    it('CA-RF52-14 un valor ausente o inválido sale como TAG, sin escribir en la base', async () => {
      const invalid = [ABSENT, null, '', 'UNICORN', 'food'];
      for (const [index, icon] of invalid.entries()) {
        await seed(`General ${index}`, icon, null);
        await seed(`Propia ${index}`, icon);
      }
      const before = JSON.stringify(e.categories.records);

      const items = await listed();

      const seeded = items.filter((c) => /^(General|Propia) /.test(c.name));
      expect(seeded.map((c) => c.icon)).toEqual(Array(invalid.length * 2).fill('TAG'));
      expect(JSON.stringify(e.categories.records)).toBe(before);
    });

    it('CA-RF52-15 renombrar con un icono guardado inválido responde 200 y no lo corrige', async () => {
      const pets = await seed('Mascotas', 'UNICORN');

      const { status, body } = await patch(pets.id, { name: 'Veterinario' });

      expect(status).toBe(200);
      expect(body).toMatchObject({ name: 'Veterinario', icon: 'TAG' });
      expect(record(pets)).toMatchObject({ name: 'Veterinario', icon: 'UNICORN' });
    });

    it('CA-RF52-16 la categoría dentro de un movimiento trae icon', async () => {
      const cases: Array<[unknown, string]> = [
        ['FOOD', 'FOOD'],
        ['UNICORN', 'TAG'],
        [ABSENT, 'TAG'],
      ];
      const embedded = (category: Doc, name: string, type: string, icon: string) => ({
        id: category.id,
        name,
        type,
        isDefault: false,
        systemKey: null,
        icon,
      });
      const expected: Record<string, Doc> = {};
      e.todayIs('2026-12-01');

      for (const [index, [stored, icon]] of cases.entries()) {
        const expense = await seed(`Egreso ${index}`, stored);
        const income = await seed(`Ingreso ${index}`, stored, USER_ID, 'INCOME');
        const category = embedded(expense, `Egreso ${index}`, 'EXPENSE', icon);

        const created = await spend(expense.id);
        const edited = await e.editTransaction(created.id, { description: 'Cambio' });

        expect(created.category).toEqual(category);
        expect(edited.status).toBe(200);
        expect(edited.body.category).toEqual(category);
        expected[created.id] = category;
        await e.register({ categoryId: income.id, description: `Ingreso ${index}` });
        expected[`Ingreso ${index}`] = embedded(income, `Ingreso ${index}`, 'INCOME', icon);
      }

      e.todayIs('2026-12-15');
      const generated = await e.generate();

      expect(generated.status).toBe(201);
      expect(generated.body.items).toHaveLength(cases.length);
      for (const item of generated.body.items) expect(item.category).toEqual(expected[item.description]);

      const list = await e.listTransactions();

      expect(list.status).toBe(200);
      expect(list.body.items).toHaveLength(cases.length * 2);
      for (const item of list.body.items) {
        expect(item.category).toEqual(expected[item.id] ?? expected[item.description]);
      }
    });

    // Pasa antes y después del cambio: es lo que no debe cambiar.
    it('CA-RF52-17 reportes, presupuesto y recomendaciones no traen icon', async () => {
      const pets = await seed('Mascotas', 'PET');
      e.todayIs('2026-12-20');
      await spend(pets.id, 400000, '2026-11-05');
      await spend(pets.id, 600000, '2026-12-05');

      for (const route of [
        '/reports/categories?month=2026-12',
        '/reports/comparison?type=category',
        '/budgets/summary?period=2026-12',
        '/savings/recommendations?month=2026-12',
      ]) {
        const { status, body } = await e.send('get', route);
        const text = JSON.stringify(body);

        expect(status, `${route} ${text}`).toBe(200);
        expect(text, route).toContain('Mascotas');
        expect(text, route).not.toContain('"icon"');
      }
    });
  });
});
