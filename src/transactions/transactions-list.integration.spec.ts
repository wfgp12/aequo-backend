import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../../test/common/helpers.js';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { TokenService } from '../auth/token.service.js';
import { Category } from '../categories/category.schema.js';
import { createValidationPipe } from '../common/validation-pipe.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.schema.js';
import { User } from '../users/user.schema.js';
import { Transaction } from './transaction.schema.js';
import { TransactionsModule } from './transactions.module.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

const ObjectId = mongoose.Types.ObjectId;

type Doc = Record<string, any>;

const key = (value: unknown) => (value instanceof Date ? value.getTime() : String(value));
const isValue = (v: unknown) => v === null || typeof v !== 'object' || v instanceof Date || v instanceof ObjectId;

/** Evalúa las condiciones que arma el servicio con la semántica de MongoDB: igualdad, $gte, $lte, $lt, $in, $and y $or. */
function fulfills(doc: Doc, condition: Doc): boolean {
  return Object.entries(condition).every(([field, expected]) => {
    if (field === '$and') return (expected as Doc[]).every((c) => fulfills(doc, c));
    if (field === '$or') return (expected as Doc[]).some((c) => fulfills(doc, c));
    const value = doc[field];
    if (isValue(expected)) return key(value) === key(expected);
    return Object.entries(expected as Doc).every(([operator, reference]) => {
      if (operator === '$in') return (reference as unknown[]).some((r) => key(r) === key(value));
      if (operator === '$gte') return key(value) >= key(reference);
      if (operator === '$lte') return key(value) <= key(reference);
      if (operator === '$lt') return key(value) < key(reference);
      throw new Error(`Operador no soportado por la prueba: ${operator}`);
    });
  });
}

/** Transacciones en memoria con find().sort().limit(), como las encadena Mongoose. */
class InMemoryTransactions {
  docs: Doc[] = [];
  private counter = 0;

  add(userId: string, changes: Doc = {}) {
    const _id = new ObjectId((++this.counter).toString(16).padStart(24, '0'));
    const doc: Doc = {
      _id,
      id: _id.toString(),
      userId: new ObjectId(userId),
      type: 'EXPENSE',
      amount: 1000,
      date: new Date('2026-10-20T00:00:00.000Z'),
      categoryId: null,
      paymentMethod: 'CASH',
      description: '',
      flowType: 'REGULAR',
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
      ...changes,
    };
    this.docs.push(doc);
    return doc;
  }

  find(filter: Doc) {
    let result = this.docs.filter((doc) => fulfills(doc, filter));
    const query = {
      sort: (order: Record<string, 1 | -1>) => {
        result = [...result].sort((a, b) => {
          for (const [field, direction] of Object.entries(order)) {
            const [x, y] = [key(a[field]), key(b[field])];
            if (x !== y) return (x < y ? -1 : 1) * direction;
          }
          return 0;
        });
        return query;
      },
      limit: (n: number) => {
        result = result.slice(0, n);
        return query;
      },
      // Mongoose devuelve una consulta que se puede `await`ear directamente; por eso este objeto es "thenable" a propósito.
      // oxlint-disable-next-line unicorn/no-thenable
      then: (ok: (v: Doc[]) => unknown, fail: (e: unknown) => unknown) => Promise.resolve(result).then(ok, fail),
    };
    return query;
  }
}

class InMemoryCategories {
  docs: Doc[] = [];

  add(name: string, type: string, userId: string | null, systemKey: string | null = null) {
    const _id = new ObjectId();
    const doc = {
      _id,
      id: _id.toString(),
      userId: userId ? new ObjectId(userId) : null,
      name,
      type,
      isDefault: userId === null,
      systemKey,
    };
    this.docs.push(doc);
    return doc;
  }

  async find(filter: Doc) {
    return this.docs.filter((doc) => fulfills(doc, filter));
  }

  // El arranque completa el icono de las generales (CA-RF52-19); aquí no se comprueba.
  async updateOne() {}
  async updateMany() {}

  // La siembra del arranque consulta cuántas generales hay; con estas, no siembra nada.
  async countDocuments() {
    return this.docs.filter((doc) => doc.isDefault).length;
  }
}

const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

describe('GET /transactions (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let transactions: InMemoryTransactions;
  let categories: InMemoryCategories;
  let token: string;
  let food: Doc;
  let salary: Doc;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    transactions = new InMemoryTransactions();
    categories = new InMemoryCategories();
    food = categories.add('Alimentación', 'EXPENSE', null, 'FOOD');
    salary = categories.add('Sueldo', 'INCOME', null);

    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule, TransactionsModule],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue({})
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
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

  const list = (query = '', withToken = true) => {
    const req = request(app.getHttpServer()).get(`/transactions${query}`);
    return withToken ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const ids = (items: Doc[]) => items.map((t) => t.id);

  describe('contenido y orden', () => {
    it('devuelve la forma acordada: items y nextCursor, con la categoría completa en cada item', async () => {
      const t = transactions.add(USER_ID, {
        amount: 45000,
        categoryId: food._id,
        description: 'Mercado',
        date: day('2026-10-20'),
      });

      const { status, body } = await list();

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(['items', 'nextCursor']);
      expect(body.nextCursor).toBeNull();
      expect(body.items).toEqual([
        {
          id: t.id,
          type: 'EXPENSE',
          amount: 45000,
          date: '2026-10-20',
          categoryId: food.id,
          category: { id: food.id, name: 'Alimentación', type: 'EXPENSE', isDefault: true, systemKey: 'FOOD', icon: 'TAG' },
          paymentMethod: 'CASH',
          description: 'Mercado',
          flowType: 'REGULAR',
          createdAt: '2026-10-20T15:30:00.000Z',
        },
      ]);
    });

    it('ordena por fecha descendente y, a igual fecha, la registrada más recientemente primero', async () => {
      const a = transactions.add(USER_ID, { date: day('2026-10-10') });
      const b = transactions.add(USER_ID, { date: day('2026-10-20') });
      const c = transactions.add(USER_ID, { date: day('2026-10-20') });
      const d = transactions.add(USER_ID, { date: day('2026-10-15') });

      const { body } = await list();

      expect(ids(body.items)).toEqual([c.id, b.id, d.id, a.id]);
    });

    it('solo devuelve las transacciones del propio usuario', async () => {
      const mine = transactions.add(USER_ID);
      transactions.add(OTHER_USER_ID);

      const { body } = await list();

      expect(ids(body.items)).toEqual([mine.id]);
    });

    it('una transacción sin categoría trae category null', async () => {
      transactions.add(USER_ID, { categoryId: null });

      const { body } = await list();

      expect(body.items[0].categoryId).toBeNull();
      expect(body.items[0].category).toBeNull();
    });

    it('sin transacciones devuelve la lista vacía y sin cursor', async () => {
      const { status, body } = await list();

      expect(status).toBe(200);
      expect(body).toEqual({ items: [], nextCursor: null });
    });
  });

  describe('filtros', () => {
    beforeEach(() => {
      transactions.add(USER_ID, { date: day('2026-09-30'), description: 'sep-30' });
      transactions.add(USER_ID, { date: day('2026-10-01'), description: 'oct-01' });
      transactions.add(USER_ID, {
        date: day('2026-10-15'),
        description: 'oct-15',
        type: 'INCOME',
        categoryId: salary._id,
        paymentMethod: 'TRANSFER',
      });
      transactions.add(USER_ID, {
        date: day('2026-10-31'),
        description: 'oct-31',
        categoryId: food._id,
        paymentMethod: 'DEBIT',
      });
      transactions.add(USER_ID, { date: day('2026-11-01'), description: 'nov-01' });
    });
    const descriptions = async (query: string) => (await list(query)).body.items.map((t: Doc) => t.description);

    it('from y to incluyen los dos extremos', async () => {
      expect(await descriptions('?from=2026-10-01&to=2026-10-31')).toEqual(['oct-31', 'oct-15', 'oct-01']);
    });

    it('solo from: sin límite superior', async () => {
      expect(await descriptions('?from=2026-10-31')).toEqual(['nov-01', 'oct-31']);
    });

    it('solo to: sin límite inferior', async () => {
      expect(await descriptions('?to=2026-10-01')).toEqual(['oct-01', 'sep-30']);
    });

    it('from igual a to trae un solo día', async () => {
      expect(await descriptions('?from=2026-10-15&to=2026-10-15')).toEqual(['oct-15']);
    });

    it('filtra por tipo', async () => {
      expect(await descriptions('?type=INCOME')).toEqual(['oct-15']);
    });

    it('filtra por categoría', async () => {
      expect(await descriptions(`?categoryId=${food.id}`)).toEqual(['oct-31']);
    });

    it('filtra por método de pago', async () => {
      expect(await descriptions('?paymentMethod=DEBIT')).toEqual(['oct-31']);
    });

    it('combina varios filtros', async () => {
      expect(await descriptions('?from=2026-10-01&to=2026-10-31&type=EXPENSE')).toEqual(['oct-31', 'oct-01']);
      expect(await descriptions('?from=2026-11-01&type=INCOME')).toEqual([]);
    });

    it('un filtro no deja ver transacciones de otro usuario', async () => {
      transactions.add(OTHER_USER_ID, { date: day('2026-10-15'), description: 'ajena' });

      expect(await descriptions('?from=2026-10-15&to=2026-10-15')).toEqual(['oct-15']);
    });
  });

  describe('carga progresiva con cursor', () => {
    it('encadenar los cursores recorre todo una sola vez, en orden, y termina con nextCursor null', async () => {
      for (let i = 1; i <= 5; i++) transactions.add(USER_ID, { date: day(`2026-10-${String(i).padStart(2, '0')}`) });
      const expected = [...transactions.docs].reverse().map((d) => d.id);

      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const { body } = await list(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...ids(body.items));
        cursor = body.nextCursor;
        pages++;
      } while (cursor && pages < 10);

      expect(pages).toBe(3);
      expect(seen).toEqual(expected);
    });

    it('CA-RF09-08 con un límite mayor que 2, el cursor sale de la última transacción de la página', async () => {
      for (let i = 1; i <= 7; i++) transactions.add(USER_ID, { date: day(`2026-10-${String(i).padStart(2, '0')}`) });
      const expected = [...transactions.docs].reverse().map((d) => d.id);

      const pages: string[][] = [];
      let cursor: string | null = null;
      do {
        const { body } = await list(`?limit=3${cursor ? `&cursor=${cursor}` : ''}`);
        pages.push(ids(body.items));
        cursor = body.nextCursor;
      } while (cursor && pages.length < 10);

      expect(pages.map((page) => page.length)).toEqual([3, 3, 1]);
      expect(pages.flat()).toEqual(expected);
    });

    describe('un cursor se acepta solo si es exacto (CA-RF09-13)', () => {
      const position = `${day('2026-10-05').getTime()}_000000000000000000000001`;
      const toCursor = (text: string) => Buffer.from(text).toString('base64url');

      it('un cursor con la forma exacta se acepta', async () => {
        const { status } = await list(`?cursor=${toCursor(position)}`);

        expect(status).toBe(200);
      });

      it.each([
        ['texto antes del cursor', `basura-${position}`],
        ['texto después del cursor', `${position}-basura`],
        ['un id con más de 24 caracteres', `${position}0`],
      ])('CA-RF09-13 responde 400 con %s', async (_case, text) => {
        const { status, body } = await list(`?cursor=${toCursor(text)}`);

        expect(status).toBe(400);
        expect(body.message).toEqual(['cursor no es válido: usa el nextCursor de la página anterior']);
      });
    });

    it('si el total es múltiplo del límite, la última página ya viene con nextCursor null', async () => {
      for (let i = 1; i <= 4; i++) transactions.add(USER_ID, { date: day(`2026-10-0${i}`) });

      const first = (await list('?limit=2')).body;
      const second = (await list(`?limit=2&cursor=${first.nextCursor}`)).body;

      expect(first.nextCursor).not.toBeNull();
      expect(second.items).toHaveLength(2);
      expect(second.nextCursor).toBeNull();
    });

    it('registrar movimientos mientras se hace scroll no repite ni salta transacciones', async () => {
      for (let i = 1; i <= 4; i++) transactions.add(USER_ID, { date: day(`2026-10-0${i}`) });
      const first = (await list('?limit=2')).body;

      // El usuario registra un movimiento nuevo (el más reciente) entre página y página.
      const added = transactions.add(USER_ID, { date: day('2026-10-30') });
      const second = (await list(`?limit=2&cursor=${first.nextCursor}`)).body;

      const all = [...ids(first.items), ...ids(second.items)];
      expect(new Set(all).size).toBe(4);
      expect(all).not.toContain(added.id);
      expect(second.items.map((t: Doc) => t.date)).toEqual(['2026-10-02', '2026-10-01']);
    });

    it('los filtros se mantienen entre páginas', async () => {
      for (let i = 1; i <= 6; i++) {
        transactions.add(USER_ID, {
          date: day(`2026-10-0${i}`),
          type: i % 2 ? 'INCOME' : 'EXPENSE',
          categoryId: i % 2 ? salary._id : null,
        });
      }

      const first = (await list('?type=INCOME&limit=2')).body;
      const second = (await list(`?type=INCOME&limit=2&cursor=${first.nextCursor}`)).body;

      expect([...first.items, ...second.items].map((t: Doc) => t.date)).toEqual(['2026-10-05', '2026-10-03', '2026-10-01']);
      expect(second.nextCursor).toBeNull();
    });

    it('con el mismo día en varias transacciones tampoco repite ni salta al cambiar de página', async () => {
      for (let i = 0; i < 5; i++) transactions.add(USER_ID, { date: day('2026-10-20') });
      const expected = [...transactions.docs].reverse().map((d) => d.id);

      const p1 = (await list('?limit=2')).body;
      const p2 = (await list(`?limit=2&cursor=${p1.nextCursor}`)).body;
      const p3 = (await list(`?limit=2&cursor=${p2.nextCursor}`)).body;

      expect([...ids(p1.items), ...ids(p2.items), ...ids(p3.items)]).toEqual(expected);
      expect(p3.nextCursor).toBeNull();
    });

    it('el límite por defecto es 20', async () => {
      for (let i = 0; i < 25; i++) transactions.add(USER_ID);

      const { body } = await list();

      expect(body.items).toHaveLength(20);
      expect(body.nextCursor).not.toBeNull();
    });
  });

  describe('parámetros inválidos: 400 con un mensaje por problema que empieza por el campo', () => {
    it.each([
      ['from con otro formato', '?from=01-10-2026', 'from'],
      ['from que no existe en el calendario', '?from=2026-02-30', 'from'],
      ['to con hora', '?to=2026-10-31T10:00:00Z', 'to'],
      ['from posterior a to', '?from=2026-10-31&to=2026-10-01', 'from'],
      ['type desconocido', '?type=OTRO', 'type'],
      ['categoryId que no es un id', '?categoryId=abc', 'categoryId'],
      ['paymentMethod CREDIT_CARD', '?paymentMethod=CREDIT_CARD', 'paymentMethod'],
      ['limit en 0', '?limit=0', 'limit'],
      ['limit sobre el máximo', '?limit=101', 'limit'],
      ['limit que no es número', '?limit=muchos', 'limit'],
      ['limit decimal', '?limit=2.5', 'limit'],
      ['cursor que no es de este endpoint', '?cursor=esto-no-es-un-cursor', 'cursor'],
      ['parámetro desconocido', '?userId=665f1c2e9b1d4a0012ab34ff', 'userId'],
    ])('%s', async (_case, query, field) => {
      const { status, body } = await list(query);

      expect(status).toBe(400);
      expect(Array.isArray(body.message)).toBe(true);
      expect(body.message.some((m: string) => m.includes(field))).toBe(true);
    });
  });

  it('sin sesión válida responde 401', async () => {
    const { status, body } = await list('', false);

    expect(status).toBe(401);
    expect(body).toEqual({ statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' });
  });
});
