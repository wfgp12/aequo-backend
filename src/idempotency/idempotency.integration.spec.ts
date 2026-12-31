import { randomUUID } from 'node:crypto';
import { Logger, type INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../../test/common/helpers.js';
import { type Doc, InMemoryIdempotencyKeys } from '../../test/common/in-memory-collection.js';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { TokenService } from '../auth/token.service.js';
import { Category } from '../categories/category.schema.js';
import { createValidationPipe } from '../common/validation-pipe.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { TransactionsModule } from '../transactions/transactions.module.js';
import { User } from '../users/user.schema.js';
import { computeFingerprint } from './fingerprint.js';
import { IdempotencyKey } from './idempotency-key.schema.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

const ObjectId = mongoose.Types.ObjectId;

/** Transacciones en memoria; se puede hacer lenta (para simular una petición todavía en proceso) o fallar una vez. */
class InMemoryTransactions {
  docs: Doc[] = [];
  delayMs = 0;
  failNext = false;

  // Para el listado: una consulta de Mongoose se puede `await`ear directamente, por eso este objeto es "thenable" a propósito.
  find() {
    const query = {
      sort: () => query,
      limit: () => query,
      // oxlint-disable-next-line unicorn/no-thenable
      then: (ok: (v: Doc[]) => unknown, fail: (e: unknown) => unknown) => Promise.resolve([]).then(ok, fail),
    };
    return query;
  }

  async create(data: Doc) {
    if (this.delayMs) await new Promise((resolve) => setTimeout(resolve, this.delayMs));
    if (this.failNext) {
      this.failNext = false;
      throw new Error('MongoDB no disponible');
    }
    const doc = {
      ...data,
      id: new ObjectId().toString(),
      cardId: null,
      debtId: null,
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
    };
    this.docs.push(doc);
    return doc;
  }
}

const generalCategory = (() => {
  const _id = new ObjectId();
  return {
    _id,
    id: _id.toString(),
    userId: null,
    name: 'Alimentación',
    type: 'EXPENSE',
    isDefault: true,
    systemKey: 'FOOD',
  };
})();

const body = (changes: Doc = {}) => ({
  type: 'EXPENSE',
  amount: 45000,
  date: '2026-10-20',
  categoryId: generalCategory.id,
  paymentMethod: 'CASH',
  ...changes,
});

/** Una clave guardada "en proceso" para la petición de `body()`, creada en `createdAt`. */
const inProgressKey = (key: string, createdAt: Date) => ({
  _id: new ObjectId(),
  userId: new ObjectId(USER_ID),
  key,
  fingerprint: computeFingerprint('POST', '/transactions', body()),
  status: 'IN_PROGRESS',
  response: null,
  createdAt,
});

describe('Deduplicación de peticiones con Idempotency-Key (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let keys: InMemoryIdempotencyKeys;
  let transactions: InMemoryTransactions;
  let token: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    keys = new InMemoryIdempotencyKeys();
    transactions = new InMemoryTransactions();
    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule, TransactionsModule],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(keys)
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue({})
      .overrideProvider(getModelToken(Category.name))
      .useValue({
        findById: async (id: string) => (id === generalCategory.id ? generalCategory : null),
        countDocuments: async () => 1,
        updateOne: async () => ({}),
        updateMany: async () => ({}),
      })
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();
    app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    token = app.get(TokenService).generate(USER_ID);
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  const create = (data: unknown, key?: string, withToken: string = token, path = '/transactions') => {
    const req = request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${withToken}`);
    if (key !== undefined) req.set('Idempotency-Key', key);
    return req.send(data as object);
  };

  describe('repetir la misma petición', () => {
    it('con la misma clave no crea una segunda transacción y devuelve la misma respuesta, marcada como repetida', async () => {
      const key = randomUUID();

      const first = await create(body(), key);
      const second = await create(body(), key);

      expect(first.status).toBe(201);
      expect(second.status).toBe(201);
      expect(second.body).toEqual(first.body);
      expect(transactions.docs).toHaveLength(1);
      expect(first.headers['idempotent-replayed']).toBeUndefined();
      expect(second.headers['idempotent-replayed']).toBe('true');
    });

    it('puede repetirse muchas veces: siempre la misma respuesta y una sola transacción', async () => {
      const key = randomUUID();
      const first = await create(body(), key);

      const repeats = await Promise.all([1, 2, 3].map(() => create(body(), key).then((r) => r.body.id)));
      // Tras la primera, ninguna repetición crea nada; si alguna coincidió con una en proceso, el resultado sigue siendo el mismo id.
      expect(repeats.every((id) => id === first.body.id)).toBe(true);
      expect(transactions.docs).toHaveLength(1);
    });

    it('el orden de los campos del cuerpo no importa', async () => {
      const key = randomUUID();
      await create(body(), key);

      const reordered = {
        paymentMethod: 'CASH',
        categoryId: generalCategory.id,
        date: '2026-10-20',
        amount: 45000,
        type: 'EXPENSE',
      };
      const second = await create(reordered, key);

      expect(second.status).toBe(201);
      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(transactions.docs).toHaveLength(1);
    });

    it('la cabecera se reconoce sin importar mayúsculas', async () => {
      const key = randomUUID();
      await request(app.getHttpServer())
        .post('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .set('IDEMPOTENCY-KEY', key)
        .send(body());

      const second = await create(body(), key);

      expect(second.headers['idempotent-replayed']).toBe('true');
      expect(transactions.docs).toHaveLength(1);
    });

    it('dos acciones distintas llevan claves distintas y crean dos transacciones, aunque el contenido sea idéntico', async () => {
      const a = await create(body(), randomUUID());
      const b = await create(body(), randomUUID());

      expect(a.status).toBe(201);
      expect(b.status).toBe(201);
      expect(a.body.id).not.toBe(b.body.id);
      expect(transactions.docs).toHaveLength(2);
    });
  });

  describe('doble toque: dos peticiones simultáneas con la misma clave', () => {
    it('solo una se ejecuta: la otra recibe 409 mientras la primera está en proceso', async () => {
      transactions.delayMs = 60;
      const key = randomUUID();

      const [a, b] = await Promise.all([create(body(), key), create(body(), key)]);

      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(transactions.docs).toHaveLength(1);
      const rejected = a.status === 409 ? a : b;
      expect(rejected.body).toEqual({
        statusCode: 409,
        message: 'La petición ya se está procesando: espera su resultado antes de reintentar',
        error: 'Conflict',
      });
    });

    it('al terminar la primera, un reintento con la misma clave recibe su respuesta, sin ejecutar nada', async () => {
      transactions.delayMs = 60;
      const key = randomUUID();
      const [a, b] = await Promise.all([create(body(), key), create(body(), key)]);
      const winner = a.status === 201 ? a : b;

      const retry = await create(body(), key);

      expect(retry.status).toBe(201);
      expect(retry.body).toEqual(winner.body);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(transactions.docs).toHaveLength(1);
    });

    it('una clave "en proceso" abandonada hace más de 2 minutos (el servidor se cayó) se puede reclamar de nuevo', async () => {
      const key = randomUUID();
      keys.docs.push(inProgressKey(key, new Date(Date.now() - 3 * 60 * 1000)));

      const { status } = await create(body(), key);

      expect(status).toBe(201);
      expect(transactions.docs).toHaveLength(1);
    });

    it('una clave "en proceso" reciente sigue bloqueando', async () => {
      const key = randomUUID();
      keys.docs.push(inProgressKey(key, new Date()));

      const { status } = await create(body(), key);

      expect(status).toBe(409);
      expect(transactions.docs).toHaveLength(0);
    });
  });

  describe('la misma clave con otra petición: 422', () => {
    it.each([
      ['otro monto', () => body({ amount: 1 }), '/transactions'],
      ['otro campo', () => body({ description: 'otra cosa' }), '/transactions'],
      ['otra ruta', () => ({ name: 'Mascotas', type: 'EXPENSE' }), '/categories'],
    ])('con %s: se rechaza y no se ejecuta nada', async (_case, otherBody, path) => {
      const key = randomUUID();
      await create(body(), key);

      const { status, body: response } = await create(otherBody(), key, token, path);

      expect(status).toBe(422);
      expect(response).toEqual({
        statusCode: 422,
        message: 'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
        error: 'Unprocessable Entity',
      });
      expect(transactions.docs).toHaveLength(1);
    });
  });

  describe('si la primera petición falla, la clave se libera para poder reintentar', () => {
    it('tras un 400 de validación, la misma clave sirve para la petición corregida', async () => {
      const key = randomUUID();

      const bad = await create(body({ amount: 0 }), key);
      const fixed = await create(body({ amount: 45000 }), key);

      expect(bad.status).toBe(400);
      expect(fixed.status).toBe(201);
      expect(fixed.headers['idempotent-replayed']).toBeUndefined();
      expect(transactions.docs).toHaveLength(1);
    });

    it('tras un 500 inesperado, el reintento con la misma clave se ejecuta (y una sola vez)', async () => {
      const key = randomUUID();
      transactions.failNext = true;

      const failed = await create(body(), key);
      const retry = await create(body(), key);
      const again = await create(body(), key);

      expect(failed.status).toBe(500);
      expect(retry.status).toBe(201);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(transactions.docs).toHaveLength(1);
    });

    it('una petición fallida no deja la clave guardada', async () => {
      await create(body({ amount: -1 }), randomUUID());

      expect(keys.docs).toHaveLength(0);
    });
  });

  describe('la clave es por usuario', () => {
    it('otro usuario puede usar el mismo UUID sin chocar y sin recibir la respuesta ajena', async () => {
      const key = randomUUID();
      const otherToken = app.get(TokenService).generate(OTHER_USER_ID);

      const mine = await create(body(), key);
      const theirs = await create(body(), key, otherToken);

      expect(mine.status).toBe(201);
      expect(theirs.status).toBe(201);
      expect(theirs.body.id).not.toBe(mine.body.id);
      expect(theirs.headers['idempotent-replayed']).toBeUndefined();
      expect(transactions.docs).toHaveLength(2);
    });
  });

  describe('sin el header Idempotency-Key', () => {
    it('modo opcional (por defecto): la petición se ejecuta normal y no se guarda ninguna clave', async () => {
      const a = await create(body());
      const b = await create(body());

      expect([a.status, b.status]).toEqual([201, 201]);
      expect(transactions.docs).toHaveLength(2);
      expect(keys.docs).toHaveLength(0);
    });

    it('modo obligatorio (IDEMPOTENCY_REQUIRED=true): responde 400 con un mensaje que empieza por Idempotency-Key', async () => {
      vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');

      const { status, body: response } = await create(body());

      expect(status).toBe(400);
      expect(response.message).toEqual([
        'Idempotency-Key es obligatorio: envía un UUID distinto por cada acción del usuario',
      ]);
      expect(transactions.docs).toHaveLength(0);
    });

    it('modo obligatorio: con el header la petición funciona', async () => {
      vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');

      const { status } = await create(body(), randomUUID());

      expect(status).toBe(201);
    });
  });

  describe('header inválido', () => {
    it.each(['abc', '12345', '', 'no-es-un-uuid-valido-aaaa-bbbbbbbbbbbb', '0b9d3c1e-6a52-4f7e-9d8e-2c4f1a7b5e6'])(
      'responde 400 si Idempotency-Key no es un UUID (%j)',
      async (key) => {
        const { status, body: response } = await create(body(), key);

        expect(status).toBe(400);
        expect(response.message).toEqual(['Idempotency-Key debe ser un UUID (por ejemplo, el de crypto.randomUUID())']);
        expect(transactions.docs).toHaveLength(0);
      },
    );
  });

  describe('refuerzo: fallos de la base de datos y límites de la clave', () => {
    const duplicate = () => Object.assign(new Error('E11000 duplicate key error'), { code: 11000 });

    /** Hace que los primeros `times` intentos de reclamar la clave choquen con "ya existe" sin que la clave aparezca al consultarla. */
    const collideOnClaim = (times: number) => {
      const original = keys.create.bind(keys);
      let attempts = 0;
      keys.create = async (data: Doc) => {
        attempts++;
        if (attempts <= times) throw duplicate();
        return original(data);
      };
      return () => attempts;
    };

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it.each([
      ['un error sin código', () => new Error('MongoDB no disponible')],
      ['un error con otro código', () => Object.assign(new Error('Document failed validation'), { code: 121 })],
    ])('CA-RF06-21 un fallo inesperado al reclamar la clave responde 500, no 409 (%s)', async (_case, makeError) => {
      keys.create = async () => {
        throw makeError();
      };

      const { status } = await create(body(), randomUUID());

      expect(status).toBe(500);
      expect(transactions.docs).toHaveLength(0);
    });

    it('CA-RF06-22 si la clave se libera entre medias, se vuelve a reclamar y la petición se ejecuta', async () => {
      const attempts = collideOnClaim(1);

      const { status } = await create(body(), randomUUID());

      expect(status).toBe(201);
      expect(attempts()).toBe(2);
      expect(transactions.docs).toHaveLength(1);
    });

    it('CA-RF06-23 el reintento de reclamo está acotado: tras dos intentos responde 409 sin ejecutar nada', async () => {
      const attempts = collideOnClaim(Number.POSITIVE_INFINITY);

      const { status, body: response } = await create(body(), randomUUID());

      expect(status).toBe(409);
      expect(response.message).toBe('La petición ya se está procesando: espera su resultado antes de reintentar');
      expect(attempts()).toBe(2);
      expect(transactions.docs).toHaveLength(0);
    });

    it.each([
      ['exactamente 2 minutos todavía bloquea', 120_000, 409, 0],
      ['2 minutos y 1 ms se da por abandonada', 120_001, 201, 1],
    ])('CA-RF06-24 una clave en proceso con %s', async (_case, ageMs, expectedStatus, created) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      const now = new Date();
      vi.setSystemTime(now);
      const key = randomUUID();
      keys.docs.push(inProgressKey(key, new Date(now.getTime() - ageMs)));

      const { status } = await create(body(), key);

      expect(status).toBe(expectedStatus);
      expect(transactions.docs).toHaveLength(created);
    });

    it('CA-RF06-25 si no se puede guardar la respuesta, la creación igual se responde y se deja constancia', async () => {
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const failure = new Error('MongoDB caído');
      keys.updateOne = async () => {
        throw failure;
      };
      const key = randomUUID();

      const first = await create(body(), key);

      expect(first.status).toBe(201);
      expect(first.body.id).toBe(transactions.docs[0].id);
      expect(log).toHaveBeenCalledWith(`No se pudo guardar la respuesta de la clave ${String(keys.docs[0]._id)}`, failure);
      const retry = await create(body(), key);
      expect(retry.status).toBe(409);
      expect(transactions.docs).toHaveLength(1);
    });

    it('CA-RF06-26 si no se puede liberar la clave, se responde el error original y se deja constancia', async () => {
      const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
      const failure = new Error('MongoDB caído');
      keys.deleteOne = async () => {
        throw failure;
      };

      const { status } = await create(body({ amount: 0 }), randomUUID());

      expect(status).toBe(400);
      expect(log).toHaveBeenCalledWith(`No se pudo liberar la clave ${String(keys.docs[0]._id)}`, failure);
    });
  });

  it('el header no afecta a las peticiones que no crean datos', async () => {
    const { status } = await request(app.getHttpServer())
      .get('/transactions')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'cualquier-cosa');

    expect(status).toBe(200);
  });

  it('sin sesión válida responde 401 antes de mirar la clave, y no guarda nada', async () => {
    const { status } = await request(app.getHttpServer())
      .post('/transactions')
      .set('Idempotency-Key', randomUUID())
      .send(body());

    expect(status).toBe(401);
    expect(keys.docs).toHaveLength(0);
  });
});
