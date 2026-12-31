import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../../test/common/helpers.js';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { TokenService } from '../auth/token.service.js';
import { Category } from '../categories/category.schema.js';
import { createValidationPipe } from '../common/validation-pipe.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.schema.js';
import { User } from '../users/user.schema.js';
import { Transaction } from './transaction.schema.js';
import { TransactionsModule } from './transactions.module.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

const newId = () => new mongoose.Types.ObjectId();

const GENERAL_EXPENSE = newId();
const GENERAL_INCOME = newId();
const OWN_EXPENSE = newId();
const FOREIGN_EXPENSE = newId();
const CATEGORY_ID = GENERAL_EXPENSE.toString();

const category = (
  _id: mongoose.Types.ObjectId,
  name: string,
  type: string,
  userId: string | null,
  systemKey: string | null = null,
) => ({
  _id,
  id: _id.toString(),
  userId: userId ? new mongoose.Types.ObjectId(userId) : null,
  name,
  type,
  isDefault: userId === null,
  systemKey,
});

/** Colección de categorías en memoria: lo que el servicio busca por id, y sin necesidad de sembrar. */
class InMemoryCategories {
  readonly docs = [
    category(GENERAL_EXPENSE, 'Alimentación', 'EXPENSE', null, 'FOOD'),
    category(GENERAL_INCOME, 'Otros ingresos', 'INCOME', null, 'OTHER_INCOME'),
    category(OWN_EXPENSE, 'Mascotas', 'EXPENSE', USER_ID),
    category(FOREIGN_EXPENSE, 'Gimnasio', 'EXPENSE', OTHER_USER_ID),
  ];

  async findById(id: string) {
    return this.docs.find((doc) => doc.id === id) ?? null;
  }

  // El arranque completa el icono de las generales (CA-RF52-19); aquí no se comprueba.
  async updateOne() {}
  async updateMany() {}

  // La siembra del arranque consulta cuántas generales hay; con estas, no siembra nada.
  async countDocuments() {
    return this.docs.filter((doc) => doc.isDefault).length;
  }
}

/** Colección de transacciones en memoria: guarda lo que el servicio le pide crear, con los campos que añade Mongoose. */
class InMemoryTransactions {
  readonly docs: Array<Record<string, unknown>> = [];

  async create(data: Record<string, unknown>) {
    const doc = {
      ...data,
      id: new mongoose.Types.ObjectId().toString(),
      cardId: null,
      debtId: null,
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
    };
    this.docs.push(doc);
    return doc;
  }
}

const valid = (changes: Record<string, unknown> = {}) => ({
  type: 'EXPENSE',
  amount: 45000,
  date: '2026-10-20',
  categoryId: CATEGORY_ID,
  paymentMethod: 'CASH',
  ...changes,
});

describe('POST /transactions (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let saved: InMemoryTransactions;
  let accessToken: string;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    saved = new InMemoryTransactions();
    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule, TransactionsModule],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(saved)
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue({})
      .overrideProvider(getModelToken(Category.name))
      .useValue(new InMemoryCategories())
      // El módulo de idempotencia registra su modelo; estas pruebas no envían Idempotency-Key, así que no se usa.
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue({})
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();

    app = testingModule.createNestApplication({ logger: false });
    app.useGlobalPipes(createValidationPipe());
    await app.init();
    accessToken = app.get(TokenService).generate(USER_ID);
  });

  afterEach(async () => {
    await app?.close();
    vi.unstubAllEnvs();
  });

  const create = (body: unknown, token: string | null = accessToken) => {
    const req = request(app.getHttpServer())
      .post('/transactions')
      .send(body as object);
    return token ? req.set('Authorization', `Bearer ${token}`) : req;
  };

  describe('registro correcto', () => {
    it('registra un egreso y devuelve la transacción como quedó guardada, con su categoría (201)', async () => {
      const { status, body } = await create(valid({ description: 'Mercado de la semana' }));

      expect(status).toBe(201);
      expect(body).toEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        type: 'EXPENSE',
        amount: 45000,
        date: '2026-10-20',
        categoryId: CATEGORY_ID,
        category: { id: CATEGORY_ID, name: 'Alimentación', type: 'EXPENSE', isDefault: true, systemKey: 'FOOD', icon: 'TAG' },
        paymentMethod: 'CASH',
        description: 'Mercado de la semana',
        flowType: 'REGULAR',
        createdAt: '2026-10-20T15:30:00.000Z',
      });
    });

    it('el mismo endpoint registra ingresos: el tipo lo fija el cliente', async () => {
      const { status, body } = await create(
        valid({ type: 'INCOME', paymentMethod: 'TRANSFER', categoryId: GENERAL_INCOME.toString() }),
      );

      expect(status).toBe(201);
      expect(body.type).toBe('INCOME');
      expect(body.paymentMethod).toBe('TRANSFER');
      expect(body.category.name).toBe('Otros ingresos');
    });

    it('acepta una categoría personalizada del propio usuario', async () => {
      const { status, body } = await create(valid({ categoryId: OWN_EXPENSE.toString() }));

      expect(status).toBe(201);
      expect(body.category).toEqual({
        id: OWN_EXPENSE.toString(),
        name: 'Mascotas',
        type: 'EXPENSE',
        isDefault: false,
        systemKey: null,
        icon: 'TAG',
      });
    });

    it('la transacción queda a nombre del usuario del JWT, como REGULAR, con la fecha a medianoche UTC', async () => {
      await create(valid());

      expect(saved.docs).toHaveLength(1);
      const stored = saved.docs[0];
      expect(String(stored.userId)).toBe(USER_ID);
      expect(stored.flowType).toBe('REGULAR');
      expect((stored.date as Date).toISOString()).toBe('2026-10-20T00:00:00.000Z');
    });

    it('sin descripción queda con descripción vacía', async () => {
      const { body } = await create(valid());

      expect(body.description).toBe('');
    });

    it.each([
      ['un entero', 45000],
      ['un decimal de 2 cifras', 1234.56],
      ['el monto mínimo', 0.01],
    ])('acepta %s como monto', async (_case, amount) => {
      const { status, body } = await create(valid({ amount }));

      expect(status).toBe(201);
      expect(body.amount).toBe(amount);
    });

    it.each([
      ['pasada', '2020-01-31'],
      ['futura', '2031-12-31'],
      ['bisiesta', '2028-02-29'],
    ])('acepta una fecha %s', async (_case, date) => {
      const { status, body } = await create(valid({ date }));

      expect(status).toBe(201);
      expect(body.date).toBe(date);
    });
  });

  describe('bordes y métodos de pago (paquete 2.2.6)', () => {
    it('CA-RF06-34 acepta una descripción de exactamente 200 caracteres y la devuelve completa', async () => {
      const description = 'x'.repeat(200);

      const { status, body } = await create(valid({ description }));

      expect(status).toBe(201);
      expect(body.description).toBe(description);
    });

    it('CA-RF06-35 acepta exactamente el monto máximo', async () => {
      const { status, body } = await create(valid({ amount: 999_999_999_999 }));

      expect(status).toBe(201);
      expect(body.amount).toBe(999_999_999_999);
    });

    it.each(['CASH', 'DEBIT', 'TRANSFER'])('CA-RF07-01 acepta el método de pago %s', async (paymentMethod) => {
      const { status, body } = await create(valid({ paymentMethod }));

      expect(status).toBe(201);
      expect(body.paymentMethod).toBe(paymentMethod);
    });
  });

  describe('categoría del movimiento', () => {
    it.each([
      ['no existe', newId().toString(), 'EXPENSE'],
      ['es personalizada de otro usuario', FOREIGN_EXPENSE.toString(), 'EXPENSE'],
      ['es de INCOME y el movimiento es un EXPENSE', GENERAL_INCOME.toString(), 'EXPENSE'],
      ['es de EXPENSE y el movimiento es un INCOME', GENERAL_EXPENSE.toString(), 'INCOME'],
    ])('responde 400 con un mensaje que empieza por categoryId si la categoría %s', async (_case, categoryId, type) => {
      const { status, body } = await create(valid({ categoryId, type }));

      expect(status).toBe(400);
      expect(Array.isArray(body.message)).toBe(true);
      expect(body.message.some((message: string) => message.startsWith('categoryId'))).toBe(true);
      expect(saved.docs).toHaveLength(0);
    });
  });

  describe('sin sesión válida', () => {
    it.each([
      ['sin token', null],
      ['con un token que no emitió este backend', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa'],
    ])('responde 401 %s y no guarda nada', async (_case, token) => {
      const { status, body } = await create(valid(), token);

      expect(status).toBe(401);
      expect(body).toEqual({ statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' });
      expect(saved.docs).toHaveLength(0);
    });
  });

  describe('datos inválidos: 400 con un mensaje en español por problema, que empieza por el campo', () => {
    const cases: Array<[string, string, Record<string, unknown>]> = [
      ['tipo desconocido', 'type', valid({ type: 'OTRO' })],
      ['monto en cero', 'amount', valid({ amount: 0 })],
      ['monto negativo', 'amount', valid({ amount: -5000 })],
      ['monto que no es número', 'amount', valid({ amount: 'mucho' })],
      ['monto con 3 decimales', 'amount', valid({ amount: 10.123 })],
      ['monto sobre el tope', 'amount', valid({ amount: 1_000_000_000_000 })],
      ['fecha con otro formato', 'date', valid({ date: '20-10-2026' })],
      ['fecha que no existe en el calendario', 'date', valid({ date: '2026-02-30' })],
      ['fecha con hora', 'date', valid({ date: '2026-10-20T10:00:00Z' })],
      ['fecha vacía', 'date', valid({ date: '' })],
      ['categoría que no es un id', 'categoryId', valid({ categoryId: 'abc' })],
      ['método de pago CREDIT_CARD', 'paymentMethod', valid({ paymentMethod: 'CREDIT_CARD' })],
      ['método de pago desconocido', 'paymentMethod', valid({ paymentMethod: 'CHEQUE' })],
      ['descripción de más de 200 caracteres', 'description', valid({ description: 'x'.repeat(201) })],
      ['descripción que no es texto', 'description', valid({ description: 123 })],
    ];

    it.each(cases)('%s', async (_case, field, body) => {
      const { status, body: response } = await create(body);

      expect(status).toBe(400);
      expect(response.statusCode).toBe(400);
      expect(Array.isArray(response.message)).toBe(true);
      expect(response.message.some((message: string) => message.startsWith(field))).toBe(true);
      expect(saved.docs).toHaveLength(0);
    });

    it.each(['type', 'amount', 'date', 'categoryId', 'paymentMethod'])('falta el campo obligatorio %s', async (field) => {
      const body: Record<string, unknown> = valid();
      delete body[field];

      const { status, body: response } = await create(body);

      expect(status).toBe(400);
      expect(response.message.some((message: string) => message.startsWith(field))).toBe(true);
      expect(saved.docs).toHaveLength(0);
    });

    it('el mensaje de CREDIT_CARD explica dónde se registra la compra con tarjeta', async () => {
      const { body } = await create(valid({ paymentMethod: 'CREDIT_CARD' }));

      expect(body.message).toContain(
        'paymentMethod debe ser CASH, DEBIT o TRANSFER; las compras con tarjeta de crédito se registran en el módulo de tarjetas',
      );
    });

    it.each(['userId', 'flowType', 'cardId', 'debtId', 'id', 'createdAt', 'category'])(
      'rechaza el campo %s: el cliente no lo decide y se rechaza en vez de ignorarse',
      async (field) => {
        const { status, body } = await create(valid({ [field]: CATEGORY_ID }));

        expect(status).toBe(400);
        expect(body.message.some((message: string) => message.includes(field))).toBe(true);
        expect(saved.docs).toHaveLength(0);
      },
    );

    it('informa varios problemas a la vez, uno por campo', async () => {
      const { body } = await create({ type: 'OTRO', amount: -1, date: 'ayer', categoryId: 'x', paymentMethod: 'CHEQUE' });

      const fields = ['type', 'amount', 'date', 'categoryId', 'paymentMethod'];
      for (const field of fields) {
        expect(body.message.some((message: string) => message.startsWith(field))).toBe(true);
      }
    });
  });
});
