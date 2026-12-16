/// <reference types="vite/client" />
import { REFERENCE_INSTALLMENT } from '../../test/cards/purchases-harness.js';
import { close } from '../../test/budgets/summary-scenario.js';

// Paquete 7.1.3 (RF-41, RF-42, D35): la función pura `calculateBudgetSummary` de `budget-summary.ts`. Recibe los datos
// de un usuario y un mes ya filtrados; no pone nombres ni ordena las categorías.
// Se descubre con `glob` para que, sin el archivo, cada prueba falle por lo que falta y no por un import.

interface Input {
  budgets: { categoryId: string; amount: number }[];
  obligations: { categoryId: string; budgetedAmount: number; paid: boolean }[];
  spending: { categoryId: string | null; amount: number }[];
  cards: { cardId: string; estimated: number; paid: number }[];
}

interface Output {
  pending: {
    obligations: number;
    cards: number;
    total: number;
    byCard: { cardId: string; estimated: number; paid: number; pending: number }[];
  };
  categories: {
    categoryId: string | null;
    budgeted: number | null;
    actual: number;
    difference: number | null;
    projected: number;
    percentage: number | null;
  }[];
  totals: { budgeted: number; actual: number; projected: number };
}

const modules = import.meta.glob('./budget-summary.ts', { eager: true }) as Record<
  string,
  { calculateBudgetSummary?: (input: Input) => Output }
>;

function summarize(input: Partial<Input>): Output {
  const calculate = modules['./budget-summary.ts']?.calculateBudgetSummary;
  expect(calculate, 'falta `calculateBudgetSummary` en src/budgets/budget-summary.ts').toBeTypeOf('function');
  return calculate!({ budgets: [], obligations: [], spending: [], cards: [], ...input });
}

/** Las categorías ordenadas por id: su orden no es parte del contrato de la función. */
const categoriesOf = (input: Partial<Input>) =>
  [...summarize(input).categories].sort((a, b) => String(a.categoryId).localeCompare(String(b.categoryId)));

const entry = (
  categoryId: string | null,
  budgeted: number | null,
  actual: number,
  difference: number | null,
  projected: number,
) => ({
  categoryId,
  budgeted: close(budgeted),
  actual: close(actual),
  difference: close(difference),
  projected: close(projected),
  percentage: close(budgeted === null ? null : (actual / budgeted) * 100),
});

const cardEntry = (cardId: string, estimated: number, paid: number, pending: number) => ({
  cardId,
  estimated: close(estimated),
  paid: close(paid),
  pending: close(pending),
});

const obligation = (categoryId: string, budgetedAmount: number, paid = false) => ({
  categoryId,
  budgetedAmount,
  paid,
});

const BASE: Input = {
  budgets: [
    { categoryId: 'alimentacion', amount: 600000 },
    { categoryId: 'transporte', amount: 150000 },
    { categoryId: 'servicios', amount: 250000 },
  ],
  obligations: [obligation('hogar', 1200000, true), obligation('servicios', 120000), obligation('servicios', 60000)],
  spending: [
    { categoryId: 'alimentacion', amount: 200000.5 },
    { categoryId: 'alimentacion', amount: 100000 },
    { categoryId: 'hogar', amount: 1250000 },
    { categoryId: 'tecnologia', amount: 1254700 },
  ],
  cards: [{ cardId: 'visa', estimated: REFERENCE_INSTALLMENT + 30000, paid: 50000 }],
};

describe('calculateBudgetSummary: pendiente por pagar (RF-41)', () => {
  it('CA-RF41-01 suma las obligaciones sin pagar y lo que falta de cada tarjeta', () => {
    const estimated = REFERENCE_INSTALLMENT + 30000;

    expect(summarize(BASE).pending).toEqual({
      obligations: close(180000),
      cards: close(estimated - 50000),
      total: close(180000 + estimated - 50000),
      byCard: [cardEntry('visa', estimated, 50000, estimated - 50000)],
    });
  });

  it('CA-RF41-02 una obligación pagada no suma', () => {
    const { pending } = summarize({
      obligations: [obligation('hogar', 1200000, true), obligation('servicios', 60000)],
    });

    expect(pending.obligations).toBeCloseTo(60000, 6);
    expect(pending.total).toBeCloseTo(60000, 6);
  });

  it('CA-RF41-05 los pagos se restan tarjeta por tarjeta y nunca queda negativo', () => {
    const { pending } = summarize({
      cards: [
        { cardId: 'a', estimated: 149802.13, paid: 200000 },
        { cardId: 'b', estimated: 80000, paid: 0 },
      ],
    });

    expect(pending.byCard).toEqual([cardEntry('a', 149802.13, 200000, 0), cardEntry('b', 80000, 0, 80000)]);
    expect(pending.cards).toBeCloseTo(80000, 6);
    expect(pending.total).toBeCloseTo(80000, 6);
  });

  it.each([
    [1000.5, 1000, 0.5],
    [1000.5, 1000.01, 0],
    [1000.5, 1000.5, 0],
    [1000.5, 999, 1.5],
    [REFERENCE_INSTALLMENT, 119802, 0],
    [REFERENCE_INSTALLMENT, 119802.13, 0],
    [REFERENCE_INSTALLMENT, 119801, REFERENCE_INSTALLMENT - 119801],
    // 0,7 − 0,2 da 0,49999999999999994: comparado en millonésimas es medio peso y sigue pendiente.
    [0.7, 0.2, 0.5],
  ])('CA-RF41-06 con estimado %s y pagado %s quedan pendientes %s', (estimated, paid, expected) => {
    const { pending } = summarize({ cards: [{ cardId: 'visa', estimated, paid }] });

    expect(pending.byCard[0].pending).toBeCloseTo(expected, 6);
    expect(pending.cards).toBeCloseTo(expected, 6);
  });

  it('CA-RF41-09 sin datos todo es cero y las listas van vacías', () => {
    expect(summarize({})).toEqual({
      pending: { obligations: close(0), cards: close(0), total: close(0), byCard: [] },
      categories: [],
      totals: { budgeted: close(0), actual: close(0), projected: close(0) },
    });
  });

  it('CA-RF41-11 descarta las tarjetas sin estimado ni pagos y conserva el orden recibido de las demás', () => {
    const { pending } = summarize({
      cards: [
        { cardId: 'z', estimated: 10000, paid: 0 },
        { cardId: 'vacia', estimated: 0, paid: 0 },
        { cardId: 'a', estimated: 0, paid: 5000 },
      ],
    });

    expect(pending.byCard).toEqual([cardEntry('z', 10000, 0, 10000), cardEntry('a', 0, 5000, 0)]);
  });
});

describe('calculateBudgetSummary: presupuesto frente a real (RF-42)', () => {
  it('CA-RF42-01 presupuestado, real, diferencia y proyectado por categoría, con sus totales', () => {
    expect(categoriesOf(BASE)).toEqual([
      entry('alimentacion', 600000, 300000.5, -299999.5, 300000.5),
      entry('hogar', 1200000, 1250000, 50000, 1250000),
      entry('servicios', 250000, 0, -250000, 250000),
      entry('tecnologia', null, 1254700, null, 1254700),
      entry('transporte', 150000, 0, -150000, 150000),
    ]);
    expect(summarize(BASE).totals).toEqual({
      budgeted: close(2200000),
      actual: close(2804700.5),
      projected: close(3204700.5),
    });
  });

  it.each([
    [0, 600000, -600000],
    [0.01, 0.01, -599999.99],
    [600000, 600000, 0],
    [700000.75, 700000.75, 100000.75],
  ])('CA-RF42-04 con presupuesto 600.000 y gastado %s proyecta %s', (actual, projected, difference) => {
    const spending = actual ? [{ categoryId: 'alimentacion', amount: actual }] : [];

    expect(categoriesOf({ budgets: [{ categoryId: 'alimentacion', amount: 600000 }], spending })).toEqual([
      entry('alimentacion', 600000, actual, difference, projected),
    ]);
  });

  it('CA-RF42-05 sin presupuesto ni obligaciones, presupuestado y diferencia van en null', () => {
    const input = {
      spending: [
        { categoryId: 'alimentacion', amount: 100000 },
        { categoryId: 'transporte', amount: 5000 },
      ],
    };

    expect(categoriesOf(input)).toEqual([
      entry('alimentacion', null, 100000, null, 100000),
      entry('transporte', null, 5000, null, 5000),
    ]);
    expect(summarize(input).totals.budgeted).toBeCloseTo(0, 6);
  });

  it.each([
    ['con presupuesto', [{ categoryId: 'servicios', amount: 250000 }], 250000],
    ['sin presupuesto', [], 180000],
  ])('CA-RF42-06 %s, lo presupuestado no suma presupuesto y obligaciones', (_case, budgets, budgeted) => {
    const [services] = categoriesOf({
      budgets,
      obligations: [obligation('servicios', 120000, true), obligation('servicios', 60000)],
    });

    expect(services.budgeted).toBeCloseTo(budgeted, 6);
  });

  it('CA-RF42-07 una obligación pagada desde otra categoría no vuelve a proyectarse', () => {
    const input = {
      obligations: [obligation('hogar', 1200000, true), obligation('servicios', 60000, true)],
      spending: [{ categoryId: 'alimentacion', amount: 60000 }],
    };

    expect(categoriesOf(input)).toEqual([
      entry('alimentacion', null, 60000, null, 60000),
      entry('hogar', 1200000, 0, -1200000, 0),
      entry('servicios', 60000, 0, -60000, 0),
    ]);
    expect(summarize(input).totals.projected).toBeCloseTo(60000, 6);
  });

  it('CA-RF42-08 salen las categorías con presupuesto, obligación o gasto; el gasto sin categoría se junta', () => {
    expect(
      categoriesOf({
        budgets: [{ categoryId: 'a', amount: 1000 }],
        obligations: [obligation('b', 2000)],
        spending: [
          { categoryId: 'c', amount: 300 },
          { categoryId: null, amount: 10 },
          { categoryId: null, amount: 5 },
        ],
      }),
    ).toEqual([
      entry('a', 1000, 0, -1000, 1000),
      entry('b', 2000, 0, -2000, 2000),
      entry('c', null, 300, null, 300),
      entry(null, null, 15, null, 15),
    ]);
  });

  it('CA-RF42-10 conserva la precisión completa', () => {
    const result = summarize({
      budgets: [{ categoryId: 'alimentacion', amount: 0.3 }],
      spending: [
        { categoryId: 'alimentacion', amount: 0.1 },
        { categoryId: 'alimentacion', amount: 0.2 },
      ],
      cards: [{ cardId: 'visa', estimated: REFERENCE_INSTALLMENT, paid: 0 }],
    });

    expect(result.categories[0].actual).toBeCloseTo(0.3, 6);
    expect(result.categories[0].difference).toBeCloseTo(0, 6);
    expect(result.pending.cards).toBeCloseTo(REFERENCE_INSTALLMENT, 6);
  });

  it.each([
    ['presupuesto 250.000 y 180.000 pendientes', 250000, 120000, 250000],
    ['presupuesto 250.000 y 300.000 pendientes', 250000, 240000, 300000],
    ['sin presupuesto y 180.000 pendientes', null, 120000, 180000],
  ])('CA-RF42-11 sin gasto, con %s proyecta el mayor', (_case, budget, energy, projected) => {
    const [services] = categoriesOf({
      budgets: budget ? [{ categoryId: 'servicios', amount: budget }] : [],
      obligations: [obligation('servicios', energy), obligation('servicios', 60000)],
    });

    expect(services.projected).toBeCloseTo(projected, 6);
  });

  it('CA-RF42-12 el porcentaje es lo gastado sobre lo presupuestado, sin tope y null sin presupuestado', () => {
    const input = {
      budgets: [
        { categoryId: 'alimentacion', amount: 600000 },
        { categoryId: 'transporte', amount: 150000 },
      ],
      obligations: [obligation('servicios', 120000, true), obligation('servicios', 60000)],
      spending: [
        { categoryId: 'alimentacion', amount: 750000 },
        { categoryId: 'servicios', amount: 45000 },
        { categoryId: 'tecnologia', amount: 80000 },
      ],
    };

    const [food, services, technology, transport] = categoriesOf(input);

    expect(food.percentage).toBeCloseTo(125, 6);
    expect(services.percentage).toBeCloseTo(25, 6);
    expect(technology.percentage).toBeNull();
    expect(transport.percentage).toBe(0);
    expect(Object.keys(summarize(input).totals).sort((a, b) => a.localeCompare(b))).toEqual([
      'actual',
      'budgeted',
      'projected',
    ]);
  });

  it('CA-RF42-12 con presupuesto y obligaciones, el porcentaje es sobre el presupuesto', () => {
    const [services] = categoriesOf({
      budgets: [{ categoryId: 'servicios', amount: 250000 }],
      obligations: [obligation('servicios', 120000, true), obligation('servicios', 60000)],
      spending: [{ categoryId: 'servicios', amount: 100000 }],
    });

    expect(services.percentage).toBeCloseTo(40, 6);
  });

  it('CA-RF42-11 con gasto, proyecta lo gastado más lo pendiente; lo pagado no suma', () => {
    const [services] = categoriesOf({
      budgets: [{ categoryId: 'servicios', amount: 250000 }],
      obligations: [obligation('servicios', 120000, true), obligation('servicios', 60000)],
      spending: [{ categoryId: 'servicios', amount: 130000 }],
    });

    expect(services).toEqual(entry('servicios', 250000, 130000, -120000, 190000));
  });
});
