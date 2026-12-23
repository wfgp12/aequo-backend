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
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../../test/common/helpers.js';
import { InMemoryCharges, InMemoryCards } from '../../test/cards/cards-collections.js';

describe('Tarjetas y cargos fijos: eliminación de la cuenta (RF-04)', () => {
  let app: INestApplication;
  let cards: InMemoryCards;
  let charges: InMemoryCharges;
  let tokenA: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    cards = new InMemoryCards();
    charges = new InMemoryCharges();
    // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
    const collections: Record<string, unknown> = { Card: cards, RecurringCharge: charges };
    const users = {
      schema: new mongoose.Schema({ firebaseUid: String }),
      deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
      db: {
        modelNames: () => ['User', 'Card', 'RecurringCharge'],
        model: (name: string) => (name === 'User' ? users : collections[name]),
      },
    };
    const testingModule = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule],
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
    request(app.getHttpServer()).delete('/users/me').set('Authorization', `Bearer ${tokenA}`);

  it('CA-RF24-38 al eliminar la cuenta se borran todas sus tarjetas y las de otro usuario quedan intactas', async () => {
    await cards.create({ userId: USER_ID, name: 'Visa', effectiveAnnualRate: 0.2921 });
    await cards.create({ userId: USER_ID, name: 'Mastercard', effectiveAnnualRate: 0.3 });
    await cards.create({ userId: OTHER_USER_ID, name: 'Visa', effectiveAnnualRate: 0.25 });

    const response = await deleteAccount();

    expect(response.status).toBe(204);
    expect(cards.docs.map((doc) => String(doc.userId))).toEqual([OTHER_USER_ID]);
    expect(cards.docs[0].effectiveAnnualRate).toBe(0.25);
  });

  it('CA-RF29-38 al eliminar la cuenta se borran todos sus cargos, activos e inactivos, y los de otro usuario quedan intactos', async () => {
    const cardA = new mongoose.Types.ObjectId();
    const cardB = new mongoose.Types.ObjectId();
    await charges.create({ userId: USER_ID, cardId: cardA, description: 'Netflix', value: 38900 });
    await charges.create({
      userId: USER_ID,
      cardId: cardA,
      description: 'Spotify',
      value: 19900,
      active: false,
    });
    await charges.create({ userId: OTHER_USER_ID, cardId: cardB, description: 'Netflix', value: 38900 });

    const response = await deleteAccount();

    expect(response.status).toBe(204);
    expect(charges.docs.map((doc) => String(doc.userId))).toEqual([OTHER_USER_ID]);
    expect(charges.docs[0].value).toBe(38900);
  });
});
