/**
 * Reglas de recomendación sobre el ahorro del mes (RF-46, ADR-0015).
 *
 * Funciones puras: no leen base de datos, reloj ni red, y no modifican la entrada. Quien las llama
 * (el servicio de 4.2.2) garantiza cifras finitas y no negativas según ADR-014; aquí no se validan.
 */

/** Recomendaciones posibles, en el orden fijo en que se devuelven. */
export enum RecommendationCode {
  NO_GOAL = 'NO_GOAL',
  EXPENSES_EXCEED_INCOME = 'EXPENSES_EXCEED_INCOME',
  GOAL_AT_RISK = 'GOAL_AT_RISK',
  CATEGORY_SPIKE = 'CATEGORY_SPIKE',
  GOAL_MET = 'GOAL_MET',
}

export interface CategorySpending {
  categoryId: string;
  name: string;
  /** Clave estable de las categorías generales; `null` en las del usuario (RF-47). */
  systemKey: string | null;
  monthSpending: number;
  previousMonthSpending: number;
}

export interface RecommendationsInput {
  ownIncome: number;
  expenses: number;
  /** Meta ya convertida a pesos; `null` si el mes no tiene meta. */
  goalAmount: number | null;
  spendingByCategory: CategorySpending[];
}

export interface Recommendation {
  code: RecommendationCode;
  /** Texto en español listo para mostrar, con los pesos redondeados. */
  message: string;
  /** Cifras sin redondear (RNF-11) para que el cliente arme su propio texto. */
  data: Record<string, number | string | null>;
}

/** Una categoría se dispara cuando su gasto sube 30 % o más frente al mes anterior. */
const THRESHOLD_FACTOR_X10 = 13;

/** Pesos enteros (mitad hacia arriba) con punto de miles: `$1.254.700`. */
const pesos = (value: number): string =>
  `$${Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

const noGoal = (monthSavings: number): Recommendation => ({
  code: RecommendationCode.NO_GOAL,
  message:
    'No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.',
  data: { monthSavings },
});

const expensesExceedIncome = (
  ownIncome: number,
  expenses: number,
): Recommendation => {
  const excess = expenses - ownIncome;
  return {
    code: RecommendationCode.EXPENSES_EXCEED_INCOME,
    message: `Este mes tus egresos superan tu ingreso propio en ${pesos(excess)}.`,
    data: { ownIncome, expenses, excess },
  };
};

const goalAtRisk = (
  goalAmount: number,
  monthSavings: number,
): Recommendation => {
  const missing = goalAmount - monthSavings;
  return {
    code: RecommendationCode.GOAL_AT_RISK,
    message: `Tu meta de ahorro está en riesgo: te faltan ${pesos(missing)} para cubrirla.`,
    data: { goalAmount, monthSavings, missing },
  };
};

const goalMet = (goalAmount: number, monthSavings: number): Recommendation => ({
  code: RecommendationCode.GOAL_MET,
  message: `Tu meta de ahorro de ${pesos(goalAmount)} ya está cubierta.`,
  data: { goalAmount, monthSavings, surplus: monthSavings - goalAmount },
});

const categorySpike = ({
  categoryId,
  name,
  systemKey,
  monthSpending,
  previousMonthSpending,
}: CategorySpending): Recommendation => {
  const increase = monthSpending - previousMonthSpending;
  const increasePercentage = (increase / previousMonthSpending) * 100;
  return {
    code: RecommendationCode.CATEGORY_SPIKE,
    message: `Tu gasto en ${name} subió ${pesos(increase)} (${Math.round(increasePercentage)} %) frente al mes anterior.`,
    data: {
      categoryId,
      name,
      systemKey,
      monthSpending,
      previousMonthSpending,
      increase,
      increasePercentage,
    },
  };
};

/** Sin gasto el mes anterior no hay con qué comparar. La comparación es entera (×10) para no arrastrar error de coma flotante. */
const isSpike = ({
  monthSpending,
  previousMonthSpending,
}: CategorySpending): boolean =>
  previousMonthSpending > 0 &&
  monthSpending * 10 >= previousMonthSpending * THRESHOLD_FACTOR_X10;

/** De las categorías disparadas, la de mayor aumento en pesos; con empate, la primera de la entrada. */
const largestSpike = (
  categories: CategorySpending[],
): CategorySpending | undefined =>
  categories
    .filter(isSpike)
    .reduce<CategorySpending | undefined>(
      (largest, c) =>
        !largest ||
        c.monthSpending - c.previousMonthSpending >
          largest.monthSpending - largest.previousMonthSpending
          ? c
          : largest,
      undefined,
    );

/** Generan las recomendaciones de la meta; con monto 0 no hay nada que cubrir ni que definir. */
const noGoalNotice = (
  goalAmount: number | null,
  monthSavings: number,
): Recommendation[] => (goalAmount === null ? [noGoal(monthSavings)] : []);

/** Si ya se avisa «gastas más», no se suma «meta en riesgo». */
const goalAtRiskNotice = (
  goalAmount: number | null,
  monthSavings: number,
  expensesExceed: boolean,
): Recommendation[] =>
  goalAmount !== null &&
  goalAmount > 0 &&
  monthSavings < goalAmount &&
  !expensesExceed
    ? [goalAtRisk(goalAmount, monthSavings)]
    : [];

const goalMetNotice = (
  goalAmount: number | null,
  monthSavings: number,
): Recommendation[] =>
  goalAmount !== null && goalAmount > 0 && monthSavings >= goalAmount
    ? [goalMet(goalAmount, monthSavings)]
    : [];

/** Genera las recomendaciones del mes en el orden: sin meta, gastas más, meta en riesgo, categoría, meta cubierta. */
export function generateRecommendations(
  input: RecommendationsInput,
): Recommendation[] {
  const { ownIncome, expenses, goalAmount, spendingByCategory } = input;
  const monthSavings = ownIncome - expenses;
  // Con ingreso propio 0 no hay «gastas más de lo que ganas» (D6).
  const expensesExceed = ownIncome > 0 && expenses > ownIncome;
  const spike = largestSpike(spendingByCategory);

  return [
    ...noGoalNotice(goalAmount, monthSavings),
    ...(expensesExceed ? [expensesExceedIncome(ownIncome, expenses)] : []),
    ...goalAtRiskNotice(goalAmount, monthSavings, expensesExceed),
    ...(spike ? [categorySpike(spike)] : []),
    ...goalMetNotice(goalAmount, monthSavings),
  ];
}
