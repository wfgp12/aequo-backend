import { isPaidOff } from '../debts/debt-balance.js';

/** Los datos de un usuario y un mes, ya filtrados. */
export interface BudgetSummaryInput {
  budgets: { categoryId: string; amount: number }[];
  obligations: { categoryId: string; budgetedAmount: number; paid: boolean }[];
  /** Varias entradas de una categoría se suman; `null` es el gasto sin categoría. */
  spending: { categoryId: string | null; amount: number }[];
  /** `estimated` es el total de la proyección del mes; `paid`, los pagos de la tarjeta fechados en él. */
  cards: { cardId: string; estimated: number; paid: number }[];
}

/** Lo que se va juntando de cada categoría. */
interface Accumulated {
  budget: number | null;
  obligations: number | null;
  pending: number;
  actual: number;
}

const sum = <T>(items: T[], value: (item: T) => number) => items.reduce((total, item) => total + value(item), 0);

/** Lo que falta de una tarjeta en el mes: nunca negativo, y menos de medio peso es pagado (D27). */
function pendingOfCard(estimated: number, paid: number): number {
  const left = estimated - paid;
  return isPaidOff(left) ? 0 : left;
}

/** Obligaciones sin pagar más lo que falta de cada tarjeta (RF-41); lo pagado de más en una no resta a otra. */
function pendingOf({ obligations, cards }: BudgetSummaryInput) {
  const unpaid = sum(obligations, ({ budgetedAmount, paid }) => (paid ? 0 : budgetedAmount));
  const byCard = cards
    .filter(({ estimated, paid }) => estimated > 0 || paid > 0)
    .map(({ cardId, estimated, paid }) => ({ cardId, estimated, paid, pending: pendingOfCard(estimated, paid) }));
  const ofCards = sum(byCard, ({ pending }) => pending);
  return { obligations: unpaid, cards: ofCards, total: unpaid + ofCards, byCard };
}

function accumulate({ budgets, obligations, spending }: BudgetSummaryInput) {
  const byCategory = new Map<string | null, Accumulated>();
  const of = (categoryId: string | null) => {
    const entry = byCategory.get(categoryId) ?? { budget: null, obligations: null, pending: 0, actual: 0 };
    byCategory.set(categoryId, entry);
    return entry;
  };
  for (const { categoryId, amount } of budgets) of(categoryId).budget = amount;
  for (const { categoryId, budgetedAmount, paid } of obligations) {
    const entry = of(categoryId);
    entry.obligations = (entry.obligations ?? 0) + budgetedAmount;
    if (!paid) entry.pending += budgetedAmount;
  }
  for (const { categoryId, amount } of spending) of(categoryId).actual += amount;
  return byCategory;
}

/**
 * Presupuestado (D29): el presupuesto o, sin él, la suma de las obligaciones; nunca ambos. Proyectado (D30): con gasto,
 * lo gastado más lo pendiente; sin gasto, el mayor entre el presupuesto y lo pendiente.
 */
function compare(categoryId: string | null, { budget, obligations, pending, actual }: Accumulated) {
  const budgeted = budget ?? obligations;
  return {
    categoryId,
    budgeted,
    actual,
    difference: budgeted === null ? null : actual - budgeted,
    projected: actual > 0 ? actual + pending : Math.max(budget ?? 0, pending),
    // Sin tope: pasar de 100 es haberse excedido (D38). Lo presupuestado nunca es 0.
    percentage: budgeted === null ? null : (actual / budgeted) * 100,
  };
}

/**
 * Pendiente por pagar (RF-41) y presupuesto frente a real (RF-42) de un mes. Función pura y sin redondeos (RNF-11): no
 * pone nombres ni ordena las categorías, eso lo hace el servicio.
 */
export function calculateBudgetSummary(input: BudgetSummaryInput) {
  const categories = [...accumulate(input)].map(([categoryId, entry]) => compare(categoryId, entry));
  return {
    pending: pendingOf(input),
    categories,
    totals: {
      budgeted: sum(categories, ({ budgeted }) => budgeted ?? 0),
      actual: sum(categories, ({ actual }) => actual),
      projected: sum(categories, ({ projected }) => projected),
    },
  };
}
