import {
  calculateInstallment,
  calculateLastPaymentMonth,
  calculateMonthlyRate,
} from './credit-installment.js';

// Paquete 5.2.2 (RF-27): tasa mensual equivalente, cuota fija de una compra a cuotas y mes del último pago.
// Son funciones puras: no hay Nest, ni base, ni red. Los valores de referencia vienen de criterios/05-tarjetas.md.
describe('Cálculo de la cuota de una compra a cuotas', () => {
  const purchase = (changes: Record<string, unknown> = {}) => ({
    value: 1254700,
    installments: 12,
    appliedEffectiveAnnualRate: 0.2921,
    interestFreeSingleInstallment: false,
    ...changes,
  });
  const installment = (changes: Record<string, unknown> = {}) =>
    calculateInstallment(purchase(changes) as never);
  const monthlyRate = (effectiveAnnualRate: unknown) => calculateMonthlyRate(effectiveAnnualRate as never);
  const lastPayment = (firstPayment: unknown, installments: unknown) =>
    calculateLastPaymentMonth(firstPayment as never, installments as never);
  const date = (iso: string) => new Date(iso);
  const iso = (value: Date) => value.toISOString();

  /** Lo que lanzó `action`, o `undefined` si no lanzó nada. */
  const errorOf = (action: () => unknown): unknown => {
    try {
      action();
    } catch (error) {
      return error;
    }
    return undefined;
  };
  const isRangeErrorWith = (error: unknown, field: string) => {
    expect(error).toBeInstanceOf(RangeError);
    expect((error as Error).message).toContain(field);
  };

  describe('tasa mensual equivalente', () => {
    it('CA-RF27-01 convierte 29,21 % E.A. en la tasa mensual equivalente, no en la anual entre 12', () => {
      const i = monthlyRate(0.2921);

      expect(i).toBeCloseTo(0.02158539913422497, 12);
      expect(i).toBeCloseTo(1.2921 ** (1 / 12) - 1, 12);
      expect(Math.abs(i - 0.2921 / 12)).toBeGreaterThan(0.002);
    });

    it('CA-RF27-02 convierte otras tasas conocidas', () => {
      expect(monthlyRate(0)).toBe(0);
      expect(monthlyRate(0.12)).toBeCloseTo(0.009488792934583046, 12);
      expect(monthlyRate(1)).toBeCloseTo(0.05946309435929531, 12);
      expect(monthlyRate(1.01 ** 12 - 1)).toBeCloseTo(0.01, 12);
    });

    it('CA-RF27-03 capitalizar la tasa mensual 12 veces devuelve la anual', () => {
      for (const effectiveAnnualRate of [0.0001, 0.05, 0.2921, 0.5, 1]) {
        const i = monthlyRate(effectiveAnnualRate);

        expect(Math.abs((1 + i) ** 12 - 1 - effectiveAnnualRate)).toBeLessThan(1e-12);
        expect(i).toBeGreaterThan(0);
        expect(i).toBeLessThan(effectiveAnnualRate);
      }
    });

    it('CA-RF27-04 rechaza una tasa anual inválida y acepta 0 y 1', () => {
      const invalidList = [
        -0.01,
        1.0001,
        29.21,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '0.2921',
        null,
        undefined,
      ];

      for (const effectiveAnnualRate of invalidList) {
        isRangeErrorWith(
          errorOf(() => monthlyRate(effectiveAnnualRate)),
          'effectiveAnnualRate',
        );
      }
      expect(() => monthlyRate(0)).not.toThrow();
      expect(() => monthlyRate(1)).not.toThrow();
    });
  });

  describe('cuota mensual: caso de referencia y precisión completa', () => {
    it('CA-RF27-05 da $119.802,13 para $1.254.700 a 12 cuotas con 29,21 % E.A. (hoja del promotor)', () => {
      const result = installment();

      expect(result).toBeCloseTo(119802.13, 2);
      expect(result).toBeCloseTo(119802.1331718775, 6);
    });

    it('CA-RF27-06 devuelve la cuota con precisión completa, sin redondear', () => {
      const reference = installment();
      const other = installment({ value: 500000, installments: 6 });

      expect(reference).toBeCloseTo(119802.1331718775, 6);
      expect(reference).not.toBe(119802.13);
      expect(reference).not.toBe(Math.round(reference));
      expect(Math.round(reference * 100) / 100).not.toBe(reference);
      expect(other).toBeCloseTo(89741.08506207002, 6);
      expect(other).not.toBe(89741.09);
      expect(other).not.toBe(Math.round(other));
      expect(Math.round(other * 100) / 100).not.toBe(other);
    });

    it('CA-RF27-07 coincide con los valores de referencia de 29,21 % E.A.', () => {
      const cases: [number, number, number][] = [
        [1254700, 6, 225196.27885475854],
        [1254700, 24, 67534.72198917276],
        [1254700, 36, 50487.48350962953],
        [1254700, 60, 37493.902149755675],
        [500000, 6, 89741.08506207002],
        [500000, 3, 173913.01493311467],
        [100000, 2, 51624.66686646963],
      ];

      for (const [value, installments, expected] of cases) {
        expect(installment({ value, installments })).toBeCloseTo(expected, 6);
      }
    });

    it('CA-RF27-08 coincide con los valores de referencia de otras tasas', () => {
      const cases: [number, number][] = [
        [1.01 ** 12 - 1, 88848.78867834169],
        [0.2, 91856.8229983873],
        [1, 118926.18871859057],
        [0.0001, 83337.8470843047],
      ];

      for (const [appliedEffectiveAnnualRate, expected] of cases) {
        expect(installment({ value: 1000000, appliedEffectiveAnnualRate })).toBeCloseTo(
          expected,
          6,
        );
      }
    });
  });

  describe('cuota mensual: tasa cero, una cuota y bandera', () => {
    it('CA-RF27-09 con tasa 0 la cuota es el valor entre las cuotas, con o sin bandera', () => {
      const cases: [number, number, number][] = [
        [1200000, 12, 100000],
        [1254700, 12, 1254700 / 12],
        [80000, 1, 80000],
      ];

      for (const interestFreeSingleInstallment of [false, true]) {
        for (const [value, installments, expected] of cases) {
          const result = installment({
            value,
            installments,
            appliedEffectiveAnnualRate: 0,
            interestFreeSingleInstallment,
          });

          expect(result).toBeCloseTo(expected, 6);
          expect(result * installments).toBeCloseTo(value, 6);
        }
      }
    });

    it('CA-RF27-10 una cuota con la bandera activada no cobra interés', () => {
      const withRate = installment({
        value: 80000,
        installments: 1,
        interestFreeSingleInstallment: true,
      });
      const withHighRate = installment({
        value: 1254700,
        installments: 1,
        appliedEffectiveAnnualRate: 1,
        interestFreeSingleInstallment: true,
      });

      expect(withRate).toBe(80000);
      expect(withHighRate).toBe(1254700);
      expect(withRate * 1 - 80000).toBe(0);
    });

    it('CA-RF27-11 una cuota sin la bandera cobra un mes de interés', () => {
      const small = installment({ value: 80000, installments: 1 });
      const large = installment({ value: 1254700, installments: 1 });

      expect(small).toBeCloseTo(81726.83193073783, 6);
      expect(large).toBeCloseTo(1281783.2002937093, 6);
      expect(small).toBeGreaterThan(80000);
      expect(large).toBeGreaterThan(1254700);
    });

    it('CA-RF27-12 la bandera no elimina el interés cuando hay más de una cuota', () => {
      const cases: [number, number, number][] = [
        [1254700, 12, 119802.1331718775],
        [100000, 2, 51624.66686646963],
      ];

      for (const [value, installments, expected] of cases) {
        const withFlag = installment({
          value,
          installments,
          interestFreeSingleInstallment: true,
        });
        const withoutFlag = installment({
          value,
          installments,
          interestFreeSingleInstallment: false,
        });

        expect(withFlag).toBeCloseTo(expected, 6);
        expect(withFlag).toBe(withoutFlag);
        expect(withFlag).toBeGreaterThan(value / installments);
      }
    });
  });

  describe('cuota mensual: bordes de tamaño y de rango', () => {
    it('CA-RF27-13 calcula los extremos válidos de cuotas y de tasa', () => {
      const oneInstallment = installment({ value: 1000000, installments: 1 });
      const sixty = installment({ value: 1000000, installments: 60 });
      const maxRate = installment({ value: 1000000, appliedEffectiveAnnualRate: 1 });
      const zeroRate = installment({
        value: 1000000,
        installments: 60,
        appliedEffectiveAnnualRate: 0,
      });

      for (const result of [oneInstallment, sixty, maxRate, zeroRate]) {
        expect(Number.isFinite(result)).toBe(true);
        expect(result).toBeGreaterThan(0);
      }
      expect(oneInstallment).toBeCloseTo(1021585.399134225, 6);
      expect(sixty).toBeCloseTo(29882.762532681652, 6);
      expect(maxRate).toBeCloseTo(118926.18871859057, 6);
      expect(zeroRate).toBeCloseTo(16666.666667, 6);
    });

    it('CA-RF27-14 calcula valores muy pequeños y muy grandes', () => {
      const cent = installment({ value: 0.01, installments: 3 });
      const peso = installment({ value: 1, installments: 12 });
      const almostThousand = installment({ value: 999999999, installments: 60 });
      const almostThousandMaxRate = installment({
        value: 999999999,
        installments: 12,
        appliedEffectiveAnnualRate: 1,
      });

      expect(cent).toBeCloseTo(0.0034782602986622936, 12);
      expect(peso).toBeCloseTo(0.095482691617022, 12);
      expect(almostThousand).toBeCloseTo(29882762.50279889, 4);
      expect(almostThousandMaxRate).toBeCloseTo(118926188.59966438, 4);
      for (const result of [cent, peso, almostThousand, almostThousandMaxRate]) {
        expect(Number.isFinite(result)).toBe(true);
        expect(result).toBeGreaterThan(0);
      }
      expect(installment({ value: 2509400 })).toBeCloseTo(2 * installment(), 6);
    });

    it('CA-RF27-15 una tasa positiva casi cero se comporta como tasa cero', () => {
      for (const appliedEffectiveAnnualRate of [1e-16, 1e-15, 1e-10]) {
        const result = installment({ appliedEffectiveAnnualRate });

        expect(Number.isFinite(result)).toBe(true);
        expect(Math.abs(result - 104558.333333)).toBeLessThan(0.0001);
      }
    });
  });

  describe('cuota mensual: propiedades que se cumplen siempre', () => {
    it('CA-RF27-16 las cuotas amortizan exactamente el valor', () => {
      const cases: [number, number][] = [
        [1254700, 12],
        [1254700, 60],
        [500000, 6],
        [1000000, 24],
      ];
      const i = 1.2921 ** (1 / 12) - 1;

      for (const [value, installments] of cases) {
        const c = installment({ value, installments });
        let balance = value;
        for (let payment = 0; payment < installments; payment += 1)
          balance = balance * (1 + i) - c;

        expect(Math.abs(balance)).toBeLessThan(0.0001);
      }
    });

    it('CA-RF27-17 la cuota baja al aumentar las cuotas y sube al aumentar la tasa', () => {
      const installmentNumbers = [1, 2, 3, 6, 12, 24, 36, 60];
      const calculatedInstallments = installmentNumbers.map((installments) =>
        installment({ installments }),
      );
      const rates = [0, 0.1, 0.2921, 1];
      const byRate = rates.map((appliedEffectiveAnnualRate) => installment({ appliedEffectiveAnnualRate }));

      for (let k = 1; k < calculatedInstallments.length; k += 1) {
        expect(calculatedInstallments[k]).toBeLessThan(calculatedInstallments[k - 1]);
      }
      for (let k = 1; k < byRate.length; k += 1) {
        expect(byRate[k]).toBeGreaterThan(byRate[k - 1]);
      }
      // total pagado: mayor que el valor con tasa > 0 y n > 1, y creciente con n
      const totals = installmentNumbers.map((n, k) => n * calculatedInstallments[k]);
      for (let k = 1; k < totals.length; k += 1) {
        expect(totals[k]).toBeGreaterThan(1254700);
        if (k > 1) expect(totals[k]).toBeGreaterThan(totals[k - 1]);
      }
      expect(12 * byRate[0]).toBeCloseTo(1254700, 6);
    });

    it('CA-RF27-18 el cálculo no cambia la compra y da siempre el mismo número', () => {
      const original = Object.freeze(purchase());

      const first = calculateInstallment(original as never);
      const second = calculateInstallment(original as never);

      expect(first).toBe(second);
      expect(original).toEqual(purchase());
    });

    it('CA-RF27-19 usa la tasa copiada en la compra y no otra', () => {
      const withAttachedCard = installment({ effectiveAnnualRate: 0.5, name: 'Visa' });

      expect(withAttachedCard).toBeCloseTo(119802.13, 2);
      expect(withAttachedCard).toBeCloseTo(installment(), 9);
    });

    it('CA-RF27-20 sirve para una compra sin guardar y para un avance', () => {
      const onlyTheFour = calculateInstallment({
        value: 500000,
        installments: 6,
        appliedEffectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      });
      const cashAdvance = calculateInstallment({
        value: 500000,
        installments: 6,
        appliedEffectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
        type: 'CASH_ADVANCE',
      } as never);

      expect(onlyTheFour).toBeCloseTo(89741.08506207002, 6);
      expect(cashAdvance).toBeCloseTo(89741.08506207002, 6);
    });
  });

  describe('cuota mensual: entradas inválidas', () => {
    it('CA-RF27-21 rechaza un valor que no es un número mayor que 0', () => {
      const invalidItems = [
        0,
        -1254700,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        Number.NEGATIVE_INFINITY,
        '1254700',
        null,
        undefined,
      ];

      for (const value of invalidItems) {
        isRangeErrorWith(
          errorOf(() => installment({ value })),
          'value',
        );
      }
      expect(() => installment({ value: 0.01 })).not.toThrow();
    });

    it('CA-RF27-22 rechaza un número de cuotas fuera de rango o no entero', () => {
      const invalidList = [
        0,
        -1,
        12.5,
        61,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '12',
        null,
        undefined,
      ];

      for (const installments of invalidList) {
        isRangeErrorWith(
          errorOf(() => installment({ installments })),
          'installments',
        );
      }
      expect(() => installment({ installments: 1 })).not.toThrow();
      expect(() => installment({ installments: 60 })).not.toThrow();
    });

    it('CA-RF27-23 rechaza una tasa aplicada fuera de rango o que no es un número', () => {
      const invalidList = [
        -0.01,
        1.0001,
        29.21,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '0.2921',
        null,
        undefined,
      ];

      for (const appliedEffectiveAnnualRate of invalidList) {
        isRangeErrorWith(
          errorOf(() => installment({ appliedEffectiveAnnualRate })),
          'appliedEffectiveAnnualRate',
        );
      }
      expect(() => installment({ appliedEffectiveAnnualRate: 0 })).not.toThrow();
      expect(() => installment({ appliedEffectiveAnnualRate: 1 })).not.toThrow();
    });

    it('CA-RF27-24 rechaza la bandera ausente o que no es lógica', () => {
      for (const interestFreeSingleInstallment of [undefined, null, 'true', 1]) {
        isRangeErrorWith(
          errorOf(() => installment({ interestFreeSingleInstallment })),
          'interestFreeSingleInstallment',
        );
      }
    });

    it('CA-RF27-25 con varios campos inválidos también falla', () => {
      const error = errorOf(() =>
        installment({ value: -1, installments: 0, appliedEffectiveAnnualRate: 29.21 }),
      );

      expect(error).toBeInstanceOf(RangeError);
    });
  });

  describe('mes del último pago', () => {
    it('CA-RF27-26 12 cuotas terminan once meses después del primer pago', () => {
      const result = lastPayment(date('2026-12-01T00:00:00.000Z'), 12);

      expect(iso(result)).toBe('2027-11-01T00:00:00.000Z');
    });

    it('CA-RF27-27 una, dos y tres cuotas, con cruce de año', () => {
      const firstPayment = date('2026-12-01T00:00:00.000Z');

      expect(iso(lastPayment(firstPayment, 1))).toBe('2026-12-01T00:00:00.000Z');
      expect(iso(lastPayment(firstPayment, 2))).toBe('2027-01-01T00:00:00.000Z');
      expect(iso(lastPayment(firstPayment, 3))).toBe('2027-02-01T00:00:00.000Z');
    });

    it('CA-RF27-28 sesenta cuotas', () => {
      expect(iso(lastPayment(date('2026-01-01T00:00:00.000Z'), 60))).toBe(
        '2030-12-01T00:00:00.000Z',
      );
      expect(iso(lastPayment(date('2026-12-01T00:00:00.000Z'), 60))).toBe(
        '2031-11-01T00:00:00.000Z',
      );
    });

    it('CA-RF27-29 el día y la hora del primer pago no cambian el mes', () => {
      const cases: [string, number, string][] = [
        ['2026-01-31T23:59:59.000Z', 2, '2026-02-01T00:00:00.000Z'],
        ['2026-12-31T23:59:59.999Z', 1, '2026-12-01T00:00:00.000Z'],
        ['2028-02-29T12:00:00.000Z', 2, '2028-03-01T00:00:00.000Z'],
        ['2027-01-01T00:00:00.000Z', 1, '2027-01-01T00:00:00.000Z'],
      ];

      for (const [firstPayment, installments, expectedValue] of cases) {
        expect(iso(lastPayment(date(firstPayment), installments))).toBe(expectedValue);
      }
    });

    it('CA-RF27-30 devuelve el día 1 a las 00:00 UTC y no modifica la fecha recibida', () => {
      const firstPayment = date('2026-03-15T10:30:00.000Z');

      const result = lastPayment(firstPayment, 6);

      expect(iso(result)).toBe('2026-08-01T00:00:00.000Z');
      expect(result).not.toBe(firstPayment);
      expect(iso(firstPayment)).toBe('2026-03-15T10:30:00.000Z');
    });

    it('CA-RF27-31 entre el primer y el último pago hay siempre cuotas − 1 meses', () => {
      const monthIndex = (value: Date) =>
        value.getUTCFullYear() * 12 + value.getUTCMonth();

      for (let month = 0; month < 24; month += 1) {
        const firstPayment = new Date(Date.UTC(2026, month, 1));
        for (let installments = 1; installments <= 60; installments += 1) {
          const result = lastPayment(firstPayment, installments);

          expect(monthIndex(result) - monthIndex(firstPayment)).toBe(
            installments - 1,
          );
          expect(result.getUTCDate()).toBe(1);
          expect(result.getUTCHours()).toBe(0);
        }
      }
    });

    it('CA-RF27-32 rechaza un número de cuotas inválido', () => {
      const firstPayment = date('2026-12-01T00:00:00.000Z');
      const invalidList = [
        0,
        -1,
        12.5,
        61,
        Number.NaN,
        Number.POSITIVE_INFINITY,
        '12',
        null,
        undefined,
      ];

      for (const installments of invalidList) {
        isRangeErrorWith(
          errorOf(() => lastPayment(firstPayment, installments)),
          'installments',
        );
      }
    });

    it('CA-RF27-33 rechaza un primer pago que no es una fecha válida', () => {
      const invalidItems = [
        new Date('no es fecha'),
        null,
        undefined,
        '2026-12-01',
        1796083200000,
      ];

      for (const firstPayment of invalidItems) {
        isRangeErrorWith(
          errorOf(() => lastPayment(firstPayment, 12)),
          'firstPayment',
        );
      }
    });
  });
});
