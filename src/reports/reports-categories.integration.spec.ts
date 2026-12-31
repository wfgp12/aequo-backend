import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { TokenService } from '../auth/token.service.js';
import { Category } from '../categories/category.schema.js';
import { createValidationPipe } from '../common/validation-pipe.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.schema.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { User } from '../users/user.schema.js';
import { InMemoryPurchases } from '../../test/cards/purchases-collections.js';
import { ReportsModule } from './reports.module.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

const USER_ID = '665f1c2e9b1d4a0012ab34cd';
const OTHER_USER_ID = '665f1c2e9b1d4a0012ab34ff';
const ObjectId = mongoose.Types.ObjectId;

type Doc = Record<string, any>;

/** Cómo se comparan dos valores: `find` castea los ids como Mongoose; `aggregate` no castea nada, como MongoDB. */
type Key = (value: unknown) => string;

const flexibleKey: Key = (value) =>
  value instanceof Date ? String(value.getTime()) : String(value);
const strictKey: Key = (value) => {
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (value instanceof ObjectId) return `id:${value.toString()}`;
  return `${typeof value}:${String(value)}`;
};
const isValue = (v: unknown) =>
  v === null ||
  typeof v !== 'object' ||
  v instanceof Date ||
  v instanceof ObjectId;

/** Evalúa las condiciones que arma el servicio con la semántica de MongoDB: igualdad, comparaciones, $in, $and y $or. */
function matches(doc: Doc, condition: Doc, key: Key): boolean {
  return Object.entries(condition).every(([field, expected]) => {
    if (field === '$and')
      return (expected as Doc[]).every((c) => matches(doc, c, key));
    if (field === '$or')
      return (expected as Doc[]).some((c) => matches(doc, c, key));
    const value = doc[field];
    if (isValue(expected)) return key(value) === key(expected);
    return Object.entries(expected as Doc).every(([operator, reference]) => {
      if (operator === '$in')
        return (reference as unknown[]).some((r) => key(r) === key(value));
      if (operator === '$nin')
        return !(reference as unknown[]).some((r) => key(r) === key(value));
      if (operator === '$eq') return key(value) === key(reference);
      if (operator === '$ne') return key(value) !== key(reference);
      if (operator === '$gt') return key(value) > key(reference);
      if (operator === '$gte') return key(value) >= key(reference);
      if (operator === '$lt') return key(value) < key(reference);
      if (operator === '$lte') return key(value) <= key(reference);
      throw new Error(`Operador no soportado por la prueba: ${operator}`);
    });
  });
}

/** Una consulta que se puede `await`ear directamente, como las de Mongoose, y también encadenar con lean/select/sort/exec. */
function queryOf(result: Doc[]) {
  const query = {
    lean: () => query,
    select: () => query,
    sort: () => query,
    exec: async () => result,
    // Mongoose devuelve una consulta "thenable": por eso este objeto lo es a propósito.
    // oxlint-disable-next-line unicorn/no-thenable
    then: (ok: (v: Doc[]) => unknown, failure: (e: unknown) => unknown) =>
      Promise.resolve(result).then(ok, failure),
  };
  return query;
}

/**
 * Transacciones en memoria con las operaciones que usan el reporte y el CRUD. El reporte puede leer con `find` y sumar
 * en código, o con `aggregate` ($match, $group con $sum, $sort); en `aggregate` el $match NO castea strings a ObjectId
 * (como MongoDB), así que un filtro por usuario con un string no encuentra nada, igual que en producción.
 */
class InMemoryTransactions {
  docs: Doc[] = [];
  /** Cuántas veces se consultó la base: una petición rechazada por validación no debe consultarla. */
  queries = 0;

  private fresh(data: Doc) {
    const _id = new ObjectId();
    const doc: Doc = {
      _id,
      id: _id.toString(),
      type: 'EXPENSE',
      amount: 1000,
      date: new Date('2026-10-20T00:00:00.000Z'),
      categoryId: null,
      paymentMethod: 'CASH',
      description: '',
      flowType: 'REGULAR',
      cardId: null,
      debtId: null,
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
      ...data,
    };
    doc.save = async () => doc;
    this.docs.push(doc);
    return doc;
  }

  add(userId: string, changes: Doc = {}) {
    return this.fresh({ userId: new ObjectId(userId), ...changes });
  }

  async create(data: Doc) {
    return this.fresh(data);
  }

  find(filterBy: Doc) {
    this.queries++;
    return queryOf(
      this.docs.filter((doc) => matches(doc, filterBy, flexibleKey)),
    );
  }

  aggregate(stages: Doc[]) {
    this.queries++;
    let rows: Doc[] = this.docs;
    for (const stage of stages) {
      if (stage.$match) {
        const condition = stage.$match as Doc;
        rows = rows.filter((doc) => matches(doc, condition, strictKey));
      } else if (stage.$group) {
        rows = this.groupRows(rows, stage.$group as Doc);
      } else if (stage.$sort) {
        rows = this.sortRows(rows, stage.$sort as Record<string, 1 | -1>);
      } else {
        throw new Error(
          `Etapa no soportada por la prueba: ${Object.keys(stage).join(', ')}`,
        );
      }
    }
    return queryOf(rows);
  }

  private groupRows(rows: Doc[], { _id: key, ...accumulators }: Doc): Doc[] {
    if (typeof key !== 'string' || !key.startsWith('$')) {
      throw new Error(
        'La prueba solo soporta $group por un campo: { _id: "$campo", ... }',
      );
    }
    const groups = new Map<string, Doc>();
    for (const row of rows) {
      const value = row[key.slice(1)];
      const mapKey = strictKey(value);
      const group = groups.get(mapKey) ?? { _id: value };
      for (const [name, definition] of Object.entries(accumulators)) {
        const sum = (definition as Doc).$sum;
        if (sum === undefined)
          throw new Error(`Acumulador no soportado por la prueba: ${name}`);
        group[name] =
          (group[name] ?? 0) +
          (typeof sum === 'string' ? row[sum.slice(1)] : sum);
      }
      groups.set(mapKey, group);
    }
    return [...groups.values()];
  }

  private sortRows(rows: Doc[], criterion: Record<string, 1 | -1>): Doc[] {
    return [...rows].sort((a, b) => {
      for (const [field, direction] of Object.entries(criterion)) {
        const comparison = String(a[field]).localeCompare(
          String(b[field]),
          'es',
          { numeric: true },
        );
        if (comparison !== 0) return comparison * direction;
      }
      return 0;
    });
  }

  async findOne(filterBy: Doc) {
    return (
      this.docs.find(
        (doc) =>
          String(doc._id) === String(filterBy._id) &&
          String(doc.userId) === String(filterBy.userId),
      ) ?? null
    );
  }

  async deleteOne({ _id }: Doc) {
    this.docs = this.docs.filter((doc) => String(doc._id) !== String(_id));
  }
}

class InMemoryCategories {
  docs: Doc[] = [];
  queries = 0;

  /** Sin dueño es una categoría general del sistema; con `userId`, una personalizada de ese usuario. */
  add(name: string, type: string, userId: string | null = null) {
    const _id = new ObjectId();
    const doc = {
      _id,
      id: _id.toString(),
      userId: userId ? new ObjectId(userId) : null,
      name,
      type,
      isDefault: userId === null,
    };
    this.docs.push(doc);
    return doc;
  }

  async findById(id: string) {
    this.queries++;
    return this.docs.find((doc) => doc.id === id) ?? null;
  }

  find(filterBy: Doc) {
    this.queries++;
    return queryOf(
      this.docs.filter((doc) => matches(doc, filterBy, flexibleKey)),
    );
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

describe('GET /reports/categories (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let transactions: InMemoryTransactions;
  let categories: InMemoryCategories;
  let token: string;
  let food: Doc;
  let transport: Doc;
  let home: Doc;
  let health: Doc;
  let pets: Doc;
  let paycheck: Doc;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'secreto-solo-para-pruebas');
    transactions = new InMemoryTransactions();
    categories = new InMemoryCategories();
    food = categories.add('Alimentación', 'EXPENSE');
    transport = categories.add('Transporte', 'EXPENSE');
    home = categories.add('Hogar', 'EXPENSE');
    health = categories.add('Salud', 'EXPENSE');
    paycheck = categories.add('Sueldo', 'INCOME');
    pets = categories.add('Mascotas', 'EXPENSE', USER_ID);

    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        TransactionsModule,
        ReportsModule,
      ],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      // 3.1.5: los reportes leen las compras con tarjeta (creditpurchases) para el gasto por categoría; aquí no hay ninguna.
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(new InMemoryPurchases())
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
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
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const fetch = (query = '', withToken = true, route = 'categories') => {
    const req = request(app.getHttpServer()).get(`/reports/${route}${query}`);
    return withToken ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const october = () => fetch('?month=2026-10');
  const octoberSummary = () => fetch('?month=2026-10', true, 'period');

  /** Fija "hoy" y emite la sesión después, para que el token sea coherente con el reloj simulado. */
  const todayIs = (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
    token = app.get(TokenService).generate(USER_ID);
  };

  const spending = (
    date: string,
    amount: number,
    category: Doc | null = home,
    changes: Doc = {},
  ) =>
    transactions.add(USER_ID, {
      type: 'EXPENSE',
      amount,
      date: day(date),
      categoryId: category?._id ?? null,
      ...changes,
    });
  const income = (date: string, amount: number, changes: Doc = {}) =>
    transactions.add(USER_ID, {
      type: 'INCOME',
      amount,
      date: day(date),
      categoryId: paycheck._id,
      ...changes,
    });
  const cardPayment = (date: string, amount: number) =>
    transactions.add(USER_ID, {
      type: 'EXPENSE',
      amount,
      date: day(date),
      paymentMethod: 'TRANSFER',
      flowType: 'CARD_PAYMENT',
      cardId: new ObjectId(),
    });
  const debtPayment = (date: string, amount: number) =>
    transactions.add(USER_ID, {
      type: 'EXPENSE',
      amount,
      date: day(date),
      flowType: 'DEBT_PAYMENT',
      debtId: new ObjectId(),
    });
  const borrowedMoney = (date: string, amount: number) =>
    transactions.add(USER_ID, {
      type: 'INCOME',
      amount,
      date: day(date),
      flowType: 'BORROWED_MONEY',
      debtId: new ObjectId(),
    });

  /** Las entradas sin el porcentaje: este se compara aparte con tolerancia, para no fijar el orden de las operaciones. */
  const withoutPercentage = (entries: Doc[]) =>
    entries.map(({ percentage: _percentage, ...rest }) => rest);
  const entry = (category: Doc, total: number) => ({
    categoryId: category.id,
    name: category.name,
    systemKey: null,
    total,
  });

  describe('RF-13 y RF-14: periodo del reporte por categoría', () => {
    it('CA-RF13-03 sin parámetros se usa el mes actual', async () => {
      todayIs('2026-10-15T12:00:00.000Z');
      spending('2026-09-30', 1000);
      spending('2026-10-01', 2000);
      spending('2026-10-15', 3000);
      spending('2026-10-31', 4000);
      spending('2026-11-01', 5000);

      const { status, body } = await fetch();

      expect(status).toBe(200);
      expect(body.from).toBe('2026-10-01');
      expect(body.to).toBe('2026-10-31');
      expect(body.total).toBe(9000);
    });

    it('CA-RF14-16 un mes concreto: los bordes están incluidos y los vecinos no', async () => {
      for (const date of [
        '2026-08-31',
        '2026-09-01',
        '2026-09-30',
        '2026-10-01',
      ])
        spending(date, 1000);

      const { status, body } = await fetch('?month=2026-09');

      expect(status).toBe(200);
      expect(body.from).toBe('2026-09-01');
      expect(body.to).toBe('2026-09-30');
      expect(body.total).toBe(2000);
      expect(withoutPercentage(body.categories)).toEqual([entry(home, 2000)]);
    });

    it('CA-RF14-17 un rango con desde y hasta, ambos incluidos, y un rango de un solo día', async () => {
      for (const date of [
        '2026-10-09',
        '2026-10-10',
        '2026-10-15',
        '2026-10-20',
        '2026-10-21',
      ])
        spending(date, 1000);

      const range = await fetch('?from=2026-10-10&to=2026-10-20');
      const oneDay = await fetch('?from=2026-10-15&to=2026-10-15');

      expect(range.body.from).toBe('2026-10-10');
      expect(range.body.to).toBe('2026-10-20');
      expect(range.body.total).toBe(3000);
      expect(oneDay.body.from).toBe('2026-10-15');
      expect(oneDay.body.to).toBe('2026-10-15');
      expect(oneDay.body.total).toBe(1000);
    });

    it.each([
      ['desde posterior a hasta', '?from=2026-10-20&to=2026-10-10'],
      ['mes con un mes que no existe', '?month=2026-13'],
      ['mes con otro formato', '?month=octubre'],
      ['desde con un día que no existe', '?from=2026-02-30&to=2026-03-01'],
      ['hasta con otro formato', '?from=2026-10-01&to=31-10-2026'],
      ['solo desde', '?from=2026-10-01'],
      ['solo hasta', '?to=2026-10-31'],
      ['mes junto con desde', '?month=2026-10&from=2026-10-01'],
      ['mes junto con hasta', '?month=2026-10&to=2026-10-31'],
    ])(
      'CA-RF14-18 %s responde 400 con el mismo mensaje que el resumen del periodo',
      async (_case, query) => {
        const summary = await fetch(query, true, 'period');
        transactions.queries = 0;
        categories.queries = 0;

        const { status, body } = await fetch(query);

        expect(summary.status).toBe(400);
        expect(status).toBe(400);
        expect(body.message.length).toBeGreaterThan(0);
        expect(body.message).toEqual(summary.body.message);
        expect(transactions.queries).toBe(0);
        expect(categories.queries).toBe(0);
      },
    );

    it('CA-RF14-19 sin sesión válida responde 401', async () => {
      const noSession = await fetch('?month=2026-10', false);
      const invalidSession = await request(app.getHttpServer())
        .get('/reports/categories?month=2026-10')
        .set('Authorization', 'Bearer token-que-no-es-valido');

      expect(noSession.status).toBe(401);
      expect(invalidSession.status).toBe(401);
    });
  });

  describe('RF-18: distribución de los gastos por categoría (?month=2026-10)', () => {
    it('CA-RF18-01 total y porcentaje por categoría', async () => {
      spending('2026-10-05', 100000, home);
      spending('2026-10-06', 600000, food);
      spending('2026-10-07', 300000, transport);

      const { status, body } = await october();

      expect(status).toBe(200);
      expect(body.total).toBe(1000000);
      expect(withoutPercentage(body.categories)).toEqual([
        entry(food, 600000),
        entry(transport, 300000),
        entry(home, 100000),
      ]);
      expect(body.categories.map((c: Doc) => c.percentage)).toEqual([
        expect.closeTo(60, 10),
        expect.closeTo(30, 10),
        expect.closeTo(10, 10),
      ]);
    });

    it('CA-RF18-02 varios gastos de la misma categoría se suman', async () => {
      spending('2026-10-06', 45000, food);
      spending('2026-10-12', 80000, food);
      spending('2026-10-25', 1254700, food);
      spending('2026-10-26', 20000, health);

      const { body } = await october();

      expect(withoutPercentage(body.categories)).toEqual([
        entry(food, 1379700),
        entry(health, 20000),
      ]);
      expect(body.total).toBe(1399700);
    });

    it('CA-RF18-03 orden: de mayor a menor total y, en empate, por nombre de la A a la Z', async () => {
      spending('2026-10-05', 100000, health);
      spending('2026-10-06', 100000, home);
      spending('2026-10-07', 500000, transport);
      spending('2026-10-08', 100000, food);
      spending('2026-10-09', 50000, pets);

      const { body } = await october();

      expect(body.categories.map((c: Doc) => c.name)).toEqual([
        'Transporte',
        'Alimentación',
        'Hogar',
        'Salud',
        'Mascotas',
      ]);
    });

    it('CA-RF18-04 una sola categoría es el 100 %', async () => {
      spending('2026-10-05', 80000, transport);

      const { body } = await october();

      expect(withoutPercentage(body.categories)).toEqual([
        entry(transport, 80000),
      ]);
      expect(body.categories[0].percentage).toBeCloseTo(100, 10);
    });

    it('CA-RF18-05 las categorías sin gasto en el periodo no aparecen', async () => {
      spending('2026-10-05', 40000, home);
      spending('2026-09-20', 15000, pets);

      const { body } = await october();

      expect(withoutPercentage(body.categories)).toEqual([entry(home, 40000)]);
    });

    it('CA-RF18-06 las categorías personalizadas y las generales cuentan igual', async () => {
      spending('2026-10-05', 70000, food);
      spending('2026-10-06', 30000, pets);

      const { body } = await october();

      expect(withoutPercentage(body.categories)).toEqual([
        entry(food, 70000),
        entry(pets, 30000),
      ]);
    });

    it('CA-RF18-07 solo cuenta el gasto propio: ni ingresos, ni dinero recibido, ni pagos de tarjeta, ni abonos', async () => {
      spending('2026-10-05', 50000, home);
      income('2026-10-01', 3000000);
      borrowedMoney('2026-10-10', 1000000);
      cardPayment('2026-10-15', 119802.13);
      debtPayment('2026-10-18', 200000);

      const { body } = await october();

      expect(body.total).toBe(50000);
      expect(withoutPercentage(body.categories)).toEqual([entry(home, 50000)]);
    });

    it('CA-RF18-08 el total coincide con los egresos del resumen y con la suma de las entradas', async () => {
      spending('2026-10-05', 45000, food);
      spending('2026-10-06', 80000, food);
      spending('2026-10-07', 120000.5, transport);
      spending('2026-10-08', 30000, pets);
      income('2026-10-01', 3000000);
      borrowedMoney('2026-10-10', 1000000);
      cardPayment('2026-10-15', 119802.13);
      debtPayment('2026-10-18', 200000);

      const byCategory = await october();
      const summary = await octoberSummary();

      const sum = byCategory.body.categories.reduce(
        (cumulative: number, c: Doc) => cumulative + c.total,
        0,
      );
      expect(byCategory.body.total).toBeCloseTo(summary.body.expenses, 10);
      expect(sum).toBeCloseTo(byCategory.body.total, 10);
      expect(byCategory.body.total).toBeCloseTo(275000.5, 10);
    });

    it('CA-RF18-09 mantiene la precisión completa, sin redondear: totales y porcentajes', async () => {
      spending('2026-10-05', 100.1, food);
      spending('2026-10-06', 200.2, food);

      const { body } = await october();

      expect(body.total).toBeCloseTo(300.3, 10);
      expect(body.categories[0].total).toBeCloseTo(300.3, 10);
    });

    it('CA-RF18-09 tres categorías iguales: cada porcentaje es 33,333… sin redondear y suman 100', async () => {
      spending('2026-10-05', 100000, food);
      spending('2026-10-06', 100000, home);
      spending('2026-10-07', 100000, health);

      const { body } = await october();

      const percentages: number[] = body.categories.map(
        (c: Doc) => c.percentage,
      );
      for (const percentage of percentages) {
        expect(percentage).toBeCloseTo(100 / 3, 10);
        expect(percentage).not.toBe(33.33);
        expect(percentage).not.toBe(33);
      }
      expect(percentages.reduce((a, b) => a + b, 0)).toBeCloseTo(100, 10);
    });

    it('CA-RF18-10 el nombre es el actual de la categoría: renombrarla se refleja y conserva el id', async () => {
      spending('2026-10-05', 25000, pets);
      const before = await october();

      pets.name = 'Animales';
      const after = await october();

      expect(before.body.categories[0]).toMatchObject({
        categoryId: pets.id,
        name: 'Mascotas',
      });
      expect(after.body.categories[0]).toMatchObject({
        categoryId: pets.id,
        name: 'Animales',
      });
    });

    it.each([
      ['no corresponde a ninguna categoría', () => new ObjectId()],
      ['es nulo', () => null],
    ])(
      'CA-RF18-11 un gasto cuya categoría %s no se pierde: aparece como "Sin categoría"',
      async (_case, categoryId) => {
        transactions.add(USER_ID, {
          type: 'EXPENSE',
          amount: 30000,
          date: day('2026-10-05'),
          categoryId: categoryId(),
        });
        spending('2026-10-06', 70000, home);

        const { body } = await october();

        expect(body.total).toBe(100000);
        expect(withoutPercentage(body.categories)).toEqual([
          entry(home, 70000),
          {
            categoryId: null,
            name: 'Sin categoría',
            systemKey: null,
            total: 30000,
          },
        ]);
        expect(body.categories[1].percentage).toBeCloseTo(30, 10);
      },
    );

    it.each([
      ['sin ningún movimiento', () => undefined],
      [
        'con gastos solo en otros meses',
        () => {
          spending('2026-09-30', 1000);
          spending('2026-11-01', 2000);
        },
      ],
      [
        'con movimientos que no son gasto propio',
        () => {
          income('2026-10-05', 3000000);
          cardPayment('2026-10-15', 40000);
          debtPayment('2026-10-16', 50000);
        },
      ],
    ])(
      'CA-RF18-12 un periodo sin gastos es un reporte vacío, no un error (%s)',
      async (_case, prepare) => {
        prepare();

        const { status, body } = await october();

        expect(status).toBe(200);
        expect(body).toEqual({
          from: '2026-10-01',
          to: '2026-10-31',
          total: 0,
          categories: [],
        });
      },
    );

    it('CA-RF18-13 solo cuenta lo del usuario de la sesión', async () => {
      spending('2026-10-10', 1000, home);
      const gym = categories.add('Gimnasio', 'EXPENSE', OTHER_USER_ID);
      transactions.add(OTHER_USER_ID, {
        type: 'EXPENSE',
        amount: 700000,
        date: day('2026-10-10'),
        categoryId: gym._id,
      });
      transactions.add(OTHER_USER_ID, {
        type: 'EXPENSE',
        amount: 900000,
        date: day('2026-10-11'),
        categoryId: home._id,
      });

      const { body } = await october();

      expect(body.total).toBe(1000);
      expect(withoutPercentage(body.categories)).toEqual([entry(home, 1000)]);
    });

    it('CA-RF18-14 los cambios se reflejan al consultar, sin datos guardados que se queden viejos', async () => {
      const firstOne = spending('2026-10-20', 45000, home);
      const summarize = (r: { body: Doc }) =>
        r.body.categories.map((c: Doc) => [c.name, c.total]);
      const before = await october();

      const created = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'EXPENSE',
          amount: 5000,
          date: '2026-10-21',
          categoryId: health.id,
          paymentMethod: 'CASH',
        });
      const afterCreate = await october();

      const edited = await request(app.getHttpServer())
        .patch(`/transactions/${firstOne.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ categoryId: transport.id });
      const afterUpdate = await october();

      await request(app.getHttpServer())
        .delete(`/transactions/${created.body.id}`)
        .set('Authorization', `Bearer ${token}`);
      const afterDelete = await october();

      expect(created.status).toBe(201);
      expect(edited.status).toBe(200);
      expect(summarize(before)).toEqual([['Hogar', 45000]]);
      expect(summarize(afterCreate)).toEqual([
        ['Hogar', 45000],
        ['Salud', 5000],
      ]);
      expect(summarize(afterUpdate)).toEqual([
        ['Transporte', 45000],
        ['Salud', 5000],
      ]);
      expect(summarize(afterDelete)).toEqual([['Transporte', 45000]]);
    });

    it('CA-RF18-15 la respuesta tiene exactamente las propiedades acordadas, con sus tipos', async () => {
      spending('2026-10-05', 60000, home);
      spending('2026-10-06', 40000, null);

      const { status, body } = await october();

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual([
        'categories',
        'from',
        'to',
        'total',
      ]);
      expect(body.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(body.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(typeof body.total).toBe('number');
      expect(body.categories).toHaveLength(2);
      for (const item of body.categories) {
        expect(Object.keys(item).sort()).toEqual([
          'categoryId',
          'name',
          'percentage',
          'systemKey',
          'total',
        ]);
        expect(typeof item.name).toBe('string');
        expect(typeof item.total).toBe('number');
        expect(typeof item.percentage).toBe('number');
      }
      expect(typeof body.categories[0].categoryId).toBe('string');
      expect(body.categories[1].categoryId).toBeNull();
    });
  });
});
