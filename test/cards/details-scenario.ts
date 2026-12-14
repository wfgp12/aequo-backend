import { PURCHASES, INSTALLMENT, asEntry } from './projection-scenario.js';
import type { TestPurchase } from './projection-scenario.js';

/**
 * Datos y valores esperados del paquete 5.3.6 (detalle por compra en la proyección de la tarjeta), tal como están en
 * `criteria/05-tarjetas.md`. Sin importar nada de Nest ni de producción: los usan la prueba de la función pura y las de
 * HTTP. Vive en test/ (no es producción). Los valores salen de los de 5.3.1 (`projection-scenario.ts`).
 */

/** Las seis claves de cada elemento del `details`, ordenadas (CA-RF31-17). */
export const ITEM_KEYS = [
  'description',
  'installment',
  'installmentNumber',
  'purchaseId',
  'totalInstallments',
  'type',
];

/** Lo que nunca debe salir en un elemento del detalle. */
export const FORBIDDEN_ITEM_KEYS = [
  'id',
  '_id',
  'userId',
  '__v',
  'categoryId',
  'date',
  'value',
  'appliedEffectiveAnnualRate',
  'interestFreeSingleInstallment',
  'lastPaymentMonth',
  'firstPayment',
  'installments',
  'cardId',
];

/** Las diez claves del nivel superior de la proyección (CA-RF31-18), ordenadas. */
export const TOP_LEVEL_KEYS_WITH_DETAILS = [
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

export interface DetailItem {
  purchaseId: string;
  description: string;
  type: 'PURCHASE' | 'CASH_ADVANCE';
  installmentNumber: number;
  totalInstallments: number;
  installment: number;
}

export type PurchaseName = 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';

/** Cuota de cada compra, con 8 o más decimales. */
export const INSTALLMENT_OF: Record<'A' | 'B' | 'C' | 'D' | 'E' | 'F', number> = {
  A: INSTALLMENT.A,
  B: INSTALLMENT.B,
  C: INSTALLMENT.C,
  D: INSTALLMENT.D,
  E: INSTALLMENT.E,
  F: INSTALLMENT.F,
};

/** Descripción con la que siembra el arnés cada tipo de compra (`projection-scenario.ts`). */
export const SEEDED_DESCRIPTION = {
  PURCHASE: 'Compra',
  CASH_ADVANCE: 'Avance en efectivo',
} as const;

/** El elemento esperado de una compra del escenario (A, B, C, D, E, F), con su id y el número de cuota del mes. */
export const elementOf = (
  name: 'A' | 'B' | 'C' | 'D' | 'E' | 'F',
  purchaseId: string,
  installmentNumber: number,
): DetailItem => ({
  purchaseId,
  description: SEEDED_DESCRIPTION[PURCHASES[name].type],
  type: PURCHASES[name].type,
  installmentNumber,
  totalInstallments: PURCHASES[name].installments,
  installment: INSTALLMENT_OF[name],
});

/**
 * El detalle del escenario base (A, B y C creadas en ese orden y con la misma fecha: la creada después va primero),
 * mes a mes, de 2026-12 a 2027-11: `[purchase, número purchaseOf installment]` (CA-RF31-22).
 */
export const BASE_DETAILS: Record<string, Array<['A' | 'B' | 'C', number]>> = {
  '2026-12': [['C', 1], ['B', 1], ['A', 1]],
  '2027-01': [['B', 2], ['A', 2]],
  '2027-02': [['B', 3], ['A', 3]],
  '2027-03': [['B', 4], ['A', 4]],
  '2027-04': [['B', 5], ['A', 5]],
  '2027-05': [['B', 6], ['A', 6]],
  '2027-06': [['A', 7]],
  '2027-07': [['A', 8]],
  '2027-08': [['A', 9]],
  '2027-09': [['A', 10]],
  '2027-10': [['A', 11]],
  '2027-11': [['A', 12]],
};

/** El detalle esperado del escenario base en un mes, con los ids de las compras sembradas. */
export const baseDetailsOf = (
  month: string,
  ids: { A: string; B: string; C: string },
): DetailItem[] =>
  BASE_DETAILS[month].map(([name, num]) => elementOf(name, ids[name], num));

/** El elemento sin la cuota: para comparar con `toEqual` lo que no es monto (la cuota se compara con `toBeCloseTo`). */
export const withoutInstallment = ({ installment: _installment, ...rest }: DetailItem) => rest;

/**
 * Compara el detalle recibido con el esperado: mismos elementos en el mismo orden, con la cuota a 6 decimales
 * (`decimals`, o 2 para el valor de la hoja del promotor).
 */
export const assertDetails = (
  actual: unknown,
  expectedValue: DetailItem[],
  decimals = 6,
) => {
  expect(Array.isArray(actual)).toBe(true);
  const list = actual as DetailItem[];
  expect(list.map(withoutInstallment)).toEqual(expectedValue.map(withoutInstallment));
  list.forEach((element, index) => {
    expect(typeof element.installment).toBe('number');
    expect(Number.isFinite(element.installment)).toBe(true);
    expect(element.installment).toBeCloseTo(expectedValue[index].installment, decimals);
  });
};

/** La misma comparación sin importar el orden (se ordena por `purchaseId`). */
export const assertDetailsUnordered = (
  actual: unknown,
  expectedValue: DetailItem[],
  decimals = 6,
) => {
  const byId = (a: DetailItem, b: DetailItem) =>
    a.purchaseId.localeCompare(b.purchaseId);
  expect(Array.isArray(actual)).toBe(true);
  assertDetails(
    [...(actual as DetailItem[])].sort(byId),
    [...expectedValue].sort(byId),
    decimals,
  );
};

// ---------------------------------------------------------------------------------------------------------------------
// Entradas de la función pura
// ---------------------------------------------------------------------------------------------------------------------

/** Ids de las compras A a G en las pruebas de la función pura. */
export const FUNCTION_IDS: Record<PurchaseName, string> = {
  A: '665f1c2a9b1e4a0012a3b4a1',
  B: '665f1c2a9b1e4a0012a3b4b2',
  C: '665f1c2a9b1e4a0012a3b4c3',
  D: '665f1c2a9b1e4a0012a3b4d4',
  E: '665f1c2a9b1e4a0012a3b4e5',
  F: '665f1c2a9b1e4a0012a3b4f6',
  G: '665f1c2a9b1e4a0012a3b4a7',
};

/**
 * Una compra como la recibe `calculateInstallmentDetails`: lo de `asEntry` (tipo, fecha, valor, cuotas, tasa, bandera y
 * primer pago) más `id`, `description` y `createdAt` (el segundo `secondOne` de la hora de siembra: crece con el orden de creación).
 */
export const detailEntry = (
  data: TestPurchase,
  id: string,
  secondOne: number,
  description?: string,
) => ({
  ...asEntry(data),
  id,
  description: description ?? SEEDED_DESCRIPTION[data.type],
  createdAt: new Date(Date.UTC(2026, 10, 1, 10, 0, secondOne)),
});
