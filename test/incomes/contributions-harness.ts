import mongoose from 'mongoose';
import type request from 'supertest';
import type { Doc } from '../common/in-memory-collection.js';
import { InMemoryContributionSettings } from './contributions-collections.js';
import {
  expectError,
  type IncomesEnvironment,
  type Options,
  OTHER_USER_ID,
  USER_ID,
  useIncomesEnvironment,
  uuid,
} from './incomes-harness.js';

/**
 * Arnés del paquete 7.2.2 (RF-45): el de ingresos recurrentes con `contributionsettings` real en memoria y con
 * `BudgetsModule` montado (para comprobar que lo existente no cambia). Vive en test/ (no es producción).
 */

export { expectError, OTHER_USER_ID, USER_ID, uuid };

/** La configuración del ejemplo trabajado de los criterios: base 2.000.000, salud 4 %, pensión 4 %, ARL 0,522 %. */
export const WORKED_EXAMPLE = {
  active: true,
  contributionBase: 2000000,
  healthPercentage: 4,
  pensionPercentage: 4,
  arlPercentage: 0.522,
};

/** Las claves exactas de `ContributionSettings` y de `ContributionsSummary`, en orden alfabético. */
export const SETTINGS_KEYS = [
  'active',
  'arlPercentage',
  'contributionBase',
  'healthPercentage',
  'pensionPercentage',
  'updatedAt',
];
export const SUMMARY_KEYS = [
  'active',
  'arl',
  'deducted',
  'health',
  'netOwnIncome',
  'ownIncome',
  'pension',
  'period',
  'total',
];

/** Las cifras del resumen son en pesos con precisión completa: se comparan con 2 decimales de tolerancia. */
export interface Figures {
  period?: string;
  active?: boolean;
  ownIncome: number;
  health: number;
  pension: number;
  arl: number;
  total: number;
  deducted: number;
  netOwnIncome: number;
}

const AMOUNTS = ['ownIncome', 'health', 'pension', 'arl', 'total', 'deducted', 'netOwnIncome'] as const;

/** Comprueba las claves exactas del resumen y cada monto con tolerancia (`toBeCloseTo(valor, 2)`). */
export function expectSummary(body: Doc, expected: Figures) {
  expect(Object.keys(body).sort()).toEqual(SUMMARY_KEYS);
  for (const field of AMOUNTS) {
    expect(body[field], `${field}: ${JSON.stringify(body)}`).toBeCloseTo(expected[field], 2);
  }
  if (expected.period !== undefined) expect(body.period).toBe(expected.period);
  if (expected.active !== undefined) expect(body.active).toBe(expected.active);
}

/** Todo en cero: lo que da un mes sin aportes (sin configuración o desactivados) para el ingreso propio dado. */
export const noContributions = (ownIncome: number): Figures => ({
  ownIncome,
  health: 0,
  pension: 0,
  arl: 0,
  total: 0,
  deducted: 0,
  netOwnIncome: ownIncome,
});

/** El ejemplo trabajado sobre 3.500.000 de ingreso propio. */
export const WORKED_FIGURES: Figures = {
  ownIncome: 3500000,
  health: 80000,
  pension: 80000,
  arl: 10440,
  total: 170440,
  deducted: 170440,
  netOwnIncome: 3329560,
};

export type ContributionsEnvironment = IncomesEnvironment & ReturnType<typeof helpers>;

function helpers(e: IncomesEnvironment) {
  const { ObjectId } = mongoose.Types;

  /** Inserta directo una transacción del usuario (A por defecto); `date` es `YYYY-MM-DD`. */
  const seed = (date: string, amount: number, extra: Doc = {}, userId = USER_ID) =>
    e.transactions.create({
      userId: new ObjectId(userId),
      type: 'INCOME',
      flowType: 'REGULAR',
      amount,
      date: new Date(`${date}T00:00:00.000Z`),
      categoryId: e.salary._id,
      paymentMethod: 'TRANSFER',
      description: 'Ingreso',
      ...extra,
    });

  return {
    seed,
    /** Los datos base de los criterios: 3.000.000 y 500.000 de ingreso propio en 2026-12. */
    seedBaseIncome: async (userId = USER_ID) => {
      await seed('2026-12-05', 3000000, { categoryId: e.salary._id }, userId);
      await seed('2026-12-20', 500000, { categoryId: e.otherIncome._id }, userId);
    },
    getSettings: (text = '', options?: Options) =>
      e.send('get', `/contributions/settings${text}`, undefined, options),
    putSettings: (payload: unknown, options?: Options, text = ''): request.Test =>
      e.send('put', `/contributions/settings${text}`, payload, options),
    summary: (text = '?month=2026-12', options?: Options) =>
      e.send('get', `/contributions/summary${text}`, undefined, options),
    /** Guarda la configuración por la API (espera 200) y devuelve su cuerpo. */
    save: async (payload: unknown = WORKED_EXAMPLE, options?: Options) => {
      const response = await e.send('put', '/contributions/settings', payload, options);
      expect(response.status, JSON.stringify(response.body)).toBe(200);
      return response.body as Doc;
    },
    /** Lo guardado en `contributionsettings`, sin marcas de tiempo. */
    storedSettings: () =>
      e.contributionSettings.docs.map((doc) => {
        const { createdAt: _created, updatedAt: _updated, ...rest } = doc;
        return JSON.parse(JSON.stringify(rest));
      }),
    /** Cuenta las escrituras que llegan a `contributionsettings` y a `transactions` mientras corre `action`. */
    countWrites: async (action: () => Promise<unknown>) => {
      let writes = 0;
      for (const collection of [e.contributionSettings, e.transactions]) {
        collection.onOperation = (operation) => {
          if (operation !== 'read') writes++;
        };
      }
      try {
        await action();
      } finally {
        for (const collection of [e.contributionSettings, e.transactions]) collection.onOperation = undefined;
      }
      return writes;
    },
  };
}

export function useContributionsEnvironment(): ContributionsEnvironment {
  const environment = useIncomesEnvironment({
    contributionSettings: () => new InMemoryContributionSettings(),
    withBudgets: true,
  }) as ContributionsEnvironment;
  beforeEach(() => {
    Object.assign(environment, helpers(environment));
  });
  return environment;
}
