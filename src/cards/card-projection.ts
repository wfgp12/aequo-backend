import { calculateInstallment, calculateLastPaymentMonth, type InstallmentData } from './credit-installment.js';

/** Una compra o avance de la tarjeta: lo que intervienen en la cuota y el mes del primer pago (día 1 UTC). */
export interface ProjectablePurchase extends InstallmentData {
  firstPayment: Date;
}

/** Un cargo fijo de la tarjeta; solo cuentan los activos. */
export interface ProjectableCharge {
  value: number;
  active: boolean;
}

/** Las cifras de un mes. Todos los montos van sin redondear (RNF-11). */
export interface ProjectedMonth {
  /** `YYYY-MM`. */
  month: string;
  /** Suma de las cuotas vigentes de compras y avances. */
  installments: number;
  /** Suma de los cargos fijos activos. */
  fixedCharges: number;
  /** `installments` + `fixedCharges`. */
  total: number;
  /** Suma de las cuotas de los meses posteriores (con intereses; sin cargos fijos ni pagos). */
  outstandingBalance: number;
}

export interface CardProjection extends ProjectedMonth {
  /** Los meses siguientes al de referencia, contiguos, hasta el último pago más lejano (`[]` si no hay más cuotas). */
  projection: ProjectedMonth[];
}

const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** Posición absoluta del mes (años · 12 + mes), para recorrer meses sin pasar por fechas. */
export const dateIndex = (date: Date) => date.getUTCFullYear() * 12 + date.getUTCMonth();

const monthText = (index: number) =>
  `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`;

export function monthIndex(month: unknown): number {
  const parts = typeof month === 'string' ? MONTH_PATTERN.exec(month) : null;
  if (!parts) throw new RangeError('month debe tener el formato YYYY-MM con un mes de 01 a 12.');
  return Number(parts[1]) * 12 + Number(parts[2]) - 1;
}

/**
 * Total del mes, saldo pendiente y proyección de una tarjeta (RF-30, RF-31). Función pura: recibe las compras y los
 * cargos de **una** tarjeta. Cada compra aporta su cuota (con su tasa y su bandera) del mes de su primer pago al de su
 * último, ambos incluidos. Los cargos activos se repiten en cada mes sin alargar la proyección. El saldo pendiente de
 * un mes es la suma de las cuotas de los meses posteriores: incluye las compras que aún no empiezan y no descuenta pagos.
 */
export function calculateProjection({
  month,
  purchases,
  charges,
}: {
  month: string;
  purchases: ProjectablePurchase[];
  charges: ProjectableCharge[];
}): CardProjection {
  const reference = monthIndex(month);
  const current = purchases.map((purchase) => ({
    installment: calculateInstallment(purchase),
    startIndex: dateIndex(purchase.firstPayment),
    endIndex: dateIndex(calculateLastPaymentMonth(purchase.firstPayment, purchase.installments)),
  }));
  const fixedCharges = charges.reduce((sum, charge) => (charge.active ? sum + charge.value : sum), 0);
  const last = Math.max(reference, ...current.map(({ endIndex }) => endIndex));

  const installmentsByMonth = Array.from({ length: last - reference + 1 }, (_, position) => {
    const index = reference + position;
    return current.reduce((sum, v) => (v.startIndex <= index && index <= v.endIndex ? sum + v.installment : sum), 0);
  });

  // De atrás hacia adelante: el saldo de un mes es el del siguiente más la cuota del siguiente.
  let outstandingBalance = 0;
  const rows: ProjectedMonth[] = [];
  for (let position = installmentsByMonth.length - 1; position >= 0; position--) {
    const installments = installmentsByMonth[position];
    rows.unshift({
      month: monthText(reference + position),
      installments,
      fixedCharges,
      total: installments + fixedCharges,
      outstandingBalance,
    });
    outstandingBalance += installments;
  }
  return { ...rows[0], projection: rows.slice(1) };
}
