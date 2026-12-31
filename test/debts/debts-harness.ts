import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Category } from '../../src/categories/category.schema.js';
import { ErrorsModule } from '../../src/common/errors.module.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { DebtSchema } from '../../src/debts/debt.schema.js';
import { DebtsModule } from '../../src/debts/debts.module.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { SavingGoal, SavingGoalSchema } from '../../src/savings/saving-goal.schema.js';
import { SavingsModule } from '../../src/savings/savings.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { RealInMemoryCategories, InMemoryPurchases, RealInMemoryTransactions } from '../cards/purchases-collections.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import { type Doc, InMemoryCollection, InMemoryIdempotencyKeys } from '../common/in-memory-collection.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';

/**
 * Arnés de las pruebas de integración de los préstamos recibidos (paquete 6.1.2): la aplicación real de Nest con el
 * guard de sesión real, el ValidationPipe estricto y el interceptor de idempotencia, y MongoDB reemplazado por
 * colecciones en memoria sobre los esquemas reales. Monta `DebtsModule` y los módulos con los que se relaciona:
 * transacciones (el préstamo es una; no se gestiona desde `/transactions`), reportes y ahorro (efecto en las cifras).
 * Las pruebas esperan que los modelos se puedan reemplazar por `getModelToken(...)` (el de la deuda con el texto
 * `'Debt'`). No ofrece una conexión de MongoDB: la atomicidad entre la deuda y su transacción no puede apoyarse en una
 * sesión. Vive en test/ (no es producción).
 */

export { OTHER_USER_ID, USER_ID };
export { messageStartsWithField, messageMentionsField } from '../common/helpers.js';
export { type Doc, duplicateKeyError } from '../common/in-memory-collection.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * Colección `debts` sobre el esquema real, con su índice único parcial: una sola deuda activa por usuario y acreedor,
 * sin distinguir mayúsculas (sí tildes). Las consultas respetan `.collation()`.
 */
export class InMemoryDebts extends InMemoryCollection {
  protected override readonly honorsCollation = true;

  constructor() {
    super(DebtSchema, 'Debt', [
      {
        name: 'userId_1_creditor_1',
        key: (record: Doc) =>
          record.settled
            ? `settled|${String(record._id)}`
            : `${String(record.userId)}|${String(record.creditor).toLocaleLowerCase('es')}`,
      },
    ]);
  }
}

/** Los textos para el usuario siguen en español (ADR-0019). */
export const MESSAGES = {
  debtNotFound: 'Deuda no encontrada',
  loanNotFound: 'Préstamo no encontrado',
  interestMismatch: 'Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo',
  concurrentRegistration: 'Ya se está registrando un préstamo de esa persona: vuelve a intentarlo',
  debtHasPayments: 'No puedes eliminar un préstamo de una deuda con abonos',
  paymentNotFound: 'Abono no encontrado',
  paymentExceedsBalance: 'El abono supera el saldo de la deuda',
  debtSettled: 'La deuda ya está saldada',
  debtAlreadyActive: 'Ya tienes otra deuda activa con esa persona: no se puede reabrir esta',
  paymentBeforeLoan: 'La fecha del abono es anterior a la del préstamo más antiguo de la deuda',
};

export const error404 = (message: string) => ({ statusCode: 404, message, error: 'Not Found' });
export const error409 = (message: string) => ({ statusCode: 409, message, error: 'Conflict' });

export const DEBT_KEYS = ['createdAt', 'creditor', 'id', 'interestType', 'interestValue', 'settled'];
export const LISTED_DEBT_KEYS = [...DEBT_KEYS, 'balance', 'borrowed', 'interest', 'loans', 'paid'].sort();
export const LOAN_KEYS = ['amount', 'createdAt', 'date', 'description', 'id', 'paymentMethod'];
/** Un abono tiene las mismas propiedades que un préstamo. */
export const PAYMENT_KEYS = LOAN_KEYS;
/** La deuda de la respuesta de un abono: las de siempre más las cifras, sin `loans`. */
export const DEBT_WITH_FIGURES_KEYS = [...DEBT_KEYS, 'balance', 'borrowed', 'interest', 'paid'].sort();

/** Fecha de calendario `YYYY-MM-DD` como se guarda: medianoche UTC. */
export const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

export interface Options {
  /** `null` = sin sesión; `undefined` = el usuario A. */
  token?: string | null;
  /** Valor del header `Idempotency-Key`. */
  key?: string;
  /** Valor del header `X-Time-Zone`. */
  timeZone?: string;
}

export interface DebtsEnvironment {
  app: INestApplication;
  debts: InMemoryDebts;
  transactions: RealInMemoryTransactions;
  idempotencyKeys: InMemoryIdempotencyKeys;
  /** Token del usuario A (USER_ID). */
  token: string;
  /** Token del usuario B (OTHER_USER_ID). */
  otherToken: string;
  /** `{ creditor: 'Juan Pérez', amount: 500000, date: '2026-11-10' }`; un valor `undefined` quita el campo. */
  baseLoan(changes?: Record<string, unknown>): Record<string, unknown>;
  /** `POST /debts/loans`. */
  register(body: unknown, options?: Options): request.Test;
  /** `GET /debts`. */
  list(options?: Options): request.Test;
  /** `DELETE /debts/:debtId/loans/:loanId`. */
  deleteLoan(debtId: string, loanId: string, options?: Options): request.Test;
  /** `{ amount: 100000, date: '2026-11-15' }`; un valor `undefined` quita el campo. */
  basePayment(changes?: Record<string, unknown>): Record<string, unknown>;
  /** `POST /debts/:debtId/payments`. */
  pay(debtId: string, body: unknown, options?: Options): request.Test;
  /** `GET /debts/:debtId/payments`. */
  listPayments(debtId: string, options?: Options): request.Test;
  /** `DELETE /debts/:debtId/payments/:paymentId`. */
  deletePayment(debtId: string, paymentId: string, options?: Options): request.Test;
  /**
   * Fija el reloj (solo `Date`) y emite de nuevo las sesiones de A y B para que sean coherentes con él. Sin llamarlo,
   * «hoy» es el real.
   */
  setToday(instant: string): void;
  /** `GET /reports/period?<query>`. */
  period(query: string): request.Test;
  /** `GET /reports/categories?<query>`. */
  categoriesReport(query: string): request.Test;
  /** `GET /savings/progress?<query>`. */
  progress(query: string): request.Test;
  listTransactions(): request.Test;
  /** `GET /transactions/last-payment-method?type=<type>`. */
  lastPaymentMethod(type: 'INCOME' | 'EXPENSE'): request.Test;
  editTransaction(id: string, body: unknown): request.Test;
  deleteTransaction(id: string): request.Test;
  /** Inserta una deuda directo en la base y devuelve su id. Las fechas de creación van en orden de siembra. */
  seedDebt(data?: Doc, userId?: string): Promise<string>;
  /** Inserta una transacción (por defecto un egreso ordinario de $1.000 del 2026-11-03) y devuelve su id. */
  seedTransaction(data?: Doc, userId?: string): Promise<string>;
  /** Inserta un préstamo como lo guardaría el POST ($500.000 del 2026-11-10) y devuelve el id de su transacción. */
  seedLoan(debtId: string, data?: Doc, userId?: string): Promise<string>;
  /** Inserta un abono a la deuda (por defecto de $100.000 del 2026-11-03) y devuelve su id. */
  seedPayment(debtId: string, userId?: string, data?: Doc): Promise<string>;
  /** Inserta una meta de ahorro del usuario A. */
  seedGoal(data: Doc): Promise<void>;
  /** Copia de deudas y transacciones sin marcas de tiempo, para comprobar que «no se guarda nada». */
  snapshot(): unknown;
}

/**
 * Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`).
 * Con `errors: true` monta además `ErrorsModule`, para afirmar `code` y `action`.
 */
export function useDebtsEnvironment({ errors = false } = {}): DebtsEnvironment {
  const environment = {} as DebtsEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const debts = new InMemoryDebts();
    const transactions = new RealInMemoryTransactions();
    const categories = new RealInMemoryCategories();
    const goals = new InMemoryCollection(SavingGoalSchema, 'SavingGoal');
    const idempotencyKeys = new InMemoryIdempotencyKeys();
    // Con las generales ya sembradas, la siembra del arranque no agrega otras.
    for (const type of ['EXPENSE', 'INCOME']) {
      await categories.create({
        userId: null,
        name: type === 'EXPENSE' ? 'Otros egresos' : 'Otros ingresos',
        systemKey: type === 'EXPENSE' ? 'OTHER_EXPENSES' : 'OTHER_INCOME',
        type,
        isDefault: true,
        isFallback: true,
      });
    }

    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        DebtsModule,
        TransactionsModule,
        ReportsModule,
        SavingsModule,
        ...(errors ? [ErrorsModule] : []),
      ],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken('Debt'))
      .useValue(debts)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(new InMemoryPurchases())
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(idempotencyKeys)
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre (ver el arnés de tarjetas).
    await app.listen(0);

    const tokens = app.get(TokenService);
    const send = (
      method: 'get' | 'post' | 'patch' | 'delete',
      path: string,
      body?: unknown,
      { token: who, key, timeZone }: Options = {},
    ) => {
      let req = request(app.getHttpServer())[method](path);
      if (who !== null) req = req.set('Authorization', `Bearer ${who ?? environment.token}`);
      if (key !== undefined) req = req.set('Idempotency-Key', key);
      if (timeZone !== undefined) req = req.set('X-Time-Zone', timeZone);
      return body === undefined ? req : req.send(body as object);
    };

    // Fechas de creación crecientes (un segundo cada una) para que el orden de siembra sea determinista.
    let seconds = 0;
    const stamp = (collection: InMemoryCollection, id: string) => {
      const record = collection.docs.find((doc) => String(doc._id) === id) as Doc;
      record.createdAt = record.updatedAt = new Date(Date.UTC(2026, 10, 1, 10, 0, seconds++));
    };
    const seedTransaction = async (data: Doc = {}, userId = USER_ID) => {
      const { id } = await transactions.create({
        userId: new ObjectId(userId),
        type: 'EXPENSE',
        amount: 1000,
        date: day('2026-11-03'),
        paymentMethod: 'CASH',
        flowType: 'REGULAR',
        ...data,
      });
      stamp(transactions, id);
      return id;
    };
    const withoutTimestamps = ({ createdAt: _created, updatedAt: _updated, ...rest }: Doc) =>
      JSON.parse(JSON.stringify(rest));

    Object.assign(environment, {
      app,
      debts,
      transactions,
      idempotencyKeys,
      token: tokens.generate(USER_ID),
      otherToken: tokens.generate(OTHER_USER_ID),
      baseLoan: (changes: Record<string, unknown> = {}) => ({
        creditor: 'Juan Pérez',
        amount: 500000,
        date: '2026-11-10',
        ...changes,
      }),
      register: (body: unknown, options?: Options) => send('post', '/debts/loans', body, options),
      list: (options?: Options) => send('get', '/debts', undefined, options),
      deleteLoan: (debtId: string, loanId: string, options?: Options) =>
        send('delete', `/debts/${debtId}/loans/${loanId}`, undefined, options),
      basePayment: (changes: Record<string, unknown> = {}) => ({ amount: 100000, date: '2026-11-15', ...changes }),
      pay: (debtId: string, body: unknown, options?: Options) => send('post', `/debts/${debtId}/payments`, body, options),
      listPayments: (debtId: string, options?: Options) =>
        send('get', `/debts/${debtId}/payments`, undefined, options),
      deletePayment: (debtId: string, paymentId: string, options?: Options) =>
        send('delete', `/debts/${debtId}/payments/${paymentId}`, undefined, options),
      setToday: (instant: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(instant));
        environment.token = tokens.generate(USER_ID);
        environment.otherToken = tokens.generate(OTHER_USER_ID);
      },
      period: (query: string) => send('get', `/reports/period?${query}`),
      categoriesReport: (query: string) => send('get', `/reports/categories?${query}`),
      progress: (query: string) => send('get', `/savings/progress?${query}`),
      listTransactions: () => send('get', '/transactions'),
      lastPaymentMethod: (type: 'INCOME' | 'EXPENSE') => send('get', `/transactions/last-payment-method?type=${type}`),
      editTransaction: (id: string, body: unknown) => send('patch', `/transactions/${id}`, body),
      deleteTransaction: (id: string) => send('delete', `/transactions/${id}`),
      seedDebt: async (data: Doc = {}, userId = USER_ID) => {
        const { id } = await debts.create({
          userId: new ObjectId(userId),
          creditor: 'Juan Pérez',
          ...data,
        });
        stamp(debts, id);
        return id;
      },
      seedTransaction,
      seedLoan: (debtId: string, data: Doc = {}, userId = USER_ID) =>
        seedTransaction(
          {
            type: 'INCOME',
            amount: 500000,
            date: day('2026-11-10'),
            description: 'Préstamo recibido',
            flowType: 'BORROWED_MONEY',
            debtId: new ObjectId(debtId),
            ...data,
          },
          userId,
        ),
      seedPayment: (debtId: string, userId = USER_ID, data: Doc = {}) =>
        seedTransaction({ amount: 100000, flowType: 'DEBT_PAYMENT', debtId: new ObjectId(debtId), ...data }, userId),
      seedGoal: async (data: Doc) => {
        await goals.create({ userId: new ObjectId(USER_ID), ...data });
      },
      snapshot: () => ({
        debts: debts.docs.map(withoutTimestamps),
        transactions: transactions.docs.map(withoutTimestamps),
      }),
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  return environment;
}
