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
import { ReportsModule } from './reports.module.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

const USER_ID = '665f1c2e9b1d4a0012ab34cd';
const OTHER_USER_ID = '665f1c2e9b1d4a0012ab34ff';
const ObjectId = mongoose.Types.ObjectId;

type Doc = Record<string, any>;

const key = (value: unknown) =>
  value instanceof Date ? value.getTime() : String(value);
const isValue = (v: unknown) =>
  v === null ||
  typeof v !== 'object' ||
  v instanceof Date ||
  v instanceof ObjectId;

/** Evalúa las condiciones que arma el servicio con la semántica de MongoDB: igualdad, comparaciones, $in, $and y $or. */
function matches(doc: Doc, condition: Doc): boolean {
  return Object.entries(condition).every(([field, expected]) => {
    if (field === '$and')
      return (expected as Doc[]).every((c) => matches(doc, c));
    if (field === '$or')
      return (expected as Doc[]).some((c) => matches(doc, c));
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

/**
 * Transacciones en memoria con las operaciones que usan el reporte y el CRUD: find (que se puede `await`ear, con
 * lean/select/sort/exec encadenables), create, findOne, deleteOne y documentos con save.
 * El reporte debe leer con `find` y sumar en código; no soporta `aggregate`.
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
    const result = this.docs.filter((doc) => matches(doc, filterBy));
    const query = {
      lean: () => query,
      select: () => query,
      sort: () => query,
      exec: async () => result,
      // Mongoose devuelve una consulta que se puede `await`ear directamente; por eso este objeto es "thenable" a propósito.
      // oxlint-disable-next-line unicorn/no-thenable
      then: (ok: (v: Doc[]) => unknown, failure: (e: unknown) => unknown) =>
        Promise.resolve(result).then(ok, failure),
    };
    return query;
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
    return this.docs.find((doc) => doc.id === id) ?? null;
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
const ZEROS = {
  income: 0,
  expenses: 0,
  cardPayments: 0,
  debtPayments: 0,
  borrowedMoney: 0,
  balance: 0,
  availableMoney: 0,
};

describe('GET /reports/period (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let transactions: InMemoryTransactions;
  let categories: InMemoryCategories;
  let token: string;
  let food: Doc;
  let transport: Doc;
  let paycheck: Doc;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'secreto-solo-para-pruebas');
    transactions = new InMemoryTransactions();
    categories = new InMemoryCategories();
    food = categories.add('Alimentación', 'EXPENSE');
    transport = categories.add('Transporte', 'EXPENSE');
    paycheck = categories.add('Sueldo', 'INCOME');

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
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue({})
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

  const fetch = (query = '', withToken = true) => {
    const req = request(app.getHttpServer()).get(`/reports/period${query}`);
    return withToken ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  /** Fija "hoy" y emite la sesión después, para que el token sea coherente con el reloj simulado. */
  const todayIs = (iso: string) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(iso));
    token = app.get(TokenService).generate(USER_ID);
  };

  const expense = (date: string, amount = 1000, changes: Doc = {}) =>
    transactions.add(USER_ID, {
      type: 'EXPENSE',
      amount,
      date: day(date),
      categoryId: food._id,
      ...changes,
    });
  const income = (date: string, amount = 1000, changes: Doc = {}) =>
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

  describe('RF-13: reporte del mes actual por defecto', () => {
    it('CA-RF13-01 sin parámetros se usa el mes actual', async () => {
      todayIs('2026-10-15T12:00:00.000Z');
      expense('2026-09-30', 1000);
      expense('2026-10-01', 2000);
      expense('2026-10-15', 3000);
      expense('2026-10-31', 4000);
      expense('2026-11-01', 5000);

      const { status, body } = await fetch();

      expect(status).toBe(200);
      expect(body.from).toBe('2026-10-01');
      expect(body.to).toBe('2026-10-31');
      expect(body.expenses).toBe(9000);
    });

    it('CA-RF13-02 el mes actual sin movimientos es un reporte en cero, no un error', async () => {
      todayIs('2026-10-15T12:00:00.000Z');
      expense('2026-09-10', 50000);
      income('2026-08-05', 3000000);

      const { status, body } = await fetch();

      expect(status).toBe(200);
      expect(body).toEqual({ from: '2026-10-01', to: '2026-10-31', ...ZEROS });
    });
  });

  describe('RF-14: seleccionar otro periodo', () => {
    it('CA-RF14-01 un mes concreto', async () => {
      expense('2026-09-05', 1000);
      expense('2026-09-20', 2000);
      expense('2026-10-05', 4000);

      const { status, body } = await fetch('?month=2026-09');

      expect(status).toBe(200);
      expect(body.from).toBe('2026-09-01');
      expect(body.to).toBe('2026-09-30');
      expect(body.expenses).toBe(3000);
    });

    it('CA-RF14-02 los bordes del mes están incluidos y los vecinos no', async () => {
      expense('2026-08-31', 1000);
      expense('2026-09-01', 1000);
      expense('2026-09-30', 1000);
      expense('2026-10-01', 1000);

      const { body } = await fetch('?month=2026-09');

      expect(body.expenses).toBe(2000);
    });

    it('CA-RF14-03 febrero de un año común termina el 28', async () => {
      expense('2026-02-28', 1000);
      expense('2026-03-01', 1000);

      const { body } = await fetch('?month=2026-02');

      expect(body.to).toBe('2026-02-28');
      expect(body.expenses).toBe(1000);
    });

    it('CA-RF14-04 febrero de un año bisiesto termina el 29', async () => {
      expense('2028-02-29', 1000);
      expense('2028-03-01', 1000);

      const { body } = await fetch('?month=2028-02');

      expect(body.to).toBe('2028-02-29');
      expect(body.expenses).toBe(1000);
    });

    it('CA-RF14-05 diciembre no se mezcla con enero del año siguiente', async () => {
      expense('2026-12-01', 1000);
      expense('2026-12-31', 1000);
      expense('2027-01-01', 1000);

      const { body } = await fetch('?month=2026-12');

      expect(body.from).toBe('2026-12-01');
      expect(body.to).toBe('2026-12-31');
      expect(body.expenses).toBe(2000);
    });

    it('CA-RF14-06 un rango con desde y hasta, ambos incluidos', async () => {
      for (const date of [
        '2026-10-09',
        '2026-10-10',
        '2026-10-15',
        '2026-10-20',
        '2026-10-21',
      ])
        expense(date, 1000);

      const { body } = await fetch('?from=2026-10-10&to=2026-10-20');

      expect(body.from).toBe('2026-10-10');
      expect(body.to).toBe('2026-10-20');
      expect(body.expenses).toBe(3000);
    });

    it('CA-RF14-07 un rango de un solo día', async () => {
      for (const date of ['2026-10-14', '2026-10-15', '2026-10-16'])
        expense(date, 1000);

      const { body } = await fetch('?from=2026-10-15&to=2026-10-15');

      expect(body.from).toBe('2026-10-15');
      expect(body.to).toBe('2026-10-15');
      expect(body.expenses).toBe(1000);
    });

    it('CA-RF14-08 un rango que cruza meses y años', async () => {
      expense('2026-12-30', 1000);
      expense('2027-01-02', 1000);
      expense('2027-02-15', 1000);

      const { body } = await fetch('?from=2026-12-15&to=2027-01-15');

      expect(body.expenses).toBe(2000);
    });

    it('CA-RF14-09 desde posterior a hasta responde 400', async () => {
      const { status, body } = await fetch('?from=2026-10-20&to=2026-10-10');

      expect(status).toBe(400);
      expect(body.message).toContain('from no puede ser posterior a to');
      expect(transactions.queries).toBe(0);
    });

    it.each(['2026-13', '2026-00', '2026-9', 'octubre', '2026-10-01'])(
      'CA-RF14-10 mes con formato inválido responde 400 con mensajes que empiezan por mes (%j)',
      async (month) => {
        const { status, body } = await fetch(`?month=${month}`);

        expect(status).toBe(400);
        expect(body.message.length).toBeGreaterThan(0);
        for (const message of body.message)
          expect(message.startsWith('month')).toBe(true);
        expect(transactions.queries).toBe(0);
      },
    );

    it.each([
      [
        'desde que no existe en el calendario',
        '?from=2026-02-30&to=2026-03-01',
        'from debe ser una fecha real del calendario (YYYY-MM-DD)',
      ],
      [
        'desde con otro formato',
        '?from=20-10-2026&to=2026-10-31',
        'from debe tener el formato YYYY-MM-DD',
      ],
      [
        'hasta que no existe en el calendario',
        '?from=2026-02-01&to=2026-02-30',
        'to debe ser una fecha real del calendario (YYYY-MM-DD)',
      ],
      [
        'hasta con otro formato',
        '?from=2026-10-01&to=31-10-2026',
        'to debe tener el formato YYYY-MM-DD',
      ],
    ])(
      'CA-RF14-11 fechas del rango inválidas responden 400 con el mensaje del listado (%s)',
      async (_case, query, message) => {
        const { status, body } = await fetch(query);

        expect(status).toBe(400);
        expect(body.message).toContain(message);
        expect(transactions.queries).toBe(0);
      },
    );

    it.each([
      '?month=2026-10&from=2026-10-01',
      '?month=2026-10&to=2026-10-31',
      '?month=2026-10&from=2026-10-01&to=2026-10-31',
    ])(
      'CA-RF14-12 mes no se mezcla con desde o hasta: responde 400 (%s)',
      async (query) => {
        const { status, body } = await fetch(query);

        expect(status).toBe(400);
        const messages = body.message.join(' ');
        expect(messages).toMatch(/\bmonth\b/);
        expect(messages).toMatch(/rango|\bfrom\b|\bto\b/);
        expect(transactions.queries).toBe(0);
      },
    );

    it.each(['?from=2026-10-01', '?to=2026-10-31'])(
      'CA-RF14-13 desde y hasta van juntos: con solo uno responde 400 (%s)',
      async (query) => {
        const { status, body } = await fetch(query);

        expect(status).toBe(400);
        const messages = body.message.join(' ');
        expect(messages).toMatch(/\bfrom\b/);
        expect(messages).toMatch(/\bto\b/);
        expect(transactions.queries).toBe(0);
      },
    );

    it('CA-RF14-14 el reporte es solo del usuario de la sesión', async () => {
      expense('2026-10-10', 1000);
      income('2026-10-10', 5000);
      transactions.add(OTHER_USER_ID, {
        type: 'EXPENSE',
        amount: 700000,
        date: day('2026-10-10'),
      });
      transactions.add(OTHER_USER_ID, {
        type: 'INCOME',
        amount: 9000000,
        date: day('2026-10-10'),
      });

      const { body } = await fetch('?month=2026-10');

      expect(body.expenses).toBe(1000);
      expect(body.income).toBe(5000);
      expect(body.balance).toBe(4000);
    });

    it('CA-RF14-15 sin sesión válida responde 401', async () => {
      const noSession = await fetch('?month=2026-10', false);
      const invalidSession = await request(app.getHttpServer())
        .get('/reports/period?month=2026-10')
        .set('Authorization', 'Bearer token-que-no-es-valido');

      expect(noSession.status).toBe(401);
      expect(invalidSession.status).toBe(401);
    });
  });

  describe('RF-20: resumen numérico del periodo (?month=2026-10)', () => {
    it('CA-RF20-01 ingresos, egresos y balance', async () => {
      income('2026-10-05', 2500000);
      income('2026-10-20', 300000);
      expense('2026-10-06', 45000);
      expense('2026-10-12', 80000);
      expense('2026-10-25', 1254700);

      const { status, body } = await fetch('?month=2026-10');

      expect(status).toBe(200);
      expect(body).toEqual({
        from: '2026-10-01',
        to: '2026-10-31',
        income: 2800000,
        expenses: 1379700,
        cardPayments: 0,
        debtPayments: 0,
        borrowedMoney: 0,
        balance: 1420300,
        availableMoney: 1420300,
      });
    });

    it('CA-RF20-02 el balance negativo no se trunca a cero', async () => {
      income('2026-10-05', 100000);
      expense('2026-10-06', 350000);

      const { body } = await fetch('?month=2026-10');

      expect(body.balance).toBe(-250000);
    });

    it.each([
      [
        'solo un ingreso',
        () => income('2026-10-05', 500000),
        { income: 500000, expenses: 0, balance: 500000 },
      ],
      [
        'solo un egreso',
        () => expense('2026-10-05', 80000),
        { income: 0, expenses: 80000, balance: -80000 },
      ],
    ])(
      'CA-RF20-03 %s: el total que falta es 0',
      async (_case, prepare, expected) => {
        prepare();

        const { body } = await fetch('?month=2026-10');

        expect(body).toMatchObject(expected);
      },
    );

    it('CA-RF20-04 un pago de tarjeta sale del balance y no es un egreso propio', async () => {
      income('2026-10-05', 3000000);
      cardPayment('2026-10-15', 119802.13);

      const { body } = await fetch('?month=2026-10');

      expect(body.cardPayments).toBeCloseTo(119802.13, 2);
      expect(body.expenses).toBe(0);
      expect(body.balance).toBeCloseTo(2880197.87, 2);
    });

    it('CA-RF20-05 un abono a una deuda sale del balance y no es un egreso propio', async () => {
      income('2026-10-05', 3000000);
      debtPayment('2026-10-18', 200000);

      const { body } = await fetch('?month=2026-10');

      expect(body.debtPayments).toBe(200000);
      expect(body.expenses).toBe(0);
      expect(body.balance).toBe(2800000);
    });

    it('CA-RF20-06 el dinero recibido no es ingreso propio ni suma al balance', async () => {
      income('2026-10-05', 3000000);
      borrowedMoney('2026-10-10', 1000000);

      const { body } = await fetch('?month=2026-10');

      expect(body.income).toBe(3000000);
      expect(body.borrowedMoney).toBe(1000000);
      expect(body.balance).toBe(3000000);
    });

    it('CA-RF20-07 el pago de tarjeta cuenta en el mes en que se hace, no en el de la compra', async () => {
      cardPayment('2026-11-05', 100000);

      const october = await fetch('?month=2026-10');
      const november = await fetch('?month=2026-11');

      expect(october.body.cardPayments).toBe(0);
      expect(november.body.cardPayments).toBe(100000);
    });

    it('CA-RF20-08 los totales no dependen de la categoría ni del método de pago', async () => {
      income('2026-10-02', 1000000, { paymentMethod: 'TRANSFER' });
      expense('2026-10-03', 10000, {
        paymentMethod: 'CASH',
        categoryId: food._id,
      });
      expense('2026-10-04', 20000, {
        paymentMethod: 'DEBIT',
        categoryId: transport._id,
      });
      expense('2026-10-05', 30000, {
        paymentMethod: 'TRANSFER',
        categoryId: null,
      });
      cardPayment('2026-10-06', 40000);
      debtPayment('2026-10-07', 50000);

      const { body } = await fetch('?month=2026-10');

      expect(body).toMatchObject({
        income: 1000000,
        expenses: 60000,
        cardPayments: 40000,
        debtPayments: 50000,
        balance: 850000,
      });
    });

    it('CA-RF20-09 mantiene la precisión completa, sin redondear al peso', async () => {
      expense('2026-10-05', 100.1);
      expense('2026-10-06', 200.2);

      const { body } = await fetch('?month=2026-10');

      expect(body.expenses).toBeCloseTo(300.3, 10);
      expect(body.balance).toBeCloseTo(-300.3, 10);
    });

    it.each([
      ['sin ningún movimiento', () => undefined],
      [
        'con movimientos solo en otros meses',
        () => {
          expense('2026-09-30', 1000);
          income('2026-11-01', 2000);
          cardPayment('2026-08-15', 3000);
        },
      ],
    ])(
      'CA-RF20-10 un periodo sin movimientos devuelve todos los totales en cero (%s)',
      async (_case, prepare) => {
        prepare();

        const { status, body } = await fetch('?month=2026-10');

        expect(status).toBe(200);
        expect(body).toEqual({
          from: '2026-10-01',
          to: '2026-10-31',
          ...ZEROS,
        });
      },
    );

    it('CA-RF20-11 los cambios se reflejan al consultar, sin datos guardados que se queden viejos', async () => {
      const firstOne = expense('2026-10-20', 45000);
      const before = await fetch('?month=2026-10');

      const created = await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .send({
          type: 'EXPENSE',
          amount: 5000,
          date: '2026-10-21',
          categoryId: food.id,
          paymentMethod: 'CASH',
        });
      const afterCreate = await fetch('?month=2026-10');

      await request(app.getHttpServer())
        .patch(`/transactions/${firstOne.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send({ amount: 40000 });
      const afterUpdate = await fetch('?month=2026-10');

      await request(app.getHttpServer())
        .delete(`/transactions/${created.body.id}`)
        .set('Authorization', `Bearer ${token}`);
      const afterDelete = await fetch('?month=2026-10');

      expect(created.status).toBe(201);
      expect(
        [before, afterCreate, afterUpdate, afterDelete].map(
          (r) => r.body.expenses,
        ),
      ).toEqual([45000, 50000, 45000, 40000]);
    });

    it('CA-RF20-12 la respuesta tiene exactamente las propiedades acordadas, con sus tipos', async () => {
      income('2026-10-05', 1000);

      const { status, body } = await fetch('?month=2026-10');

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual([
        'availableMoney',
        'balance',
        'borrowedMoney',
        'cardPayments',
        'debtPayments',
        'expenses',
        'from',
        'income',
        'to',
      ]);
      expect(body.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(body.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const totals = [
        'income',
        'expenses',
        'cardPayments',
        'debtPayments',
        'borrowedMoney',
        'balance',
        'availableMoney',
      ];
      for (const total of totals) {
        expect(typeof body[total]).toBe('number');
      }
    });
  });
});
