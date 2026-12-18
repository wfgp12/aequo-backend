import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { BudgetsModule } from '../../src/budgets/budgets.module.js';
import { Card } from '../../src/cards/card.schema.js';
import { CardsModule } from '../../src/cards/cards.module.js';
import { RecurringCharge } from '../../src/cards/recurring-charge.schema.js';
import { CategoriesModule } from '../../src/categories/categories.module.js';
import { Category } from '../../src/categories/category.schema.js';
import { ErrorsModule } from '../../src/common/errors.module.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { IncomesModule } from '../../src/incomes/incomes.module.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { SavingGoal } from '../../src/savings/saving-goal.schema.js';
import { SavingsModule } from '../../src/savings/savings.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { UsersController } from '../../src/users/users.controller.js';
import {
  InMemoryBudgets,
  InMemoryObligations,
  looseContributionSettings,
  testingModuleWithBudgetModels,
} from '../budgets/budgets-collections.js';
import { InMemoryCards, InMemoryCharges } from '../cards/cards-collections.js';
import { InMemoryPurchases, RealInMemoryCategories } from '../cards/purchases-collections.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import { type Doc, type InMemoryCollection, InMemoryIdempotencyKeys } from '../common/in-memory-collection.js';
import { launch, waitUntil } from '../debts/cross-requests.js';
import { GoalsWithAggregation } from '../savings/progress-harness.js';
import { IndexedTransactions, InMemoryRecurringIncomes } from './incomes-collections.js';

/**
 * Arnés de las pruebas del paquete 7.2.1 (RF-44): la aplicación real de Nest con el guard de sesión real, el
 * ValidationPipe estricto, el interceptor de idempotencia y el formato estándar de errores, con MongoDB reemplazado por
 * colecciones en memoria sobre los esquemas reales. Monta `IncomesModule` junto a categorías, transacciones, reportes
 * y ahorro (el ingreso generado cuenta como cualquier otro) y el controlador de usuarios (eliminar la cuenta).
 * Las pruebas esperan que el modelo se registre como `RecurringIncome` (D54). Vive en test/ (no es producción).
 */

export { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID };
export const MISSING_ID = '665f1c2e9b1d4a0012ab0000';

export const RECURRING_INCOME_KEYS = [
  'active',
  'amount',
  'categoryId',
  'createdAt',
  'dayOfMonth',
  'description',
  'id',
  'paymentMethod',
  'updatedAt',
];

const REFRESH_LIST = 'Actualiza la lista: puede que ya se haya eliminado';
const ACTIONS: Record<string, string> = {
  VALIDATION_ERROR: 'Revisa los datos marcados',
  INVALID_SESSION: 'Vuelve a iniciar sesión',
  INTERNAL_ERROR: 'Inténtalo de nuevo en unos minutos',
  CATEGORY_NOT_FOUND: REFRESH_LIST,
  RECURRING_INCOME_NOT_FOUND: REFRESH_LIST,
};

/** Comprueba estado, `code` y `action` (el texto de `message` no es parte del contrato). */
export function expectError(response: { status: number; body: Doc }, status: number, code: string) {
  expect({ status: response.status, code: response.body.code, action: response.body.action }).toEqual({
    status,
    code,
    action: ACTIONS[code],
  });
}

export interface Options {
  /** `null` = sin sesión; `undefined` = el usuario A. */
  token?: string | null;
  /** Valor del header `Idempotency-Key`. */
  key?: string;
  /** Valor del header `X-Time-Zone`. */
  zone?: string;
}

export type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

export interface IncomesEnvironment {
  app: INestApplication;
  transactions: IndexedTransactions;
  recurringIncomes: InMemoryRecurringIncomes;
  categories: RealInMemoryCategories;
  idempotencyKeys: InMemoryIdempotencyKeys;
  /** `contributionsettings` (7.2.2): la que da `options.contributionSettings` o, sin ella, una sin esquema. */
  contributionSettings: InMemoryCollection;
  budgets: InMemoryBudgets;
  /** Token del usuario A y del usuario B; se vuelven a emitir con `todayIs`. */
  token: string;
  otherToken: string;
  /** Categorías generales: «Salario» e «Otros ingresos» (respaldo) de ingresos; «Hogar» y «Otros egresos» de egresos. */
  salary: Doc;
  otherIncome: Doc;
  home: Doc;
  otherExpenses: Doc;
  send(method: Method, route: string, payload?: unknown, options?: Options): request.Test;
  /** Fija «hoy» (solo `Date`) y vuelve a emitir las sesiones. `YYYY-MM-DD` es ese día a mediodía UTC; un instante ISO, tal cual. */
  todayIs(when: string): void;
  /** `{ categoryId: <Salario>, description: 'Salario', amount: 3500000, dayOfMonth: 15 }` con los cambios dados. */
  base(changes?: Doc): Doc;
  /** Inserta una categoría (general si `userId` es `null`) y la devuelve. */
  seedCategory(name: string, type: 'EXPENSE' | 'INCOME', userId: string | null): Promise<Doc>;
  create(payload: unknown, options?: Options): request.Test;
  list(options?: Options): request.Test;
  edit(id: string, payload: unknown, options?: Options): request.Test;
  remove(id: string, options?: Options): request.Test;
  /** `POST /recurring-incomes/generation`. */
  generate(options?: Options): request.Test;
  /** Registra un ingreso recurrente por la API (espera 201) y devuelve su cuerpo. */
  register(changes?: Doc, options?: Options): Promise<Doc>;
  /** `GET /transactions`, `GET /reports/period?month=`, `GET /savings/progress?month=`. */
  listTransactions(options?: Options): request.Test;
  period(month: string, options?: Options): request.Test;
  progress(month: string, options?: Options): request.Test;
  editTransaction(id: string, payload: unknown, options?: Options): request.Test;
  deleteTransaction(id: string, options?: Options): request.Test;
  deleteCategory(id: string, options?: Options): request.Test;
  deleteAccount(options?: Options): request.Test;
  /** Las transacciones de ingreso del usuario A guardadas, de la fecha más antigua a la más reciente. */
  incomes(userId?: string): Doc[];
  /** Sus fechas `YYYY-MM-DD`. */
  incomeDates(userId?: string): string[];
  /** Lo guardado en transacciones e ingresos recurrentes, sin marcas de tiempo, para comprobar que nada cambió. */
  state(): { transactions: Doc[]; recurringIncomes: Doc[] };
  /** Vacía transacciones, ingresos recurrentes y claves (para repetir un escenario dentro de una prueba). */
  reset(): void;
}

export const uuid = () => randomUUID();

const withoutTimestamps = (doc: Doc) => {
  const { createdAt: _created, updatedAt: _updated, ...rest } = doc;
  return JSON.parse(JSON.stringify(rest));
};

export interface EnvironmentOptions {
  /** Crea la colección `contributionsettings` de cada prueba (paquete 7.2.2). Sin ella, una sin esquema que nadie usa. */
  contributionSettings?: () => InMemoryCollection;
  /** Monta también `BudgetsModule` (y `CardsModule`, que necesita) para consultar `GET /budgets/summary`. */
  withBudgets?: boolean;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useIncomesEnvironment({ contributionSettings, withBudgets = false }: EnvironmentOptions = {}): IncomesEnvironment {
  const e = {} as IncomesEnvironment;
  const { ObjectId } = mongoose.Types;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const transactions = new IndexedTransactions();
    const recurringIncomes = new InMemoryRecurringIncomes();
    const categories = new RealInMemoryCategories();
    const idempotencyKeys = new InMemoryIdempotencyKeys();
    const goals = new GoalsWithAggregation();
    const cards = new InMemoryCards();
    const charges = new InMemoryCharges();
    const purchases = new InMemoryPurchases();
    const settings = contributionSettings?.() ?? looseContributionSettings();
    const budgets = new InMemoryBudgets();

    const seedCategory = (name: string, type: 'EXPENSE' | 'INCOME', userId: string | null, extra: Doc = {}) =>
      categories.create({
        userId: userId ? new ObjectId(userId) : null,
        name,
        type,
        isDefault: userId === null,
        isFallback: false,
        ...extra,
      });
    // Las generales se siembran antes de arrancar la app: así la siembra del arranque no agrega otras.
    const home = await seedCategory('Hogar', 'EXPENSE', null, { systemKey: 'HOME' });
    const otherExpenses = await seedCategory('Otros egresos', 'EXPENSE', null, {
      isFallback: true,
      systemKey: 'OTHER_EXPENSES',
    });
    const salary = await seedCategory('Salario', 'INCOME', null, { systemKey: 'SALARY' });
    const otherIncome = await seedCategory('Otros ingresos', 'INCOME', null, {
      isFallback: true,
      systemKey: 'OTHER_INCOME',
    });

    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const models: Record<string, unknown> = {
      Transaction: transactions,
      Category: categories,
      RecurringIncome: recurringIncomes,
      ContributionSettings: settings,
    };
    const users = {
      schema: new mongoose.Schema({ firebaseUid: String }),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      db: {
        modelNames: () => ['User', ...Object.keys(models)],
        model: (name: string) => (name === 'User' ? users : models[name]),
      },
    };

    const testingModule = await testingModuleWithBudgetModels(
      {
        imports: [
          ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
          AuthModule,
          CategoriesModule,
          TransactionsModule,
          ReportsModule,
          SavingsModule,
          IncomesModule,
          ...(withBudgets ? [CardsModule, BudgetsModule] : []),
          // `ErrorsModule` publica `code` y `action`.
          ErrorsModule,
        ],
        controllers: [UsersController],
      },
      budgets,
      new InMemoryObligations(),
      recurringIncomes,
      settings,
    )
      .overrideProvider(getModelToken(User.name))
      .useValue(users)
      .overrideProvider(getModelToken(Card.name))
      .useValue(cards)
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue(charges)
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(idempotencyKeys)
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    await app.listen(0);

    const tokens = app.get(TokenService);
    const send = (method: Method, route: string, payload?: unknown, { token, key, zone }: Options = {}) => {
      let req = request(app.getHttpServer())[method](route);
      if (token !== null) req = req.set('Authorization', `Bearer ${token ?? e.token}`);
      if (key !== undefined) req = req.set('Idempotency-Key', key);
      if (zone !== undefined) req = req.set('X-Time-Zone', zone);
      return payload === undefined ? req : req.send(payload as object);
    };
    const iso = (doc: Doc) => (doc.date as Date).toISOString().slice(0, 10);

    Object.assign(e, {
      app,
      transactions,
      recurringIncomes,
      categories,
      idempotencyKeys,
      contributionSettings: settings,
      budgets,
      token: tokens.generate(USER_ID),
      otherToken: tokens.generate(OTHER_USER_ID),
      salary,
      otherIncome,
      home,
      otherExpenses,
      send,
      todayIs: (when: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(when.length === 10 ? `${when}T12:00:00.000Z` : when));
        e.token = tokens.generate(USER_ID);
        e.otherToken = tokens.generate(OTHER_USER_ID);
      },
      base: (changes: Doc = {}) => ({
        categoryId: salary.id,
        description: 'Salario',
        amount: 3500000,
        dayOfMonth: 15,
        ...changes,
      }),
      seedCategory,
      create: (payload: unknown, options?: Options) => send('post', '/recurring-incomes', payload, options),
      list: (options?: Options) => send('get', '/recurring-incomes', undefined, options),
      edit: (id: string, payload: unknown, options?: Options) => send('patch', `/recurring-incomes/${id}`, payload, options),
      remove: (id: string, options?: Options) => send('delete', `/recurring-incomes/${id}`, undefined, options),
      generate: (options?: Options) => send('post', '/recurring-incomes/generation', undefined, options),
      register: async (changes: Doc = {}, options?: Options) => {
        const response = await send('post', '/recurring-incomes', e.base(changes), options);
        expect(response.status, JSON.stringify(response.body)).toBe(201);
        return response.body as Doc;
      },
      listTransactions: (options?: Options) => send('get', '/transactions', undefined, options),
      period: (month: string, options?: Options) => send('get', `/reports/period?month=${month}`, undefined, options),
      progress: (month: string, options?: Options) => send('get', `/savings/progress?month=${month}`, undefined, options),
      editTransaction: (id: string, payload: unknown, options?: Options) =>
        send('patch', `/transactions/${id}`, payload, options),
      deleteTransaction: (id: string, options?: Options) => send('delete', `/transactions/${id}`, undefined, options),
      deleteCategory: (id: string, options?: Options) => send('delete', `/categories/${id}`, undefined, options),
      deleteAccount: (options?: Options) => send('delete', '/users/me', undefined, options),
      incomes: (userId = USER_ID) =>
        transactions.docs
          .filter((doc) => doc.type === 'INCOME' && String(doc.userId) === userId)
          .sort((a, b) => a.date.getTime() - b.date.getTime()),
      incomeDates: (userId = USER_ID) => e.incomes(userId).map(iso),
      state: () => ({
        transactions: transactions.docs.map(withoutTimestamps),
        recurringIncomes: recurringIncomes.docs.map(withoutTimestamps),
      }),
      reset: () => {
        transactions.records = [];
        recurringIncomes.records = [];
        idempotencyKeys.docs = [];
      },
    });
  });

  afterEach(async () => {
    await e.app?.close();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  return e;
}

// ---------------------------------------------------------------------------------------------------------------------
// Fallos y cruces de peticiones sobre las dos colecciones que escribe la generación
// ---------------------------------------------------------------------------------------------------------------------

/** Las tres operaciones que escriben. */
const isWrite = (operation: string) => operation !== 'read';

/**
 * Hace fallar las escrituras de transacciones e ingresos recurrentes a partir de la `from`-ésima que ocurra después de
 * llamarla: solo esa (`only`) o esa y todas las siguientes (como si la base se hubiera caído). No toca las claves de
 * idempotencia. `triggered()` dice si llegó a fallar alguna; `restore()` vuelve a la normalidad.
 */
export function failWritesFrom(e: IncomesEnvironment, from: number, only: boolean) {
  let writes = 0;
  let triggered = false;
  for (const collection of [e.transactions, e.recurringIncomes]) {
    collection.onOperation = (operation) => {
      if (!isWrite(operation)) return;
      writes++;
      if (only ? writes === from : writes >= from) {
        triggered = true;
        throw new Error('Fallo simulado de la base de datos');
      }
    };
  }
  return {
    triggered: () => triggered,
    restore: () => {
      for (const collection of [e.transactions, e.recurringIncomes]) collection.onOperation = undefined;
    },
  };
}

/**
 * Cruza peticiones en un punto exacto: detiene `first` justo antes de su `n`-ésima escritura en transacciones o ingresos
 * recurrentes, lanza `others` (cada una llega al servidor antes de lanzar la siguiente) y suelta `first` cuando todas
 * respondieron o ya no avanzan (están esperando a la primera). Recorriendo `n` = 1, 2, 3… una prueba cubre todos los
 * entrelazados posibles. Si `first` termina sin llegar a la `n`-ésima escritura, `reached` es `false` y no se lanza nada.
 */
export async function crossAtWrite(
  e: IncomesEnvironment,
  n: number,
  first: () => request.Test,
  others: (() => request.Test)[],
) {
  const collections = [e.transactions, e.recurringIncomes];
  let operations = 0;
  let writes = 0;
  let stopped = false;
  let release!: () => void;
  let notify!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const atPoint = new Promise<void>((resolve) => (notify = resolve));
  for (const collection of collections) {
    collection.onOperation = async (operation) => {
      operations++;
      if (!isWrite(operation) || stopped || ++writes !== n) return;
      stopped = true;
      notify();
      await gate;
    };
  }
  const clear = () => {
    for (const collection of collections) collection.onOperation = undefined;
  };

  // `then` es lo que envía una petición de supertest.
  const firstResponse = first().then((r) => r);
  await Promise.race([atPoint, firstResponse]);
  if (!stopped) {
    clear();
    return { reached: false as const, responses: [await firstResponse] };
  }

  const launched: Awaited<ReturnType<typeof launch>>[] = [];
  try {
    for (const other of others) launched.push(await launch(e, other));
    await waitUntil(
      () => operations,
      () => launched.every((l) => l.finished),
    );
  } finally {
    release();
  }
  const responses = await Promise.all([firstResponse, ...launched.map((l) => l.response)]);
  clear();
  return { reached: true as const, responses };
}
