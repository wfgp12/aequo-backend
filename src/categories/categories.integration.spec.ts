import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { InMemoryPurchases } from '../../test/cards/purchases-collections.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../../test/common/helpers.js';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { TokenService } from '../auth/token.service.js';
import { createValidationPipe } from '../common/validation-pipe.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.schema.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { User } from '../users/user.schema.js';
import { CategoriesModule } from './categories.module.js';
import { Category } from './category.schema.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

const ObjectId = mongoose.Types.ObjectId;

type Doc = Record<string, any>;

/** Evalúa los filtros simples que usa el servicio: igualdad y { $in } (que puede incluir null). */
const matches = (doc: Doc, filter: Doc) =>
  Object.entries(filter).every(([field, expected]) => {
    const value = doc[field] === null || doc[field] === undefined ? null : String(doc[field]);
    if (expected && typeof expected === 'object' && '$in' in expected) {
      return (expected.$in as unknown[]).some((e) => (e === null ? value === null : value === String(e)));
    }
    return value === (expected === null ? null : String(expected));
  });

/** Colección de categorías en memoria con lo que el servicio usa: find, findById, findOne, create, deleteOne y save. */
class InMemoryCategories {
  docs: Doc[] = [];

  seed(name: string, type: string, userId: string | null, extra: Doc = {}) {
    const _id = new ObjectId();
    const doc: Doc = {
      _id,
      id: _id.toString(),
      userId: userId ? new ObjectId(userId) : null,
      name,
      type,
      isDefault: userId === null,
      isFallback: false,
      systemKey: null,
      ...extra,
    };
    doc.save = async () => doc;
    this.docs.push(doc);
    return doc;
  }

  async find(filter: Doc) {
    return this.docs.filter((doc) => matches(doc, filter));
  }

  async findOne(filter: Doc) {
    return this.docs.find((doc) => matches(doc, filter)) ?? null;
  }

  async findById(id: string) {
    return this.docs.find((doc) => doc.id === id) ?? null;
  }

  async create(data: Doc) {
    return this.seed(data.name, data.type, data.userId ? String(data.userId) : null, {
      isDefault: data.isDefault,
      isFallback: data.isFallback,
      systemKey: data.systemKey ?? null,
    });
  }

  async deleteOne({ _id }: Doc) {
    this.docs = this.docs.filter((doc) => String(doc._id) !== String(_id));
  }

  // El arranque completa el icono de las generales (CA-RF52-19); aquí no se comprueba.
  async updateOne() {}
  async updateMany() {}

  // La siembra del arranque consulta cuántas generales hay; con las de prueba, no siembra nada.
  async countDocuments() {
    return this.docs.filter((doc) => doc.isDefault).length;
  }
}

/** Transacciones en memoria: lo que el servicio cuenta (aggregate) y reasigna (updateMany). */
class InMemoryTransactions {
  docs: Array<{ userId: string; categoryId: string }> = [];

  /** Interpreta $match y $group como MongoDB: "$campo" agrupa por ese campo, un valor constante deja un solo grupo. */
  async aggregate(pipeline: Doc[]) {
    const { userId, categoryId } = pipeline[0].$match;
    const group = pipeline[1]?.$group;
    if (!group || !('_id' in group)) {
      throw new Error('a group specification must include an _id');
    }
    const ids = (categoryId.$in as unknown[]).map(String);
    const groupBy = (t: Doc) =>
      typeof group._id === 'string' && group._id.startsWith('$') ? t[group._id.slice(1)] : group._id;
    const counts = new Map<string, number>();
    for (const t of this.docs) {
      if (t.userId === String(userId) && ids.includes(t.categoryId)) {
        const key = String(groupBy(t));
        counts.set(key, (counts.get(key) ?? 0) + (group.total?.$sum === 1 ? 1 : 0));
      }
    }
    return [...counts].map(([_id, total]) => ({ _id, total }));
  }

  async updateMany(filter: Doc, change: Doc) {
    for (const t of this.docs) {
      if (t.userId === String(filter.userId) && t.categoryId === String(filter.categoryId)) {
        t.categoryId = String(change.categoryId);
      }
    }
  }
}

describe('Categorías (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let categories: InMemoryCategories;
  let transactions: InMemoryTransactions;
  let token: string;
  let food: Doc;
  let otherExpenses: Doc;
  let otherIncome: Doc;
  let salary: Doc;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    categories = new InMemoryCategories();
    transactions = new InMemoryTransactions();
    food = categories.seed('Alimentación', 'EXPENSE', null, { systemKey: 'FOOD' });
    otherExpenses = categories.seed('Otros egresos', 'EXPENSE', null, { isFallback: true, systemKey: 'OTHER_EXPENSES' });
    otherIncome = categories.seed('Otros ingresos', 'INCOME', null, { isFallback: true, systemKey: 'OTHER_INCOME' });
    salary = categories.seed('Sueldo', 'INCOME', null);

    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule, CategoriesModule],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(new InMemoryPurchases())
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      // El módulo de idempotencia registra su modelo; estas pruebas no envían Idempotency-Key, así que no se usa.
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue({})
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    token = app.get(TokenService).generate(USER_ID);
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  const call = (method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: unknown, withToken = true) => {
    const req = request(app.getHttpServer())[method](path);
    if (withToken) req.set('Authorization', `Bearer ${token}`);
    return body === undefined ? req : req.send(body as object);
  };
  const SESSION_ERROR = { statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' };

  describe('GET /categories', () => {
    it('devuelve las generales y las del usuario, nunca las de otro, ordenadas por tipo, generales primero y por nombre', async () => {
      categories.seed('Mascotas', 'EXPENSE', USER_ID);
      categories.seed('Gimnasio', 'EXPENSE', OTHER_USER_ID);
      categories.seed('Freelance', 'INCOME', USER_ID);

      const { status, body } = await call('get', '/categories');

      expect(status).toBe(200);
      expect(body.items.map((c: Doc) => `${c.type}:${c.name}`)).toEqual([
        'EXPENSE:Alimentación',
        'EXPENSE:Otros egresos',
        'EXPENSE:Mascotas',
        'INCOME:Otros ingresos',
        'INCOME:Sueldo',
        'INCOME:Freelance',
      ]);
    });

    it('CA-RF10-09 ordena por tipo, generales antes que propias y por nombre, sin importar el orden en que se crearon', async () => {
      categories.seed('Zapatos', 'EXPENSE', USER_ID);
      categories.seed('Ahorros', 'INCOME', USER_ID);
      categories.seed('Transporte', 'EXPENSE', null);
      categories.seed('Árbol', 'EXPENSE', USER_ID);
      categories.seed('Hogar', 'EXPENSE', null);
      categories.seed('Bonos', 'INCOME', null);
      categories.seed('Mascotas', 'EXPENSE', USER_ID);

      const { body } = await call('get', '/categories');

      expect(body.items.map((c: Doc) => `${c.type}:${c.name}`)).toEqual([
        'EXPENSE:Alimentación',
        'EXPENSE:Hogar',
        'EXPENSE:Otros egresos',
        'EXPENSE:Transporte',
        'EXPENSE:Árbol',
        'EXPENSE:Mascotas',
        'EXPENSE:Zapatos',
        'INCOME:Bonos',
        'INCOME:Otros ingresos',
        'INCOME:Sueldo',
        'INCOME:Ahorros',
      ]);
    });

    it('cada item trae id, name, type, isDefault, systemKey, icon y entries, y nada interno', async () => {
      const { body } = await call('get', '/categories?type=EXPENSE');

      expect(Object.keys(body.items[0]).sort()).toEqual(['entries', 'icon', 'id', 'isDefault', 'name', 'systemKey', 'type', 'usageCount']);
      expect(body.items[0]).toEqual({
        id: food.id,
        name: 'Alimentación',
        type: 'EXPENSE',
        isDefault: true,
        systemKey: 'FOOD',
        icon: 'TAG',
        entries: 0,
        usageCount: 0,
      });
    });

    it('systemKey vale null en las categorías personalizadas', async () => {
      categories.seed('Mascotas', 'EXPENSE', USER_ID);

      const { body } = await call('get', '/categories');

      expect(body.items.find((c: Doc) => c.name === 'Mascotas').systemKey).toBeNull();
    });

    it('el filtro type devuelve solo las de ese tipo', async () => {
      const expenses = (await call('get', '/categories?type=EXPENSE')).body.items;
      const income = (await call('get', '/categories?type=INCOME')).body.items;

      expect(expenses.every((c: Doc) => c.type === 'EXPENSE')).toBe(true);
      expect(income.every((c: Doc) => c.type === 'INCOME')).toBe(true);
      expect(expenses.length + income.length).toBe(4);
    });

    it('entries cuenta solo las transacciones del propio usuario', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.docs.push(
        { userId: USER_ID, categoryId: pets.id },
        { userId: USER_ID, categoryId: pets.id },
        { userId: USER_ID, categoryId: food.id },
        { userId: OTHER_USER_ID, categoryId: food.id },
      );

      const { body } = await call('get', '/categories');
      const byName = Object.fromEntries(body.items.map((c: Doc) => [c.name, c.entries]));

      expect(byName).toMatchObject({ Mascotas: 2, Alimentación: 1, Sueldo: 0 });
    });

    it('responde 400 si type no es INCOME ni EXPENSE', async () => {
      const { status, body } = await call('get', '/categories?type=OTRO');

      expect(status).toBe(400);
      expect(body.message).toEqual(['type debe ser INCOME o EXPENSE']);
    });
  });

  describe('POST /categories', () => {
    it('crea una categoría personalizada del usuario del JWT, con 0 movimientos (201)', async () => {
      const { status, body } = await call('post', '/categories', { name: 'Mascotas', type: 'EXPENSE' });

      expect(status).toBe(201);
      expect(body).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        name: 'Mascotas',
        type: 'EXPENSE',
        isDefault: false,
        systemKey: null,
        icon: 'TAG',
        entries: 0,
        usageCount: 0,
      });
      const created = categories.docs.at(-1) as Doc;
      expect(String(created.userId)).toBe(USER_ID);
      expect(created.isFallback).toBe(false);
    });

    it('CA-RF10-07 admite un nombre de exactamente 40 caracteres', async () => {
      const name = 'x'.repeat(40);

      const { status, body } = await call('post', '/categories', { name, type: 'EXPENSE' });

      expect(status).toBe(201);
      expect(body.name).toBe(name);
    });

    it('recorta los espacios del nombre', async () => {
      const { body } = await call('post', '/categories', { name: '  Mascotas  ', type: 'EXPENSE' });

      expect(body.name).toBe('Mascotas');
    });

    it.each([
      ['una general del mismo tipo', 'alimentación'],
      ['la misma general sin tilde y en mayúsculas', 'ALIMENTACION'],
    ])('responde 409 si el nombre repite %s', async (_case, name) => {
      const { status, body } = await call('post', '/categories', { name, type: 'EXPENSE' });

      expect(status).toBe(409);
      expect(body).toEqual({ statusCode: 409, message: 'Ya existe una categoría con ese nombre', error: 'Conflict' });
    });

    it('responde 409 si el nombre repite una categoría personalizada propia del mismo tipo', async () => {
      categories.seed('Mascotas', 'EXPENSE', USER_ID);

      const { status } = await call('post', '/categories', { name: 'mascotas', type: 'EXPENSE' });

      expect(status).toBe(409);
    });

    it('permite el mismo nombre en otro tipo, y el de una personalizada de otro usuario', async () => {
      categories.seed('Gimnasio', 'EXPENSE', OTHER_USER_ID);

      const income = await call('post', '/categories', { name: 'Alimentación', type: 'INCOME' });
      const foreign = await call('post', '/categories', { name: 'Gimnasio', type: 'EXPENSE' });

      expect(income.status).toBe(201);
      expect(foreign.status).toBe(201);
    });

    it.each([
      ['nombre vacío', 'name', { name: '', type: 'EXPENSE' }],
      ['nombre solo de espacios', 'name', { name: '   ', type: 'EXPENSE' }],
      ['nombre de más de 40 caracteres', 'name', { name: 'x'.repeat(41), type: 'EXPENSE' }],
      ['nombre que no es texto', 'name', { name: 123, type: 'EXPENSE' }],
      ['sin nombre', 'name', { type: 'EXPENSE' }],
      ['tipo desconocido', 'type', { name: 'Mascotas', type: 'OTRO' }],
      ['sin tipo', 'type', { name: 'Mascotas' }],
      ['campo isDefault', 'isDefault', { name: 'Mascotas', type: 'EXPENSE', isDefault: true }],
      ['campo systemKey', 'systemKey', { name: 'Mascotas', type: 'EXPENSE', systemKey: 'FOOD' }],
      ['campo userId', 'userId', { name: 'Mascotas', type: 'EXPENSE', userId: OTHER_USER_ID }],
    ])('responde 400 con un mensaje que empieza por el campo: %s', async (_case, field, body) => {
      const { status, body: response } = await call('post', '/categories', body);

      expect(status).toBe(400);
      expect(response.message.some((m: string) => m.startsWith(field) || m.includes(field))).toBe(true);
      expect(categories.docs).toHaveLength(4);
    });
  });

  describe('PATCH /categories/:id', () => {
    it('renombra una categoría personalizada y devuelve su conteo de movimientos', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.docs.push({ userId: USER_ID, categoryId: pets.id });

      const { status, body } = await call('patch', `/categories/${pets.id}`, { name: '  Mascotas y veterinario ' });

      expect(status).toBe(200);
      expect(body).toEqual({
        id: pets.id,
        name: 'Mascotas y veterinario',
        type: 'EXPENSE',
        isDefault: false,
        systemKey: null,
        icon: 'TAG',
        entries: 1,
        usageCount: 1,
      });
    });

    it('permite cambiar solo mayúsculas o tildes del propio nombre', async () => {
      const pets = categories.seed('mascotas', 'EXPENSE', USER_ID);

      const { status, body } = await call('patch', `/categories/${pets.id}`, { name: 'Mascotas' });

      expect(status).toBe(200);
      expect(body.name).toBe('Mascotas');
    });

    it('responde 409 si el nuevo nombre choca con otra categoría del mismo tipo', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);

      const { status } = await call('patch', `/categories/${pets.id}`, { name: 'Alimentacion' });

      expect(status).toBe(409);
    });

    it('responde 403 si es una categoría general', async () => {
      const { status, body } = await call('patch', `/categories/${food.id}`, { name: 'Comida' });

      expect(status).toBe(403);
      expect(body).toEqual({
        statusCode: 403,
        message: 'Las categorías generales no se pueden modificar',
        error: 'Forbidden',
      });
      expect(food.name).toBe('Alimentación');
    });

    it.each([
      ['no existe', () => new ObjectId().toString()],
      ['es de otro usuario', () => categories.seed('Gimnasio', 'EXPENSE', OTHER_USER_ID).id],
    ])('responde 404 con el mismo mensaje si la categoría %s', async (_case, getId) => {
      const { status, body } = await call('patch', `/categories/${getId()}`, { name: 'Nuevo' });

      expect(status).toBe(404);
      expect(body).toEqual({ statusCode: 404, message: 'Categoría no encontrada', error: 'Not Found' });
    });

    it.each([
      ['id inválido', '/categories/abc', { name: 'Nuevo' }, 'id'],
      ['nombre vacío', '__ID__', { name: '' }, 'name'],
      ['intento de cambiar el tipo', '__ID__', { name: 'Nuevo', type: 'INCOME' }, 'type'],
    ])('responde 400: %s', async (_case, path, body, field) => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);

      const { status, body: response } = await call('patch', path.replace('__ID__', `/categories/${pets.id}`), body);

      expect(status).toBe(400);
      expect(response.message.some((m: string) => m.includes(field))).toBe(true);
    });
  });

  describe('DELETE /categories/:id', () => {
    it('elimina la categoría y reasigna sus movimientos a "Otros egresos" del mismo tipo (204)', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.docs.push(
        { userId: USER_ID, categoryId: pets.id },
        { userId: USER_ID, categoryId: pets.id },
        { userId: USER_ID, categoryId: food.id },
      );

      const { status, text } = await call('delete', `/categories/${pets.id}`);

      expect(status).toBe(204);
      expect(text).toBe('');
      expect(categories.docs.some((c) => c.id === pets.id)).toBe(false);
      expect(transactions.docs.map((t) => t.categoryId)).toEqual([otherExpenses.id, otherExpenses.id, food.id]);
    });

    it('una categoría de INCOME reasigna a "Otros ingresos", no a la de egresos', async () => {
      const freelance = categories.seed('Freelance', 'INCOME', USER_ID);
      transactions.docs.push({ userId: USER_ID, categoryId: freelance.id });

      await call('delete', `/categories/${freelance.id}`).expect(204);

      expect(transactions.docs[0].categoryId).toBe(otherIncome.id);
    });

    it('no toca los movimientos de otros usuarios', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.docs.push({ userId: OTHER_USER_ID, categoryId: pets.id });

      await call('delete', `/categories/${pets.id}`).expect(204);

      expect(transactions.docs[0].categoryId).toBe(pets.id);
    });

    it('ninguna transacción queda sin categoría tras eliminar', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.docs.push({ userId: USER_ID, categoryId: pets.id });

      await call('delete', `/categories/${pets.id}`).expect(204);

      const existingIds = new Set(categories.docs.map((c) => c.id));
      expect(transactions.docs.every((t) => existingIds.has(t.categoryId))).toBe(true);
    });

    it.each([
      ['una general de egreso', () => food.id],
      ['la de respaldo', () => otherExpenses.id],
      ['una general de ingreso', () => salary.id],
    ])('responde 403 si es %s, y no se elimina', async (_case, getId) => {
      const id = getId();

      const { status, body } = await call('delete', `/categories/${id}`);

      expect(status).toBe(403);
      expect(body.message).toBe('Las categorías generales no se pueden eliminar');
      expect(categories.docs.some((c) => c.id === id)).toBe(true);
    });

    it.each([
      ['no existe', () => new ObjectId().toString()],
      ['es de otro usuario', () => categories.seed('Gimnasio', 'EXPENSE', OTHER_USER_ID).id],
    ])('responde 404 si la categoría %s', async (_case, getId) => {
      const id = getId();
      const before = categories.docs.length;

      const { status, body } = await call('delete', `/categories/${id}`);

      expect(status).toBe(404);
      expect(body.message).toBe('Categoría no encontrada');
      expect(categories.docs).toHaveLength(before);
    });

    it('responde 400 si el id no es válido', async () => {
      const { status, body } = await call('delete', '/categories/abc');

      expect(status).toBe(400);
      expect(body.message).toEqual(['id debe ser un id de categoría válido']);
    });

    it('CA-RF12-06 sin categoría de respaldo del tipo responde 500, no elimina la categoría y no toca los movimientos', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.docs.push({ userId: USER_ID, categoryId: pets.id });
      categories.docs = categories.docs.filter((c) => c.id !== otherExpenses.id);

      const { status, body } = await call('delete', `/categories/${pets.id}`);

      expect(status).toBe(500);
      expect(body.message).toBe('No existe la categoría general de respaldo de EXPENSE');
      expect(categories.docs.some((c) => c.id === pets.id)).toBe(true);
      expect(transactions.docs[0].categoryId).toBe(pets.id);
    });

    it('si falla la reasignación no se elimina la categoría, para poder reintentar', async () => {
      const pets = categories.seed('Mascotas', 'EXPENSE', USER_ID);
      transactions.updateMany = async () => {
        throw new Error('MongoDB no disponible');
      };

      const { status } = await call('delete', `/categories/${pets.id}`);

      expect(status).toBe(500);
      expect(categories.docs.some((c) => c.id === pets.id)).toBe(true);
    });
  });

  describe('sin sesión válida', () => {
    it.each([
      ['GET', 'get', '/categories', undefined],
      ['POST', 'post', '/categories', { name: 'Mascotas', type: 'EXPENSE' }],
      ['PATCH', 'patch', '/categories/665f1c2e9b1d4a0012ab3400', { name: 'Nuevo' }],
      ['DELETE', 'delete', '/categories/665f1c2e9b1d4a0012ab3400', undefined],
    ] as const)('%s responde 401 y no cambia nada', async (_name, method, path, body) => {
      const { status, body: response } = await call(method, path, body, false);

      expect(status).toBe(401);
      expect(response).toEqual(SESSION_ERROR);
      expect(categories.docs).toHaveLength(4);
    });
  });
});
