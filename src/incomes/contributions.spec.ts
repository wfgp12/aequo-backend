import { calculateContributions } from './contributions.js';

// Paquete 7.2.2 (RF-45): el cálculo puro de los aportes (D65, D66). Sin base de datos ni redondeo: las cifras se
// comparan con 2 decimales de tolerancia porque el cálculo es de coma flotante.
const WORKED = {
  active: true,
  contributionBase: 2000000,
  healthPercentage: 4,
  pensionPercentage: 4,
  arlPercentage: 0.522,
};

interface Figures {
  health: number;
  pension: number;
  arl: number;
  total: number;
  deducted: number;
  netOwnIncome: number;
}

function expectFigures(actual: Figures, expected: Figures) {
  expect(Object.keys(actual).sort()).toEqual(['arl', 'deducted', 'health', 'netOwnIncome', 'pension', 'total']);
  for (const field of Object.keys(expected) as (keyof Figures)[]) {
    expect(actual[field], field).toBeCloseTo(expected[field], 2);
  }
}

describe('calculateContributions (RF-45)', () => {
  it('CA-RF45-26 con los aportes desactivados nada se descuenta y el ingreso propio queda igual, aunque haya valores guardados', () => {
    expectFigures(calculateContributions({ ...WORKED, active: false }, 3500000), {
      health: 0,
      pension: 0,
      arl: 0,
      total: 0,
      deducted: 0,
      netOwnIncome: 3500000,
    });
  });

  it('CA-RF45-26 el ejemplo trabajado: base 2.000.000 con 4 %, 4 % y 0,522 % sobre 3.500.000', () => {
    expectFigures(calculateContributions(WORKED, 3500000), {
      health: 80000,
      pension: 80000,
      arl: 10440,
      total: 170440,
      deducted: 170440,
      netOwnIncome: 3329560,
    });
  });

  it('CA-RF45-14 no redondea: 1.004.000 al 0,01 % tres veces da 100,4 cada uno y 301,2 en total', () => {
    const settings = {
      active: true,
      contributionBase: 1004000,
      healthPercentage: 0.01,
      pensionPercentage: 0.01,
      arlPercentage: 0.01,
    };

    expectFigures(calculateContributions(settings, 3500000), {
      health: 100.4,
      pension: 100.4,
      arl: 100.4,
      total: 301.2,
      deducted: 301.2,
      netOwnIncome: 3499698.8,
    });
  });

  it('CA-RF45-14 el total suma los conceptos exactos: con base 1.423.500 el ARL es 7.430,67 y el total 121.310,67', () => {
    const settings = { ...WORKED, contributionBase: 1423500 };

    expectFigures(calculateContributions(settings, 3500000), {
      health: 56940,
      pension: 56940,
      arl: 7430.67,
      total: 121310.67,
      deducted: 121310.67,
      netOwnIncome: 3378689.33,
    });
  });

  it.each([
    ['solo salud', { healthPercentage: 4, pensionPercentage: 0, arlPercentage: 0 }, [80000, 0, 0], 3420000],
    ['solo ARL', { healthPercentage: 0, pensionPercentage: 0, arlPercentage: 0.522 }, [0, 0, 10440], 3489560],
    ['solo pensión', { healthPercentage: 0, pensionPercentage: 4, arlPercentage: 0 }, [0, 80000, 0], 3420000],
  ])('CA-RF45-15 con %s los otros conceptos son 0', (_name, percentages, [health, pension, arl], net) => {
    const result = calculateContributions({ ...WORKED, ...percentages }, 3500000);

    expectFigures(result, {
      health,
      pension,
      arl,
      total: health + pension + arl,
      deducted: health + pension + arl,
      netOwnIncome: net,
    });
  });

  it('CA-RF45-15 con base 0 y aportes activos todo es 0 y el ingreso propio queda igual', () => {
    expectFigures(calculateContributions({ ...WORKED, contributionBase: 0 }, 3500000), {
      health: 0,
      pension: 0,
      arl: 0,
      total: 0,
      deducted: 0,
      netOwnIncome: 3500000,
    });
  });

  it('CA-RF45-16 con montos altos conserva la precisión: 999.999.999.999 al 40 %, 40 % y 20 %', () => {
    const settings = {
      active: true,
      contributionBase: 999999999999,
      healthPercentage: 40,
      pensionPercentage: 40,
      arlPercentage: 20,
    };

    expectFigures(calculateContributions(settings, 999999999999), {
      health: 399999999999.6,
      pension: 399999999999.6,
      arl: 199999999999.8,
      total: 999999999999,
      deducted: 999999999999,
      netOwnIncome: 0,
    });
  });

  it('CA-RF45-19 lo descontado nunca supera el ingreso propio: con 100.000 los conceptos siguen la configuración, se descuentan 100.000 y el neto es 0', () => {
    expectFigures(calculateContributions(WORKED, 100000), {
      health: 80000,
      pension: 80000,
      arl: 10440,
      total: 170440,
      deducted: 100000,
      netOwnIncome: 0,
    });
  });

  it.each([
    [170439, 170439, 0],
    [170440, 170440, 0],
    [170441, 170440, 1],
  ])('CA-RF45-19 en la frontera con ingreso propio %i se descuentan %i y queda %i', (ownIncome, deducted, net) => {
    expectFigures(calculateContributions(WORKED, ownIncome), {
      health: 80000,
      pension: 80000,
      arl: 10440,
      total: 170440,
      deducted,
      netOwnIncome: net,
    });
  });

  it('CA-RF45-20 sin ingreso propio no se descuenta nada, el neto es 0 (no negativo) y los conceptos muestran lo que dice la configuración', () => {
    expectFigures(calculateContributions(WORKED, 0), {
      health: 80000,
      pension: 80000,
      arl: 10440,
      total: 170440,
      deducted: 0,
      netOwnIncome: 0,
    });
  });

  it('CA-RF45-26 sin ingreso propio y sin aportes todo es 0', () => {
    expectFigures(calculateContributions({ ...WORKED, active: false }, 0), {
      health: 0,
      pension: 0,
      arl: 0,
      total: 0,
      deducted: 0,
      netOwnIncome: 0,
    });
  });

  it('CA-RF45-26 no modifica lo que recibe y da el mismo resultado al llamarla dos veces', () => {
    const settings = Object.freeze({ ...WORKED });

    const first = calculateContributions(settings, 3500000);
    const second = calculateContributions(settings, 3500000);

    expect(settings).toEqual(WORKED);
    expect(second).toEqual(first);
  });
});
