import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import mongoose from 'mongoose';
import request from 'supertest';
import { AuthModule } from '../../src/auth/auth.module.js';
import { FIREBASE_AUTH } from '../../src/auth/firebase-auth.provider.js';
import { TokenService } from '../../src/auth/token.service.js';
import { Category } from '../../src/categories/category.schema.js';
import { createValidationPipe } from '../../src/common/validation-pipe.js';
import { IdempotencyKey } from '../../src/idempotency/idempotency-key.schema.js';
import { RecurringCharge } from '../../src/cards/recurring-charge.schema.js';
import { Card } from '../../src/cards/card.schema.js';
import { CardsModule } from '../../src/cards/cards.module.js';
import { Transaction } from '../../src/transactions/transaction.schema.js';
import { User } from '../../src/users/user.schema.js';
import { InMemoryCategories, InMemoryTransactions } from '../savings/in-memory-collections.js';
import { OTHER_USER_ID, TEST_JWT_SECRET, USER_ID } from '../common/helpers.js';
import { type InMemoryCollection, type Doc, InMemoryIdempotencyKeys } from '../common/in-memory-collection.js';
import { InMemoryPurchases } from './purchases-collections.js';
import { InMemoryCharges, InMemoryCards } from './cards-collections.js';
import { testingModuleWithBudgetModels } from '../budgets/budgets-collections.js';

/**
 * Arnés de las pruebas de integración del CRUD de tarjetas y cargos fijos (paquete 5.1.2): la aplicación real de Nest
 * con el guard de sesión real, el ValidationPipe estricto y el interceptor de idempotencia, y MongoDB reemplazado por
 * colecciones en memoria (`../common/in-memory-collection.ts`). Las pruebas esperan `CardsModule` en
 * `src/cards/cards.module.ts`, con los modelos `Card`, `RecurringCharge`, `Transaction` e `IdempotencyKey`
 * resolubles por `getModelToken(<Clase>.name)`. Vive en test/ (no es producción ni una prueba).
 */

export { InMemoryIdempotencyKeys, OTHER_USER_ID, TEST_JWT_SECRET, USER_ID };
export { InMemoryPurchases } from './purchases-collections.js';
export { InMemoryCharges, InMemoryCards } from './cards-collections.js';
export { messageStartsWithField, messageMentionsField } from '../common/helpers.js';

const ObjectId = mongoose.Types.ObjectId;

export const MESSAGES = {
  cardNotFound: 'Tarjeta no encontrada',
  chargeNotFound: 'Cargo fijo no encontrado',
  duplicateName: 'Ya existe una tarjeta con ese nombre',
  withPayments: 'No se puede eliminar una tarjeta que ya tiene pagos registrados',
};

/** Las doce claves de una tarjeta (paquetes 105 y 107, D6 de `criteria/08-card-debt.md`), ordenadas. */
export const CARD_KEYS = [
  'availableCredit',
  'createdAt',
  'creditLimit',
  'cutoffDay',
  'effectiveAnnualRate',
  'id',
  'interestFreeSingleInstallment',
  'name',
  'nextPayment',
  'paymentDay',
  'totalDebt',
  'updatedAt',
];
export const CHARGE_KEYS = ['active', 'cardId', 'createdAt', 'description', 'id', 'updatedAt', 'value'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const ID = /^[0-9a-f]{24}$/;

/** Lo que devuelve la API por cada tarjeta; `partial` fija los campos que importan en cada prueba. */
export const expectedCard = (partial: Record<string, unknown> = {}) => ({
  id: expect.stringMatching(ID),
  name: expect.any(String),
  effectiveAnnualRate: expect.any(Number),
  interestFreeSingleInstallment: expect.any(Boolean),
  // Los tres datos nuevos y las tres cifras calculadas (D6): por defecto, una tarjeta sin compras, cupo ni día de pago (deuda 0).
  creditLimit: null,
  cutoffDay: null,
  paymentDay: null,
  totalDebt: 0,
  availableCredit: null,
  nextPayment: null,
  createdAt: expect.stringMatching(ISO_DATE),
  updatedAt: expect.stringMatching(ISO_DATE),
  ...partial,
});

/** Lo que devuelve la API por cada cargo fijo. */
export const expectedCharge = (partial: Record<string, unknown> = {}) => ({
  id: expect.stringMatching(ID),
  cardId: expect.stringMatching(ID),
  description: expect.any(String),
  value: expect.any(Number),
  active: expect.any(Boolean),
  createdAt: expect.stringMatching(ISO_DATE),
  updatedAt: expect.stringMatching(ISO_DATE),
  ...partial,
});

// ---------------------------------------------------------------------------------------------------------------------
// Aplicación de prueba y atajos HTTP
// ---------------------------------------------------------------------------------------------------------------------

export interface CardData {
  name?: string;
  effectiveAnnualRate?: number;
  interestFreeSingleInstallment?: boolean;
}

export interface ChargeData {
  description?: string;
  value?: number;
  active?: boolean;
}

type Options = { token?: string | null; key?: string };

export interface CardsEnvironment {
  app: INestApplication;
  cards: InMemoryCards;
  charges: InMemoryCharges;
  /** Colección `creditpurchases` (compras y avances); `CardsModule` registra su modelo desde 5.2.1. */
  purchases: InMemoryPurchases;
  transactions: InMemoryTransactions;
  idempotencyKeys: InMemoryIdempotencyKeys;
  /** Token del usuario A (USER_ID). */
  token: string;
  /** Token del usuario B (OTHER_USER_ID). */
  otherToken: string;
  /** Todas las peticiones: `token: null` = sin sesión; `undefined` = el usuario A. */
  createCard(payload: unknown, options?: Options): request.Test;
  listCards(query?: string, token?: string | null): request.Test;
  getCard(id: string, token?: string | null): request.Test;
  editCard(id: string, payload: unknown, token?: string | null): request.Test;
  deleteCard(id: string, token?: string | null): request.Test;
  createCharge(cardId: string, payload: unknown, options?: Options): request.Test;
  listCharges(cardId: string, query?: string, token?: string | null): request.Test;
  getCharge(cardId: string, id: string, token?: string | null): request.Test;
  editCharge(cardId: string, id: string, payload: unknown, token?: string | null): request.Test;
  deleteCharge(cardId: string, id: string, token?: string | null): request.Test;
  /** Inserta una tarjeta directo en la base (sin pasar por la API) y devuelve su id. Las fechas de creación van en orden. */
  seedCard(data?: CardData, userId?: string): Promise<string>;
  /** Inserta un cargo directo en la base y devuelve su id. Las fechas de creación van en orden de siembra. */
  seedCharge(cardId: string, data?: ChargeData, userId?: string): Promise<string>;
  /** Inserta un pago de tarjeta (transacción `CARD_PAYMENT` con `cardId`) y devuelve su id. */
  seedPayment(cardId: string, userId?: string): string;
  /** El documento guardado con ese id, o `undefined` si no existe. */
  savedCard(id: string): Doc | undefined;
  savedCharge(id: string): Doc | undefined;
}

/** Monta una aplicación nueva antes de cada prueba y la cierra después. Devuelve el entorno (se rellena en `beforeEach`). */
export function useCardsEnvironment(): CardsEnvironment {
  const environment = {} as CardsEnvironment;

  beforeEach(async () => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
    const cards = new InMemoryCards();
    const charges = new InMemoryCharges();
    const purchases = new InMemoryPurchases();
    const transactions = new InMemoryTransactions();
    const idempotencyKeys = new InMemoryIdempotencyKeys();
    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule, CardsModule],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Card.name))
      .useValue(cards)
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue(charges)
      // El token usa el nombre de la clase como texto: es el que registra TarjetasModule para CompraCredito.
      .overrideProvider(getModelToken('CreditPurchase'))
      .useValue(purchases)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue(transactions)
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue(idempotencyKeys)
      // Por si el módulo de tarjetas importa el de transacciones, que registra también las categorías.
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
    const http = () => request(app.getHttpServer());
    const withSession = (req: request.Test, who: string | null | undefined) =>
      who === null ? req : req.set('Authorization', `Bearer ${who ?? token}`);
    const post = (route: string, payload: unknown, { token: who, key }: Options = {}) => {
      const req = withSession(http().post(route), who);
      if (key !== undefined) req.set('Idempotency-Key', key);
      return req.send(payload as object);
    };
    const query = (text: string) => (text ? `?${text}` : '');

    // Fechas de creación crecientes (un segundo cada una) para que el orden "del más antiguo al más reciente" sea determinista.
    let seconds = 0;
    const stamp = (collection: InMemoryCollection, id: string) => {
      const record = collection.docs.find((doc) => String(doc._id) === id) as Doc;
      record.createdAt = record.updatedAt = new Date(Date.UTC(2026, 10, 1, 10, 0, seconds++));
    };

    Object.assign(environment, {
      app,
      cards,
      charges,
      purchases,
      transactions,
      idempotencyKeys,
      token,
      otherToken: tokens.generate(OTHER_USER_ID),
      createCard: (payload: unknown, options?: Options) => post('/cards', payload, options),
      listCards: (text = '', who?: string | null) =>
        withSession(http().get(`/cards${query(text)}`), who),
      getCard: (id: string, who?: string | null) => withSession(http().get(`/cards/${id}`), who),
      editCard: (id: string, payload: unknown, who?: string | null) =>
        withSession(http().patch(`/cards/${id}`), who).send(payload as object),
      deleteCard: (id: string, who?: string | null) => withSession(http().delete(`/cards/${id}`), who),
      createCharge: (cardId: string, payload: unknown, options?: Options) =>
        post(`/cards/${cardId}/charges`, payload, options),
      listCharges: (cardId: string, text = '', who?: string | null) =>
        withSession(http().get(`/cards/${cardId}/charges${query(text)}`), who),
      getCharge: (cardId: string, id: string, who?: string | null) =>
        withSession(http().get(`/cards/${cardId}/charges/${id}`), who),
      editCharge: (cardId: string, id: string, payload: unknown, who?: string | null) =>
        withSession(http().patch(`/cards/${cardId}/charges/${id}`), who).send(payload as object),
      deleteCharge: (cardId: string, id: string, who?: string | null) =>
        withSession(http().delete(`/cards/${cardId}/charges/${id}`), who),
      seedCard: async (data: CardData = {}, userId = USER_ID) => {
        const { name = 'Visa', effectiveAnnualRate = 0.2921, interestFreeSingleInstallment } = data;
        const card = await cards.create({
          userId,
          name,
          effectiveAnnualRate,
          ...(interestFreeSingleInstallment === undefined ? {} : { interestFreeSingleInstallment }),
        });
        stamp(cards, card.id);
        return card.id;
      },
      seedCharge: async (cardId: string, data: ChargeData = {}, userId = USER_ID) => {
        const { description = 'Netflix', value = 38900, active } = data;
        const charge = await charges.create({
          userId,
          cardId,
          description,
          value,
          ...(active === undefined ? {} : { active }),
        });
        stamp(charges, charge.id);
        return charge.id;
      },
      seedPayment: (cardId: string, userId = USER_ID) =>
        String(
          transactions.add(userId, {
            type: 'EXPENSE',
            amount: 500000,
            flowType: 'CARD_PAYMENT',
            cardId: new ObjectId(cardId),
          })._id,
        ),
      savedCard: (id: string) => cards.docs.find((record) => String(record._id) === id),
      savedCharge: (id: string) => charges.docs.find((record) => String(record._id) === id),
    });
  });

  afterEach(async () => {
    await environment.app?.close();
    vi.unstubAllEnvs();
  });

  return environment;
}
