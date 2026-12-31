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
 * Transacciones en memoria con las operaciones que usan los reportes. Pueden leer con `find` y sumar en código, o con
 * `aggregate` ($match, $group con $sum, $sort); en `aggregate` el $match NO castea strings a ObjectId (como MongoDB).
 */
class InMemoryTransactions {
  docs: Doc[] = [];
  /** Cuántas veces se consultó la base: una petición rechazada por validación no debe consultarla. */
  queries = 0;

  add(userId: string, data: Doc = {}) {
    const _id = new ObjectId();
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
      cardId: null,
      debtId: null,
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
      ...data,
    };
    this.docs.push(doc);
    return doc;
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
}

class InMemoryCategories {
  docs: Doc[] = [];
  queries = 0;

  add(name: string, type: string) {
    const _id = new ObjectId();
    const doc = {
      _id,
      id: _id.toString(),
      userId: null,
      name,
      type,
      isDefault: true,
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

/** Los dos endpoints que usan "hoy"; el periodo efectivo y el total se leen de cada respuesta a su manera. */
const ENDPOINTS = [
  ['period', (body: Doc) => body.expenses],
  ['categories', (body: Doc) => body.total],
] as const;
type Route = (typeof ENDPOINTS)[number][0];

describe('Zona horaria del mes actual en los reportes (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let transactions: InMemoryTransactions;
  let categories: InMemoryCategories;
  let token: string;
  let home: Doc;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'secreto-solo-para-pruebas');
    transactions = new InMemoryTransactions();
    categories = new InMemoryCategories();
    home = categories.add('Hogar', 'EXPENSE');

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

  /** Fija "hoy" y emite la sesión después, para que el token sea coherente con el reloj simulado. */
  const todayIs = (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
    token = app.get(TokenService).generate(USER_ID);
  };

  const fetch = (route: Route, query = '', timeZone?: string) => {
    const req = request(app.getHttpServer())
      .get(`/reports/${route}${query}`)
      .set('Authorization', `Bearer ${token}`);
    return timeZone === undefined ? req : req.set('X-Time-Zone', timeZone);
  };

  const spending = (date: string, amount: number) =>
    transactions.add(USER_ID, {
      type: 'EXPENSE',
      amount,
      date: day(date),
      categoryId: home._id,
    });

  /** Los gastos del 20 de octubre ($1.000) y del 5 de noviembre ($2.000) de 2026, para saber qué mes se usó. */
  const octoberAndNovemberSpending = () => {
    spending('2026-10-20', 1000);
    spending('2026-11-05', 2000);
  };

  describe.each(ENDPOINTS)('GET /reports/%s', (route, totalOf) => {
    it('CA-RF13-04 zona detrás de UTC: todavía es el mes anterior', async () => {
      todayIs('2026-11-01T01:00:00.000Z');
      octoberAndNovemberSpending();

      const { status, body } = await fetch(route, '', 'America/Bogota');

      expect(status).toBe(200);
      expect(body.from).toBe('2026-10-01');
      expect(body.to).toBe('2026-10-31');
      expect(totalOf(body)).toBe(1000);
    });

    it('CA-RF13-05 la misma consulta sin zona usa UTC', async () => {
      todayIs('2026-11-01T01:00:00.000Z');
      octoberAndNovemberSpending();

      const { status, body } = await fetch(route);

      expect(status).toBe(200);
      expect(body.from).toBe('2026-11-01');
      expect(body.to).toBe('2026-11-30');
      expect(totalOf(body)).toBe(2000);
    });

    it('CA-RF13-06 zona adelantada respecto a UTC: ya es el mes siguiente', async () => {
      todayIs('2026-10-31T12:00:00.000Z');
      octoberAndNovemberSpending();

      const { status, body } = await fetch(route, '', 'Pacific/Auckland');

      expect(status).toBe(200);
      expect(body.from).toBe('2026-11-01');
      expect(body.to).toBe('2026-11-30');
      expect(totalOf(body)).toBe(2000);
    });

    it('CA-RF13-07 el cambio de año también sigue la zona', async () => {
      todayIs('2027-01-01T02:00:00.000Z');

      const { status, body } = await fetch(route, '', 'America/Bogota');

      expect(status).toBe(200);
      expect(body.from).toBe('2026-12-01');
      expect(body.to).toBe('2026-12-31');
    });

    it('CA-RF13-08 con un mes o un rango, la zona no cambia nada', async () => {
      todayIs('2026-11-01T01:00:00.000Z');
      octoberAndNovemberSpending();
      const queries = ['?month=2026-11', '?from=2026-11-01&to=2026-11-30'];

      for (const query of queries) {
        for (const timeZone of ['America/Bogota', undefined]) {
          const { status, body } = await fetch(route, query, timeZone);

          expect(status, `${query} con zona ${timeZone}`).toBe(200);
          expect(body.from).toBe('2026-11-01');
          expect(body.to).toBe('2026-11-30');
          expect(totalOf(body)).toBe(2000);
        }
      }
    });

    it.each(['Marte/Olympus', 'UTC+5', '12345'])(
      'CA-RF13-09 la zona inválida %j responde 400 y menciona X-Time-Zone',
      async (timeZone) => {
        const { status, body } = await fetch(route, '', timeZone);

        expect(status).toBe(400);
        expect(body.message.join(' ')).toContain('X-Time-Zone');
        expect(transactions.queries).toBe(0);
        expect(categories.queries).toBe(0);
      },
    );

    it.each(['?month=2026-10', '?from=2026-10-01&to=2026-10-31'])(
      'CA-RF13-10 la zona inválida también se rechaza si la petición trae %s',
      async (query) => {
        const noParams = await fetch(route, '', 'Marte/Olympus');
        transactions.queries = 0;
        categories.queries = 0;

        const { status, body } = await fetch(route, query, 'Marte/Olympus');

        expect(status).toBe(400);
        expect(body.message).toEqual(noParams.body.message);
        expect(transactions.queries).toBe(0);
        expect(categories.queries).toBe(0);
      },
    );

    it.each([
      'America/Bogota',
      'UTC',
      'Europe/Madrid',
      'America/Argentina/Buenos_Aires',
    ])('CA-RF13-11 el nombre IANA válido %s se acepta', async (timeZone) => {
      const { status, body } = await fetch(route, '?month=2026-10', timeZone);

      expect(status).toBe(200);
      expect(body.from).toBe('2026-10-01');
      expect(body.to).toBe('2026-10-31');
    });

    it('CA-RF13-12 la zona sigue el horario de verano', async () => {
      todayIs('2026-04-01T03:30:00.000Z');

      const newYork = await fetch(route, '', 'America/New_York');
      const madrid = await fetch(route, '', 'Europe/Madrid');

      expect([newYork.body.from, newYork.body.to]).toEqual([
        '2026-03-01',
        '2026-03-31',
      ]);
      expect([madrid.body.from, madrid.body.to]).toEqual([
        '2026-04-01',
        '2026-04-30',
      ]);
    });
  });
});
