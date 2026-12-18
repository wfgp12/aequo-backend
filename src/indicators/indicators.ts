export interface IndicatorsInput {
  ownIncome: number;
  deductedContributions: number;
  borrowedMoney: number;
  expenses: number;
}

export interface IndicatorsFigures extends IndicatorsInput {
  netOwnIncome: number;
  savings: number;
  committedPercentage: number | null;
  savedPercentage: number | null;
}

/**
 * Los indicadores de un mes (RF-43, D1 a D5). Los porcentajes son sobre el ingreso propio neto: sin ese ingreso no hay
 * base y valen `null` (nunca 0, NaN ni Infinity). Sin tope y sin redondeo (RNF-11): `committedPercentage` puede pasar de
 * 100 y `savedPercentage` ser negativo, y suman 100. El dinero recibido (`borrowedMoney`) solo se informa aparte: no
 * entra en el ingreso propio, el ahorro ni los porcentajes (ADR-014).
 */
export function calculateIndicators({
  ownIncome,
  deductedContributions,
  borrowedMoney,
  expenses,
}: IndicatorsInput): IndicatorsFigures {
  const netOwnIncome = ownIncome - deductedContributions;
  const savings = netOwnIncome - expenses;
  const percentageOfNet = (amount: number) => (netOwnIncome === 0 ? null : (amount / netOwnIncome) * 100);
  return {
    ownIncome,
    deductedContributions,
    netOwnIncome,
    borrowedMoney,
    expenses,
    savings,
    committedPercentage: percentageOfNet(expenses),
    savedPercentage: percentageOfNet(savings),
  };
}
