import {
  CHARGES,
  ACTIVE_CHARGES,
  PURCHASES,
  INSTALLMENT,
  type TestPurchase,
  BASE_INSTALLMENTS_SUM,
  BASE_TABLE,
  asEntry,
  monthsOf,
} from '../../test/cards/projection-scenario.js';
import { calculateProjection } from './card-projection.js';

// Paquete 5.3.1 (RF-30, RF-31): total del mes, saldo pendiente y proyección de una tarjeta.
// Es una función pura: no hay Nest, ni base, ni red. Los valores vienen de criterios/05-tarjetas.md.
describe('Cálculo del total del mes y de la proyección de una tarjeta', () => {
  type Entry = ReturnType<typeof asEntry>;
  type Charge = { value: number; active: boolean };

  const purchases = (...data: TestPurchase[]): Entry[] =>
    data.map(asEntry);
  const A = PURCHASES.A;
  const B = PURCHASES.B;
  const C = PURCHASES.C;
  const D = PURCHASES.D;
  const E = PURCHASES.E;
  const F = PURCHASES.F;
  const G = PURCHASES.G;
  const NETFLIX_AND_INSURANCE: Charge[] = [CHARGES.netflix, CHARGES.insurance];
  const ALL_THREE: Charge[] = [CHARGES.netflix, CHARGES.insurance, CHARGES.gym];

  const project = (
    month: unknown,
    list: unknown[],
    charges: unknown[] = [],
  ) => calculateProjection({ month, purchases: list, charges } as never);

  /** `toBeCloseTo` comprobando antes que sea un número finito. */
  const near = (actual: unknown, expectedValue: number, decimals = 6) => {
    expect(typeof actual).toBe('number');
    expect(Number.isFinite(actual)).toBe(true);
    expect(actual as number).toBeCloseTo(expectedValue, decimals);
  };

  /** Lo que lanzó `action`, o `undefined` si no lanzó nada. */
  const errorOf = (action: () => unknown): unknown => {
    try {
      action();
    } catch (error) {
      return error;
    }
    return undefined;
  };

  const next = (month: string) => monthsOf(month, '2100-01')[1];

  const fullBase = () => project('2026-12', purchases(A, B, C), ALL_THREE);

  describe('RF-30: el total del mes', () => {
    it('CA-RF30-01 calcula el total del mes de la compra de referencia de la hoja del promotor', () => {
      const result = project('2026-12', purchases(A));

      expect(result.month).toBe('2026-12');
      near(result.installments, 119802.13, 2);
      expect(result.fixedCharges).toBe(0);
      near(result.total, 119802.13, 2);
    });

    it('CA-RF30-02 los montos llegan con precisión completa, sin redondear', () => {
      const { installments, total } = project('2026-12', purchases(A));

      near(installments, 119802.1331718775, 6);
      near(total, 119802.1331718775, 6);
      for (const amount of [installments, total]) {
        expect(amount).not.toBe(119802.13);
        expect(amount).not.toBe(119802);
      }
    });

    it('CA-RF30-03 suma las cuotas de varias compras y avances y los cargos activos', () => {
      const result = fullBase();

      expect(result.month).toBe('2026-12');
      near(result.installments, 291270.05016469);
      expect(result.fixedCharges).toBe(55000);
      near(result.total, 346270.05016469);
    });

    it('CA-RF30-04 cada compra usa su propia tasa: la de la tarjeta no recalcula las anteriores', () => {
      const result = project('2026-12', purchases(A, F));

      near(result.installments, 240464.30348614);
      near(result.total, 240464.30348614);
    });

    it('CA-RF30-05 la bandera de una sola cuota sin interés es la de cada compra', () => {
      const eighty = (installments: number, flag: boolean): TestPurchase => ({
        ...C,
        installments,
        interestFreeSingleInstallment: flag,
      });

      const withFlag = project(
        '2026-12',
        purchases(eighty(1, true), eighty(2, true)),
      );
      const withoutFlag = project('2026-12', purchases(eighty(1, false)));
      const mix = project(
        '2026-12',
        purchases(eighty(1, true), eighty(1, false)),
      );

      // 80000 de la cuota única sin interés más la de 2 cuotas, que sí lleva interés: la bandera solo exime la cuota única.
      near(withFlag.installments, 80000 + INSTALLMENT.EIGHTY_IN_2);
      near(withFlag.installments, 121299.733493);
      near(withoutFlag.installments, 81726.831931);
      near(mix.installments, 80000 + INSTALLMENT.C);
    });

    it('CA-RF30-06 con tasa cero, las cuotas son el valor entre el número de cuotas', () => {
      const result = project('2026-12', purchases(G));

      expect(result.installments).toBe(10000);
      expect(result.total).toBe(10000);
    });

    it('CA-RF30-07 los cargos fijos activos suman y los inactivos no', () => {
      const withInactive = project('2026-12', purchases(A), ALL_THREE);
      const withAllActive = project('2026-12', purchases(A), [
        CHARGES.netflix,
        CHARGES.insurance,
        { ...CHARGES.gym, active: true },
      ]);

      expect(withInactive.fixedCharges).toBe(55000);
      near(withInactive.total, 174802.13317188);
      expect(withAllActive.fixedCharges).toBe(115000);
    });

    it('CA-RF30-08 una tarjeta solo con cargos fijos', () => {
      const result = project('2026-12', [], NETFLIX_AND_INSURANCE);

      expect(result.installments).toBe(0);
      expect(result.fixedCharges).toBe(55000);
      expect(result.total).toBe(55000);
      expect(result.outstandingBalance).toBe(0);
      expect(result.projection).toEqual([]);
    });

    it('CA-RF30-09 una tarjeta sin compras ni cargos activos: el total es cero', () => {
      const empty = project('2026-12', []);
      const onlyInactive = project('2026-12', [], [CHARGES.gym]);

      for (const result of [empty, onlyInactive]) {
        expect(result.month).toBe('2026-12');
        expect(result.installments).toBe(0);
        expect(result.fixedCharges).toBe(0);
        expect(result.total).toBe(0);
        expect(result.outstandingBalance).toBe(0);
        expect(result.projection).toEqual([]);
      }
    });

    it.each([
      ['2026-11', 0],
      ['2026-12', 119802.133172],
      ['2027-11', 119802.133172],
      ['2027-12', 0],
    ])(
      'CA-RF30-10 la vigencia incluye el mes del primer pago y el del último: en %s las cuotas son %d',
      (month, expectedValue) => {
        const { installments } = project(month, purchases(A));

        near(installments, expectedValue);
      },
    );

    it.each([
      ['2026-12', 119802.133172],
      ['2027-01', 119802.133172],
      ['2027-02', 203280.38034],
    ])(
      'CA-RF30-11 una compra con el primer pago en un mes futuro no cuenta todavía: en %s las cuotas son %d',
      (month, expectedValue) => {
        const { installments } = project(month, purchases(A, D));

        near(installments, expectedValue);
      },
    );

    it.each([
      ['2026-10', 51624.666866],
      ['2026-11', 0],
      ['2026-12', 119802.133172],
    ])(
      'CA-RF30-12 una compra ya terminada no cuenta: en %s las cuotas son %d',
      (month, expectedValue) => {
        const { installments } = project(month, purchases(E, A));

        near(installments, expectedValue);
      },
    );

    it('CA-RF30-13 la vigencia la decide el mes del primer pago, no la fecha de la compra', () => {
      const madeAtYearEnd: TestPurchase = {
        ...A,
        date: '2026-12-31',
        firstPayment: '2027-01',
      };
      const madeBefore: TestPurchase = { ...A, date: '2026-06-15' };

      const onlyBefore = project('2026-12', purchases(madeBefore));
      const onlyYearEnd = project('2026-12', purchases(madeAtYearEnd));
      const inJanuary = project(
        '2027-01',
        purchases(madeAtYearEnd, madeBefore),
      );

      near(onlyYearEnd.installments, 0);
      near(onlyBefore.installments, 119802.133172);
      near(inJanuary.installments, 2 * 119802.133172);
    });

    it('CA-RF30-14 se puede consultar un mes pasado', () => {
      const result = project('2026-10', purchases(E, A), ALL_THREE);

      near(result.installments, 51624.666866);
      expect(result.fixedCharges).toBe(55000);
      near(result.total, 106624.666866);
    });

    it('CA-RF30-31 rechaza entradas inválidas con RangeError y no modifica lo que recibe', () => {
      const valid = purchases(A);
      const invalidList: Array<[string, unknown, string]> = [
        ['installments', { ...valid[0], installments: 0 }, 'installments'],
        ['value', { ...valid[0], value: -1 }, 'value'],
        [
          'firstPayment',
          { ...valid[0], firstPayment: new Date('no-es-una-fecha') },
          'firstPayment',
        ],
      ];

      for (const [, purchase, field] of invalidList) {
        const error = errorOf(() => project('2026-12', [purchase]));
        expect(error).toBeInstanceOf(RangeError);
        expect((error as Error).message).toContain(field);
      }
      for (const month of ['2026-13', '2026-1', 202612]) {
        const error = errorOf(() => project(month, valid));
        expect(error).toBeInstanceOf(RangeError);
        expect((error as Error).message).toContain('month');
      }

      // Con una entrada válida, ni las compras ni los cargos (ni sus objetos) quedan modificados.
      const charges = ALL_THREE.map((charge) => ({ ...charge }));
      const purchasesCopy = structuredClone(valid);
      const chargesCopy = structuredClone(charges);
      const freezeDeep = (value: unknown) => {
        Object.freeze(value);
        if (value instanceof Date) return;
        for (const inside of Object.values(value as object)) {
          if (typeof inside === 'object' && inside !== null) freezeDeep(inside);
        }
      };
      freezeDeep(valid);
      freezeDeep(charges);

      const result = project('2026-12', valid, charges);

      expect(Number.isFinite(result.total)).toBe(true);
      expect(valid).toEqual(purchasesCopy);
      expect(charges).toEqual(chargesCopy);
    });
  });

  describe('RF-31: la proyección y el saldo pendiente', () => {
    it('CA-RF31-01 la proyección de la compra de referencia', () => {
      const { projection } = project('2026-12', purchases(A));

      expect(projection.map((row: { month: string }) => row.month)).toEqual(
        monthsOf('2027-01', '2027-11'),
      );
      expect(projection).toHaveLength(11);
      for (const row of projection) {
        near(row.installments, 119802.13, 2);
        expect(row.fixedCharges).toBe(0);
        expect(row.total).toBe(row.installments);
      }
      expect(projection[10].month).toBe('2027-11');
    });

    it('CA-RF31-02 las cuotas de la proyección bajan cuando termina cada compra', () => {
      const { projection } = fullBase();

      expect(projection).toHaveLength(11);
      BASE_TABLE.slice(1).forEach((expectedValue, index) => {
        expect(projection[index].month).toBe(expectedValue.month);
        near(projection[index].installments, expectedValue.installments);
        near(projection[index].total, expectedValue.total);
      });
    });

    it('CA-RF31-03 los cargos fijos activos se repiten en cada mes proyectado', () => {
      const withCharges = project('2026-12', purchases(A, B, C), ALL_THREE);
      const withoutActiveCharges = project('2026-12', purchases(A, B, C), [
        { ...CHARGES.netflix, active: false },
        { ...CHARGES.insurance, active: false },
        CHARGES.gym,
      ]);

      expect(withCharges.fixedCharges).toBe(ACTIVE_CHARGES);
      expect(withCharges.projection).toHaveLength(11);
      for (const row of withCharges.projection)
        expect(row.fixedCharges).toBe(ACTIVE_CHARGES);
      expect(withoutActiveCharges.fixedCharges).toBe(0);
      expect(withoutActiveCharges.projection).toHaveLength(11);
      for (const row of withoutActiveCharges.projection)
        expect(row.fixedCharges).toBe(0);
    });

    it('CA-RF31-04 la proyección llega hasta el último pago más lejano y los cargos no la extienden', () => {
      // El orden de las compras no importa: D (termina en 2027-04) va después de A (2027-11) y antes.
      const aThenD = project('2026-12', purchases(A, D), NETFLIX_AND_INSURANCE);
      const dThenA = project('2026-12', purchases(D, A), NETFLIX_AND_INSURANCE);
      const onlyCharges = project('2026-12', [], NETFLIX_AND_INSURANCE);

      for (const result of [aThenD, dThenA]) {
        expect(result.projection.at(-1)?.month).toBe('2027-11');
        expect(result.projection).toHaveLength(11);
      }
      expect(onlyCharges.projection).toEqual([]);
    });

    it('CA-RF31-05 un mes de referencia en el último pago o después: solo cargos y saldo cero', () => {
      const inTheLast = project('2027-11', purchases(A, B, C), ALL_THREE);
      const after = project('2027-12', purchases(A, B, C), ALL_THREE);

      near(inTheLast.installments, 119802.133172);
      expect(inTheLast.outstandingBalance).toBe(0);
      expect(inTheLast.projection).toEqual([]);
      expect(after.installments).toBe(0);
      expect(after.fixedCharges).toBe(55000);
      expect(after.total).toBe(55000);
      expect(after.outstandingBalance).toBe(0);
      expect(after.projection).toEqual([]);
    });

    it('CA-RF31-06 un mes de referencia anterior al primer pago: nada vence todavía, todo está por pagar', () => {
      const result = project('2026-11', purchases(A), NETFLIX_AND_INSURANCE);

      expect(result.installments).toBe(0);
      expect(result.total).toBe(55000);
      near(result.outstandingBalance, 1437625.598063);
      expect(result.projection.map((row) => row.month)).toEqual(
        monthsOf('2026-12', '2027-11'),
      );
      for (const row of result.projection)
        near(row.installments, 119802.133172);
    });

    it('CA-RF31-07 los meses sin cuotas entre medias aparecen en la proyección', () => {
      const result = project('2026-12', purchases(D), NETFLIX_AND_INSURANCE);

      expect(result.installments).toBe(0);
      expect(result.total).toBe(55000);
      expect(result.projection.map((row) => row.month)).toEqual([
        '2027-01',
        '2027-02',
        '2027-03',
        '2027-04',
      ]);
      const [january, ...withInstallment] = result.projection;
      expect(january.installments).toBe(0);
      expect(january.total).toBe(55000);
      for (const row of withInstallment) {
        near(row.installments, 83478.247168);
        near(row.total, 138478.247168);
      }
    });

    it('CA-RF31-08 el saldo después del pago del mes es la suma de las cuotas de los meses siguientes', () => {
      const { outstandingBalance, projection } = fullBase();

      near(outstandingBalance, 1766528.890201);
      const sum = projection.reduce((cumulative, row) => cumulative + row.installments, 0);
      near(outstandingBalance, sum);
      // No suma los cargos fijos ni la cuota del mes de referencia.
      near(outstandingBalance, BASE_INSTALLMENTS_SUM - BASE_TABLE[0].installments);
    });

    it('CA-RF31-09 el saldo de cada mes de la proyección baja hasta cero', () => {
      const result = fullBase();

      BASE_TABLE.slice(1).forEach((expectedValue, index) => {
        near(result.projection[index].outstandingBalance, expectedValue.outstandingBalance);
      });
      // Cada saldo es el anterior (empezando por el del mes de referencia) menos las cuotas de su mes.
      let previous = result.outstandingBalance;
      for (const row of result.projection) {
        near(row.outstandingBalance, previous - row.installments);
        previous = row.outstandingBalance;
      }
      near(result.projection.at(-1)?.outstandingBalance, 0);
    });

    it('CA-RF31-10 los cargos fijos no son parte del saldo', () => {
      const onlyCharges = project('2026-12', [], NETFLIX_AND_INSURANCE);
      const withCharges = project('2026-12', purchases(A, B, C), ALL_THREE);
      const withoutCharges = project('2026-12', purchases(A, B, C));

      expect(onlyCharges.outstandingBalance).toBe(0);
      near(withCharges.outstandingBalance, 1766528.890201);
      near(withCharges.outstandingBalance, withoutCharges.outstandingBalance);
      withCharges.projection.forEach((row, index) => {
        near(row.outstandingBalance, withoutCharges.projection[index].outstandingBalance);
      });
    });

    it('CA-RF31-11 el saldo incluye las compras futuras completas y no cuenta las terminadas', () => {
      const list = purchases(A, D, E);

      const inDecember = project('2026-12', list);
      const inFebruary = project('2027-02', list);

      // 11·A más las 3 cuotas de D; E aporta 0.
      near(inDecember.outstandingBalance, 1568258.206394);
      // 9·A más las 2 cuotas que le quedan a D.
      near(inFebruary.outstandingBalance, 1245175.692883);
    });

    it('CA-RF31-12 el saldo con tasa cero y con una sola cuota sin interés', () => {
      const zero = purchases(G);
      const debit = purchases({
        ...C,
        value: 80000,
        interestFreeSingleInstallment: true,
      } as TestPurchase);

      near(project('2026-12', zero).outstandingBalance, 110000);
      near(project('2027-11', zero).outstandingBalance, 0);
      const before = project('2026-11', debit);
      const during = project('2026-12', debit);

      expect(before.installments).toBe(0);
      near(before.outstandingBalance, 80000);
      expect(before.projection).toHaveLength(1);
      expect(before.projection[0].month).toBe('2026-12');
      near(before.projection[0].installments, 80000);
      near(during.outstandingBalance, 0);
    });

    it('CA-RF31-13 el saldo suma las compras con tasas distintas', () => {
      const { outstandingBalance } = project('2026-12', purchases(A, F));

      // 11·A + 11·F, cada compra con su tasa.
      near(outstandingBalance, 11 * (INSTALLMENT.A + INSTALLMENT.F));
      near(outstandingBalance, 2645107.338348);
    });

    it('CA-RF31-14 los meses son contiguos y los montos son coherentes', () => {
      const scenarios = [
        fullBase(),
        project('2026-12', purchases(D), NETFLIX_AND_INSURANCE),
        project('2026-11', purchases(A, D), ALL_THREE),
      ];

      for (const result of scenarios) {
        const months = result.projection.map((row) => row.month);
        // El primer elemento es el mes siguiente al de referencia y cada uno es el siguiente del anterior (cruza el año).
        if (months.length > 0)
          expect(months).toEqual(
            monthsOf(next(result.month), months.at(-1) as string),
          );
        for (const row of [result, ...result.projection]) {
          near(row.total, row.installments + row.fixedCharges);
          for (const amount of [
            row.installments,
            row.fixedCharges,
            row.total,
            row.outstandingBalance,
          ]) {
            expect(Number.isFinite(amount)).toBe(true);
            expect(amount).toBeGreaterThanOrEqual(0);
          }
        }
      }
    });

    it('CA-RF31-16 la proyección y el saldo llegan con precisión completa', () => {
      const result = fullBase();

      expect(Number.isInteger(result.outstandingBalance)).toBe(false);
      expect(result.outstandingBalance).not.toBe(1766528.89);
      expect(result.outstandingBalance).not.toBe(1766529);
      for (const row of result.projection.slice(0, 5)) {
        expect(Number.isInteger(row.installments)).toBe(false);
        expect(row.installments).not.toBe(209543.22);
      }
    });
  });
});
