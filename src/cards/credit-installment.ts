/** Datos de una compra que intervienen en la cuota (los nombres son los de `CreditPurchase`). */
export interface InstallmentData {
  value: number;
  installments: number;
  appliedEffectiveAnnualRate: number;
  interestFreeSingleInstallment: boolean;
}

const MAX_INSTALLMENTS = 60;

function validateRate(field: string, rate: unknown): void {
  if (typeof rate !== 'number' || !(rate >= 0 && rate <= 1)) {
    throw new RangeError(`${field} debe ser un número entre 0 y 1 (0,2921 equivale a 29,21 %).`);
  }
}

function validateInstallments(installments: unknown): void {
  if (typeof installments !== 'number' || !Number.isInteger(installments) || installments < 1 || installments > MAX_INSTALLMENTS) {
    throw new RangeError(`installments debe ser un entero entre 1 y ${MAX_INSTALLMENTS}.`);
  }
}

function validatePurchase(purchase: InstallmentData): void {
  const { value, installments, appliedEffectiveAnnualRate, interestFreeSingleInstallment } = purchase;
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError('value debe ser un número finito mayor que 0.');
  }
  validateInstallments(installments);
  validateRate('appliedEffectiveAnnualRate', appliedEffectiveAnnualRate);
  if (typeof interestFreeSingleInstallment !== 'boolean') {
    throw new RangeError('interestFreeSingleInstallment debe ser verdadero o falso.');
  }
}

/** Tasa mensual equivalente a una tasa efectiva anual: `(1 + EA)^(1/12) − 1` (ADR-014). */
export function calculateMonthlyRate(effectiveAnnualRate: number): number {
  validateRate('effectiveAnnualRate', effectiveAnnualRate);
  // expm1/log1p evitan perder precisión con tasas diminutas
  return Math.expm1(Math.log1p(effectiveAnnualRate) / 12);
}

/**
 * Cuota mensual fija `V·i / (1 − (1 + i)^(−n))`, sin redondear (RNF-11). Es `V / n` si la tasa
 * es 0 o si es una sola cuota en una tarjeta con `interestFreeSingleInstallment`.
 */
export function calculateInstallment(purchase: InstallmentData): number {
  validatePurchase(purchase);
  const { value, installments, appliedEffectiveAnnualRate, interestFreeSingleInstallment } = purchase;
  const interestFree = installments === 1 && interestFreeSingleInstallment;
  const i = calculateMonthlyRate(appliedEffectiveAnnualRate);
  if (i === 0 || interestFree) return value / installments;
  // (1 + i)^(−n) = exp(−n·log1p(i)), y log1p(i) = log1p(EA) / 12
  const denominator = -Math.expm1((-installments * Math.log1p(appliedEffectiveAnnualRate)) / 12);
  return (value * i) / denominator;
}

/** Día 1 a las 00:00 UTC del mes de la última cuota: el mes de `firstPayment` más `installments − 1` meses. */
export function calculateLastPaymentMonth(firstPayment: Date, installments: number): Date {
  if (!(firstPayment instanceof Date) || Number.isNaN(firstPayment.getTime())) {
    throw new RangeError('firstPayment debe ser una fecha válida.');
  }
  validateInstallments(installments);
  return new Date(Date.UTC(firstPayment.getUTCFullYear(), firstPayment.getUTCMonth() + installments - 1, 1));
}
