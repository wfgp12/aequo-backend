import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import request from 'supertest';
import { SavingsModule } from '../../src/savings/savings.module.js';
import {
  SavingGoal,
  SavingGoalSchema,
} from '../../src/savings/saving-goal.schema.js';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Category } from '../../src/categories/category.schema.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { User } from '../../src/users/user.schema.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import {
  InMemoryCollection,
  type Doc,
  InMemoryIdempotencyKeys,
} from '../common/in-memory-collection.js';
import {
  InMemoryCategories,
  InMemoryTransactions,
} from './in-memory-collections.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';

/**
 * Arnés de las pruebas de integración del CRUD de metas de ahorro (paquete 4.1.2): la aplicación real de Nest con el
 * guard de sesión real, el ValidationPipe estricto y el interceptor de idempotencia, y MongoDB reemplazado por
 * colecciones en memoria. Vive en test/ (no es producción ni una prueba): lo comparten los archivos *.integration.spec.ts.
 */

export { InMemoryIdempotencyKeys, OTHER_USER_ID, TEST_JWT_SECRET, USER_ID };
export {
  messageStartsWithField,
  messageMentionsField,
} from '../common/helpers.js';

export const MESSAGES = {
  notFound: 'Meta de ahorro no encontrada',
  duplicate: 'Ya existe una meta de ahorro para ese mes',
  withSavings: 'No se puede eliminar una meta que ya tiene ahorro registrado',
};

export const GOAL_KEYS = [
  'actualSavings',
  'createdAt',
  'goalType',
  'id',
  'period',
  'targetValue',
  'updatedAt',
];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Lo que devuelve la API por cada meta; `partial` fija los campos que importan en cada prueba. */
export const expectedGoal = (partial: Record<string, unknown> = {}) => ({
  id: expect.stringMatching(/^[0-9a-f]{24}$/),
  goalType: expect.any(String),
  targetValue: expect.any(Number),
  period: expect.stringMatching(/^\d{4}-\d{2}$/),
  actualSavings: expect.any(Number),
  createdAt: expect.stringMatching(ISO_DATE),
  updatedAt: expect.stringMatching(ISO_DATE),
  ...partial,
});

// ---------------------------------------------------------------------------------------------------------------------
// Colección de metas en memoria
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Colección `savinggoals` en memoria (ver `../common/in-memory-collection.ts`), con su índice único `{ userId, period }`
 * (error E11000, código 11000), que es lo que frena a la segunda de dos peticiones simultáneas.
 */
export class InMemoryGoals extends InMemoryCollection {
  constructor() {
    super(SavingGoalSchema, 'SavingGoal', [
      {
        name: 'userId_1_period_1',
        key: (record: Doc) =>
          `${String(record.userId)}|${(record.period as Date).getTime()}`,
      },
    ]);
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación de prueba y atajos HTTP
// ---------------------------------------------------------------------------------------------------------------------

export interface GoalData {
  goalType?: string;
  targetValue?: number;
  /** `YYYY-MM`. */
  period?: string;
  actualSavings?: number;
}

export interface GoalsEnvironment {
  app: INestApplication;
  goals: InMemoryGoals;
  keys: InMemoryIdempotencyKeys;
  /** Token del usuario A (USER_ID). */
  token: string;
  /** Token del usuario B (OTHER_USER_ID). */
  otherToken: string;
  /** POST /savings/goals. `token: null` = sin sesión. */
  create(
    payload: unknown,
    options?: { token?: string | null; key?: string },
  ): request.Test;
  /** GET /savings/goals con una query opcional (`'from=2026-09'`). */
  list(query?: string, token?: string | null): request.Test;
  get(id: string, token?: string | null): request.Test;
  update(id: string, payload: unknown, token?: string | null): request.Test;
  remove(id: string, token?: string | null): request.Test;
  /** Inserta una meta directo en la base (sin pasar por la API) y devuelve su id. */
  seed(data?: GoalData, userId?: string): Promise<string>;
  /** El documento guardado con ese id, o `undefined` si no existe. */
  saved(id: string): Doc | undefined;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useGoalsEnvironment(): GoalsEnvironment {
  const environment = {} as GoalsEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const goals = new InMemoryGoals();
    const keys = new InMemoryIdempotencyKeys();
    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        SavingsModule,
      ],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(SavingGoal.name))
      .useValue(goals)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(keys)
      // El progreso (4.3.1) lee transacciones: el módulo de ahorro importa el de reportes, que registra estos dos modelos.
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(new InMemoryTransactions())
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue({})
      .overrideProvider(getModelToken(Category.name))
      .useValue(new InMemoryCategories())
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    const app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    // El servidor escucha una sola vez, en un puerto libre. Si no, supertest levanta uno por petición y el primero que
    // termina lo cierra: con peticiones simultáneas, las demás se cortan (ECONNRESET en Linux; en Windows no se nota).
    await app.listen(0);

    const tokens = app.get(TokenService);
    const token = tokens.generate(USER_ID);
    const withSession = (req: request.Test, who: string | null | undefined) =>
      who === null ? req : req.set('Authorization', `Bearer ${who ?? token}`);

    Object.assign(environment, {
      app,
      goals,
      keys,
      token,
      otherToken: tokens.generate(OTHER_USER_ID),
      create: (
        payload: unknown,
        { token: who, key }: { token?: string | null; key?: string } = {},
      ) => {
        const req = withSession(
          request(app.getHttpServer()).post('/savings/goals'),
          who,
        );
        if (key !== undefined) req.set('Idempotency-Key', key);
        return req.send(payload as object);
      },
      list: (query = '', who?: string | null) =>
        withSession(
          request(app.getHttpServer()).get(
            `/savings/goals${query ? `?${query}` : ''}`,
          ),
          who,
        ),
      get: (id: string, who?: string | null) =>
        withSession(
          request(app.getHttpServer()).get(`/savings/goals/${id}`),
          who,
        ),
      update: (id: string, payload: unknown, who?: string | null) =>
        withSession(
          request(app.getHttpServer()).patch(`/savings/goals/${id}`),
          who,
        ).send(payload as object),
      remove: (id: string, who?: string | null) =>
        withSession(
          request(app.getHttpServer()).delete(`/savings/goals/${id}`),
          who,
        ),
      seed: async (data: GoalData = {}, userId = USER_ID) => {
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
      saved: (id: string) =>
        goals.docs.find((record) => String(record._id) === id),
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.unstubAllEnvs();
  });

  return environment;
}
