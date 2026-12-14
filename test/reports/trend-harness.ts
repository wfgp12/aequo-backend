import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Category } from '../../src/categories/category.schema.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import {
  InMemoryCategories,
  day,
  type Doc,
  InMemoryTransactions,
} from '../savings/in-memory-collections.js';
import { InMemoryPurchases } from '../cards/purchases-collections.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';

/**
 * Arnés de las pruebas de integración de los reportes por meses (evolución y, después, comparación): la aplicación
 * real de Nest con el guard de sesión real, el ValidationPipe estricto y MongoDB reemplazado por colecciones en memoria
 * (transacciones y categorías de `../savings/in-memory-collections.ts`, que soportan `find` y `aggregate` con `$match`,
 * `$group` —por un campo, por el mes con `$dateToString` `%Y-%m` o por un objeto compuesto— con `$sum`/`$min`/`$max`, y
 * `$sort`). Vive en test/ (no es producción).
 */

export { OTHER_USER_ID, USER_ID };
const ObjectId = mongoose.Types.ObjectId;
/** Clave estable (`systemKey`) de las categorías generales del sistema que usan los datos base. */
const SYSTEM_KEYS: Record<string, string> = {
  Hogar: 'HOME',
  Alimentación: 'FOOD',
  Transporte: 'TRANSPORT',
  Salario: 'SALARY',
};

/** El día 1 del mes siguiente a la fecha `YYYY-MM-DD`, a medianoche UTC (el `firstPayment` de las compras sembradas). */
const nextMonth = (date: string) => {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1));
};

export { day, type Doc };

/** `toBeCloseTo` con 4 decimales: los montos conservan la precisión completa, pero el orden de las sumas no importa. */
export const near = (actual: unknown, expected: number, decimals = 4) => {
  expect(typeof actual).toBe('number');
  expect(actual as number).toBeCloseTo(expected, decimals);
};

export interface RequestOptions {
  /** `null` = sin sesión; por defecto, la del usuario A. */
  token?: string | null;
  /** Valor del header `X-Time-Zone`. */
  timeZone?: string;
}

export interface TrendEnvironment {
  app: INestApplication;
  transactions: InMemoryTransactions;
  categories: InMemoryCategories;
  /** Compras con tarjeta en memoria (`creditpurchases`, esquema real): desde 3.1.5 cuentan en el gasto por categoría. */
  purchases: InMemoryPurchases;
  /** Categoría general de egresos y de ingresos, para crear movimientos por la API. */
  expenseCategory: Doc;
  incomeCategory: Doc;
  /** Categorías generales de egresos que usan los «datos base». */
  home: Doc;
  food: Doc;
  transport: Doc;
  /** Agrega una categoría (general si no se da `userId`) y la devuelve. */
  category(name: string, type?: string, userId?: string | null): Doc;
  /** Token del usuario A. Se vuelve a emitir con `todayIs`. */
  token: string;
  /** Token del usuario B. */
  otherToken: string;
  /** `GET /reports/trend` con la query opcional (`'from=2026-09&to=2026-10'`). */
  trend(query?: string, options?: RequestOptions): request.Test;
  /** `GET /reports/period` con la query opcional. */
  period(query?: string, options?: RequestOptions): request.Test;
  /** `GET /reports/comparison` con la query opcional (`'type=balance&from=2026-09'`). */
  comparison(query?: string, options?: RequestOptions): request.Test;
  /** `GET /reports/categories` con la query opcional (`'month=2026-09'`). */
  categoriesReport(query?: string, options?: RequestOptions): request.Test;
  /** `POST /transactions` (sin Idempotency-Key). */
  createViaApi(payload: unknown): request.Test;
  /** `PATCH /transactions/:id`. */
  updateViaApi(id: string, payload: unknown): request.Test;
  /** `DELETE /transactions/:id`. */
  deleteViaApi(id: string): request.Test;
  /** Fija "hoy" (solo `Date`) y vuelve a emitir las sesiones para que sean coherentes con el reloj simulado. */
  todayIs(iso: string): void;
  income(date: string, amount: number, userId?: string): Doc;
  expense(date: string, amount: number, userId?: string, category?: Doc): Doc;
  cardPayment(date: string, amount: number, userId?: string): Doc;
  debtPayment(date: string, amount: number, userId?: string): Doc;
  borrowedMoney(date: string, amount: number, userId?: string): Doc;
  /**
   * Inserta una compra con tarjeta `PURCHASE` (campos reales del esquema `creditpurchases`: una tarjeta cualquiera,
   * 12 cuotas, tasa 0,2921, `firstPayment` el mes siguiente) y devuelve el documento. Sin `category` va a una categoría que
   * no se encuentra; `changes` pisa cualquier campo. Es asíncrona: hay que esperarla con `await`.
   */
  purchase(
    date: string,
    value: number,
    category?: Doc,
    userId?: string,
    changes?: Doc,
  ): Promise<Doc>;
  /**
   * Inserta un avance en efectivo como lo guarda el módulo de tarjetas: la compra `CASH_ADVANCE` en la categoría de respaldo
   * de egresos (`expenseCategory`) y su transacción `BORROWED_MONEY`. Es asíncrona.
   */
  cashAdvance(date: string, value: number, userId?: string): Promise<Doc>;
  /**
   * Siembra los «datos base» de los criterios para el usuario A: julio (ingreso 3.000.000, egreso 1.000.000), agosto sin
   * movimientos, septiembre (ingresos 2.800.000 y 200.000, egresos 600.000 y 300.000, pago de tarjeta 119.802,13, abono
   * 200.000, préstamo 500.000) y octubre (ingreso 2.500.000, egreso 1.254.700) de 2026. Los egresos van a Hogar (julio),
   * Alimentación y Transporte (septiembre) y Alimentación (octubre).
   */
  seedBaseData(userId?: string): void;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useTrendEnvironment(): TrendEnvironment {
  const environment = {} as TrendEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const transactions = new InMemoryTransactions();
    const categories = new InMemoryCategories();
    const purchases = new InMemoryPurchases();
    const expenseCategory = categories.docs[0];
    const incomeCategory = {
      _id: new ObjectId(),
      userId: null,
      name: 'Salario',
      type: 'INCOME',
      isDefault: true,
      isFallback: false,
      systemKey: 'SALARY',
    };
    categories.docs.push(incomeCategory);
    const category = (
      name: string,
      type = 'EXPENSE',
      userId: string | null = null,
    ): Doc => {
      const doc = {
        _id: new ObjectId(),
        userId: userId ? new ObjectId(userId) : null,
        name,
        type,
        isDefault: userId === null,
        isFallback: false,
        systemKey: userId === null ? (SYSTEM_KEYS[name] ?? null) : null,
      };
      categories.docs.push(doc);
      return doc;
    };
    const home = category('Hogar');
    const food = category('Alimentación');
    const transport = category('Transporte');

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
      // 3.1.5: los reportes leen las compras con tarjeta (creditpurchases) para el gasto por categoría.
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue({})
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre. Si no, supertest levanta uno por petición y el primero que
    // termina lo cierra: con peticiones simultáneas, las demás se cortan (ECONNRESET en Linux; en Windows no se nota).
    await app.listen(0);

    const tokens = app.get(TokenService);
    const withSession = (
      req: request.Test,
      { token, timeZone }: RequestOptions = {},
    ) => {
      if (token !== null)
        req.set('Authorization', `Bearer ${token ?? environment.token}`);
      if (timeZone !== undefined) req.set('X-Time-Zone', timeZone);
      return req;
    };
    const route = (base: string, query: string) =>
      `${base}${query ? `?${query}` : ''}`;
    const ledgerEntry = (
      userId: string,
      date: string,
      amount: number,
      changes: Doc,
    ) => transactions.add(userId, { amount, date: day(date), ...changes });

    Object.assign(environment, {
      app,
      transactions,
      categories,
      purchases,
      expenseCategory,
      incomeCategory,
      home,
      food,
      transport,
      category,
      token: tokens.generate(USER_ID),
      otherToken: tokens.generate(OTHER_USER_ID),
      trend: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/reports/trend', query)),
          options,
        ),
      period: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/reports/period', query)),
          options,
        ),
      comparison: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/reports/comparison', query)),
          options,
        ),
      categoriesReport: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/reports/categories', query)),
          options,
        ),
      createViaApi: (payload: unknown) =>
        withSession(request(app.getHttpServer()).post('/transactions')).send(
          payload as object,
        ),
      updateViaApi: (id: string, payload: unknown) =>
        withSession(
          request(app.getHttpServer()).patch(`/transactions/${id}`),
        ).send(payload as object),
      deleteViaApi: (id: string) =>
        withSession(request(app.getHttpServer()).delete(`/transactions/${id}`)),
      todayIs: (iso: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(iso));
        environment.token = tokens.generate(USER_ID);
        environment.otherToken = tokens.generate(OTHER_USER_ID);
      },
      income: (date: string, amount: number, userId = USER_ID) =>
        ledgerEntry(userId, date, amount, {
          type: 'INCOME',
          categoryId: incomeCategory._id,
        }),
      expense: (
        date: string,
        amount: number,
        userId = USER_ID,
        spendingCategory: Doc = expenseCategory,
      ) =>
        ledgerEntry(userId, date, amount, {
          type: 'EXPENSE',
          categoryId: spendingCategory._id,
        }),
      cardPayment: (date: string, amount: number, userId = USER_ID) =>
        ledgerEntry(userId, date, amount, {
          type: 'EXPENSE',
          paymentMethod: 'TRANSFER',
          flowType: 'CARD_PAYMENT',
          cardId: new ObjectId(),
        }),
      debtPayment: (date: string, amount: number, userId = USER_ID) =>
        ledgerEntry(userId, date, amount, {
          type: 'EXPENSE',
          flowType: 'DEBT_PAYMENT',
          debtId: new ObjectId(),
        }),
      borrowedMoney: (date: string, amount: number, userId = USER_ID) =>
        ledgerEntry(userId, date, amount, {
          type: 'INCOME',
          flowType: 'BORROWED_MONEY',
          debtId: new ObjectId(),
        }),
      purchase: (
        date: string,
        value: number,
        purchaseCategory?: Doc,
        userId = USER_ID,
        changes: Doc = {},
      ) =>
        purchases.create({
          userId,
          cardId: new ObjectId(),
          categoryId: purchaseCategory?._id ?? new ObjectId(),
          type: 'PURCHASE',
          description: 'Compra con tarjeta',
          value,
          installments: 12,
          date: day(date),
          firstPayment: nextMonth(date),
          appliedEffectiveAnnualRate: 0.2921,
          interestFreeSingleInstallment: false,
          ...changes,
        }),
      cashAdvance: async (date: string, value: number, userId = USER_ID) => {
        const transaction = environment.borrowedMoney(date, value, userId);
        return purchases.create({
          userId,
          cardId: new ObjectId(),
          categoryId: expenseCategory._id,
          type: 'CASH_ADVANCE',
          description: 'Avance en efectivo',
          value,
          installments: 6,
          date: day(date),
          firstPayment: nextMonth(date),
          appliedEffectiveAnnualRate: 0.2921,
          interestFreeSingleInstallment: false,
          transactionId: transaction._id,
        });
      },
      seedBaseData: (userId = USER_ID) => {
        environment.income('2026-07-05', 3_000_000, userId);
        environment.expense('2026-07-12', 1_000_000, userId, home);
        environment.income('2026-09-01', 2_800_000, userId);
        environment.income('2026-09-15', 200_000, userId);
        environment.expense('2026-09-03', 600_000, userId, food);
        environment.expense('2026-09-10', 300_000, userId, transport);
        environment.cardPayment('2026-09-20', 119_802.13, userId);
        environment.debtPayment('2026-09-22', 200_000, userId);
        environment.borrowedMoney('2026-09-08', 500_000, userId);
        environment.income('2026-10-01', 2_500_000, userId);
        environment.expense('2026-10-18', 1_254_700, userId, food);
      },
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  return environment;
}
