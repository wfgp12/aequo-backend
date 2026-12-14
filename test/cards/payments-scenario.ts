import type { PurchasesEnvironment } from './purchases-harness.js';
import {
  PURCHASES,
  seedChargeOf,
  seedPurchaseOf,
  seedBaseScenario,
} from './projection-scenario.js';

/**
 * Datos y valores de referencia del paquete 5.3.2 (registro del pago de una tarjeta), tal como están en
 * `criteria/05-tarjetas.md` («Valores de referencia» y «Datos de las pruebas»). Vive en test/ (no es producción).
 *
 * Los valores se calcularon aparte del código del repo (aritmética decimal de 50 dígitos): el total estimado del
 * escenario base de 5.3.1 y su diferencia con cada pago (`difference = paid − estimated`). Se verifican con 6 decimales
 * (`toBeCloseTo(x, 6)`); aquí van con más decimales para que la comparación no quede al borde del redondeo.
 */

/** Total estimado de «Visa» (escenario base) en cada mes, sin redondear. */
export const ESTIMATED = {
  /** A + B + C + 55.000. */
  dec2026: 346270.0501646855,
  /** Solo los cargos activos (nada vence todavía). */
  nov2026: 55000,
  /** A + B + 55.000. */
  jan2027: 264543.2182339475,
  /** A + 55.000. */
  jun2027: 174802.1331718775,
  /** Solo los cargos activos (todo terminó o no empieza). */
  dec2099: 55000,
  /** Cuota de la tarjeta «Cero» ($120.000 a 12 cuotas con tasa 0). */
  zero: 10000,
};

/** Los campos de un pago (sin `comparison`), ordenados. */
export const PAYMENT_KEYS = [
  'cardId',
  'createdAt',
  'date',
  'description',
  'id',
  'paymentMethod',
  'value',
];

/** Los campos del pago que devuelve el POST, ordenados. */
export const POST_KEYS = [...PAYMENT_KEYS, 'comparison'].sort();

/** Los campos de `comparison`, ordenados. */
export const COMPARISON_KEYS = [
  'difference',
  'estimated',
  'month',
  'paid',
];

/** Lo que nunca debe salir en un pago. */
export const FORBIDDEN_PAYMENT_KEYS = [
  'userId',
  '_id',
  '__v',
  'type',
  'amount',
  'flowType',
];

/**
 * Los campos del nivel superior de la proyección con `paid` y `difference` (CA-RF32-34) y con `details`
 * (CA-RF31-18, paquete 5.3.6: modifica CA-RF32-34, de nueve a diez claves), ordenados.
 */
export const TOP_LEVEL_KEYS_WITH_PAYMENTS = [
  'cardId',
  'details',
  'difference',
  'fixedCharges',
  'installments',
  'month',
  'outstandingBalance',
  'paid',
  'projection',
  'total',
];

/** Todo lo guardado en una colección, con marcas de tiempo: para comprobar que nada cambió (ni siquiera `updatedAt`). */
export const stateOf = (...collections: Array<{ docs: unknown[] }>) =>
  JSON.stringify(collections.map((collection) => collection.docs));

/** Todas las colecciones de la aplicación de pruebas, en una sola foto. */
export const fullState = (e: PurchasesEnvironment) =>
  stateOf(
    e.cards,
    e.charges,
    e.purchases,
    e.transactions,
    e.categories,
    e.idempotencyKeys,
  );

/** Las transacciones guardadas que son pagos de tarjeta. */
export const savedPayments = (e: PurchasesEnvironment) =>
  e.transactions.docs.filter(
    (doc) => doc.flowType === 'CARD_PAYMENT',
  );

/** «Cero» (tasa 0) con la compra G ($120.000 a 12 cuotas, 2026-12): estimado de 2026-12 = 10.000. */
export const seedZeroCard = async (
  e: PurchasesEnvironment,
  userId?: string,
) => {
  const zero = await e.seedCard({ name: 'Cero', effectiveAnnualRate: 0 }, userId);
  await seedPurchaseOf(e, zero, PURCHASES.G, userId);
  return zero;
};

/**
 * «Visa» con el escenario base de 5.3.1, pero con el avance B registrado por la API (`POST …/cash-advances`): así tiene su
 * transacción de dinero recibido con el `cardId` de la tarjeta. El total estimado es el mismo que el del escenario base.
 */
export const seedScenarioWithRealCashAdvance = async (e: PurchasesEnvironment) => {
  const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
  const purchases = {
    A: await seedPurchaseOf(e, visa, PURCHASES.A),
    C: await seedPurchaseOf(e, visa, PURCHASES.C),
  };
  const charges = {
    netflix: await seedChargeOf(e, visa, {
      description: 'Netflix',
      value: 40000,
      active: true,
    }),
    insurance: await seedChargeOf(e, visa, {
      description: 'Seguro',
      value: 15000,
      active: true,
    }),
    gym: await seedChargeOf(e, visa, {
      description: 'Gimnasio',
      value: 60000,
      active: false,
    }),
  };
  const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());
  expect(cashAdvance.status).toBe(201);
  return { visa, purchases, charges, cashAdvanceId: cashAdvance.body.id as string };
};

export { seedBaseScenario };
