import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { TokenService } from '../auth/token.service.js';
import { createValidationPipe } from '../common/validation-pipe.js';
import { User } from '../users/user.schema.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { RealInMemoryTransactions } from '../../test/cards/purchases-collections.js';
import { UsersController } from '../users/users.controller.js';
import {
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
} from '../../test/common/helpers.js';
import { InMemoryCollection } from '../../test/common/in-memory-collection.js';
import { BudgetSchema } from './budget.schema.js';
import { FixedObligationSchema } from './fixed-obligation.schema.js';

// Paquete 7.1.1 (RF-39, RF-40): presupuestos y obligaciones se borran al eliminar la cuenta (RF-04).
describe('Presupuesto: eliminación de la cuenta (RF-04)', () => {
  let app: INestApplication;
  let collections: Record<string, InMemoryCollection>;
  let tokenA: string;
  const categoryId = new mongoose.Types.ObjectId();

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    collections = {
      Budget: new InMemoryCollection(BudgetSchema, 'Budget'),
      FixedObligation: new InMemoryCollection(
        FixedObligationSchema,
        'FixedObligation',
      ),
    };
    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const users = {
      schema: new mongoose.Schema({ firebaseUid: String }),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      db: {
        modelNames: () => ['User', ...Object.keys(collections)],
        model: (name: string) => (name === 'User' ? users : collections[name]),
      },
    };
    const testingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
      ],
      controllers: [UsersController],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue(users)
      // El perfil cuenta las transacciones del usuario (paquete 108): `AuthModule` registra su modelo.
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(new RealInMemoryTransactions())
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    tokenA = app.get(TokenService).generate(USER_ID);
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  const deleteAccount = () =>
    request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${tokenA}`);
  const owners = (collection: InMemoryCollection) =>
    collection.docs.map((doc) => String(doc.userId));

  it('CA-RF39-14 al eliminar la cuenta se borran sus presupuestos y los de otro usuario quedan intactos', async () => {
    const budgets = collections.Budget;
    const data = { categoryId, amount: 600000 };
    await budgets.create({ ...data, userId: USER_ID, period: '2026-11' });
    await budgets.create({ ...data, userId: USER_ID, period: '2026-12' });
    await budgets.create({ ...data, userId: OTHER_USER_ID, period: '2026-12' });

    const response = await deleteAccount();

    expect(response.status).toBe(204);
    expect(owners(budgets)).toEqual([OTHER_USER_ID]);
  });

  it('CA-RF40-24 al eliminar la cuenta se borran sus obligaciones, pendientes y pagadas, y las de otro usuario quedan intactas', async () => {
    const obligations = collections.FixedObligation;
    const data = {
      categoryId,
      period: '2026-12',
      description: 'Arriendo',
      budgetedAmount: 1200000,
    };
    await obligations.create({ ...data, userId: USER_ID });
    await obligations.create({
      ...data,
      userId: USER_ID,
      paid: true,
      transactionId: new mongoose.Types.ObjectId(),
    });
    await obligations.create({ ...data, userId: OTHER_USER_ID });

    const response = await deleteAccount();

    expect(response.status).toBe(204);
    expect(owners(obligations)).toEqual([OTHER_USER_ID]);
  });
});
