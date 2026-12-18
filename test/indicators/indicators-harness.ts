import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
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
import { DebtsModule } from '../../src/debts/debts.module.js';
import { IncomesModule } from '../../src/incomes/incomes.module.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { SavingGoal } from '../../src/savings/saving-goal.schema.js';
import { SavingsModule } from '../../src/savings/savings.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { InMemoryBudgets, InMemoryObligations, testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';
import { InMemoryCards, InMemoryCharges } from '../cards/cards-collections.js';
import { InMemoryPurchases, RealInMemoryCategories } from '../cards/purchases-collections.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import { type Doc, InMemoryIdempotencyKeys } from '../common/in-memory-collection.js';
import { InMemoryDebts } from '../debts/debts-harness.js';
import { IndexedTransactions, InMemoryRecurringIncomes } from '../incomes/incomes-collections.js';
import { InMemoryContributionSettings } from '../incomes/contributions-collections.js';
import { GoalsWithAggregation } from '../savings/progress-harness.js';

/**
 * Arnés del paquete 7.3.1 (RF-43, indicadores del mes): la aplicación real de Nest con el guard de sesión real, el
 * ValidationPipe estricto, el interceptor de idempotencia y el formato estándar de errores, con MongoDB reemplazado por
 * colecciones en memoria sobre los esquemas reales. Monta todo lo que las cifras de los indicadores consumen o que
 * sirve para armarlas por la API (transacciones, categorías, reportes, ahorro, ingresos y aportes, deudas, tarjetas y
 * presupuesto) y, si ya existe, `IndicatorsModule` (`src/indicators/indicators.module.ts`).
 *
 * El módulo se carga con un `import()` dinámico: mientras no exista, la aplicación arranca sin él y `GET /indicators`
 * responde 404, de modo que cada prueba falla por lo que falta (la ruta) y no por un error de importación del arnés.
 * Vive en test/ (no es producción).
 */

export { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID };

const { ObjectId } = mongoose.Types;

/** Las claves exactas de la respuesta de `GET /indicators`, en orden alfabético. */
export const INDICATORS_KEYS = [
  'borrowedMoney',
  'committedPercentage',
  'deductedContributions',
  'expenses',
  'netOwnIncome',
  'ownIncome',
  'period',
  'savedPercentage',
  'savings',
];

/** La configuración del ejemplo trabajado de los aportes: base 2.000.000, salud 4 %, pensión 4 %, ARL 0,522 % (total 170.440). */
export const WORKED_EXAMPLE = {
  active: true,
  contributionBase: 2000000,
  healthPercentage: 4,
  pensionPercentage: 4,
  arlPercentage: 0.522,
};

/** Las cifras de los indicadores de un mes. */
export interface Figures {
  period?: string;
  ownIncome: number;
  deductedContributions: number;
  netOwnIncome: number;
  borrowedMoney: number;
  expenses: number;
  savings: number;
  committedPercentage: number | null;
  savedPercentage: number | null;
}

const AMOUNTS = ['ownIncome', 'deductedContributions', 'netOwnIncome', 'borrowedMoney', 'expenses', 'savings'] as const;

/** Todo en cero y sin porcentajes: lo que da un mes sin movimientos. */
export const EMPTY: Figures = {
  ownIncome: 0,
  deductedContributions: 0,
  netOwnIncome: 0,
  borrowedMoney: 0,
  expenses: 0,
  savings: 0,
  committedPercentage: null,
  savedPercentage: null,
};

/**
 * Comprueba las nueve claves exactas y cada cifra: los montos con 2 decimales de tolerancia (`toBeCloseTo`), los
 * porcentajes con `percentageDigits` decimales y los `null` de forma estricta (ni 0, ni NaN, ni Infinity).
 */
export function expectIndicators(body: Doc, expected: Figures, percentageDigits = 4) {
  expect(Object.keys(body).sort()).toEqual(INDICATORS_KEYS);
  if (expected.period !== undefined) expect(body.period).toBe(expected.period);
  for (const field of AMOUNTS) {
    expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeCloseTo(expected[field], 2);
  }
  for (const field of ['committedPercentage', 'savedPercentage'] as const) {
    if (expected[field] === null) expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeNull();
    else expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeCloseTo(expected[field], percentageDigits);
  }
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

export interface IndicatorsEnvironment {
  app: INestApplication;
  transactions: IndexedTransactions;
  recurringIncomes: InMemoryRecurringIncomes;
  categories: RealInMemoryCategories;
  idempotencyKeys: InMemoryIdempotencyKeys;
  contributionSettings: InMemoryContributionSettings;
  budgets: InMemoryBudgets;
  obligations: InMemoryObligations;
  cards: InMemoryCards;
  purchases: InMemoryPurchases;
  debts: InMemoryDebts;
  /** Token del usuario A y del usuario B; se vuelven a emitir con `todayIs`. */
  token: string;
  otherToken: string;
  /** Categorías generales: «Salario» y «Otros ingresos» de ingresos; «Hogar», «Alimentación» y «Otros egresos» de egresos. */
  salary: Doc;
  otherIncome: Doc;
  home: Doc;
  food: Doc;
  otherExpenses: Doc;
  send(method: Method, route: string, payload?: unknown, options?: Options): request.Test;
  /** Fija «hoy» (solo `Date`) y vuelve a emitir las sesiones. `YYYY-MM-DD` es ese día a mediodía UTC; un instante ISO, tal cual. */
  todayIs(when: string): void;

  /** `GET /indicators?month=<month>` (sin `month`, sin query). */
  indicators(month?: string, options?: Options): request.Test;
  /** `GET /indicators<text>` con la query ya armada (`'?month=2026-13'`). */
  indicatorsQuery(text: string, options?: Options): request.Test;
  /** Pide los indicadores del mes (espera 200) y devuelve el cuerpo. */
  read(month: string, options?: Options): Promise<Doc>;

  /** `GET /reports/period?month=`, `GET /savings/progress?month=`, `GET /contributions/summary?month=`, `GET /budgets/summary?period=`. */
  period(month: string, options?: Options): request.Test;
  progress(month: string, options?: Options): request.Test;
  summary(month: string, options?: Options): request.Test;
  budgetSummary(month: string, options?: Options): request.Test;

  /** Inserta directo un ingreso ordinario (`YYYY-MM-DD`, monto); `extra` cambia campos. */
  seedIncome(date: string, amount: number, extra?: Doc, userId?: string): Promise<Doc>;
  /** Inserta directo un egreso ordinario en «Alimentación». */
  seedExpense(date: string, amount: number, extra?: Doc, userId?: string): Promise<Doc>;
  /** Inserta directo una transacción `INCOME` con `flowType` `BORROWED_MONEY`, sin deuda ni tarjeta. */
  seedBorrowed(date: string, amount: number, extra?: Doc, userId?: string): Promise<Doc>;

  /** `POST /debts/loans` (espera 201): devuelve `{ debtCreated, debt, loan }`. */
  loan(amount: number, date: string, options?: Options & { creditor?: string }): Promise<Doc>;
  /** `POST /debts/:debtId/payments` (espera 201). */
  debtPayment(debtId: string, amount: number, date: string, options?: Options): Promise<Doc>;
  /** Inserta una tarjeta del usuario y devuelve su id. */
  seedCard(userId?: string, name?: string): Promise<string>;
  /** `POST /cards/:cardId/cash-advances` (espera 201). */
  cashAdvance(cardId: string, value: number, date: string, options?: Options): Promise<Doc>;
  /** `POST /cards/:cardId/purchases` (espera 201): compra en «Alimentación», con la primera cuota el mes siguiente. */
  purchase(cardId: string, value: number, date: string, installments?: number, options?: Options): Promise<Doc>;
  /** `POST /cards/:cardId/payments` (espera 201). */
  cardPayment(cardId: string, value: number, date: string, options?: Options): Promise<Doc>;
  /** `PUT /contributions/settings` (espera 200). */
  saveContributions(payload?: unknown, options?: Options): Promise<Doc>;

  /**
   * Los datos base de los criterios (`2026-12`): ingreso de 3.000.000 («Salario»), egreso de 1.200.000 («Alimentación») y,
   * salvo `{ loan: false }`, un préstamo recibido de 1.000.000 por `POST /debts/loans`. Devuelve la respuesta del préstamo.
   */
  seedBase(options?: { loan?: boolean }, userId?: string): Promise<Doc | undefined>;
  /** Lo guardado en las colecciones que escribirían los indicadores si escribieran, sin marcas de tiempo. */
  counts(): { transactions: number; idempotencyKeys: number; contributionSettings: number; purchases: number; debts: number };
}

/**
 * Carga `IndicatorsModule` de `src/indicators/indicators.module.ts` si el archivo existe; si no, devuelve `undefined` (la
 * ruta responderá 404 y cada prueba fallará por eso). Si el archivo existe y falla al importarse, o no exporta
 * `IndicatorsModule`, el error se relanza: no se oculta un módulo roto como si faltara.
 */
async function loadIndicatorsModule(): Promise<unknown | undefined> {
  const file = fileURLToPath(new URL('../../src/indicators/indicators.module.ts', import.meta.url));
  if (!existsSync(file)) return undefined;
  const path = '../../src/indicators/indicators.module.js';
  const loaded = (await import(/* @vite-ignore */ path)) as Record<string, unknown>;
  if (!loaded.IndicatorsModule) throw new Error('src/indicators/indicators.module.ts debe exportar IndicatorsModule');
  return loaded.IndicatorsModule;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useIndicatorsEnvironment(): IndicatorsEnvironment {
  const e = {} as IndicatorsEnvironment;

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
    const settings = new InMemoryContributionSettings();
    const budgets = new InMemoryBudgets();
    const obligations = new InMemoryObligations();
    const debts = new InMemoryDebts();

    const seedCategory = (name: string, type: 'EXPENSE' | 'INCOME', extra: Doc) =>
      categories.create({ userId: null, name, type, isDefault: true, isFallback: false, ...extra });
    // Las generales se siembran antes de arrancar la app: así la siembra del arranque no agrega otras.
    const home = await seedCategory('Hogar', 'EXPENSE', { systemKey: 'HOME' });
    const food = await seedCategory('Alimentación', 'EXPENSE', { systemKey: 'FOOD' });
    const otherExpenses = await seedCategory('Otros egresos', 'EXPENSE', { isFallback: true, systemKey: 'OTHER_EXPENSES' });
    const salary = await seedCategory('Salario', 'INCOME', { systemKey: 'SALARY' });
    const otherIncome = await seedCategory('Otros ingresos', 'INCOME', { isFallback: true, systemKey: 'OTHER_INCOME' });

    const indicatorsModule = await loadIndicatorsModule();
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
          CardsModule,
          BudgetsModule,
          DebtsModule,
          // `ErrorsModule` publica `code` y `action`.
          ErrorsModule,
          ...(indicatorsModule ? [indicatorsModule as never] : []),
        ],
      },
      budgets,
      obligations,
      recurringIncomes,
      settings,
    )
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Card.name))
      .useValue(cards)
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue(charges)
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken('Debt'))
      .useValue(debts)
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
    const created = async (response: request.Test, what: string): Promise<Doc> => {
      const result = await response;
      expect(result.status, `${what}: ${JSON.stringify(result.body)}`).toBe(201);
      return result.body as Doc;
    };
    const nextMonth = (date: string) => {
      const [year, month] = date.split('-').map(Number);
      return month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
    };
    const day = (date: string) => new Date(`${date}T00:00:00.000Z`);
    let cardNumber = 0;

    Object.assign(e, {
      app,
      transactions,
      recurringIncomes,
      categories,
      idempotencyKeys,
      contributionSettings: settings,
      budgets,
      obligations,
      cards,
      purchases,
      debts,
      token: tokens.generate(USER_ID),
      otherToken: tokens.generate(OTHER_USER_ID),
      salary,
      otherIncome,
      home,
      food,
      otherExpenses,
      send,
      todayIs: (when: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(when.length === 10 ? `${when}T12:00:00.000Z` : when));
        e.token = tokens.generate(USER_ID);
        e.otherToken = tokens.generate(OTHER_USER_ID);
      },
      indicators: (month?: string, options?: Options) =>
        send('get', month === undefined ? '/indicators' : `/indicators?month=${month}`, undefined, options),
      indicatorsQuery: (text: string, options?: Options) => send('get', `/indicators${text}`, undefined, options),
      read: async (month: string, options?: Options) => {
        const response = await send('get', `/indicators?month=${month}`, undefined, options);
        expect(response.status, JSON.stringify(response.body)).toBe(200);
        return response.body as Doc;
      },
      period: (month: string, options?: Options) => send('get', `/reports/period?month=${month}`, undefined, options),
      progress: (month: string, options?: Options) => send('get', `/savings/progress?month=${month}`, undefined, options),
      summary: (month: string, options?: Options) =>
        send('get', `/contributions/summary?month=${month}`, undefined, options),
      budgetSummary: (month: string, options?: Options) =>
        send('get', `/budgets/summary?period=${month}`, undefined, options),

      seedIncome: (date: string, amount: number, extra: Doc = {}, userId = USER_ID) =>
        transactions.create({
          userId: new ObjectId(userId),
          type: 'INCOME',
          flowType: 'REGULAR',
          amount,
          date: day(date),
          categoryId: salary._id,
          paymentMethod: 'TRANSFER',
          description: 'Ingreso',
          ...extra,
        }),
      seedExpense: (date: string, amount: number, extra: Doc = {}, userId = USER_ID) =>
        transactions.create({
          userId: new ObjectId(userId),
          type: 'EXPENSE',
          flowType: 'REGULAR',
          amount,
          date: day(date),
          categoryId: food._id,
          paymentMethod: 'CASH',
          description: 'Mercado',
          ...extra,
        }),
      seedBorrowed: (date: string, amount: number, extra: Doc = {}, userId = USER_ID) =>
        transactions.create({
          userId: new ObjectId(userId),
          type: 'INCOME',
          flowType: 'BORROWED_MONEY',
          amount,
          date: day(date),
          categoryId: null,
          paymentMethod: 'TRANSFER',
          description: 'Dinero recibido',
          ...extra,
        }),

      loan: (amount: number, date: string, { creditor = 'Juan Pérez', ...options }: Options & { creditor?: string } = {}) =>
        created(send('post', '/debts/loans', { creditor, amount, date }, options), 'préstamo'),
      debtPayment: (debtId: string, amount: number, date: string, options?: Options) =>
        created(send('post', `/debts/${debtId}/payments`, { amount, date }, options), 'abono a la deuda'),
      seedCard: async (userId = USER_ID, name = `Visa ${++cardNumber}`) =>
        (await cards.create({ userId, name, effectiveAnnualRate: 0.2921 })).id as string,
      cashAdvance: (cardId: string, value: number, date: string, options?: Options) =>
        created(
          send('post', `/cards/${cardId}/cash-advances`, { value, installments: 6, firstPayment: nextMonth(date), date }, options),
          'avance en efectivo',
        ),
      purchase: (cardId: string, value: number, date: string, installments = 12, options?: Options) =>
        created(
          send(
            'post',
            `/cards/${cardId}/purchases`,
            { description: 'Televisor', categoryId: food.id, value, installments, firstPayment: nextMonth(date), date },
            options,
          ),
          'compra con tarjeta',
        ),
      cardPayment: (cardId: string, value: number, date: string, options?: Options) =>
        created(
          send('post', `/cards/${cardId}/payments`, { value, date, paymentMethod: 'TRANSFER', description: 'Pago de tarjeta' }, options),
          'pago de tarjeta',
        ),
      saveContributions: async (payload: unknown = WORKED_EXAMPLE, options?: Options) => {
        const response = await send('put', '/contributions/settings', payload, options);
        expect(response.status, JSON.stringify(response.body)).toBe(200);
        return response.body as Doc;
      },

      seedBase: async ({ loan = true } = {}, userId = USER_ID) => {
        await e.seedIncome('2026-12-05', 3000000, {}, userId);
        await e.seedExpense('2026-12-10', 1200000, {}, userId);
        if (!loan) return undefined;
        return e.loan(1000000, '2026-12-08', { token: userId === USER_ID ? undefined : e.otherToken });
      },
      counts: () => ({
        transactions: transactions.docs.length,
        idempotencyKeys: idempotencyKeys.docs.length,
        contributionSettings: settings.docs.length,
        purchases: purchases.docs.length,
        debts: debts.docs.length,
      }),
    });
  });

  afterEach(async () => {
    await e.app?.close();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  return e;
}

/**
 * Un mes con de todo (`2026-12`): dos ingresos, egresos ordinarios, un préstamo, un avance, una compra con tarjeta, un
 * pago de tarjeta y un abono a una deuda, más movimientos de otro usuario en el mismo mes. Sin aportes.
 * Da: ingreso propio 3.500.000, dinero recibido 1.500.000, egresos 1.320.000.
 */
export async function seedEverything(e: IndicatorsEnvironment) {
  await e.seedIncome('2026-12-03', 3000000);
  await e.seedIncome('2026-12-20', 500000, { categoryId: e.otherIncome._id });
  await e.seedExpense('2026-12-10', 800000);
  await e.seedExpense('2026-12-11', 150000, { categoryId: e.home._id });
  const { debt } = (await e.loan(1000000, '2026-12-08')) as { debt: { id: string } };
  const card = await e.seedCard();
  await e.cashAdvance(card, 500000, '2026-12-12');
  await e.purchase(card, 900000, '2026-12-13', 6);
  await e.cardPayment(card, 250000, '2026-12-22');
  await e.debtPayment(debt.id, 120000, '2026-12-18');
  await e.seedIncome('2026-12-04', 9999999, {}, OTHER_USER_ID);
  await e.seedExpense('2026-12-05', 8888888, {}, OTHER_USER_ID);
}

/**
 * Las fronteras de `2026-12` (CA-RF43-20): dentro, los días 1 y 31; fuera, el 30 de noviembre y el 1 de enero.
 * Da en `2026-12`: ingreso propio 1.500.000, dinero recibido 550.000, egresos 300.000.
 */
export async function seedBoundaries(e: IndicatorsEnvironment) {
  const card = await e.seedCard();
  await e.seedIncome('2026-12-01', 1000000);
  await e.seedExpense('2026-12-01', 200000);
  await e.loan(400000, '2026-12-01');
  await e.seedIncome('2026-12-31', 500000);
  await e.seedExpense('2026-12-31', 100000);
  await e.cashAdvance(card, 150000, '2026-12-31');
  await e.seedIncome('2026-11-30', 9000000);
  await e.seedExpense('2026-11-30', 7000000);
  await e.loan(800000, '2026-11-30');
  await e.seedIncome('2027-01-01', 9000000);
  await e.seedExpense('2027-01-01', 7000000);
  await e.cashAdvance(card, 600000, '2027-01-01');
}
