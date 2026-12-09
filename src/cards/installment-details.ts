import type { PurchaseType } from './credit-purchase.enums.js';
import { calculateInstallment, calculateLastPaymentMonth, type InstallmentData } from './credit-installment.js';
import { dateIndex, monthIndex } from './card-projection.js';

/** Una compra o avance con lo que necesita el detalle: sus datos de cuota, su identidad y el orden en que se registró. */
export interface DetailablePurchase extends InstallmentData {
  id: string;
  description: string;
  type: PurchaseType;
  date: Date;
  createdAt: Date;
  /** Mes del primer pago (día 1 UTC). */
  firstPayment: Date;
}

/** La cuota que una compra o avance aporta al mes consultado. La cuota va sin redondear (RNF-11). */
export interface InstallmentDetail {
  purchaseId: string;
  description: string;
  type: PurchaseType;
  /** Cuota que corresponde al mes consultado, desde 1. */
  installmentNumber: number;
  totalInstallments: number;
  installment: number;
}

/** Más reciente primero: fecha de la compra, luego creación y, si empatan, el id mayor (como texto). */
const newestFirst = (a: DetailablePurchase, b: DetailablePurchase) =>
  b.date.getTime() - a.date.getTime() ||
  b.createdAt.getTime() - a.createdAt.getTime() ||
  (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);

/**
 * Qué compras y avances componen las cuotas de un mes y cuánto aporta cada una (RF-31). Función pura: una compra es
 * vigente si `firstPayment ≤ month ≤ lastPaymentMonth` (se comparan meses, no días) y no se modifica lo recibido. Los cargos
 * fijos no entran: no son compras. La suma de las cuotas es la de `calculateProjection` para el mismo mes.
 */
export function calculateInstallmentDetails({ month, purchases }: { month: string; purchases: DetailablePurchase[] }): InstallmentDetail[] {
  const reference = monthIndex(month);
  return purchases
    .map((purchase) => ({
      purchase,
      installment: calculateInstallment(purchase),
      startIndex: dateIndex(purchase.firstPayment),
      endIndex: dateIndex(calculateLastPaymentMonth(purchase.firstPayment, purchase.installments)),
    }))
    .filter(({ startIndex, endIndex }) => startIndex <= reference && reference <= endIndex)
    .sort((a, b) => newestFirst(a.purchase, b.purchase))
    .map(({ purchase, installment, startIndex }) => ({
      purchaseId: purchase.id,
      description: purchase.description,
      type: purchase.type,
      installmentNumber: reference - startIndex + 1,
      totalInstallments: purchase.installments,
      installment,
    }));
}
