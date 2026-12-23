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
import { DebtSchema } from './debt.schema.js';

// Paquete 6.1.1 (RF-34): las deudas se borran al eliminar la cuenta (RF-04).
describe('Deudas: eliminación de la cuenta (RF-04)', () => {
  let app: INestApplication;
  let debts: InMemoryCollection;
  let tokenA: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    debts = new InMemoryCollection(DebtSchema, 'Debt');
    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const users = {
      schema: new mongoose.Schema({ firebaseUid: String }),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      db: {
        modelNames: () => ['User', 'Debt'],
        model: (name: string) => (name === 'User' ? users : debts),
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

  it('CA-RF34-13 al eliminar la cuenta se borran sus deudas, activas y saldadas, y las de otro usuario quedan intactas', async () => {
    await debts.create({ userId: USER_ID, creditor: 'Juan Pérez' });
    await debts.create({
      userId: USER_ID,
      creditor: 'Ana Gómez',
      settled: true,
    });
    await debts.create({ userId: OTHER_USER_ID, creditor: 'Juan Pérez' });

    const response = await request(app.getHttpServer())
      .delete('/users/me')
      .set('Authorization', `Bearer ${tokenA}`);

    expect(response.status).toBe(204);
    expect(debts.docs.map((doc) => String(doc.userId))).toEqual([
      OTHER_USER_ID,
    ]);
  });
});
