import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { CardsModule } from '../../src/cards/cards.module.js';
import { Card } from '../../src/cards/card.schema.js';
import { RecurringCharge } from '../../src/cards/recurring-charge.schema.js';
import { CategoriesModule } from '../../src/categories/categories.module.js';
import { Category } from '../../src/categories/category.schema.js';
import { ErrorsModule } from '../../src/common/errors.module.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { DebtsModule } from '../../src/debts/debts.module.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { ReportsModule } from '../../src/reports/reports.module.js';
import { SavingGoal, SavingGoalSchema } from '../../src/savings/saving-goal.schema.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { TransactionsModule } from '../../src/transactions/transactions.module.js';
import { User } from '../../src/users/user.schema.js';
import { UsersModule } from '../../src/users/users.module.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';
import { InMemoryCards, InMemoryCharges } from '../cards/cards-collections.js';
import { InMemoryPurchases, RealInMemoryCategories, RealInMemoryTransactions } from '../cards/purchases-collections.js';
import { TEST_JWT_SECRET } from '../common/helpers.js';
import { type Doc, InMemoryCollection, InMemoryIdempotencyKeys } from '../common/in-memory-collection.js';
import { InMemoryDebts } from '../debts/debts-harness.js';

/**
 * Arnés de las pruebas del perfil del usuario (paquete 108, `criteria/10-profile-transaction-count.md`): la aplicación
 * real de Nest con el guard de sesión real, `AuthModule` y `UsersModule` reales (como los monta `AppModule`), el
 * ValidationPipe estricto y MongoDB reemplazado por colecciones en memoria sobre los esquemas reales. Los usuarios se
 * crean con el login de verdad (`POST /auth/login`, con Firebase simulado), así que el JWT, el `id` y `memberSince` son
 * los que daría la API. Monta además transacciones, deudas y tarjetas: de ahí salen los movimientos que se cuentan. No
 * ofrece una conexión de MongoDB. Vive en test/ (no es producción).
 */

const ObjectId = mongoose.Types.ObjectId;

/** Fecha de calendario `YYYY-MM-DD` como se guarda: medianoche UTC. */
export const day = (text: string) => new Date(`${text}T00:00:00.000Z`);

/** Colección `users` en memoria: lo que usa `AuthService` (upsert por UID de Firebase, `findById`, borrar) y el descubrimiento de colecciones de `deleteAccount`. */
class InMemoryUsers {
  readonly docs = new Map<string, Doc>();
  private counter = 0;
  readonly schema = new mongoose.Schema({ firebaseUid: String });
  readonly db: { modelNames: () => string[]; model: (name: string) => unknown };

  constructor(models: Record<string, unknown>) {
    this.db = {
      modelNames: () => ['User', ...Object.keys(models)],
      model: (name: string) => (name === 'User' ? this : models[name]),
    };
  }

  async findById(id: string) {
    return [...this.docs.values()].find((doc) => doc.id === id) ?? null;
  }

  async deleteOne({ _id }: { _id: string }) {
    for (const [uid, doc] of this.docs) {
      if (doc.id === _id) this.docs.delete(uid);
    }
  }

  findOneAndUpdate(filter: { firebaseUid: string }, update: { $setOnInsert: Doc }) {
    return {
      orFail: async () => {
        if (!this.docs.has(filter.firebaseUid)) {
          const id = String(++this.counter).padStart(24, '0');
          this.docs.set(filter.firebaseUid, {
            id,
            firebaseUid: filter.firebaseUid,
            ...update.$setOnInsert,
            createdAt: new Date(),
          });
        }
        return this.docs.get(filter.firebaseUid);
      },
    };
  }
}

export interface Person {
  /** `id` del usuario tal como lo devolvió el login. */
  id: string;
  /** `user` de la respuesta del login. */
  user: Record<string, unknown>;
  /** `accessToken` de la sesión. */
  token: string;
}

export interface ProfileEnvironment {
  app: INestApplication;
  transactions: RealInMemoryTransactions;
  purchases: InMemoryPurchases;
  /** Categorías generales sembradas. */
  home: Doc;
  salary: Doc;
  /** `POST /auth/login` de la persona con ese UID de Firebase (la primera vez crea la cuenta). Devuelve la respuesta HTTP. */
  loginResponse(uid: string, identity?: { email?: string; name?: string; picture?: string }): Promise<request.Response>;
  /** Como `loginResponse`, pero devuelve lo que hace falta de la sesión. */
  login(uid: string, identity?: { email?: string; name?: string; picture?: string }): Promise<Person>;
  /** Una petición cualquiera con la sesión de `who` (`null` = sin sesión). */
  send(
    method: 'get' | 'post' | 'patch' | 'delete',
    route: string,
    who: Person | string | null,
    body?: unknown,
  ): request.Test;
  /** `GET /users/me`. */
  profile(who: Person | string | null): request.Test;
  /** Un token vencido de esa persona. */
  expiredToken(who: Person): string;
  /** Registra por la API un ingreso o un egreso de esa persona (`POST /transactions`) y devuelve el id. */
  registerTransaction(who: Person, changes?: Record<string, unknown>): Promise<string>;
  /** Siembra directo en la base una transacción de esa persona (un egreso ordinario de $1.000) y devuelve su id. Las fechas de creación van en orden. */
  seedTransaction(who: Person, changes?: Doc): Promise<string>;
  /** `POST /cards` y devuelve el id de la tarjeta. */
  registerCard(who: Person, name?: string): Promise<string>;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useProfileEnvironment(): ProfileEnvironment {
  const environment = {} as ProfileEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const transactions = new RealInMemoryTransactions();
    const categories = new RealInMemoryCategories();
    const purchases = new InMemoryPurchases();
    const cards = new InMemoryCards();
    const charges = new InMemoryCharges();
    const debts = new InMemoryDebts();
    const goals = new InMemoryCollection(SavingGoalSchema, 'SavingGoal');
    const idempotencyKeys = new InMemoryIdempotencyKeys();
    const verifyIdToken = vi.fn();

    // Las generales se siembran antes de arrancar la app: así la siembra del arranque no agrega otras.
    const seedCategory = (name: string, type: 'EXPENSE' | 'INCOME', extra: Doc) =>
      categories.create({ userId: null, name, type, isDefault: true, isFallback: false, ...extra });
    const home = await seedCategory('Hogar', 'EXPENSE', { systemKey: 'HOME' });
    await seedCategory('Otros egresos', 'EXPENSE', { isFallback: true, systemKey: 'OTHER_EXPENSES' });
    const salary = await seedCategory('Salario', 'INCOME', { systemKey: 'SALARY' });
    await seedCategory('Otros ingresos', 'INCOME', { isFallback: true, systemKey: 'OTHER_INCOME' });

    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const users = new InMemoryUsers({
      Transaction: transactions,
      Category: categories,
      CreditPurchase: purchases,
      Card: cards,
      RecurringCharge: charges,
      Debt: debts,
    });

    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        // Publica `code` en los errores (INVALID_SESSION, INTERNAL_ERROR).
        ErrorsModule,
        AuthModule,
        UsersModule,
        CategoriesModule,
        TransactionsModule,
        ReportsModule,
        DebtsModule,
        CardsModule,
      ],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue(users)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Card.name))
      .useValue(cards)
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue(charges)
      .overrideProvider(getModelToken('Debt'))
      .useValue(debts)
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(idempotencyKeys)
      .overrideProvider(FIREBASE_AUTH)
      .useValue({ verifyIdToken })
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre (ver el arnés de tarjetas).
    await app.listen(0);

    const http = () => request(app.getHttpServer());
    const tokenOf = (who: Person | string) => (typeof who === 'string' ? who : who.token);
    const send = (
      method: 'get' | 'post' | 'patch' | 'delete',
      route: string,
      who: Person | string | null,
      body?: unknown,
    ) => {
      let req = http()[method](route);
      if (who !== null) req = req.set('Authorization', `Bearer ${tokenOf(who)}`);
      return body === undefined ? req : req.send(body as object);
    };
    const loginResponse = (uid: string, identity: { email?: string; name?: string; picture?: string } = {}) => {
      verifyIdToken.mockResolvedValue({
        uid,
        email: identity.email ?? `${uid}@gmail.com`,
        name: identity.name ?? uid,
        ...(identity.picture ? { picture: identity.picture } : {}),
      });
      return http().post('/auth/login').send({ idToken: `token-de-${uid}` });
    };

    // Fechas de creación crecientes (un segundo cada una) para que el orden de siembra sea determinista.
    let seconds = 0;

    Object.assign(environment, {
      app,
      transactions,
      purchases,
      home,
      salary,
      loginResponse,
      login: async (uid: string, identity?: { email?: string; name?: string; picture?: string }) => {
        const { status, body } = await loginResponse(uid, identity);
        expect(status).toBe(200);
        return { id: body.user.id, user: body.user, token: body.accessToken } satisfies Person;
      },
      send,
      profile: (who: Person | string | null) => send('get', '/users/me', who),
      expiredToken: (who: Person) => app.get(JwtService).sign({ sub: who.id }, { expiresIn: -60 }),
      registerTransaction: async (who: Person, changes: Record<string, unknown> = {}) => {
        const response = await send('post', '/transactions', who, {
          type: 'EXPENSE',
          amount: 50000,
          date: '2026-12-10',
          categoryId: home.id,
          paymentMethod: 'CASH',
          ...changes,
        });
        expect(response.status, JSON.stringify(response.body)).toBe(201);
        return response.body.id as string;
      },
      seedTransaction: async (who: Person, changes: Doc = {}) => {
        const created = await transactions.create({
          userId: new ObjectId(who.id),
          type: 'EXPENSE',
          amount: 1000,
          date: day('2026-11-03'),
          paymentMethod: 'CASH',
          flowType: 'REGULAR',
          ...changes,
        });
        const record = transactions.docs.find((doc) => String(doc._id) === created.id) as Doc;
        record.createdAt = record.updatedAt = new Date(Date.UTC(2026, 10, 1, 10, 0, seconds++));
        return created.id;
      },
      registerCard: async (who: Person, name = 'Visa') => {
        const response = await send('post', '/cards', who, { name, effectiveAnnualRate: 0.2921 });
        expect(response.status, JSON.stringify(response.body)).toBe(201);
        return response.body.id as string;
      },
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  return environment;
}
