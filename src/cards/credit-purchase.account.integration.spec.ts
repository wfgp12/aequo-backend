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
import { InMemoryPurchases } from '../../test/cards/purchases-collections.js';

// Paquete 5.2.1 (RF-26, RF-28): las compras con tarjeta y los avances se borran al eliminar la cuenta (RF-04).
describe('Compras con tarjeta: eliminación de la cuenta (RF-04)', () => {
  let app: INestApplication;
  let purchases: InMemoryPurchases;
  let tokenA: string;

  const purchase = (
    userId: string,
    changes: Record<string, unknown> = {},
  ) => ({
    userId,
    cardId: new mongoose.Types.ObjectId(),
    categoryId: new mongoose.Types.ObjectId(),
    description: 'Televisor',
    value: 1254700,
    installments: 12,
    date: new Date('2026-11-10T15:00:00.000Z'),
    firstPayment: new Date('2026-12-01T00:00:00.000Z'),
    appliedEffectiveAnnualRate: 0.2921,
    interestFreeSingleInstallment: false,
    ...changes,
  });

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    purchases = new InMemoryPurchases();
    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const users = {
      schema: new mongoose.Schema({ firebaseUid: String }),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      db: {
        modelNames: () => ['User', 'CreditPurchase'],
        model: (name: string) => (name === 'User' ? users : purchases),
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

  it('CA-RF26-31 al eliminar la cuenta se borran todas sus compras y avances y las de otro usuario quedan intactas', async () => {
    await purchases.create(purchase(USER_ID));
    await purchases.create(
      purchase(USER_ID, {
        type: 'CASH_ADVANCE',
        description: 'Avance en efectivo',
        value: 500000,
        installments: 6,
      }),
    );
    await purchases.create(purchase(OTHER_USER_ID));
    await purchases.create(
      purchase(OTHER_USER_ID, { type: 'CASH_ADVANCE', value: 200000, installments: 3 }),
    );

    const response = await request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(response.status).toBe(204);
    expect(purchases.docs.map((doc) => String(doc.userId))).toEqual([
      OTHER_USER_ID,
      OTHER_USER_ID,
    ]);
    expect(
      purchases.docs.map((doc) => doc.value as number).sort((a, b) => a - b),
    ).toEqual([200000, 1254700]);
  });
});
