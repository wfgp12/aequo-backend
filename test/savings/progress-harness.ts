import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { SavingsModule } from '../../src/savings/savings.module.js';
import { SavingGoal } from '../../src/savings/saving-goal.schema.js';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Category } from '../../src/categories/category.schema.js';
import { ErrorsModule } from '../../src/common/errors.module.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { InMemoryPurchases } from '../cards/purchases-collections.js';
import {
  InMemoryIdempotencyKeys,
  InMemoryGoals,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
  type GoalData,
} from './goals-harness.js';
import {
  aggregation,
  InMemoryCategories,
  day,
  type Doc,
  InMemoryTransactions,
} from './in-memory-collections.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';

/**
 * Arnés de las pruebas de integración del progreso hacia la meta y del ahorro acumulado (paquete 4.3.1): la aplicación
 * real de Nest con el guard de sesión real, el ValidationPipe estricto y MongoDB reemplazado por colecciones en memoria
 * (metas, transacciones, categorías y claves de idempotencia). Incluye los módulos de ahorro, transacciones y reportes
 * para poder comparar el progreso con `GET /reports/period` y editar metas por la API.
 *
 * Las colecciones de transacciones y categorías están en `in-memory-collections.ts` (compartidas con `goals-harness.ts`);
 * aquí las metas ganan además `aggregate`, para que el servicio pueda leer con `find` o con `aggregate`. Vive en test/
 * (no es producción).
 */

export {
  MESSAGES,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
} from './goals-harness.js';
export { day } from './in-memory-collections.js';

const ObjectId = mongoose.Types.ObjectId;
export const THIRD_USER_ID = '665f1c2e9b1d4a0012ab3500';

/** Las metas en memoria del arnés del CRUD, más `aggregate`. */
export class GoalsWithAggregation extends InMemoryGoals {
  aggregate(stages: Doc[]) {
    return aggregation(this.records, stages);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación de prueba y atajos
// ---------------------------------------------------------------------------------------------------------------------

/** `toBeCloseTo` con 4 decimales por defecto: los montos conservan la precisión completa, pero el orden de las operaciones no importa. */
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

export interface ProgressEnvironment {
  app: INestApplication;
  goals: GoalsWithAggregation;
  transactions: InMemoryTransactions;
  /** Categorías en memoria: las generales («Otros egresos») y las que agregue la prueba. */
  categories: InMemoryCategories;
  /** Compras con tarjeta en memoria (`creditpurchases`), para comprobar que no cambian el gasto por categoría. */
  purchases: InMemoryPurchases;
  /** Token del usuario A (USER_ID). Se vuelve a emitir con `todayIs`. */
  token: string;
  /** Token del usuario B (OTHER_USER_ID). */
  otherToken: string;
  /** Emite un token para cualquier usuario. */
  tokenFor(userId: string): string;
  /** `GET /savings/progress` con la query opcional (`'month=2026-11'`). */
  progress(query?: string, options?: RequestOptions): request.Test;
  /** `GET /savings/cumulative` con la query opcional (`'to=2026-09'`). */
  cumulative(query?: string, options?: RequestOptions): request.Test;
  /** `GET /savings/recommendations` con la query opcional (`'month=2026-11'`). */
  recommendations(query?: string, options?: RequestOptions): request.Test;
  /** `GET /reports/categories` con la query opcional. */
  categoriesReport(query?: string, options?: RequestOptions): request.Test;
  /** `GET /reports/period` con la query opcional. */
  report(query?: string, options?: RequestOptions): request.Test;
  /** `PATCH /savings/goals/:id`. */
  updateGoal(
    id: string,
    payload: unknown,
    options?: RequestOptions,
  ): request.Test;
  /** `DELETE /savings/goals/:id`. */
  deleteGoal(id: string, options?: RequestOptions): request.Test;
  /** Inserta una meta directo en la base y devuelve su id. */
  seedGoal(data?: GoalData, userId?: string): Promise<string>;
  /** El documento guardado de la meta con ese id. */
  savedGoal(id: string): Doc | undefined;
  /** Fija "hoy" (solo `Date`) y vuelve a emitir las sesiones para que sean coherentes con el reloj simulado. */
  todayIs(iso: string): void;
  income(date: string, amount: number, userId?: string): Doc;
  expense(date: string, amount: number, userId?: string): Doc;
  /** Egreso ordinario de una categoría (el id que devolvió `category`; un id inexistente simula una categoría que ya no se encuentra). */
  expenseIn(
    categoryId: string,
    date: string,
    amount: number,
    userId?: string,
  ): Doc;
  /** Agrega una categoría personal (`userId` por defecto el del usuario A) y devuelve su id. */
  category(name: string, userId?: string): string;
  /**
   * Inserta una compra con tarjeta `PURCHASE` (campos reales del esquema `creditpurchases`, 12 cuotas) en esa categoría (el
   * id que devolvió `category`; un id inexistente simula una categoría que ya no se encuentra). Es asíncrona: `await`.
   */
  purchaseIn(
    categoryId: string,
    date: string,
    value: number,
    userId?: string,
  ): Promise<Doc>;
  /** Inserta un avance en efectivo: su compra `CASH_ADVANCE` en la categoría de respaldo («Otros egresos») y su transacción `BORROWED_MONEY`. Asíncrona. */
  cashAdvance(date: string, value: number, userId?: string): Promise<Doc>;
  cardPayment(date: string, amount: number, userId?: string): Doc;
  debtPayment(date: string, amount: number, userId?: string): Doc;
  borrowedMoney(date: string, amount: number, userId?: string): Doc;
  /** Siembra el "mes base" de los criterios (2026-11): ingreso propio 3.000.000, egresos 2.700.000, ahorro del mes 300.000. */
  seedBaseMonth(userId?: string): void;
}

/**
 * Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`).
 * Con `withErrors`, la aplicación incluye `ErrorsModule` y responde los errores con el formato estándar (`code`, `action`).
 */
export function useProgressEnvironment({
  withErrors = false,
} = {}): ProgressEnvironment {
  const environment = {} as ProgressEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const goals = new GoalsWithAggregation();
    const transactions = new InMemoryTransactions();
    const categories = new InMemoryCategories();
    const purchases = new InMemoryPurchases();
    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        SavingsModule,
        TransactionsModule,
        ReportsModule,
        ...(withErrors ? [ErrorsModule] : []),
      ],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(new InMemoryIdempotencyKeys())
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
      goals,
      transactions,
      categories,
      purchases,
      token: tokens.generate(USER_ID),
      otherToken: tokens.generate(OTHER_USER_ID),
      tokenFor: (userId: string) => tokens.generate(userId),
      progress: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/savings/progress', query)),
          options,
        ),
      cumulative: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/savings/cumulative', query)),
          options,
        ),
      recommendations: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(
            route('/savings/recommendations', query),
          ),
          options,
        ),
      categoriesReport: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/reports/categories', query)),
          options,
        ),
      report: (query = '', options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).get(route('/reports/period', query)),
          options,
        ),
      updateGoal: (id: string, payload: unknown, options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).patch(`/savings/goals/${id}`),
          options,
        ).send(payload as object),
      deleteGoal: (id: string, options?: RequestOptions) =>
        withSession(
          request(app.getHttpServer()).delete(`/savings/goals/${id}`),
          options,
        ),
      seedGoal: async (data: GoalData = {}, userId = USER_ID) => {
        const {
          goalType = 'PERCENTAGE',
          targetValue = 20,
          period = '2026-11',
          actualSavings,
        } = data;
        const goal = await goals.create({
          userId,
          goalType,
          targetValue,
          period: new Date(`${period}-01T00:00:00Z`),
          ...(actualSavings === undefined ? {} : { actualSavings }),
        });
        return goal.id;
      },
      savedGoal: (id: string) =>
        goals.docs.find((record) => String(record._id) === id),
      todayIs: (iso: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(iso));
        environment.token = tokens.generate(USER_ID);
        environment.otherToken = tokens.generate(OTHER_USER_ID);
      },
      income: (date: string, amount: number, userId = USER_ID) =>
        ledgerEntry(userId, date, amount, { type: 'INCOME' }),
      expense: (date: string, amount: number, userId = USER_ID) =>
        ledgerEntry(userId, date, amount, { type: 'EXPENSE' }),
      expenseIn: (
        categoryId: string,
        date: string,
        amount: number,
        userId = USER_ID,
      ) =>
        ledgerEntry(userId, date, amount, {
          type: 'EXPENSE',
          categoryId: new ObjectId(categoryId),
        }),
      category: (name: string, userId = USER_ID) => {
        const _id = new ObjectId();
        categories.docs.push({
          _id,
          userId: new ObjectId(userId),
          name,
          type: 'EXPENSE',
          isDefault: false,
          isFallback: false,
          systemKey: null,
        });
        return _id.toString();
      },
      purchaseIn: (
        categoryId: string,
        date: string,
        value: number,
        userId = USER_ID,
      ) =>
        purchases.create({
          userId,
          cardId: new ObjectId(),
          categoryId: new ObjectId(categoryId),
          type: 'PURCHASE',
          description: 'Compra con tarjeta',
          value,
          installments: 12,
          date: day(date),
          firstPayment: day(`${date.slice(0, 7)}-01`),
          appliedEffectiveAnnualRate: 0.2921,
          interestFreeSingleInstallment: false,
        }),
      cashAdvance: async (date: string, value: number, userId = USER_ID) => {
        const transaction = environment.borrowedMoney(date, value, userId);
        return purchases.create({
          userId,
          cardId: new ObjectId(),
          categoryId: categories.docs[0]._id,
          type: 'CASH_ADVANCE',
          description: 'Avance en efectivo',
          value,
          installments: 6,
          date: day(date),
          firstPayment: day(`${date.slice(0, 7)}-01`),
          appliedEffectiveAnnualRate: 0.2921,
          interestFreeSingleInstallment: false,
          transactionId: transaction._id,
        });
      },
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
      seedBaseMonth: (userId = USER_ID) => {
        environment.income('2026-11-01', 2_800_000, userId);
        environment.income('2026-11-15', 200_000, userId);
        environment.borrowedMoney('2026-11-08', 500_000, userId);
        environment.expense('2026-11-03', 1_200_000, userId);
        environment.expense('2026-11-10', 600_000, userId);
        environment.cardPayment('2026-11-20', 700_000, userId);
        environment.debtPayment('2026-11-22', 200_000, userId);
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
