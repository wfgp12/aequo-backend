import mongoose from 'mongoose';
import request from 'supertest';
import type { InMemoryCollection } from '../common/in-memory-collection.js';
import { day, near, type CardData, type Options, type PurchasesEnvironment } from './purchases-harness.js';
import { CHARGES, PURCHASES, seedChargeOf, seedPurchaseOf, type TestPurchase } from './projection-scenario.js';

export { near };

/**
 * Datos y valores de referencia de los paquetes 105 y 107 (deuda pendiente de la tarjeta, cupo disponible, próximo pago y
 * resumen de deuda), tal como están en `criteria/08-card-debt.md` («Reference values» y «Test data»). Vive en test/ (no es
 * producción).
 *
 * Las cifras se calcularon aparte del código del repo (aritmética decimal de 50 dígitos) y van con 8 decimales: se
 * comparan con `toBeCloseTo(x, 6)` (`near`).
 */

const ObjectId = mongoose.Types.ObjectId;

/** El reloj de las pruebas: 2026-12-15 al mediodía UTC (el mes de referencia es 2026-12). */
export const NOW = '2026-12-15T12:00:00Z';

/** Las doce claves de una tarjeta (D6), ordenadas. */
export const CARD_KEYS_12 = [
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
].sort();

/** Valores de referencia (escenario base «Visa» de 5.3.1 y las demás tarjetas de 08-card-debt.md). */
export const V = {
  /** 12·A: la compra de referencia del promotor ($1.254.700 a 12 cuotas, 29,21 % E.A.). */
  twelveA: 1437625.59806253,
  /** Todas las cuotas del escenario base: 12A + 6B + C (los cargos fijos NO son deuda). */
  base: 2057798.94036569,
  /** `outstandingBalance` de diciembre del escenario base (11A + 5B). */
  outstanding: 1766528.890201,
  /** Con 300.000 pagados en diciembre. */
  paid300: 1812798.94036569,
  /** Con 346.270,05 pagados en diciembre (el estimado redondeado hacia abajo al centavo). */
  paid34627005: 1766528.89036569,
  /** Con 200.000 pagados en diciembre (los cargos de 55.000 y 145.000 de cuotas). */
  paid200: 1912798.94036569,
  /** Sin la compra C. */
  withoutC: 1976072.10843495,
  /** Sin C y con B a 3 cuotas. */
  withoutCBThree: 1959364.64286187,
  /** Futura: D ($240.000 a 3 cuotas desde 2027-02), tres cuotas. */
  futura: 250434.74150369,
  /** Futura con dos cuotas por pagar. */
  futuraTwo: 166956.49433579,
  /** Compra E ($100.000 a 2 cuotas desde 2026-09): las dos cuotas y la última. */
  eBoth: 103249.33373294,
  eLast: 51624.66686647,
  /** A con primer pago en 2026-06, visto en diciembre: 6 cuotas. */
  sixA: 718812.79903126,
  /** 12A + 12F (A con 0,2921 y F con 0,31). */
  aAndF: 2885571.64183366,
  /** Débito: 80.000 sin interés + 2 × 41.299,73349318. */
  debito: 162599.46698635,
  /** El avance B: 6 cuotas. */
  sixB: 538446.51037242,
  /** Estimado (cuotas + cargos) de cada mes de «Visa» base. */
  nextDec: 346270.05016469,
  nextJan: 264543.21823395,
  nextJun27: 174802.13317188,
  /** Las cuatro tarjetas: Visa base + Cero + Futura + Vacía. */
  cards4: 2428233.68186937,
  /** Los préstamos del usuario A a 2026-12-15 (Pedro 550.000 + Ana 1.250.000 + Luis 1.020.000). */
  loans: 2820000,
  total: 5248233.68186937,
};

// ---------------------------------------------------------------------------------------------------------------------
// Atajos HTTP
// ---------------------------------------------------------------------------------------------------------------------

/** `GET /cards` (con `X-Time-Zone` si `options.zone`). */
export const listCards = (e: PurchasesEnvironment, options?: Options) => e.send('get', '/cards', undefined, options);

/** La tarjeta con ese id dentro de `GET /cards` (comprueba que la respuesta sea 200 y que la tarjeta esté). */
export const cardById = async (e: PurchasesEnvironment, id: string, options?: Options) => {
  const response = await listCards(e, options);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  const card = (response.body.items as Array<Record<string, any>>).find((item) => item.id === id);
  expect(card, 'la tarjeta no está en la lista').toBeDefined();
  return card as Record<string, any>;
};

/** `totalDebt` de la tarjeta en `GET /cards`; falla si no es un número. */
export const debtOf = async (e: PurchasesEnvironment, id: string, options?: Options) => {
  const { totalDebt } = await cardById(e, id, options);
  expect(typeof totalDebt, 'totalDebt debe ser un número').toBe('number');
  return totalDebt as number;
};

/** `PATCH /cards/:id` que debe responder 200 (devuelve el cuerpo). */
export const setCard = async (e: PurchasesEnvironment, id: string, changes: Record<string, unknown>, options?: Options) => {
  const response = await e.editCard(id, changes, options);
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  return response.body as Record<string, any>;
};

/** `POST /cards` que debe responder 201 (devuelve el cuerpo). */
export const createCardOk = async (e: PurchasesEnvironment, body: Record<string, unknown>, options?: Options) => {
  const response = await e.send('post', '/cards', { effectiveAnnualRate: 0.2921, ...body }, options);
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body as Record<string, any>;
};

/** Registra un pago de tarjeta por la API (debe responder 201) y devuelve el cuerpo. */
export const payCard = async (e: PurchasesEnvironment, cardId: string, value: number, date = '2026-12-05') => {
  const response = await e.createPayment(cardId, e.basePayment({ value, date }));
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return response.body as Record<string, any>;
};

/** Una petición con cuerpo JSON escrito a mano (para `1e400` o `-0`, que `JSON.stringify` no produce). */
export const rawJson = (e: PurchasesEnvironment, method: 'post' | 'patch', route: string, text: string, options?: Options) => {
  let req = request(e.app.getHttpServer())[method](route).set('Content-Type', 'application/json');
  if (options?.token !== null) req = req.set('Authorization', `Bearer ${options?.token ?? e.token}`);
  return req.send(text);
};

// ---------------------------------------------------------------------------------------------------------------------
// Siembra
// ---------------------------------------------------------------------------------------------------------------------

/** «Visa» base de 5.3.1 (A, B, C y los tres cargos) con los datos nuevos de la tarjeta (`creditLimit`, `paymentDay`…). */
export const seedBaseCard = async (e: PurchasesEnvironment, data: CardData = {}, userId?: string) => {
  const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921, ...data }, userId);
  const purchases = {
    A: await seedPurchaseOf(e, visa, PURCHASES.A, userId),
    B: await seedPurchaseOf(e, visa, PURCHASES.B, userId),
    C: await seedPurchaseOf(e, visa, PURCHASES.C, userId),
  };
  const charges = {
    netflix: await seedChargeOf(e, visa, CHARGES.netflix, userId),
    insurance: await seedChargeOf(e, visa, CHARGES.insurance, userId),
    gym: await seedChargeOf(e, visa, CHARGES.gym, userId),
  };
  return { visa, purchases, charges };
};

/** «Cero» (tasa 0) con G, con los datos nuevos de la tarjeta. */
export const seedZeroWith = async (e: PurchasesEnvironment, data: CardData = {}, userId?: string) => {
  const zero = await e.seedCard({ name: 'Cero', effectiveAnnualRate: 0, ...data }, userId);
  await seedPurchaseOf(e, zero, PURCHASES.G, userId);
  return zero;
};

/** `nextPayment` de la tarjeta debe ser `{ amount, date }` con exactamente esas dos claves, la fecha dada y el monto sin redondear. */
export const expectNext = (card: Record<string, any>, date: string, amount: number) => {
  expect(card.nextPayment, 'nextPayment no está en la respuesta').toBeTruthy();
  expect(Object.keys(card.nextPayment).sort()).toEqual(['amount', 'date']);
  expect(card.nextPayment.date).toBe(date);
  near(card.nextPayment.amount, amount, 6);
};

/** `value` de la figura (número) con 6 decimales. */
export const same = (actual: unknown, expected: number) => near(actual, expected, 6);

/** «Futura» (0,2921) con la compra D ($240.000 a 3 cuotas desde 2027-02), sin cargos. */
export const seedFutura = async (e: PurchasesEnvironment, data: CardData = {}, userId?: string) => {
  const futura = await e.seedCard({ name: 'Futura', effectiveAnnualRate: 0.2921, ...data }, userId);
  await seedPurchaseOf(e, futura, PURCHASES.D, userId);
  return futura;
};

/** «Solo cargos»: sin compras y con un cargo fijo activo de $55.000. */
export const seedOnlyCharges = async (e: PurchasesEnvironment, data: CardData = {}, userId?: string) => {
  const card = await e.seedCard({ name: 'Solo cargos', ...data }, userId);
  await seedChargeOf(e, card, { description: 'Netflix', value: 55000, active: true }, userId);
  return card;
};

/** Una compra de $80.000 con las cuotas y la bandera dadas (primer pago en 2026-12). */
export const eighty = (installments: number, interestFree: boolean): TestPurchase => ({
  ...PURCHASES.C,
  installments,
  interestFreeSingleInstallment: interestFree,
});

/** Cuatro tarjetas de A: «Visa» base ya sembrada (pasa su id), «Cero», «Futura» y «Vacía». */
export const seedFourCards = async (e: PurchasesEnvironment, visa: string, zero: string) => {
  const futura = await seedFutura(e);
  const empty = await e.seedCard({ name: 'Vacía', effectiveAnnualRate: 0.2921 });
  return { visa, zero, futura, empty };
};

// ---------------------------------------------------------------------------------------------------------------------
// Lecturas simuladas
// ---------------------------------------------------------------------------------------------------------------------

/** Cuenta, por colección, las lecturas (`find`, `findOne`, `countDocuments`, `exists`) hechas mientras esté activa. */
export const countReads = (collections: Record<string, InMemoryCollection>) => {
  const counts: Record<string, number> = Object.fromEntries(Object.keys(collections).map((name) => [name, 0]));
  for (const [name, collection] of Object.entries(collections)) {
    collection.onOperation = (operation) => {
      if (operation === 'read') counts[name]++;
    };
  }
  return {
    counts,
    stop: () => {
      for (const collection of Object.values(collections)) collection.onOperation = undefined;
    },
  };
};

/** Hace que toda lectura de la colección falle como si la base no respondiera (CA-RF48-69). */
export const failReadsOf = (collection: InMemoryCollection) => {
  collection.onOperation = (operation) => {
    if (operation === 'read') throw new Error('Fallo simulado de lectura de la base de datos');
  };
};

// ---------------------------------------------------------------------------------------------------------------------
// Préstamos del usuario A (tabla de 6.1.3) y de otros usuarios
// ---------------------------------------------------------------------------------------------------------------------

interface LoanSeed {
  amount: number;
  date: string;
}

/** Siembra una deuda con sus préstamos y abonos directo en las colecciones (como las dejaría la API). */
export const seedDebtOf = async (
  e: PurchasesEnvironment,
  debt: { creditor: string; interestType?: string; interestValue?: number; settled?: boolean },
  loans: LoanSeed[],
  payments: LoanSeed[] = [],
  userId = '665f1c2e9b1d4a0012ab34cd',
) => {
  const created = await e.debts.create({ userId: new ObjectId(userId), ...debt });
  for (const loan of loans) {
    await e.transactions.create({
      userId: new ObjectId(userId),
      type: 'INCOME',
      amount: loan.amount,
      date: day(loan.date),
      description: 'Préstamo recibido',
      paymentMethod: 'CASH',
      flowType: 'BORROWED_MONEY',
      debtId: created._id,
    });
  }
  for (const payment of payments) {
    await e.transactions.create({
      userId: new ObjectId(userId),
      type: 'EXPENSE',
      amount: payment.amount,
      date: day(payment.date),
      paymentMethod: 'CASH',
      flowType: 'DEBT_PAYMENT',
      debtId: created._id,
    });
  }
  return created.id as string;
};

/** Los cuatro préstamos de «Test data»: `GET /debts` da `totalOwed` 2.820.000 a 2026-12-15. */
export const seedTestLoans = async (e: PurchasesEnvironment, userId?: string) => ({
  pedro: await seedDebtOf(
    e,
    { creditor: 'Pedro', interestType: 'NO_INTEREST', interestValue: 0 },
    [
      { amount: 500000, date: '2026-01-10' },
      { amount: 200000, date: '2026-02-25' },
    ],
    [{ amount: 150000, date: '2026-03-10' }],
    userId,
  ),
  ana: await seedDebtOf(
    e,
    { creditor: 'Ana', interestType: 'FIXED_AMOUNT', interestValue: 150000 },
    [
      { amount: 1000000, date: '2026-01-10' },
      { amount: 500000, date: '2026-02-25' },
    ],
    [{ amount: 400000, date: '2026-03-10' }],
    userId,
  ),
  luis: await seedDebtOf(e, { creditor: 'Luis', interestType: 'RATE', interestValue: 0.02 }, [{ amount: 1000000, date: '2026-11-15' }], [], userId),
  zoe: await seedDebtOf(
    e,
    { creditor: 'Zoe', interestType: 'NO_INTEREST', interestValue: 0, settled: true },
    [{ amount: 500000, date: '2026-01-10' }],
    [{ amount: 600000, date: '2026-02-10' }],
    userId,
  ),
});

// ---------------------------------------------------------------------------------------------------------------------
// El resumen de deuda (#105)
// ---------------------------------------------------------------------------------------------------------------------

/** `GET /debt-summary` (con `X-Time-Zone` si `options.zone`). */
export const getSummary = (e: PurchasesEnvironment, options?: Options) => e.send('get', '/debt-summary', undefined, options);

/** Los datos de «Test data» del usuario A: las cuatro tarjetas (Visa base, Cero, Futura, Vacía) y los cuatro préstamos. */
export const seedWorld = async (e: PurchasesEnvironment, userId?: string) => {
  const base = await seedBaseCard(e, {}, userId);
  const zero = await seedZeroWith(e, {}, userId);
  const futura = await seedFutura(e, {}, userId);
  const empty = await e.seedCard({ name: 'Vacía', effectiveAnnualRate: 0.2921 }, userId);
  const loans = await seedTestLoans(e, userId);
  return { ...base, zero, futura, empty, loans };
};
