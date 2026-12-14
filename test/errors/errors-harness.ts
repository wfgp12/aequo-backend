import { STATUS_CODES } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Card } from '../../src/cards/card.schema.js';
import { CardsModule } from '../../src/cards/cards.module.js';
import { RecurringCharge } from '../../src/cards/recurring-charge.schema.js';
import { CategoriesModule } from '../../src/categories/categories.module.js';
import { Category } from '../../src/categories/category.schema.js';
import { ErrorsModule } from '../../src/common/errors.module.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { DebtsModule } from '../../src/debts/debts.module.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { SavingGoal } from '../../src/savings/saving-goal.schema.js';
import { SavingsModule } from '../../src/savings/savings.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { UsersController } from '../../src/users/users.controller.js';
import { InMemoryDebts } from '../debts/debts-harness.js';
import { InMemoryGoals } from '../savings/goals-harness.js';
import { InMemoryCards, InMemoryCharges } from '../cards/cards-collections.js';
import { InMemoryPurchases, RealInMemoryCategories, RealInMemoryTransactions } from '../cards/purchases-collections.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import { type Doc, type InMemoryCollection, InMemoryIdempotencyKeys } from '../common/in-memory-collection.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';

/**
 * Arnés de las pruebas del formato de errores (paquete 8.3.8): la aplicación real de Nest con todos los módulos de la
 * API, `ErrorsModule`, el guard de sesión, el ValidationPipe estricto y el interceptor de idempotencia, y MongoDB y
 * Firebase reemplazados. Los arneses de cada módulo siguen sin `ErrorsModule` (decisión D7). Vive en test/.
 */

export { OTHER_USER_ID, USER_ID };
export { type Doc, duplicateKeyError } from '../common/in-memory-collection.js';

const ObjectId = mongoose.Types.ObjectId;

/** El cuerpo completo que debe tener un error: sin `action`, la propiedad no aparece. */
export const errorBody = (statusCode: number, message: unknown, code: string, action?: string) => ({
  statusCode,
  error: STATUS_CODES[statusCode],
  message,
  code,
  ...(action === undefined ? {} : { action }),
});

export const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

export type Method = 'get' | 'post' | 'patch' | 'delete';

export interface RequestOptions {
  /** `null` = sin sesión; `undefined` = el usuario A. */
  token?: string | null;
  headers?: Record<string, string>;
}

export interface ErrorsEnvironment {
  app: INestApplication;
  categories: RealInMemoryCategories;
  transactions: RealInMemoryTransactions;
  purchases: InMemoryPurchases;
  cards: InMemoryCards;
  charges: InMemoryCharges;
  goals: InMemoryGoals;
  debts: InMemoryDebts;
  idempotencyKeys: InMemoryIdempotencyKeys;
  verifyIdToken: ReturnType<typeof vi.fn>;
  /** Categoría general «Hogar» (egresos). */
  home: Doc;
  token: string;
  /** Un token del usuario A que ya venció. */
  expiredToken(): string;
  /** Una petición HTTP; `body` como texto se envía tal cual (con el `Content-Type` que pongan las cabeceras). */
  send(method: Method, path: string, body?: unknown, options?: RequestOptions): request.Test;
  /** Inserta un documento directo en la base (del usuario A salvo que `data.userId` diga otra cosa). */
  seed(collection: InMemoryCollection, data: Doc): Promise<string>;
  seedCard(data?: Doc): Promise<string>;
  seedCategory(name: string, data?: Doc): Promise<string>;
  seedTransaction(data?: Doc): Promise<string>;
  seedPurchase(cardId: string, data?: Doc): Promise<string>;
  seedDebt(data?: Doc): Promise<string>;
  /** Un préstamo ($500.000) de la deuda, como lo guarda el POST. */
  seedLoan(debtId: string, data?: Doc): Promise<string>;
  /** Copia de todas las colecciones sin marcas de tiempo, para comprobar que los datos no cambian. */
  snapshot(): unknown;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useErrorsEnvironment(): ErrorsEnvironment {
  const environment = {} as ErrorsEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const categories = new RealInMemoryCategories();
    const transactions = new RealInMemoryTransactions();
    const purchases = new InMemoryPurchases();
    const cards = new InMemoryCards();
    const charges = new InMemoryCharges();
    const goals = new InMemoryGoals();
    const debts = new InMemoryDebts();
    const idempotencyKeys = new InMemoryIdempotencyKeys();
    const verifyIdToken = vi.fn();

    const seed = async (collection: InMemoryCollection, data: Doc) =>
      (await collection.create({ userId: new ObjectId(USER_ID), ...data })).id;
    const seedCategory = (name: string, data: Doc = {}) =>
      seed(categories, { name, type: 'EXPENSE', isDefault: false, isFallback: false, ...data });
    const general = { userId: null, isDefault: true };
    // Con las generales ya sembradas, la siembra del arranque no agrega otras.
    const homeId = await seedCategory('Hogar', { ...general, systemKey: 'HOME' });
    await seedCategory('Otros egresos', { ...general, isFallback: true, systemKey: 'OTHER_EXPENSES' });
    await seedCategory('Otros ingresos', { ...general, type: 'INCOME', isFallback: true, systemKey: 'OTHER_INCOME' });
    const home: Doc = { _id: new ObjectId(homeId), id: homeId };

    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        ErrorsModule,
        AuthModule,
        CategoriesModule,
        TransactionsModule,
        ReportsModule,
        SavingsModule,
        CardsModule,
        DebtsModule,
      ],
      controllers: [UsersController],
    })
      // Ningún usuario guardado: `GET /users/me` es el de un usuario que ya no existe.
      .overrideProvider(getModelToken(User.name))
      .useValue({ findById: async () => null })
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Card.name))
      .useValue(cards)
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue(charges)
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(getModelToken('Debt'))
      .useValue(debts)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(idempotencyKeys)
      .overrideProvider(FIREBASE_AUTH)
      .useValue({ verifyIdToken })
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre (ver el arnés de tarjetas).
    await app.listen(0);

    const token = app.get(TokenService).generate(USER_ID);
    const seedTransaction = (data: Doc = {}) =>
      seed(transactions, {
        type: 'EXPENSE',
        amount: 1000,
        date: day('2026-11-03'),
        categoryId: home._id,
        paymentMethod: 'CASH',
        flowType: 'REGULAR',
        ...data,
      });
    const withoutTimestamps = ({ createdAt: _created, updatedAt: _updated, ...rest }: Doc) => rest;

    Object.assign(environment, {
      app,
      categories,
      transactions,
      purchases,
      cards,
      charges,
      goals,
      debts,
      idempotencyKeys,
      verifyIdToken,
      home,
      token,
      expiredToken: () => app.get(JwtService).sign({ sub: USER_ID }, { expiresIn: -60 }),
      send: (method: Method, path: string, body?: unknown, { token: who, headers }: RequestOptions = {}) => {
        let req = request(app.getHttpServer())[method](path);
        if (who !== null) req = req.set('Authorization', `Bearer ${who ?? token}`);
        if (headers) req = req.set(headers);
        return body === undefined ? req : req.send(body as object);
      },
      seed,
      seedCategory,
      seedCard: (data: Doc = {}) => seed(cards, { name: 'Visa', effectiveAnnualRate: 0.2921, ...data }),
      seedTransaction,
      seedPurchase: (cardId: string, data: Doc = {}) =>
        seed(purchases, {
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
        }),
      seedDebt: (data: Doc = {}) => seed(debts, { creditor: 'Juan Pérez', ...data }),
      seedLoan: (debtId: string, data: Doc = {}) =>
        seedTransaction({
          type: 'INCOME',
          amount: 500000,
          categoryId: null,
          flowType: 'BORROWED_MONEY',
          debtId: new ObjectId(debtId),
          ...data,
        }),
      snapshot: () =>
        JSON.parse(
          JSON.stringify(
            [categories, transactions, purchases, cards, charges, goals, debts].map((collection) =>
              collection.docs.map(withoutTimestamps),
            ),
          ),
        ),
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  return environment;
}
