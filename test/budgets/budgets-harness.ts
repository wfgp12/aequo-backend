import mongoose from 'mongoose';
import type request from 'supertest';
import {
  day,
  type Options,
  type PurchasesEnvironment,
  snapshot,
  usePurchasesEnvironment,
  USER_ID,
} from '../cards/purchases-harness.js';
import type { Doc, InMemoryCollection, Operation } from '../common/in-memory-collection.js';
import { crossMany } from '../debts/cross-requests.js';

/**
 * Arnés del paquete 7.1.2 (RF-39, RF-40): el de compras (categorías, transacciones y tarjetas reales) más
 * `BudgetsModule` y el formato estándar de errores. Vive en test/ (no es producción).
 */

export { day, snapshot, USER_ID };
export { OTHER_USER_ID } from '../cards/purchases-harness.js';

export const MISSING_ID = '665f1c2e9b1d4a0012ab0000';

export const BUDGET_KEYS = ['amount', 'categoryId', 'createdAt', 'id', 'period', 'updatedAt'];
export const OBLIGATION_KEYS = [
  'budgetedAmount',
  'categoryId',
  'createdAt',
  'description',
  'id',
  'paid',
  'payment',
  'period',
  'purchaseId',
  'transactionId',
  'updatedAt',
];

const REFRESH_LIST = 'Actualiza la lista: puede que ya se haya eliminado';
const ACTIONS: Record<string, string> = {
  VALIDATION_ERROR: 'Revisa los datos marcados',
  INVALID_SESSION: 'Vuelve a iniciar sesión',
  INTERNAL_ERROR: 'Inténtalo de nuevo en unos minutos',
  CATEGORY_NOT_FOUND: REFRESH_LIST,
  TRANSACTION_NOT_FOUND: REFRESH_LIST,
  PURCHASE_NOT_FOUND: REFRESH_LIST,
  BUDGET_NOT_FOUND: REFRESH_LIST,
  OBLIGATION_NOT_FOUND: REFRESH_LIST,
  OBLIGATION_ALREADY_PAID: 'Deshaz el pago antes de registrar otro',
  OBLIGATION_EXPENSE_IN_USE: 'Elige otro egreso o registra uno nuevo',
};

/** Comprueba estado, `code` y `action` (el texto de `message` no es parte del contrato). */
export function expectError(response: { status: number; body: Doc }, status: number, code: string) {
  expect({ status: response.status, code: response.body.code, action: response.body.action }).toEqual({
    status,
    code,
    action: ACTIONS[code],
  });
}

export type BudgetsEnvironment = PurchasesEnvironment & ReturnType<typeof helpers>;

function helpers(e: PurchasesEnvironment) {
  const { ObjectId } = mongoose.Types;
  const query = (text: string) => (text ? `?${text}` : '');

  /** Inserta directo en la base y devuelve el id; `createdAt` fija el orden de creación. */
  const seed = async (collection: InMemoryCollection, data: Doc, createdAt?: string) => {
    const doc = await collection.create(data);
    if (createdAt) collection.docs.find((d) => String(d._id) === doc.id)!.createdAt = new Date(createdAt);
    return doc.id;
  };

  const seedObligation = (data: Doc = {}, createdAt?: string) =>
    seed(
      e.obligations,
      {
        userId: USER_ID,
        categoryId: e.home._id,
        period: '2026-12',
        description: 'Arriendo',
        budgetedAmount: 1200000,
        ...(data.transactionId || data.purchaseId ? { paid: true } : {}),
        ...data,
      },
      createdAt,
    );

  const stored = (collection: InMemoryCollection, id: unknown) =>
    collection.docs.find((doc) => String(doc._id) === String(id));

  return {
    seedObligation,
    seedBudget: (data: Doc = {}, createdAt?: string) =>
      seed(
        e.budgets,
        { userId: USER_ID, categoryId: e.home._id, period: '2026-12', amount: 600000, ...data },
        createdAt,
      ),
    stored,
    newId: () => String(new ObjectId()),

    putBudget: (payload: unknown, options?: Options) => e.send('put', '/budgets', payload, options),
    listBudgets: (text = 'period=2026-12') => e.send('get', `/budgets${query(text)}`),
    deleteBudget: (id: string) => e.send('delete', `/budgets/${id}`),

    baseObligation: (changes: Doc = {}) => ({
      categoryId: e.home.id,
      period: '2026-12',
      description: 'Arriendo',
      budgetedAmount: 1200000,
      ...changes,
    }),
    createObligation: (payload: unknown, options?: Options) => e.send('post', '/fixed-obligations', payload, options),
    listObligations: (text = 'period=2026-12') => e.send('get', `/fixed-obligations${query(text)}`),
    editObligation: (id: string, payload: unknown) => e.send('patch', `/fixed-obligations/${id}`, payload),
    deleteObligation: (id: string) => e.send('delete', `/fixed-obligations/${id}`),

    baseExpense: (changes: Doc = {}) => ({ amount: 1250000, date: '2026-12-05', paymentMethod: 'TRANSFER', ...changes }),
    pay: (id: string, payload: unknown, options?: Options) =>
      e.send('post', `/fixed-obligations/${id}/payment`, payload, options),
    undo: (id: string) => e.send('delete', `/fixed-obligations/${id}/payment`),

    /** Lo guardado en obligaciones, transacciones y compras, para comprobar que nada cambió. */
    state: () => ({
      obligations: snapshot(e.obligations),
      transactions: snapshot(e.transactions),
      purchases: snapshot(e.purchases),
    }),

    /** La obligación quedó pendiente, sin ninguna referencia. */
    expectPending: (id: string) => {
      const doc = stored(e.obligations, id)!;
      expect({ paid: doc.paid, transactionId: doc.transactionId, purchaseId: doc.purchaseId }).toEqual({
        paid: false,
        transactionId: null,
        purchaseId: null,
      });
    },

    /**
     * La regla que nunca se puede romper (D5, D16): pagada si y solo si apunta a exactamente un egreso ordinario o a una
     * compra que existen.
     */
    expectConsistent: () => {
      for (const obligation of e.obligations.docs) {
        const { paid, transactionId, purchaseId } = obligation;
        expect([transactionId, purchaseId].filter(Boolean)).toHaveLength(paid ? 1 : 0);
        if (transactionId) {
          expect(stored(e.transactions, transactionId)).toMatchObject({ type: 'EXPENSE', flowType: 'REGULAR' });
        }
        if (purchaseId) expect(stored(e.purchases, purchaseId)).toMatchObject({ type: 'PURCHASE' });
      }
    },

    /** Cruce determinista de dos peticiones (ver `crossMany`) observando las colecciones de este paquete. */
    cross: async (
      point: { collection: InMemoryCollection; operation: Operation },
      first: () => request.Test,
      second: () => request.Test,
    ) => {
      const [one, two] = await crossMany(e, point, first, [second], [e.obligations, e.transactions, e.purchases]);
      return [one, two] as const;
    },
  };
}

export function useBudgetsEnvironment(): BudgetsEnvironment {
  const environment = usePurchasesEnvironment({ withBudgets: true }) as BudgetsEnvironment;
  beforeEach(() => {
    Object.assign(environment, helpers(environment));
  });
  return environment;
}
