import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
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
  InMemoryGoals,
  OTHER_USER_ID,
  TEST_JWT_SECRET,
  USER_ID,
  useGoalsEnvironment,
} from '../../test/savings/goals-harness.js';

const ERROR_401 = {
  statusCode: 401,
  message: 'Sesión inválida o vencida',
  error: 'Unauthorized',
};

describe('Metas de ahorro: sesión y datos del usuario (integración)', () => {
  describe('sin sesión válida', () => {
    const environment = useGoalsEnvironment();

    const sessions: Array<[string, () => string | null]> = [
      ['sin el header Authorization', () => null],
      [
        'con un token que no emitió este backend',
        () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa',
      ],
      [
        'con un token vencido',
        () =>
          new JwtService({
            secret: TEST_JWT_SECRET,
            signOptions: { algorithm: 'HS256' },
          }).sign({ sub: USER_ID }, { expiresIn: -10 }),
      ],
    ];

    it.each(sessions)(
      'CA-RF21-63 las cinco rutas responden 401 %s y no cambian nada',
      async (_case, getToken) => {
        const id = await environment.seed({
          targetValue: 20,
          period: '2026-11',
        });
        const token = getToken();
        const newOne = {
          goalType: 'PERCENTAGE',
          targetValue: 30,
          period: '2026-12',
        };

        // En serie: la prueba verifica una ruta tras otra, no la concurrencia.
        const routes = [
          () => environment.create(newOne, { token }),
          () => environment.list('', token),
          () => environment.get(id, token),
          () => environment.update(id, { targetValue: 25 }, token),
          () => environment.remove(id, token),
        ];
        for (const submit of routes) {
          const response = await submit();
          expect(response.status).toBe(401);
          expect(response.body).toEqual(ERROR_401);
        }
        expect(environment.goals.docs).toHaveLength(1);
        expect(environment.saved(id)).toMatchObject({ targetValue: 20 });
      },
    );
  });

  describe('eliminación de la cuenta (RF-04)', () => {
    let app: INestApplication;
    let goals: InMemoryGoals;
    let tokenA: string;

    beforeEach(async () => {
      vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
      goals = new InMemoryGoals();
      // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema (descubre solo los que declaran userId).
      const users = {
        schema: new mongoose.Schema({ firebaseUid: String }),
        deleteOne: vi.fn(async () => ({ deletedCount: 1 })),
        db: {
          modelNames: () => ['User', 'SavingGoal'],
          model: (name: string) => (name === 'User' ? users : goals),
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
      const tokens = app.get(TokenService);
      tokenA = tokens.generate(USER_ID);
    });

    afterEach(async () => {
      await app?.close();
      vi.unstubAllEnvs();
    });

    it('CA-RF21-64 al eliminar la cuenta se borran todas sus metas, también las que tienen ahorro registrado, y las de otro usuario quedan intactas', async () => {
      await goals.create({
        userId: USER_ID,
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-10-01',
        actualSavings: 0,
      });
      await goals.create({
        userId: USER_ID,
        goalType: 'FIXED_AMOUNT',
        targetValue: 300000,
        period: '2026-11-01',
        actualSavings: 150000,
      });
      await goals.create({
        userId: OTHER_USER_ID,
        goalType: 'PERCENTAGE',
        targetValue: 15,
        period: '2026-11-01',
        actualSavings: 5000,
      });

      const response = await request(app.getHttpServer())
        .delete('/users/me')
        .set('Authorization', `Bearer ${tokenA}`);

      expect(response.status).toBe(204);
      expect(goals.docs.map((doc) => String(doc.userId))).toEqual([
        OTHER_USER_ID,
      ]);
      expect(goals.docs[0].targetValue).toBe(15);
    });
  });
});
