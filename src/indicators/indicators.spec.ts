import { calculateIndicators } from './indicators.js';

// Paquete 7.3.1 (RF-43): el cálculo puro de los indicadores del mes. Las cifras vienen de los criterios CA-RF43-27 (y
// de los que repiten sus casos: 01, 07, 15, 16, 17 y 18). El ingreso propio es el bruto; el neto es el bruto menos lo
// descontado de los aportes. Los porcentajes son sobre el neto, sin redondear y `null` cuando no hay base.
type Input = Parameters<typeof calculateIndicators>[0];

const KEYS = [
  'borrowedMoney',
  'committedPercentage',
  'deductedContributions',
  'expenses',
  'netOwnIncome',
  'ownIncome',
  'savedPercentage',
  'savings',
];

const input = (ownIncome: number, deductedContributions: number, borrowedMoney: number, expenses: number): Input => ({
  ownIncome,
  deductedContributions,
  borrowedMoney,
  expenses,
});

/** Comprueba la cifra de cada clave (montos con 2 decimales, porcentajes con 6) y que los `null` sean `null` estrictos. */
function expectFigures(
  result: Record<string, unknown>,
  expected: { netOwnIncome: number; savings: number; committedPercentage: number | null; savedPercentage: number | null },
) {
  expect(result.netOwnIncome).toBeCloseTo(expected.netOwnIncome, 2);
  expect(result.savings).toBeCloseTo(expected.savings, 2);
  for (const field of ['committedPercentage', 'savedPercentage'] as const) {
    if (expected[field] === null) expect(result[field]).toBeNull();
    else expect(result[field]).toBeCloseTo(expected[field], 6);
  }
}

describe('Indicadores: cálculo puro (calculateIndicators)', () => {
  it('CA-RF43-27 caso 1: 3.000.000 de ingreso, 1.000.000 recibido y 1.200.000 de egresos dan 40 % comprometido y 60 % ahorrado', () => {
    const result = calculateIndicators(input(3000000, 0, 1000000, 1200000));

    expectFigures(result, { netOwnIncome: 3000000, savings: 1800000, committedPercentage: 40, savedPercentage: 60 });
    expect(result.ownIncome).toBe(3000000);
    expect(result.deductedContributions).toBe(0);
    expect(result.borrowedMoney).toBe(1000000);
    expect(result.expenses).toBe(1200000);
  });

  it('CA-RF43-27 caso 2: con 170.440 de aportes los porcentajes son sobre el ingreso propio neto (3.329.560)', () => {
    const result = calculateIndicators(input(3500000, 170440, 1000000, 1664780));

    expectFigures(result, { netOwnIncome: 3329560, savings: 1664780, committedPercentage: 50, savedPercentage: 50 });
    expect(result.ownIncome).toBe(3500000);
    expect(result.deductedContributions).toBe(170440);
  });

  it('CA-RF43-27 caso 3: si los aportes se llevan todo el ingreso no hay base: los dos porcentajes son null', () => {
    const result = calculateIndicators(input(100000, 100000, 0, 50000));

    expectFigures(result, { netOwnIncome: 0, savings: -50000, committedPercentage: null, savedPercentage: null });
  });

  it('CA-RF43-27 caso 4: sin egresos, 0 % comprometido y 100 % ahorrado', () => {
    const result = calculateIndicators(input(3000000, 0, 0, 0));

    expectFigures(result, { netOwnIncome: 3000000, savings: 3000000, committedPercentage: 0, savedPercentage: 100 });
  });

  it('CA-RF43-27 caso 5: con egresos de 3.750.000 sobre 3.000.000, committedPercentage 125 y savedPercentage -25 (sin tope)', () => {
    const result = calculateIndicators(input(3000000, 0, 0, 3750000));

    expectFigures(result, { netOwnIncome: 3000000, savings: -750000, committedPercentage: 125, savedPercentage: -25 });
  });

  it('CA-RF43-27 caso 6: sin ingreso propio y solo dinero recibido, los porcentajes son null y no 0, NaN ni Infinity', () => {
    const result = calculateIndicators(input(0, 0, 1000000, 200000));

    expectFigures(result, { netOwnIncome: 0, savings: -200000, committedPercentage: null, savedPercentage: null });
    expect(result.committedPercentage).not.toBe(0);
    expect(result.savedPercentage).not.toBe(0);
    expect(Number.isNaN(result.committedPercentage as number)).toBe(false);
    expect(result.savedPercentage).not.toBe(Infinity);
    expect(result.savedPercentage).not.toBe(-Infinity);
  });

  it.each([0, 99999999])(
    'CA-RF43-27 casos 7 y 8: con un dinero recibido de %i todo es igual al del caso 1 salvo borrowedMoney',
    (borrowedMoney) => {
      const result = calculateIndicators(input(3000000, 0, borrowedMoney, 1200000));
      const reference = calculateIndicators(input(3000000, 0, 1000000, 1200000));

      expect(result.borrowedMoney).toBe(borrowedMoney);
      expect({ ...result, borrowedMoney: 0 }).toEqual({ ...reference, borrowedMoney: 0 });
      expectFigures(result, { netOwnIncome: 3000000, savings: 1800000, committedPercentage: 40, savedPercentage: 60 });
    },
  );

  it('CA-RF43-27 devuelve exactamente las ocho claves del contrato, en todos los casos', () => {
    const cases = [
      input(3000000, 0, 1000000, 1200000),
      input(3500000, 170440, 1000000, 1664780),
      input(100000, 100000, 0, 50000),
      input(0, 0, 1000000, 200000),
      input(0, 0, 0, 0),
    ];

    for (const data of cases) expect(Object.keys(calculateIndicators(data)).sort()).toEqual(KEYS);
  });

  it('CA-RF43-27 los dos porcentajes suman 100 cuando son números, también sin redondear (1.000.000 sobre 3.000.000)', () => {
    const cases = [
      input(3000000, 0, 0, 1000000),
      input(3000000, 0, 0, 3750000),
      input(3500000, 170440, 1000000, 1664780),
      input(3000000, 0, 0, 0),
      input(170441, 170440, 0, 50000),
    ];

    for (const data of cases) {
      const result = calculateIndicators(data);
      expect((result.committedPercentage as number) + (result.savedPercentage as number)).toBeCloseTo(100, 8);
    }
  });

  it('CA-RF43-18 no redondea: 1.000.000 de egresos sobre 3.000.000 dan 33,333333 y 66,666667', () => {
    const result = calculateIndicators(input(3000000, 0, 0, 1000000));

    expect(result.committedPercentage).toBeCloseTo(33.333333, 6);
    expect(result.savedPercentage).toBeCloseTo(66.666667, 6);
    // Si se redondeara a 2 decimales (33,33) esta diferencia sería de 0,003.
    expect(Math.abs((result.committedPercentage as number) - 33.33)).toBeGreaterThan(0.003);
  });

  it('CA-RF43-16 en la frontera de los aportes: con 170.441 el neto es 1 y los porcentajes existen y no tienen tope', () => {
    const result = calculateIndicators(input(170441, 170440, 0, 50000));

    expectFigures(result, { netOwnIncome: 1, savings: -49999, committedPercentage: 5000000, savedPercentage: -4999900 });
  });

  it('CA-RF43-29 el neto nunca es negativo y ownIncome menos deductedContributions es netOwnIncome', () => {
    for (const data of [
      input(3000000, 0, 1000000, 1200000),
      input(3500000, 170440, 1000000, 1664780),
      input(100000, 100000, 0, 50000),
      input(0, 0, 1000000, 200000),
    ]) {
      const result = calculateIndicators(data);

      expect(result.netOwnIncome).toBeGreaterThanOrEqual(0);
      expect(result.ownIncome - result.deductedContributions).toBeCloseTo(result.netOwnIncome, 2);
      expect(result.savings).toBeCloseTo(result.netOwnIncome - result.expenses, 2);
    }
  });

  it('CA-RF43-27 no modifica lo que recibe y da el mismo resultado al llamarla dos veces', () => {
    const data = input(3500000, 170440, 1000000, 1664780);
    const copy = { ...data };

    const first = calculateIndicators(data);
    const second = calculateIndicators(data);

    expect(data).toEqual(copy);
    expect(second).toEqual(first);
  });
});
