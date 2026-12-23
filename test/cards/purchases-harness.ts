import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { SavingsModule } from '../../src/savings/savings.module.js';
import { SavingGoal } from '../../src/savings/saving-goal.schema.js';
import { Category } from '../../src/categories/category.schema.js';
import { CategoriesModule } from '../../src/categories/categories.module.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { RecurringCharge } from '../../src/cards/recurring-charge.schema.js';
import { Card } from '../../src/cards/card.schema.js';
import { CardsModule } from '../../src/cards/cards.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { BudgetsModule } from '../../src/budgets/budgets.module.js';
import { DebtsModule } from '../../src/debts/debts.module.js';
import { InMemoryDebts } from '../debts/debts-harness.js';
import { ErrorsModule } from '../../src/common/errors.module.js';
import { InMemoryBudgets, InMemoryObligations, testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';
import { User } from '../../src/users/user.schema.js';
import { UsersController } from '../../src/users/users.controller.js';
import { GoalsWithAggregation } from '../savings/progress-harness.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import {
  type InMemoryCollection,
  type Doc,
  InMemoryIdempotencyKeys,
} from '../common/in-memory-collection.js';
import {
  RealInMemoryCategories,
  InMemoryPurchases,
  RealInMemoryTransactions,
} from './purchases-collections.js';
import { InMemoryCharges, InMemoryCards } from './cards-collections.js';

/**
 * Arnés de las pruebas de integración de las compras y avances con tarjeta (paquete 5.2.3): la aplicación real de Nest
 * con el guard de sesión real, el ValidationPipe estricto y el interceptor de idempotencia, y MongoDB reemplazado por
 * colecciones en memoria sobre los esquemas reales (`../common/in-memory-collection.ts`). Monta, además de `CardsModule`,
 * los módulos con los que se relaciona el paquete: categorías (validar la categoría y reasignarla al eliminarla),
 * transacciones (el avance genera una; no se gestiona desde `/transactions`), reportes (el avance es dinero recibido) y
 * el controlador de usuarios (eliminar la cuenta). Las pruebas esperan que los modelos `Card`,
 * `RecurringCharge`, `CreditPurchase`, `Transaction`, `Category` e `IdempotencyKey` se puedan reemplazar por
 * `getModelToken(<Clase>.name)` (el de `CreditPurchase` con el texto `'CreditPurchase'`, también en `CategoriesModule`).
 * No ofrece una conexión de MongoDB: la atomicidad entre la compra y la transacción del avance no puede apoyarse en
 * una sesión de MongoDB. Vive en test/ (no es producción).
 */

export { InMemoryIdempotencyKeys, OTHER_USER_ID, TEST_JWT_SECRET, USER_ID };
export { messageStartsWithField, messageMentionsField } from '../common/helpers.js';

const ObjectId = mongoose.Types.ObjectId;

/** Ruta del módulo del resumen de deuda (D4 de `criteria/08-card-debt.md`), relativa a este archivo. */
const DEBT_SUMMARY_MODULE_PATH = '../../src/debt-summary/debt-summary.module.js';

export const MESSAGES = {
  cardNotFound: 'Tarjeta no encontrada',
  purchaseNotFound: 'Compra no encontrada',
  categoryNotFound: 'Categoría no encontrada',
  paymentNotFound: 'Pago no encontrado',
  withPayments: 'No se puede eliminar una tarjeta que ya tiene pagos registrados',
  withPurchases:
    'No se puede eliminar una tarjeta que ya tiene compras registradas',
};

export const error404 = (message: string) => ({
  statusCode: 404,
  message,
  error: 'Not Found',
});
export const error409 = (message: string) => ({
  statusCode: 409,
  message,
  error: 'Conflict',
});

/** Los campos que devuelve la API por cada compra o avance (sin `userId`, `_id` ni `__v`). */
export const PURCHASE_KEYS = [
  'appliedEffectiveAnnualRate',
  'cardId',
  'categoryId',
  'createdAt',
  'date',
  'description',
  'firstPayment',
  'id',
  'installment',
  'installments',
  'interestFreeSingleInstallment',
  'lastPaymentMonth',
  'type',
  'updatedAt',
  'value',
];

const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ID = /^[0-9a-f]{24}$/;

/** Lo que devuelve la API por cada compra; `partial` fija los campos que importan en cada prueba. */
export const expectedPurchase = (partial: Record<string, unknown> = {}) => ({
  id: expect.stringMatching(ID),
  cardId: expect.stringMatching(ID),
  categoryId: expect.stringMatching(ID),
  type: expect.any(String),
  description: expect.any(String),
  value: expect.any(Number),
  installments: expect.any(Number),
  date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  firstPayment: expect.stringMatching(/^\d{4}-\d{2}$/),
  lastPaymentMonth: expect.stringMatching(/^\d{4}-\d{2}$/),
  appliedEffectiveAnnualRate: expect.any(Number),
  interestFreeSingleInstallment: expect.any(Boolean),
  installment: expect.any(Number),
  createdAt: expect.stringMatching(ISO_DATE),
  updatedAt: expect.stringMatching(ISO_DATE),
  ...partial,
});

/** Cuota de la compra de referencia de la hoja del promotor ($1.254.700, 12 cuotas, 29,21 % E.A.). */
export const REFERENCE_INSTALLMENT = 119802.1331718775;

/** Los cuatro campos que devuelve la vista previa de la cuota (sin `id`, `userId`, `_id` ni `__v`), paquete 5.2.6. */
export const PREVIEW_KEYS = [
  'appliedEffectiveAnnualRate',
  'installment',
  'interestFreeSingleInstallment',
  'lastPaymentMonth',
];

/**
 * Query de la vista previa de la cuota: la consulta base ($1.254.700, 12 cuotas, `2026-12`) con los cambios dados.
 * Cada valor se codifica para que llegue al servidor tal cual (`+5`, `1,5`…); un valor `undefined` quita el parámetro.
 */
export const installmentQuery = (
  changes: Record<string, string | number | undefined> = {},
): string =>
  Object.entries({
    value: 1254700,
    installments: 12,
    firstPayment: '2026-12',
    ...changes,
  })
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => `${name}=${encodeURIComponent(String(value))}`)
    .join('&');

/** `toBeCloseTo` con los decimales dados, comprobando antes que sea un número. */
export const near = (actual: unknown, expectedValue: number, decimals = 4) => {
  expect(typeof actual).toBe('number');
  expect(actual as number).toBeCloseTo(expectedValue, decimals);
};

/** Fecha de calendario `YYYY-MM-DD` como se guarda: medianoche UTC. */
export const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

/** El documento sin las marcas de tiempo: para comparar «como estaba» aunque se haya reescrito. */
export const withoutTimestamps = (doc: Doc) => {
  const { createdAt: _created, updatedAt: _updated, ...rest } = doc;
  return JSON.parse(JSON.stringify(rest));
};

/** Una copia profunda de la colección, sin marcas de tiempo, para comparar antes y después. */
export const snapshot = (collection: InMemoryCollection) =>
  collection.docs.map(withoutTimestamps);

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación de prueba y atajos HTTP
// ---------------------------------------------------------------------------------------------------------------------

export interface Options {
  /** `null` = sin sesión; `undefined` = el usuario A. */
  token?: string | null;
  /** Valor del header `Idempotency-Key`. */
  key?: string;
  /** Valor del header `X-Time-Zone`. */
  zone?: string;
}

export interface CardData {
  name?: string;
  effectiveAnnualRate?: number;
  interestFreeSingleInstallment?: boolean;
  /** Datos nuevos de los paquetes 105 y 107 (opcionales; sin ellos la tarjeta se guarda como antes). */
  creditLimit?: number;
  cutoffDay?: number;
  paymentDay?: number;
}

export interface PurchasesEnvironment {
  app: INestApplication;
  cards: InMemoryCards;
  charges: InMemoryCharges;
  purchases: InMemoryPurchases;
  transactions: RealInMemoryTransactions;
  categories: RealInMemoryCategories;
  idempotencyKeys: InMemoryIdempotencyKeys;
  /** Deudas en memoria (solo se usan con `usePurchasesEnvironment({ withDebts: true })`, paquetes 105 y 107). */
  debts: InMemoryDebts;
  /** Presupuestos y obligaciones en memoria (paquete 7.1.2). */
  budgets: InMemoryBudgets;
  obligations: InMemoryObligations;
  /** Una petición cualquiera con la sesión del usuario A (ver `Options`). */
  send(method: 'get' | 'post' | 'put' | 'patch' | 'delete', route: string, payload?: unknown, options?: Options): request.Test;
  /** Metas de ahorro en memoria (solo se usan con `usePurchasesEnvironment({ withSavings: true })`). */
  goals: GoalsWithAggregation;
  /** Token del usuario A (USER_ID). Se vuelve a emitir con `todayIs`. */
  token: string;
  /** Token del usuario B (OTHER_USER_ID). */
  otherToken: string;
  /** Categorías generales de egresos («Hogar», «Alimentación» y la de respaldo «Otros egresos») y de ingresos. */
  home: Doc;
  food: Doc;
  otherExpenses: Doc;
  salary: Doc;
  otherIncome: Doc;
  /** `{ description: 'Televisor', categoryId: <Hogar>, value: 1254700, installments: 12, firstPayment: '2026-12', date: '2026-11-10' }`. */
  basePurchase(changes?: Record<string, unknown>): Record<string, unknown>;
  /** `{ value: 500000, installments: 6, firstPayment: '2026-12', date: '2026-11-10' }`. */
  baseCashAdvance(changes?: Record<string, unknown>): Record<string, unknown>;
  createPurchase(
    cardId: string,
    payload: unknown,
    options?: Options,
  ): request.Test;
  createCashAdvance(
    cardId: string,
    payload: unknown,
    options?: Options,
  ): request.Test;
  listPurchases(
    cardId: string,
    query?: string,
    options?: Options,
  ): request.Test;
  getPurchase(
    cardId: string,
    id: string,
    options?: Options,
  ): request.Test;
  editPurchase(
    cardId: string,
    id: string,
    payload: unknown,
    options?: Options,
  ): request.Test;
  deletePurchase(
    cardId: string,
    id: string,
    options?: Options,
  ): request.Test;
  /** `GET /cards/:cardId/installment-preview` con la query ya armada (ver `installmentQuery`); sin ella, sin query. */
  installmentPreview(
    cardId: string,
    query?: string,
    options?: Options,
  ): request.Test;
  /** `GET /cards/:cardId/projection` con la query ya armada (`'month=2026-12'`); sin ella, sin query (paquete 5.3.1). */
  projection(
    cardId: string,
    query?: string,
    options?: Options,
  ): request.Test;
  /** `POST /cards/:cardId/payments` (paquete 5.3.2). */
  createPayment(
    cardId: string,
    payload: unknown,
    options?: Options,
  ): request.Test;
  /** `GET /cards/:cardId/payments` con la query ya armada (`'month=2026-12'`); sin ella, sin query. */
  listPayments(
    cardId: string,
    query?: string,
    options?: Options,
  ): request.Test;
  /** `DELETE /cards/:cardId/payments/:id`. */
  deletePayment(
    cardId: string,
    id: string,
    options?: Options,
  ): request.Test;
  /** `{ value: 300000, date: '2026-12-05', paymentMethod: 'TRANSFER', description: 'Pago purchaseOf december' }`. */
  basePayment(changes?: Record<string, unknown>): Record<string, unknown>;
  /** `DELETE /cards/:cardId/charges/:id`. */
  deleteCharge(
    cardId: string,
    id: string,
    options?: Options,
  ): request.Test;
  editCard(id: string, payload: unknown, options?: Options): request.Test;
  deleteCard(id: string, options?: Options): request.Test;
  /** `PATCH /cards/:cardId/charges/:id`. */
  editCharge(
    cardId: string,
    id: string,
    payload: unknown,
    options?: Options,
  ): request.Test;
  listTransactions(options?: Options): request.Test;
  editTransaction(
    id: string,
    payload: unknown,
    options?: Options,
  ): request.Test;
  deleteTransaction(id: string, options?: Options): request.Test;
  deleteCategory(id: string, options?: Options): request.Test;
  /** `GET /reports/period` con la query opcional (`'month=2026-11'`). */
  period(query?: string, options?: Options): request.Test;
  /** `GET /reports/categories` con la query opcional (`'month=2026-12'`). */
  categoriesReport(query?: string, options?: Options): request.Test;
  /** `GET /reports/trend` con la query opcional (`'from=2026-12&to=2026-12'`). */
  trend(query?: string, options?: Options): request.Test;
  /** `GET /reports/comparison` con la query (`'type=balance'`). */
  comparison(query?: string, options?: Options): request.Test;
  /** `GET /savings/recommendations` con la query (`'month=2026-11'`). Solo con `withSavings: true` (paquete 3.1.5). */
  recommendations(query?: string, options?: Options): request.Test;
  /** Siembra una meta `FIXED_AMOUNT` del usuario A para ese mes (`YYYY-MM`). Solo con `withSavings: true`. */
  seedFixedGoal(targetValue: number, period: string): Promise<unknown>;
  /** `DELETE /users/me`. */
  deleteAccount(options?: Options): request.Test;
  /** Fija «hoy» (solo `Date`) y vuelve a emitir las sesiones para que sean coherentes con el reloj simulado. */
  todayIs(iso: string): void;
  /** Inserta una tarjeta directo en la base y devuelve su id. Las fechas de creación van en orden de siembra. */
  seedCard(data?: CardData, userId?: string): Promise<string>;
  /** Inserta un cargo fijo directo en la base (por defecto «Netflix» de $38.900, activo) y devuelve su id. `data` cambia los campos. */
  seedCharge(
    cardId: string,
    userId?: string,
    data?: Doc,
  ): Promise<string>;
  /** Inserta una categoría (general si `userId` es `null`) y la devuelve. */
  seedCategory(
    name: string,
    type: 'EXPENSE' | 'INCOME',
    userId: string | null,
  ): Promise<Doc>;
  /**
   * Inserta una compra directo en la base y devuelve su id. Por defecto es la compra base del usuario A en «Hogar»,
   * con la tasa 0,2921. Las fechas de creación van en orden de siembra.
   */
  seedPurchase(
    cardId: string,
    data?: Doc,
    userId?: string,
  ): Promise<string>;
  /** Inserta un pago de tarjeta (transacción `CARD_PAYMENT` con `cardId`) y devuelve su id. */
  seedPayment(cardId: string, userId?: string): Promise<string>;
  /**
   * Inserta directo en la base un pago de tarjeta como lo guardaría el POST (`EXPENSE`, `CARD_PAYMENT`, sin categoría,
   * `TRANSFER`, $300.000 el 2026-12-05); `data` cambia los campos. Devuelve su id.
   */
  seedPaymentWith(
    cardId: string,
    data?: Doc,
    userId?: string,
  ): Promise<string>;
  /** Inserta una transacción ordinaria (un egreso en «Hogar» de $1.000) y devuelve su id. */
  seedTransaction(data?: Doc, userId?: string): Promise<string>;
}

/**
 * Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`).
 * Con `withSavings`, la aplicación incluye también `SavingsModule` (paquete 3.1.5: comprobar que registrar o eliminar una
 * compra por la API se refleja en `GET /savings/recommendations`).
 */
export function usePurchasesEnvironment({
  withSavings = false,
  withBudgets = false,
  withDebts = false,
  withDebtSummary = false,
  withErrors = false,
} = {}): PurchasesEnvironment {
  const environment = {} as PurchasesEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const cards = new InMemoryCards();
    const charges = new InMemoryCharges();
    const purchases = new InMemoryPurchases();
    const transactions = new RealInMemoryTransactions();
    const categories = new RealInMemoryCategories();
    const idempotencyKeys = new InMemoryIdempotencyKeys();
    const debts = new InMemoryDebts();
    const goals = new GoalsWithAggregation();
    const budgets = new InMemoryBudgets();
    const obligations = new InMemoryObligations();
    // Las generales se siembran antes de arrancar la app: así la siembra del arranque (CategorySeeder) no agrega otras.
    const seedCategory = (
      name: string,
      type: 'EXPENSE' | 'INCOME',
      userId: string | null,
      extra: Doc = {},
    ) =>
      categories.create({
        userId: userId ? new ObjectId(userId) : null,
        name,
        type,
        isDefault: userId === null,
        isFallback: false,
        ...extra,
      });
    const home = await seedCategory('Hogar', 'EXPENSE', null, { systemKey: 'HOME' });
    const food = await seedCategory('Alimentación', 'EXPENSE', null, { systemKey: 'FOOD' });
    const otherExpenses = await seedCategory(
      'Otros egresos',
      'EXPENSE',
      null,
      { isFallback: true, systemKey: 'OTHER_EXPENSES' },
    );
    const salary = await seedCategory('Salario', 'INCOME', null, { systemKey: 'SALARY' });
    const otherIncome = await seedCategory(
      'Otros ingresos',
      'INCOME',
      null,
      { isFallback: true, systemKey: 'OTHER_INCOME' },
    );

    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const models: Record<string, unknown> = {
      Card: cards,
      RecurringCharge: charges,
      CreditPurchase: purchases,
      Transaction: transactions,
      Category: categories,
      Debt: debts,
    };
    const users = {
      schema: new mongoose.Schema({ firebaseUid: String }),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      db: {
        modelNames: () => ['User', ...Object.keys(models)],
        model: (name: string) =>
          name === 'User' ? users : models[name],
      },
    };

    // `DebtSummaryModule` (D4 de 08-card-debt.md) todavía puede no existir: se carga en la ejecución, no al importar el
    // archivo, para que cada prueba que lo necesita falle por separado y con su razón (no el archivo entero).
    const summaryModule = withDebtSummary
      ? [(await import(/* @vite-ignore */ DEBT_SUMMARY_MODULE_PATH)).DebtSummaryModule]
      : [];

    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        CardsModule,
        ...(withDebts || withDebtSummary ? [DebtsModule] : []),
        ...summaryModule,
        CategoriesModule,
        TransactionsModule,
        ReportsModule,
        ...(withSavings ? [SavingsModule] : []),
        // `ErrorsModule` publica `code` y `action`: solo aquí, para no cambiar la forma de los errores de otras suites.
        ...(withBudgets ? [BudgetsModule] : []),
        ...(withBudgets || withErrors ? [ErrorsModule] : []),
      ],
      controllers: [UsersController],
    }, budgets, obligations)
      .overrideProvider(getModelToken(User.name))
      .useValue(users)
      .overrideProvider(getModelToken(Card.name))
      .useValue(cards)
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue(charges)
      // El token usa el nombre de la clase como texto: es el que registran TarjetasModule y CategoriasModule.
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(idempotencyKeys)
      .overrideProvider(getModelToken('Debt'))
      .useValue(debts)
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre (ver arnes-tarjetas.ts).
    await app.listen(0);

    const tokens = app.get(TokenService);
    const http = () => request(app.getHttpServer());
    const send = (
      method: 'get' | 'post' | 'put' | 'patch' | 'delete',
      route: string,
      payload?: unknown,
      { token: who, key, zone }: Options = {},
    ) => {
      let req = http()[method](route);
      if (who !== null) {
        req = req.set(
          'Authorization',
          `Bearer ${who ?? environment.token}`,
        );
      }
      if (key !== undefined)
        req = req.set('Idempotency-Key', key);
      if (zone !== undefined) req = req.set('X-Time-Zone', zone);
      return payload === undefined ? req : req.send(payload as object);
    };
    const query = (text: string) => (text ? `?${text}` : '');

    // Fechas de creación crecientes (un segundo cada una) para que el orden de siembra sea determinista.
    let seconds = 0;
    const stamp = (collection: InMemoryCollection, id: string) => {
      const record = collection.docs.find(
        (doc) => String(doc._id) === id,
      ) as Doc;
      record.createdAt = record.updatedAt = new Date(
        Date.UTC(2026, 10, 1, 10, 0, seconds++),
      );
    };

    Object.assign(environment, {
      app,
      cards,
      charges,
      purchases,
      transactions,
      categories,
      idempotencyKeys,
      debts,
      goals,
      budgets,
      obligations,
      send,
      token: tokens.generate(USER_ID),
      otherToken: tokens.generate(OTHER_USER_ID),
      home,
      food,
      otherExpenses,
      salary,
      otherIncome,
      basePurchase: (changes: Record<string, unknown> = {}) => ({
        description: 'Televisor',
        categoryId: home.id,
        value: 1254700,
        installments: 12,
        firstPayment: '2026-12',
        date: '2026-11-10',
        ...changes,
      }),
      baseCashAdvance: (changes: Record<string, unknown> = {}) => ({
        value: 500000,
        installments: 6,
        firstPayment: '2026-12',
        date: '2026-11-10',
        ...changes,
      }),
      createPurchase: (cardId: string, payload: unknown, options?: Options) =>
        send('post', `/cards/${cardId}/purchases`, payload, options),
      createCashAdvance: (cardId: string, payload: unknown, options?: Options) =>
        send('post', `/cards/${cardId}/cash-advances`, payload, options),
      listPurchases: (cardId: string, text = '', options?: Options) =>
        send(
          'get',
          `/cards/${cardId}/purchases${query(text)}`,
          undefined,
          options,
        ),
      getPurchase: (cardId: string, id: string, options?: Options) =>
        send(
          'get',
          `/cards/${cardId}/purchases/${id}`,
          undefined,
          options,
        ),
      editPurchase: (
        cardId: string,
        id: string,
        payload: unknown,
        options?: Options,
      ) =>
        send(
          'patch',
          `/cards/${cardId}/purchases/${id}`,
          payload,
          options,
        ),
      deletePurchase: (cardId: string, id: string, options?: Options) =>
        send(
          'delete',
          `/cards/${cardId}/purchases/${id}`,
          undefined,
          options,
        ),
      installmentPreview: (cardId: string, text = '', options?: Options) =>
        send(
          'get',
          `/cards/${cardId}/installment-preview${query(text)}`,
          undefined,
          options,
        ),
      projection: (cardId: string, text = '', options?: Options) =>
        send(
          'get',
          `/cards/${cardId}/projection${query(text)}`,
          undefined,
          options,
        ),
      editCharge: (
        cardId: string,
        id: string,
        payload: unknown,
        options?: Options,
      ) =>
        send(
          'patch',
          `/cards/${cardId}/charges/${id}`,
          payload,
          options,
        ),
      createPayment: (cardId: string, payload: unknown, options?: Options) =>
        send('post', `/cards/${cardId}/payments`, payload, options),
      listPayments: (cardId: string, text = '', options?: Options) =>
        send(
          'get',
          `/cards/${cardId}/payments${query(text)}`,
          undefined,
          options,
        ),
      deletePayment: (cardId: string, id: string, options?: Options) =>
        send(
          'delete',
          `/cards/${cardId}/payments/${id}`,
          undefined,
          options,
        ),
      basePayment: (changes: Record<string, unknown> = {}) => ({
        value: 300000,
        date: '2026-12-05',
        paymentMethod: 'TRANSFER',
        description: 'Pago de diciembre',
        ...changes,
      }),
      deleteCharge: (cardId: string, id: string, options?: Options) =>
        send(
          'delete',
          `/cards/${cardId}/charges/${id}`,
          undefined,
          options,
        ),
      editCard: (id: string, payload: unknown, options?: Options) =>
        send('patch', `/cards/${id}`, payload, options),
      deleteCard: (id: string, options?: Options) =>
        send('delete', `/cards/${id}`, undefined, options),
      listTransactions: (options?: Options) =>
        send('get', '/transactions', undefined, options),
      editTransaction: (id: string, payload: unknown, options?: Options) =>
        send('patch', `/transactions/${id}`, payload, options),
      deleteTransaction: (id: string, options?: Options) =>
        send('delete', `/transactions/${id}`, undefined, options),
      deleteCategory: (id: string, options?: Options) =>
        send('delete', `/categories/${id}`, undefined, options),
      period: (text = '', options?: Options) =>
        send(
          'get',
          `/reports/period${query(text)}`,
          undefined,
          options,
        ),
      categoriesReport: (text = '', options?: Options) =>
        send(
          'get',
          `/reports/categories${query(text)}`,
          undefined,
          options,
        ),
      trend: (text = '', options?: Options) =>
        send(
          'get',
          `/reports/trend${query(text)}`,
          undefined,
          options,
        ),
      comparison: (text = '', options?: Options) =>
        send(
          'get',
          `/reports/comparison${query(text)}`,
          undefined,
          options,
        ),
      recommendations: (text = '', options?: Options) =>
        send('get', `/savings/recommendations${query(text)}`, undefined, options),
      seedFixedGoal: (targetValue: number, period: string) =>
        goals.create({
          userId: USER_ID,
          goalType: 'FIXED_AMOUNT',
          targetValue,
          period: new Date(`${period}-01T00:00:00Z`),
        }),
      deleteAccount: (options?: Options) =>
        send('delete', '/users/me', undefined, options),
      todayIs: (iso: string) => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date(iso));
        environment.token = tokens.generate(USER_ID);
        environment.otherToken = tokens.generate(OTHER_USER_ID);
      },
      seedCard: async (
        data: CardData = {},
        userId = USER_ID,
      ) => {
        const {
          name = 'Visa',
          effectiveAnnualRate = 0.2921,
          interestFreeSingleInstallment,
          creditLimit,
          cutoffDay,
          paymentDay,
        } = data;
        const card = await cards.create({
          userId,
          name,
          effectiveAnnualRate,
          ...(interestFreeSingleInstallment === undefined
            ? {}
            : { interestFreeSingleInstallment }),
          ...(creditLimit === undefined ? {} : { creditLimit }),
          ...(cutoffDay === undefined ? {} : { cutoffDay }),
          ...(paymentDay === undefined ? {} : { paymentDay }),
        });
        stamp(cards, card.id);
        return card.id;
      },
      seedCharge: async (
        cardId: string,
        userId = USER_ID,
        data: Doc = {},
      ) => {
        const charge = await charges.create({
          userId,
          cardId,
          description: 'Netflix',
          value: 38900,
          ...data,
        });
        stamp(charges, charge.id);
        return charge.id;
      },
      seedCategory,
      seedPurchase: async (
        cardId: string,
        data: Doc = {},
        userId = USER_ID,
      ) => {
        const purchase = await purchases.create({
          userId,
          cardId,
          categoryId: home._id,
          type: 'PURCHASE',
          description: 'Televisor',
          value: 1254700,
          installments: 12,
          date: day('2026-11-10'),
          firstPayment: day('2026-12-01'),
          appliedEffectiveAnnualRate: 0.2921,
          interestFreeSingleInstallment: false,
          ...data,
        });
        stamp(purchases, purchase.id);
        return purchase.id;
      },
      seedPayment: async (cardId: string, userId = USER_ID) =>
        (
          await transactions.create({
            userId,
            type: 'EXPENSE',
            amount: 500000,
            date: day('2026-11-05'),
            paymentMethod: 'TRANSFER',
            flowType: 'CARD_PAYMENT',
            cardId,
          })
        ).id,
      seedPaymentWith: async (
        cardId: string,
        data: Doc = {},
        userId = USER_ID,
      ) =>
        (
          await transactions.create({
            userId,
            type: 'EXPENSE',
            amount: 300000,
            date: day('2026-12-05'),
            categoryId: null,
            paymentMethod: 'TRANSFER',
            description: 'Pago de diciembre',
            flowType: 'CARD_PAYMENT',
            cardId,
            ...data,
          })
        ).id,
      seedTransaction: async (data: Doc = {}, userId = USER_ID) =>
        (
          await transactions.create({
            userId,
            type: 'EXPENSE',
            amount: 1000,
            date: day('2026-11-03'),
            categoryId: home._id,
            paymentMethod: 'CASH',
            description: 'Mercado',
            flowType: 'REGULAR',
            ...data,
          })
        ).id,
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  return environment;
}
