import { Controller, Get, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createValidationPipe } from '../common/validation-pipe.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { User } from '../users/user.schema.js';
import { RealInMemoryTransactions } from '../../test/cards/purchases-collections.js';
import { AuthModule } from './auth.module.js';
import { UsersController } from '../users/users.controller.js';
import { CurrentUser } from './decorators.js';
import { FIREBASE_AUTH } from './firebase-auth.provider.js';

/** Colección en memoria con la semántica de upsert que usa AuthService ($setOnInsert por firebaseUid). */
class InMemoryUsers {
  readonly docs = new Map<string, Record<string, unknown>>();
  /** Datos financieros de ejemplo: una colección que referencia al usuario con `userId`. */
  transactions: Array<{ userId: string; value: number }> = [];
  private counter = 0;

  // Lo que deleteAccount necesita de la conexión: los modelos registrados y su esquema.
  readonly schema = new mongoose.Schema({ firebaseUid: String });
  readonly db = {
    modelNames: () => ['User', 'Transaction'],
    model: (name: string) =>
      name === 'User'
        ? this
        : {
            schema: new mongoose.Schema({ userId: mongoose.Schema.Types.ObjectId }),
            deleteMany: async ({ userId }: { userId: string }) => {
              this.transactions = this.transactions.filter((t) => t.userId !== userId);
            },
          },
  };

  async deleteOne({ _id }: { _id: string }) {
    for (const [uid, doc] of this.docs) {
      if (doc.id === _id) {
        this.docs.delete(uid);
      }
    }
  }

  async findById(id: string) {
    return [...this.docs.values()].find((doc) => doc.id === id) ?? null;
  }

  findOneAndUpdate(
    filter: { firebaseUid: string },
    update: { $setOnInsert: Record<string, unknown> },
  ) {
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

const firebaseError = (code: string) => Object.assign(new Error(code), { code });

// Ruta protegida de prueba: el guard global lo aporta AuthModule, no este controlador.
@Controller('test')
class ProtectedController {
  @Get('protected')
  protectedRoute(@CurrentUser() userId: string) {
    return { userId };
  }
}

describe('Flujo de login (integración: AuthModule real, Firebase y MongoDB simulados)', () => {
  let app: INestApplication;
  let users: InMemoryUsers;
  const verifyIdToken = vi.fn();

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', 'secreto-solo-para-pruebas');
    verifyIdToken.mockReset();
    users = new InMemoryUsers();

    const testingModule = await Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule],
      controllers: [ProtectedController, UsersController],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue(users)
      // El perfil cuenta las transacciones del usuario (paquete 108): aquí, ninguna. Sin módulo que registre el modelo, no hace nada.
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(new RealInMemoryTransactions())
      .overrideProvider(FIREBASE_AUTH)
      .useValue({ verifyIdToken })
      .compile();

    app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  const login = (body: unknown) =>
    request(app.getHttpServer()).post('/auth/login').send(body as object);

  describe('sesión de punta a punta: login y luego una ruta protegida', () => {
    it('el accessToken del login abre una ruta protegida con el id del mismo usuario', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-1', email: 'wilhen@gmail.com', name: 'Wilhen' });

      const { body } = await login({ idToken: 'token-valido' });
      const response = await request(app.getHttpServer())
        .get('/test/protected')
        .set('Authorization', `Bearer ${body.accessToken}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ userId: body.user.id });
    });

    it('la ruta protegida responde 401 sin token y con un token que no emitió este backend', async () => {
      const withoutToken = await request(app.getHttpServer()).get('/test/protected');
      const foreign = await request(app.getHttpServer())
        .get('/test/protected')
        .set('Authorization', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa');

      for (const response of [withoutToken, foreign]) {
        expect(response.status).toBe(401);
        expect(response.body.message).toBe('Sesión inválida o vencida');
      }
    });

    it('el ID Token de Firebase no sirve como sesión en una ruta protegida', async () => {
      const response = await request(app.getHttpServer())
        .get('/test/protected')
        .set('Authorization', 'Bearer token-de-firebase');

      expect(response.status).toBe(401);
      expect(verifyIdToken).not.toHaveBeenCalled();
    });
  });

  describe('GET /users/me: perfil del usuario autenticado', () => {
    const profile = (authorization?: string) => {
      const req = request(app.getHttpServer()).get('/users/me');
      return authorization ? req.set('Authorization', authorization) : req;
    };

    it('con el accessToken del login devuelve el perfil de ese usuario y solo ese', async () => {
      verifyIdToken.mockResolvedValueOnce({ uid: 'uid-1', email: 'ana@gmail.com', name: 'Ana', picture: 'https://foto/ana.png' });
      verifyIdToken.mockResolvedValueOnce({ uid: 'uid-2', email: 'luis@gmail.com', name: 'Luis' });
      const ana = (await login({ idToken: 'a' })).body;
      const luis = (await login({ idToken: 'b' })).body;

      const anaProfile = await profile(`Bearer ${ana.accessToken}`);
      const luisProfile = await profile(`Bearer ${luis.accessToken}`);

      expect(anaProfile.status).toBe(200);
      expect(anaProfile.body).toEqual({ id: ana.user.id, name: 'Ana', email: 'ana@gmail.com', photoUrl: 'https://foto/ana.png', memberSince: expect.any(String), transactionCount: 0 });
      expect(luisProfile.body).toEqual({ id: luis.user.id, name: 'Luis', email: 'luis@gmail.com', photoUrl: null, memberSince: expect.any(String), transactionCount: 0 });
    });

    it('memberSince es la fecha de creación de la cuenta (ISO 8601) y no cambia en logins posteriores', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-1', email: 'ana@gmail.com', name: 'Ana' });
      const first = (await login({ idToken: 'a' })).body;
      const second = (await login({ idToken: 'b' })).body;

      const inProfile = (await profile(`Bearer ${second.accessToken}`)).body;

      expect(first.user.memberSince).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      expect(second.user.memberSince).toBe(first.user.memberSince);
      expect(inProfile.memberSince).toBe(first.user.memberSince);
    });

    it('no expone el UID de Firebase ni campos internos', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-secreto', email: 'ana@gmail.com', name: 'Ana' });
      const { body } = await login({ idToken: 'a' });

      const response = await profile(`Bearer ${body.accessToken}`);

      expect(Object.keys(response.body).sort()).toEqual(['email', 'id', 'memberSince', 'name', 'photoUrl', 'transactionCount']);
      expect(JSON.stringify(response.body)).not.toContain('uid-secreto');
    });

    it.each([
      ['sin token', undefined],
      ['con un token que no emitió este backend', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa'],
    ])('responde 401 %s', async (_case, authorization) => {
      const response = await profile(authorization);

      expect(response.status).toBe(401);
      expect(response.body).toEqual({ statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' });
    });

    it('responde 401 si el JWT es válido pero el usuario ya no existe', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-1', email: 'ana@gmail.com', name: 'Ana' });
      const { body } = await login({ idToken: 'a' });
      users.docs.clear();

      const response = await profile(`Bearer ${body.accessToken}`);

      expect(response.status).toBe(401);
      expect(response.body.message).toBe('Sesión inválida o vencida');
    });
  });

  describe('DELETE /users/me: eliminación de cuenta', () => {
    const signIn = async (uid: string, name: string) => {
      verifyIdToken.mockResolvedValueOnce({ uid, email: `${uid}@gmail.com`, name });
      return (await login({ idToken: uid })).body;
    };
    const deleteAccount = (accessToken?: string) => {
      const req = request(app.getHttpServer()).delete('/users/me');
      return accessToken ? req.set('Authorization', `Bearer ${accessToken}`) : req;
    };
    const profile = (accessToken: string) =>
      request(app.getHttpServer()).get('/users/me').set('Authorization', `Bearer ${accessToken}`);

    it('elimina al usuario y todos sus datos, sin tocar los de nadie más', async () => {
      const ana = await signIn('ana', 'Ana');
      const luis = await signIn('luis', 'Luis');
      users.transactions.push(
        { userId: ana.user.id, value: 10 },
        { userId: ana.user.id, value: 20 },
        { userId: luis.user.id, value: 30 },
      );

      const response = await deleteAccount(ana.accessToken);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect([...users.docs.values()].map((d) => d.id)).toEqual([luis.user.id]);
      expect(users.transactions).toEqual([{ userId: luis.user.id, value: 30 }]);
      expect((await profile(luis.accessToken)).status).toBe(200);
    });

    it('tras eliminarla, el JWT deja de ser una sesión válida', async () => {
      const ana = await signIn('ana', 'Ana');
      await deleteAccount(ana.accessToken).expect(204);

      const response = await profile(ana.accessToken);

      expect(response.status).toBe(401);
      expect(response.body.message).toBe('Sesión inválida o vencida');
    });

    it('sin sesión responde 401 y no elimina nada', async () => {
      const ana = await signIn('ana', 'Ana');
      users.transactions.push({ userId: ana.user.id, value: 10 });

      const response = await deleteAccount();

      expect(response.status).toBe(401);
      expect(users.docs.size).toBe(1);
      expect(users.transactions).toHaveLength(1);
    });

    it('es idempotente: repetir la petición con la cuenta ya eliminada también responde 204', async () => {
      const ana = await signIn('ana', 'Ana');
      await deleteAccount(ana.accessToken).expect(204);

      await deleteAccount(ana.accessToken).expect(204);
    });

    it('si el usuario vuelve a iniciar sesión se crea una cuenta nueva y vacía, no la anterior', async () => {
      const before = await signIn('ana', 'Ana');
      users.transactions.push({ userId: before.user.id, value: 10 });
      await deleteAccount(before.accessToken).expect(204);

      const after = await signIn('ana', 'Ana');

      expect(after.user.id).not.toBe(before.user.id);
      expect(users.transactions).toEqual([]);
    });
  });

  describe('flujo exitoso', () => {
    it('crea al usuario en el primer login y devuelve un JWT propio válido por 24 h', async () => {
      verifyIdToken.mockResolvedValue({
        uid: 'uid-1',
        email: 'wilhen@gmail.com',
        name: 'Wilhen',
        picture: 'https://foto/1.png',
      });

      const { body, status } = await login({ idToken: 'token-valido' });

      expect(status).toBe(200);
      expect(verifyIdToken).toHaveBeenCalledWith('token-valido', true);
      expect(body.expiresIn).toBe(86400);
      expect(body.user).toEqual({
        id: body.user.id,
        name: 'Wilhen',
        email: 'wilhen@gmail.com',
        photoUrl: 'https://foto/1.png',
        memberSince: expect.any(String),
      });
      expect(users.docs.size).toBe(1);

      const jwt = app.get(JwtService);
      const payload = await jwt.verifyAsync(body.accessToken);
      expect(payload.sub).toBe(body.user.id);
      expect(payload.exp - payload.iat).toBe(86400);
    });

    it('en un segundo login con el mismo UID recupera al usuario y no lo duplica', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-1', email: 'wilhen@gmail.com', name: 'Wilhen' });

      const first = await login({ idToken: 'a' });
      const second = await login({ idToken: 'b' });

      expect(second.status).toBe(200);
      expect(second.body.user.id).toBe(first.body.user.id);
      expect(users.docs.size).toBe(1);
    });

    it('identifica por UID, no por correo: otro UID con el mismo correo es otro usuario', async () => {
      verifyIdToken.mockResolvedValueOnce({ uid: 'uid-1', email: 'mismo@gmail.com', name: 'A' });
      verifyIdToken.mockResolvedValueOnce({ uid: 'uid-2', email: 'mismo@gmail.com', name: 'B' });

      const a = await login({ idToken: 'a' });
      const b = await login({ idToken: 'b' });

      expect(b.body.user.id).not.toBe(a.body.user.id);
      expect(users.docs.size).toBe(2);
    });

    it('usa la parte local del correo como nombre si Google no trae displayName', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-3', email: 'ana.perez@gmail.com' });

      const { body } = await login({ idToken: 'token' });

      expect(body.user.name).toBe('ana.perez');
      expect(body.user.photoUrl).toBeNull();
    });
  });

  describe('escenarios de fallo', () => {
    it.each(['auth/argument-error', 'auth/id-token-expired', 'auth/id-token-revoked'])(
      'responde 401 y no crea usuario si Firebase rechaza el token (%s)',
      async (code) => {
        verifyIdToken.mockRejectedValue(firebaseError(code));

        const { body, status } = await login({ idToken: 'malo' });

        expect(status).toBe(401);
        expect(body).toEqual({
          statusCode: 401,
          error: 'Unauthorized',
          message: 'ID Token inválido o vencido',
        });
        expect(users.docs.size).toBe(0);
      },
    );

    it('responde 401 si el token no trae correo', async () => {
      verifyIdToken.mockResolvedValue({ uid: 'uid-4' });

      const { status } = await login({ idToken: 'sin-correo' });

      expect(status).toBe(401);
      expect(users.docs.size).toBe(0);
    });

    it('responde 500 (no 401) si Firebase falla por algo que no es el token', async () => {
      verifyIdToken.mockRejectedValue(firebaseError('app/network-error'));

      const { status } = await login({ idToken: 'token' });

      expect(status).toBe(500);
    });

    it.each([
      ['sin idToken', {}],
      ['idToken vacío', { idToken: '' }],
      ['idToken que no es texto', { idToken: 123 }],
      ['idToken con operador de MongoDB', { idToken: { $ne: null } }],
      ['campo desconocido', { idToken: 'token', admin: true }],
    ])('responde 400 sin llegar a Firebase: %s', async (_case, body) => {
      const response = await login(body);

      expect(response.status).toBe(400);
      expect(Array.isArray(response.body.message)).toBe(true);
      expect(verifyIdToken).not.toHaveBeenCalled();
      expect(users.docs.size).toBe(0);
    });
  });
});
