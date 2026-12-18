/** La configuración de aportes sin marcas de tiempo ni usuario: lo único que el cálculo necesita. */
export interface ContributionInput {
  active: boolean;
  contributionBase: number;
  healthPercentage: number;
  pensionPercentage: number;
  arlPercentage: number;
}

export interface ContributionFigures {
  health: number;
  pension: number;
  arl: number;
  total: number;
  deducted: number;
  netOwnIncome: number;
}

/**
 * Los aportes de un mes y el ingreso propio neto (RF-45, D59, D63, D65). Cada concepto es la base por su porcentaje;
 * lo descontado nunca pasa del ingreso propio, así el neto no queda negativo. Sin redondeo (RNF-11): lo hace el cliente.
 * Desactivada, todo es 0 y el ingreso propio no cambia.
 */
export function calculateContributions(settings: ContributionInput, ownIncome: number): ContributionFigures {
  if (!settings.active) return { health: 0, pension: 0, arl: 0, total: 0, deducted: 0, netOwnIncome: ownIncome };
  const of = (percentage: number) => (settings.contributionBase * percentage) / 100;
  const health = of(settings.healthPercentage);
  const pension = of(settings.pensionPercentage);
  const arl = of(settings.arlPercentage);
  const total = health + pension + arl;
  const deducted = Math.min(total, ownIncome);
  return { health, pension, arl, total, deducted, netOwnIncome: ownIncome - deducted };
}
