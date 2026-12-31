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

const ObjectId = mongoose.Types.ObjectId;

type Doc = Record<string, any>;

/** Transacciones en memoria con findOne, deleteOne y documentos que se pueden guardar (save). */
class InMemoryTransactions {
  docs: Doc[] = [];

  add(userId: string, changes: Doc = {}) {
    const _id = new ObjectId();
    const doc: Doc = {
      _id,
      id: _id.toString(),
      userId: new ObjectId(userId),
      type: 'EXPENSE',
      amount: 45000,
      date: new Date('2026-10-20T00:00:00.000Z'),
      categoryId: null,
      paymentMethod: 'CASH',
      description: 'Mercado',
      flowType: 'REGULAR',
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
      ...changes,
    };
    doc.save = async () => doc;
    this.docs.push(doc);
    return doc;
  }

  async findOne(filter: Doc) {
    return (
      this.docs.find((doc) => String(doc._id) === String(filter._id) && String(doc.userId) === String(filter.userId)) ??
      null
    );
  }

  async deleteOne({ _id }: Doc) {
    this.docs = this.docs.filter((doc) => String(doc._id) !== String(_id));
  }
}

class InMemoryCategories {
  docs: Doc[] = [];

  add(name: string, type: string, userId: string | null, systemKey: string | null = null) {
    const _id = new ObjectId();
    const doc = {
      _id,
      id: _id.toString(),
      userId: userId ? new ObjectId(userId) : null,
      name,
      type,
      isDefault: userId === null,
      systemKey,
    };
    this.docs.push(doc);
    return doc;
  }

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

describe('PATCH y DELETE /transactions/:id (integración: guard de sesión real y MongoDB simulado)', () => {
  let app: INestApplication;
  let transactions: InMemoryTransactions;
  let token: string;
  let food: Doc;
  let transport: Doc;
  let salary: Doc;
  let pets: Doc;
  let foreignGym: Doc;
  let mine: Doc;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    transactions = new InMemoryTransactions();
    const categories = new InMemoryCategories();
    food = categories.add('Alimentación', 'EXPENSE', null, 'FOOD');
    transport = categories.add('Transporte', 'EXPENSE', null, 'TRANSPORT');
    salary = categories.add('Sueldo', 'INCOME', null);
    pets = categories.add('Mascotas', 'EXPENSE', USER_ID);
    foreignGym = categories.add('Gimnasio', 'EXPENSE', OTHER_USER_ID);
    mine = transactions.add(USER_ID, { categoryId: food._id });

    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule, TransactionsModule],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      // 5.2.3: CategoriesModule registra también el modelo CreditPurchase (reasigna sus compras al eliminar una categoría).
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue({})
      .overrideProvider(getModelToken(Category.name))
      .useValue(categories)
      // El módulo de idempotencia registra su modelo; estas pruebas no envían Idempotency-Key, así que no se usa.
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue({})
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

  const edit = (id: string, body: unknown, withToken = true) => {
    const req = request(app.getHttpServer())
      .patch(`/transactions/${id}`)
      .send(body as object);
    return withToken ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const remove = (id: string, withToken = true) => {
    const req = request(app.getHttpServer()).delete(`/transactions/${id}`);
    return withToken ? req.set('Authorization', `Bearer ${token}`) : req;
  };
  const hasMessageWith = (body: Doc, field: string) => body.message.some((m: string) => m.startsWith(field));

  describe('PATCH: editar', () => {
    it('cambia solo lo que se envía y devuelve la transacción completa y actualizada, con su categoría', async () => {
      const { status, body } = await edit(mine.id, { amount: 52000 });

      expect(status).toBe(200);
      expect(body).toEqual({
        id: mine.id,
        type: 'EXPENSE',
        amount: 52000,
        date: '2026-10-20',
        categoryId: food.id,
        category: { id: food.id, name: 'Alimentación', type: 'EXPENSE', isDefault: true, systemKey: 'FOOD', icon: 'TAG' },
        paymentMethod: 'CASH',
        description: 'Mercado',
        flowType: 'REGULAR',
        createdAt: '2026-10-20T15:30:00.000Z',
      });
      expect(mine.amount).toBe(52000);
    });

    it('edita todos los campos a la vez, como el formulario de edición con todos los campos visibles', async () => {
      const { status, body } = await edit(mine.id, {
        type: 'EXPENSE',
        amount: 1234.56,
        date: '2026-11-02',
        categoryId: pets.id,
        paymentMethod: 'TRANSFER',
        description: 'Veterinario',
      });

      expect(status).toBe(200);
      expect(body).toMatchObject({
        amount: 1234.56,
        date: '2026-11-02',
        categoryId: pets.id,
        category: { name: 'Mascotas', isDefault: false },
        paymentMethod: 'TRANSFER',
        description: 'Veterinario',
      });
      expect((mine.date as Date).toISOString()).toBe('2026-11-02T00:00:00.000Z');
    });

    it('permite cambiar un egreso a ingreso (RF-08) si se envía una categoría de ingreso', async () => {
      const { status, body } = await edit(mine.id, { type: 'INCOME', categoryId: salary.id });

      expect(status).toBe(200);
      expect(body.type).toBe('INCOME');
      expect(body.category.name).toBe('Sueldo');
      expect(mine.type).toBe('INCOME');
    });

    it('cambia solo la categoría a otra del mismo tipo', async () => {
      const { body } = await edit(mine.id, { categoryId: transport.id });

      expect(body.category.name).toBe('Transporte');
    });

    it('permite dejar la descripción vacía', async () => {
      const { status, body } = await edit(mine.id, { description: '' });

      expect(status).toBe(200);
      expect(body.description).toBe('');
    });

    it('no toca las transacciones de nadie más', async () => {
      const other = transactions.add(USER_ID, { categoryId: food._id, amount: 999 });

      await edit(mine.id, { amount: 1 });

      expect(other.amount).toBe(999);
    });

    describe('categoría coherente con el tipo', () => {
      it('al cambiar el tipo sin enviar categoría responde 400 con un mensaje que empieza por categoryId, y no cambia nada', async () => {
        const { status, body } = await edit(mine.id, { type: 'INCOME' });

        expect(status).toBe(400);
        expect(hasMessageWith(body, 'categoryId')).toBe(true);
        expect(mine.type).toBe('EXPENSE');
      });

      it.each([
        ['de otro tipo que el movimiento', () => salary.id, {}],
        ['personalizada de otro usuario', () => foreignGym.id, {}],
        ['inexistente', () => new ObjectId().toString(), {}],
        ['de egreso al cambiar a ingreso', () => food.id, { type: 'INCOME' }],
      ])('responde 400 si la categoría es %s', async (_case, getId, extra) => {
        const { status, body } = await edit(mine.id, { categoryId: getId(), ...extra });

        expect(status).toBe(400);
        expect(hasMessageWith(body, 'categoryId')).toBe(true);
        expect(mine.categoryId).toBe(food._id);
      });
    });

    describe('el mensaje de la categoría dice qué corregir (paquete 2.2.6)', () => {
      it('CA-RF08-04 al cambiar el tipo sin enviar categoría pide una categoría del nuevo tipo', async () => {
        const { status, body } = await edit(mine.id, { type: 'INCOME' });

        expect(status).toBe(400);
        expect(body.message).toEqual(['categoryId es obligatorio al cambiar el tipo: envía una categoría del nuevo tipo']);
        expect(mine.type).toBe('EXPENSE');
      });

      it.each([
        ['de otro tipo que el movimiento', () => salary.id, {}],
        ['personalizada de otro usuario', () => foreignGym.id, {}],
        ['inexistente', () => new ObjectId().toString(), {}],
        ['de egreso al cambiar a ingreso', () => food.id, { type: 'INCOME' }],
        ['inexistente al cambiar a ingreso', () => new ObjectId().toString(), { type: 'INCOME' }],
      ])('CA-RF08-05 si la categoría es %s, el mensaje es el de categoría no disponible', async (_case, getId, extra) => {
        const { status, body } = await edit(mine.id, { categoryId: getId(), ...extra });

        expect(status).toBe(400);
        expect(body.message).toEqual(['categoryId debe ser una categoría general o tuya del mismo tipo que el movimiento']);
        expect(mine.categoryId).toBe(food._id);
      });
    });

    describe('datos inválidos', () => {
      it.each([
        ['monto en cero', 'amount', { amount: 0 }],
        ['monto con 3 decimales', 'amount', { amount: 1.234 }],
        ['fecha que no existe', 'date', { date: '2026-02-30' }],
        ['fecha con otro formato', 'date', { date: '20/10/2026' }],
        ['tipo desconocido', 'type', { type: 'OTRO' }],
        ['método de pago CREDIT_CARD', 'paymentMethod', { paymentMethod: 'CREDIT_CARD' }],
        ['descripción de más de 200 caracteres', 'description', { description: 'x'.repeat(201) }],
        ['categoría que no es un id', 'categoryId', { categoryId: 'abc' }],
      ])('%s responde 400 con un mensaje que empieza por el campo y no cambia nada', async (_case, field, body) => {
        const before = { ...mine };

        const { status, body: response } = await edit(mine.id, body);

        expect(status).toBe(400);
        expect(hasMessageWith(response, field)).toBe(true);
        expect(mine.amount).toBe(before.amount);
        expect(mine.date).toEqual(before.date);
      });

      it('un cuerpo vacío responde 400: hay que enviar al menos un campo', async () => {
        const { status, body } = await edit(mine.id, {});

        expect(status).toBe(400);
        expect(body.message).toEqual(['Debes enviar al menos un campo para modificar']);
      });

      it.each(['userId', 'flowType', 'cardId', 'debtId', 'id', 'createdAt', 'category'])(
        'rechaza el campo %s: el cliente no lo decide',
        async (field) => {
          const { status, body } = await edit(mine.id, { amount: 1, [field]: food.id });

          expect(status).toBe(400);
          expect(body.message.some((m: string) => m.includes(field))).toBe(true);
          expect(mine.amount).toBe(45000);
        },
      );

      it('un id que no es válido responde 400', async () => {
        const { status, body } = await edit('abc', { amount: 1 });

        expect(status).toBe(400);
        expect(body.message).toEqual(['id debe ser un id de transacción válido']);
      });
    });

    describe('solo el propietario', () => {
      it.each([
        ['no existe', () => new ObjectId().toString()],
        ['es de otro usuario', () => transactions.add(OTHER_USER_ID, { categoryId: food._id }).id],
      ])('responde 404 con el mismo mensaje si la transacción %s', async (_case, getId) => {
        const id = getId();

        const { status, body } = await edit(id, { amount: 1 });

        expect(status).toBe(404);
        expect(body).toEqual({ statusCode: 404, message: 'Transacción no encontrada', error: 'Not Found' });
      });

      it('la transacción de otro usuario queda intacta', async () => {
        const foreign = transactions.add(OTHER_USER_ID, { categoryId: food._id, amount: 777 });

        await edit(foreign.id, { amount: 1 });

        expect(foreign.amount).toBe(777);
      });
    });

    it.each(['BORROWED_MONEY', 'DEBT_PAYMENT', 'CARD_PAYMENT'])(
      'responde 409 si la transacción es %s: la gestiona otro módulo',
      async (flowType) => {
        const generated = transactions.add(USER_ID, { flowType, categoryId: null, amount: 500 });

        const { status, body } = await edit(generated.id, { amount: 1 });

        expect(status).toBe(409);
        expect(body.message).toContain('no se puede modificar desde aquí');
        expect(generated.amount).toBe(500);
      },
    );

    it('sin sesión válida responde 401 y no cambia nada', async () => {
      const { status, body } = await edit(mine.id, { amount: 1 }, false);

      expect(status).toBe(401);
      expect(body).toEqual({ statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' });
      expect(mine.amount).toBe(45000);
    });
  });

  describe('DELETE: eliminar', () => {
    it('elimina la transacción (204, sin cuerpo) y no toca las demás', async () => {
      const other = transactions.add(USER_ID, { categoryId: food._id });

      const { status, text } = await remove(mine.id);

      expect(status).toBe(204);
      expect(text).toBe('');
      expect(transactions.docs.map((d) => d.id)).toEqual([other.id]);
    });

    it('repetir la petición con la transacción ya eliminada responde 404', async () => {
      await remove(mine.id).expect(204);

      const { status, body } = await remove(mine.id);

      expect(status).toBe(404);
      expect(body.message).toBe('Transacción no encontrada');
    });

    it.each([
      ['no existe', () => new ObjectId().toString()],
      ['es de otro usuario', () => transactions.add(OTHER_USER_ID, { categoryId: food._id }).id],
    ])('responde 404 con el mismo mensaje si la transacción %s, y no elimina nada', async (_case, getId) => {
      const id = getId();
      const before = transactions.docs.length;

      const { status, body } = await remove(id);

      expect(status).toBe(404);
      expect(body).toEqual({ statusCode: 404, message: 'Transacción no encontrada', error: 'Not Found' });
      expect(transactions.docs).toHaveLength(before);
    });

    it('un id que no es válido responde 400', async () => {
      const { status, body } = await remove('abc');

      expect(status).toBe(400);
      expect(body.message).toEqual(['id debe ser un id de transacción válido']);
    });

    it('responde 409 si la transacción la genera otro módulo, y no se elimina', async () => {
      const payment = transactions.add(USER_ID, { flowType: 'DEBT_PAYMENT', categoryId: null });

      const { status, body } = await remove(payment.id);

      expect(status).toBe(409);
      expect(body.message).toContain('no se puede eliminar desde aquí');
      expect(transactions.docs.some((d) => d.id === payment.id)).toBe(true);
    });

    it('sin sesión válida responde 401 y no elimina nada', async () => {
      const { status, body } = await remove(mine.id, false);

      expect(status).toBe(401);
      expect(body).toEqual({ statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' });
      expect(transactions.docs).toHaveLength(1);
    });
  });
});
