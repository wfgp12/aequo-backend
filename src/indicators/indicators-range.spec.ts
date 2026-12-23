import { calculateIndicators } from './indicators.js';

// Issue #106 (RF-43, CA-RF43-53): la función pura de los indicadores no cambia con el rango. Estas pruebas son una
// guardia de regresión: la función y CA-RF43-27 ya existen en `develop`, así que se espera que pasen desde el principio
// (no son pruebas en rojo). Los totales de un rango («R») entran como los de un mes y salen las mismas ocho cifras.
describe('calculateIndicators con los totales de un rango (guardia de regresión)', () => {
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

  it('CA-RF43-53 con los totales de «R» sin aportes devuelve 45,55555555555556 % y 54,44444444444444 % y el neto igual al bruto', () => {
    const result = calculateIndicators({ ownIncome: 9000000, deductedContributions: 0, borrowedMoney: 750000, expenses: 4100000 });

    expect(Object.keys(result).sort()).toEqual(KEYS);
    expect(result.netOwnIncome).toBeCloseTo(9000000, 2);
    expect(result.savings).toBeCloseTo(4900000, 2);
    expect(result.committedPercentage).toBeCloseTo(45.55555555555556, 6);
    expect(result.savedPercentage).toBeCloseTo(54.44444444444444, 6);
  });

  it('CA-RF43-53 con los totales de «R» y 511.320 descontados devuelve 48,29961784399931 % y 51,7003821560007 %', () => {
    const result = calculateIndicators({ ownIncome: 9000000, deductedContributions: 511320, borrowedMoney: 750000, expenses: 4100000 });

    expect(Object.keys(result).sort()).toEqual(KEYS);
    expect(result.netOwnIncome).toBeCloseTo(8488680, 2);
    expect(result.savings).toBeCloseTo(4388680, 2);
    expect(result.committedPercentage).toBeCloseTo(48.29961784399931, 6);
    expect(result.savedPercentage).toBeCloseTo(51.7003821560007, 6);
  });

  it('CA-RF43-53 el dinero recibido no entra en ninguna cifra salvo en borrowedMoney, y los porcentajes son null estrictos sin neto', () => {
    const base = calculateIndicators({ ownIncome: 9000000, deductedContributions: 0, borrowedMoney: 0, expenses: 4100000 });
    const lent = calculateIndicators({ ownIncome: 9000000, deductedContributions: 0, borrowedMoney: 99999999, expenses: 4100000 });
    const none = calculateIndicators({ ownIncome: 0, deductedContributions: 0, borrowedMoney: 250000, expenses: 300000 });

    expect({ ...lent, borrowedMoney: 0 }).toEqual(base);
    expect(lent.borrowedMoney).toBe(99999999);
    expect(none.committedPercentage).toBeNull();
    expect(none.savedPercentage).toBeNull();
    expect(none.savings).toBeCloseTo(-300000, 2);
  });
});
