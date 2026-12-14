import type { PurchasesEnvironment } from './purchases-harness.js';

/**
 * Datos y valores de referencia del paquete 5.3.1 (total del mes y proyección por tarjeta), tal como están en
 * `criteria/05-tarjetas.md` («Datos de las pruebas»). Sin importar nada de Nest ni de producción: lo usan tanto la prueba
 * de la función pura como las de HTTP. Vive en test/ (no es producción).
 *
 * Los valores esperados se calcularon aparte del código del repo (aritmética decimal de 50 dígitos y una búsqueda binaria
 * de la cuota); aquí van con 8 decimales o más para que `toBeCloseTo(x, 6)` no quede al borde del redondeo.
 */

export interface TestPurchase {
  type: 'PURCHASE' | 'CASH_ADVANCE';
  value: number;
  installments: number;
  /** Mes del primer pago, `YYYY-MM`. */
  firstPayment: string;
  appliedEffectiveAnnualRate: number;
  interestFreeSingleInstallment: boolean;
  /** Día de la compra, `YYYY-MM-DD`. */
  date: string;
}

const purchase = (
  value: number,
  installments: number,
  firstPayment: string,
  extra: Partial<TestPurchase> = {},
): TestPurchase => ({
  type: 'PURCHASE',
  value,
  installments,
  firstPayment,
  appliedEffectiveAnnualRate: 0.2921,
  interestFreeSingleInstallment: false,
  date: '2026-11-10',
  ...extra,
});

/** Las compras A a G de «Datos de las pruebas». */
export const PURCHASES = {
  /** $1.254.700 a 12 cuotas, 2026-12 a 2027-11: el caso de la hoja del promotor. */
  A: purchase(1254700, 12, '2026-12'),
  /** Avance de $500.000 a 6 cuotas, 2026-12 a 2027-05. */
  B: purchase(500000, 6, '2026-12', { type: 'CASH_ADVANCE' }),
  /** $80.000 a 1 cuota, solo 2026-12. */
  C: purchase(80000, 1, '2026-12'),
  /** $240.000 a 3 cuotas, 2027-02 a 2027-04: futura respecto de 2026-12. */
  D: purchase(240000, 3, '2027-02'),
  /** $100.000 a 2 cuotas, 2026-09 y 2026-10: terminada en 2026-12. */
  E: purchase(100000, 2, '2026-09', { date: '2026-08-20' }),
  /** Como A pero con tasa 0,31. */
  F: purchase(1254700, 12, '2026-12', { appliedEffectiveAnnualRate: 0.31 }),
  /** $120.000 a 12 cuotas con tasa 0. */
  G: purchase(120000, 12, '2026-12', { appliedEffectiveAnnualRate: 0 }),
};

/** Cuotas de cada compra, con 8 o más decimales. */
export const INSTALLMENT = {
  A: 119802.1331718775,
  B: 89741.08506207,
  C: 81726.83193074,
  D: 83478.2471679,
  E: 51624.66686647,
  F: 120662.17031426,
  /** $80.000 a 2 cuotas con 0,2921. */
  EIGHTY_IN_2: 41299.73349318,
  /** $500.000 a 3 cuotas con 0,2921. */
  B_A_3: 173913.01493311,
};

export interface TestCharge {
  description: string;
  value: number;
  active: boolean;
}

/** Los cargos fijos de «Visa»: los activos suman $55.000. */
export const CHARGES = {
  netflix: { description: 'Netflix', value: 40000, active: true },
  insurance: { description: 'Seguro', value: 15000, active: true },
  gym: { description: 'Gimnasio', value: 60000, active: false },
};
export const ACTIVE_CHARGES = 55000;

export interface MonthRow {
  month: string;
  installments: number;
  total: number;
  outstandingBalance: number;
}

/** Escenario base (A, B y C con los tres cargos), mes a mes: de 2026-12 (referencia) a 2027-11. */
export const BASE_TABLE: MonthRow[] = [
  {
    month: '2026-12',
    installments: 291270.05016469,
    total: 346270.05016469,
    outstandingBalance: 1766528.890201,
  },
  {
    month: '2027-01',
    installments: 209543.21823395,
    total: 264543.21823395,
    outstandingBalance: 1556985.67196706,
  },
  {
    month: '2027-02',
    installments: 209543.21823395,
    total: 264543.21823395,
    outstandingBalance: 1347442.45373311,
  },
  {
    month: '2027-03',
    installments: 209543.21823395,
    total: 264543.21823395,
    outstandingBalance: 1137899.23549916,
  },
  {
    month: '2027-04',
    installments: 209543.21823395,
    total: 264543.21823395,
    outstandingBalance: 928356.01726521,
  },
  {
    month: '2027-05',
    installments: 209543.21823395,
    total: 264543.21823395,
    outstandingBalance: 718812.79903126,
  },
  {
    month: '2027-06',
    installments: 119802.13317188,
    total: 174802.13317188,
    outstandingBalance: 599010.66585939,
  },
  {
    month: '2027-07',
    installments: 119802.13317188,
    total: 174802.13317188,
    outstandingBalance: 479208.53268751,
  },
  {
    month: '2027-08',
    installments: 119802.13317188,
    total: 174802.13317188,
    outstandingBalance: 359406.39951563,
  },
  {
    month: '2027-09',
    installments: 119802.13317188,
    total: 174802.13317188,
    outstandingBalance: 239604.26634375,
  },
  {
    month: '2027-10',
    installments: 119802.13317188,
    total: 174802.13317188,
    outstandingBalance: 119802.13317188,
  },
  { month: '2027-11', installments: 119802.13317188, total: 174802.13317188, outstandingBalance: 0 },
];

/** Suma de todas las cuotas del escenario base (12·A + 6·B + 1·C). */
export const BASE_INSTALLMENTS_SUM = 2057798.94036569;

/** Los meses `YYYY-MM` de `from` a `to`, ambos incluidos. */
export const monthsOf = (from: string, to: string): string[] => {
  const [fromYear, fromMonth] = from.split('-').map(Number);
  const [toYear, toMonth] = to.split('-').map(Number);
  const list: string[] = [];
  for (
    let index = fromYear * 12 + fromMonth - 1;
    index <= toYear * 12 + toMonth - 1;
    index++
  ) {
    const year = Math.floor(index / 12);
    list.push(`${year}-${String((index % 12) + 1).padStart(2, '0')}`);
  }
  return list;
};

// ---------------------------------------------------------------------------------------------------------------------
// Entradas de la función pura
// ---------------------------------------------------------------------------------------------------------------------

/** Una compra como la recibe `calculateProjection` (con sus propiedades de más, que la función debe ignorar). */
export const asEntry = (data: TestPurchase) => ({
  type: data.type,
  date: new Date(`${data.date}T00:00:00.000Z`),
  value: data.value,
  installments: data.installments,
  appliedEffectiveAnnualRate: data.appliedEffectiveAnnualRate,
  interestFreeSingleInstallment: data.interestFreeSingleInstallment,
  firstPayment: new Date(`${data.firstPayment}-01T00:00:00.000Z`),
});

// ---------------------------------------------------------------------------------------------------------------------
// Siembra en las colecciones en memoria del arnés
// ---------------------------------------------------------------------------------------------------------------------

/** Inserta la compra directo en la base (como la guardaría el POST) y devuelve su id. */
export const seedPurchaseOf = (
  e: PurchasesEnvironment,
  cardId: string,
  data: TestPurchase,
  userId?: string,
): Promise<string> =>
  e.seedPurchase(
    cardId,
    {
      type: data.type,
      description: data.type === 'CASH_ADVANCE' ? 'Avance en efectivo' : 'Compra',
      categoryId: data.type === 'CASH_ADVANCE' ? e.otherExpenses._id : e.home._id,
      value: data.value,
      installments: data.installments,
      appliedEffectiveAnnualRate: data.appliedEffectiveAnnualRate,
      interestFreeSingleInstallment: data.interestFreeSingleInstallment,
      date: new Date(`${data.date}T00:00:00.000Z`),
      firstPayment: new Date(`${data.firstPayment}-01T00:00:00.000Z`),
    },
    userId,
  );

/** Inserta el cargo fijo directo en la base y devuelve su id. */
export const seedChargeOf = (
  e: PurchasesEnvironment,
  cardId: string,
  data: TestCharge,
  userId?: string,
): Promise<string> => e.seedCharge(cardId, userId, { ...data });

/** «Visa» (0,2921) con A, B y C y los tres cargos (Netflix y Seguro activos, Gimnasio inactivo). */
export const seedBaseScenario = async (
  e: PurchasesEnvironment,
  userId?: string,
) => {
  const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 }, userId);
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
