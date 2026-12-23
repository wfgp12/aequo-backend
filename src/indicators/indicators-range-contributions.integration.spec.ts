import {
  CONTRIBUTIONS_TOTAL,
  expectRange,
  type IndicatorsEnvironment,
  monthSlices,
  RANGE_R,
  rangeEmpty,
  rangeRequest,
  readRange,
  reportOf,
  seedRangeData,
  WORKED_EXAMPLE,
} from '../../test/indicators/indicators-range-harness.js';
import { useIndicatorsEnvironment } from '../../test/indicators/indicators-harness.js';

// Issue #106 (RF-43): los aportes de seguridad social en un rango que cubre varios meses (D11 a, D14 a, aprobadas).
// Casos CA-RF43-40 a 43, 48, 52, 55 y 57. Cada mes que el rango toca descuenta `min(total, ingreso propio del tramo)`
// y el rango suma los descuentos; el neto es el ingreso menos esa suma. `GET /reports/period` y
// `GET /contributions/summary` son los oráculos.
describe('Indicadores: aportes en un rango de fechas (integración)', () => {
  const e = useIndicatorsEnvironment();

  /** Ingresos de 3.000.000 en octubre y diciembre de 2026 y ninguno en noviembre (CA-RF43-41, caso 1). */
  const seedGapMonth = async (november?: number, expenseInDecember?: number) => {
    await e.seedIncome('2026-10-05', 3000000);
    if (november !== undefined) await e.seedIncome('2026-11-05', november);
    await e.seedIncome('2026-12-05', 3000000);
    if (expenseInDecember !== undefined) await e.seedExpense('2026-12-10', expenseInDecember);
  };

  /** El usuario de CA-RF43-42: ingresos dentro y fuera de `2026-12-15`..`2027-01-15`. */
  const seedCuttingMonths = async (januaryInside = 500000) => {
    await e.seedIncome('2026-12-05', 3000000);
    await e.seedIncome('2026-12-20', 3000000);
    await e.seedIncome('2027-01-10', januaryInside);
    await e.seedIncome('2027-01-20', 2000000);
    await e.seedExpense('2026-12-22', 1000000);
  };

  describe('meses completos: la suma de los meses', () => {
    it('CA-RF43-40 con el ejemplo trabajado, octubre a diciembre descuentan 511.320 (3 × 170.440): neto 8.488.680, ahorro 4.388.680, 48,299618 % y 51,700382 %', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);

      expectRange(await readRange(e, '2026-10-01', '2026-12-31'), {
        from: '2026-10-01',
        to: '2026-12-31',
        ownIncome: 9000000,
        deductedContributions: 511320,
        netOwnIncome: 8488680,
        borrowedMoney: 750000,
        expenses: 4100000,
        savings: 4388680,
        committedPercentage: 48.29961784399931,
        savedPercentage: 51.7003821560007,
      });
    });

    it('CA-RF43-40 lo descontado del rango es la suma de los tres meses (170.440 cada uno) y cada mes coincide con el resumen de aportes; ingreso, recibido y egresos también suman', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);

      const range = await readRange(e, '2026-10-01', '2026-12-31');
      const months = await Promise.all(['2026-10', '2026-11', '2026-12'].map((month) => e.read(month)));
      const summaries = await Promise.all(['2026-10', '2026-11', '2026-12'].map((month) => e.summary(month)));

      const sum = (field: string) => months.reduce((total, month) => total + month[field], 0);
      expect(range.deductedContributions).toBeCloseTo(sum('deductedContributions'), 2);
      expect(range.ownIncome).toBeCloseTo(sum('ownIncome'), 2);
      expect(range.borrowedMoney).toBeCloseTo(sum('borrowedMoney'), 2);
      expect(range.expenses).toBeCloseTo(sum('expenses'), 2);
      expect(months.map((month) => month.expenses)).toEqual([1000000, 1600000, 1500000]);
      months.forEach((month, index) => {
        expect(month.deductedContributions).toBeCloseTo(170440, 2);
        expect(month.deductedContributions).toBeCloseTo(summaries[index].body.deducted, 2);
      });
    });
  });

  describe('un mes sin ingreso no descuenta, uno con menos ingreso que el total descuenta ese ingreso', () => {
    it('CA-RF43-41 con ingresos en octubre y diciembre y ninguno en noviembre se descuentan dos meses (340.880), no tres: neto 5.659.120', async () => {
      await seedGapMonth();
      await e.saveContributions(WORKED_EXAMPLE);

      const body = await readRange(e, '2026-10-01', '2026-12-31');

      expectRange(body, {
        from: '2026-10-01',
        to: '2026-12-31',
        ownIncome: 6000000,
        deductedContributions: 340880,
        netOwnIncome: 5659120,
        borrowedMoney: 0,
        expenses: 0,
        savings: 5659120,
        committedPercentage: 0,
        savedPercentage: 100,
      });
      expect(body.deductedContributions).toBeLessThanOrEqual(body.ownIncome);
      expect(body.netOwnIncome).toBeGreaterThanOrEqual(0);
    });

    it('CA-RF43-41 un noviembre con solo 100.000 de ingreso descuenta esos 100.000 (170.440 + 100.000 + 170.440 = 440.880): neto 5.659.120, egresos 1.000.000, 17,670592 % y 82,329408 %', async () => {
      await seedGapMonth(100000, 1000000);
      await e.saveContributions(WORKED_EXAMPLE);

      const body = await readRange(e, '2026-10-01', '2026-12-31');

      expectRange(body, {
        from: '2026-10-01',
        to: '2026-12-31',
        ownIncome: 6100000,
        deductedContributions: 440880,
        netOwnIncome: 5659120,
        borrowedMoney: 0,
        expenses: 1000000,
        savings: 4659120,
        committedPercentage: 17.67059189414609,
        savedPercentage: 82.32940810585391,
      });
      expect(body.deductedContributions).toBeLessThanOrEqual(body.ownIncome);
      expect(body.netOwnIncome).toBeGreaterThanOrEqual(0);
    });
  });

  describe('un rango que parte meses: la regla del tramo', () => {
    it('CA-RF43-42 del 15 de diciembre al 15 de enero se descuenta una vez por tramo (340.880): ingreso 3.500.000, neto 3.159.120, ahorro 2.159.120, 31,654385 % y 68,345615 %', async () => {
      await seedCuttingMonths();
      await e.saveContributions(WORKED_EXAMPLE);

      expectRange(await readRange(e, '2026-12-15', '2027-01-15'), {
        from: '2026-12-15',
        to: '2027-01-15',
        ownIncome: 3500000,
        deductedContributions: 340880,
        netOwnIncome: 3159120,
        borrowedMoney: 0,
        expenses: 1000000,
        savings: 2159120,
        committedPercentage: 31.654384765377703,
        savedPercentage: 68.3456152346223,
      });
    });

    it('CA-RF43-42 con 100.000 de ingreso en el tramo de enero el descuento de ese tramo es 100.000 (270.440 en total): ingreso 3.100.000 y neto 2.829.560', async () => {
      await seedCuttingMonths(100000);
      await e.saveContributions(WORKED_EXAMPLE);

      const body = await readRange(e, '2026-12-15', '2027-01-15');

      expect(body.ownIncome).toBeCloseTo(3100000, 2);
      expect(body.deductedContributions).toBeCloseTo(270440, 2);
      expect(body.netOwnIncome).toBeCloseTo(2829560, 2);
    });

    it('CA-RF43-57 un rango dentro de un mes que no lo cubre entero (del 10 al 20 de diciembre) descuenta el total mensual acotado por el ingreso del tramo: 170.440', async () => {
      await e.seedIncome('2026-12-05', 3000000);
      await e.seedIncome('2026-12-15', 1000000);
      await e.seedExpense('2026-12-12', 100000);
      await e.saveContributions(WORKED_EXAMPLE);

      expectRange(await readRange(e, '2026-12-10', '2026-12-20'), {
        from: '2026-12-10',
        to: '2026-12-20',
        ownIncome: 1000000,
        deductedContributions: 170440,
        netOwnIncome: 829560,
        borrowedMoney: 0,
        expenses: 100000,
        savings: 729560,
        committedPercentage: 12.054583152514587,
        savedPercentage: 87.94541684748542,
      });
    });

    it('CA-RF43-57 dos rangos que parten un mes descuentan cada uno el total: 1–15 y 16–31 dan 170.440 y 170.440 (340.880), no los 170.440 del mes', async () => {
      await e.seedIncome('2026-12-05', 1000000);
      await e.seedIncome('2026-12-20', 2000000);
      await e.seedExpense('2026-12-12', 100000);
      await e.saveContributions(WORKED_EXAMPLE);

      const first = await readRange(e, '2026-12-01', '2026-12-15');
      const second = await readRange(e, '2026-12-16', '2026-12-31');
      const whole = await readRange(e, '2026-12-01', '2026-12-31');
      const month = await e.read('2026-12');

      expect([first.ownIncome, first.deductedContributions, first.netOwnIncome]).toEqual([1000000, 170440, 829560]);
      expect([second.ownIncome, second.deductedContributions, second.netOwnIncome]).toEqual([2000000, 170440, 1829560]);
      expect([whole.ownIncome, whole.deductedContributions, whole.netOwnIncome]).toEqual([3000000, 170440, 2829560]);
      expect(month.deductedContributions).toBeCloseTo(170440, 2);
      expect(first.deductedContributions + second.deductedContributions).toBeCloseTo(340880, 2);
      expect(first.deductedContributions + second.deductedContributions).not.toBeCloseTo(whole.deductedContributions, 2);
    });
  });

  describe('un tramo con solo dinero recibido no descuenta (CA-RF43-59)', () => {
    it('CA-RF43-59 con el ejemplo trabajado y «R», del 16 al 31 de diciembre (solo el avance) el ingreso propio, lo descontado y el neto son 0 y los porcentajes null', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);

      const response = await rangeRequest(e, '2026-12-16', '2026-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, {
        ...rangeEmpty('2026-12-16', '2026-12-31'),
        borrowedMoney: 250000,
      });
    });

    it('CA-RF43-59 un mes del rango con solo un préstamo no descuenta aunque los demás sí: octubre y diciembre con ingreso y noviembre con 500.000 recibidos descuentan 340.880', async () => {
      await e.seedIncome('2026-10-05', 3000000);
      await e.seedBorrowed('2026-11-05', 500000);
      await e.seedIncome('2026-12-05', 3000000);
      await e.saveContributions(WORKED_EXAMPLE);

      expectRange(await readRange(e, '2026-10-01', '2026-12-31'), {
        from: '2026-10-01',
        to: '2026-12-31',
        ownIncome: 6000000,
        deductedContributions: 340880,
        netOwnIncome: 5659120,
        borrowedMoney: 500000,
        expenses: 0,
        savings: 5659120,
        committedPercentage: 0,
        savedPercentage: 100,
      });
    });
  });

  describe('aportes inactivos o sin configurar', () => {
    it.each([
      ['sin configuración guardada', undefined],
      ['con el ejemplo trabajado guardado y desactivado', { ...WORKED_EXAMPLE, active: false }],
    ])('CA-RF43-43 %s el neto de un rango es igual al bruto y las cifras son las de «R»', async (_name, configuration) => {
      await seedRangeData(e);
      if (configuration) await e.saveContributions(configuration);

      expectRange(await readRange(e, '2026-10-01', '2026-12-31'), RANGE_R);
    });
  });

  describe('un rango largo', () => {
    it('CA-RF43-48 siete años con ingreso en solo dos meses descuentan 340.880: neto 1.659.120, ahorro 1.159.120, 30,136458 % y 69,863542 %', async () => {
      await e.seedIncome('2020-01-01', 1000000);
      await e.seedIncome('2026-12-31', 1000000);
      await e.seedExpense('2023-06-15', 500000);
      await e.saveContributions(WORKED_EXAMPLE);

      const response = await e.indicatorsQuery('?from=2020-01-01&to=2026-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, {
        from: '2020-01-01',
        to: '2026-12-31',
        ownIncome: 2000000,
        deductedContributions: 340880,
        netOwnIncome: 1659120,
        borrowedMoney: 0,
        expenses: 500000,
        savings: 1159120,
        committedPercentage: 30.136457881286464,
        savedPercentage: 69.86354211871354,
      });
    });
  });

  describe('las cifras de un rango son la suma de los reportes de sus tramos de mes', () => {
    /** Compara el rango con la suma de `GET /reports/period` de cada tramo y la regla de aportes por tramo. */
    const expectSumOfSlices = async (from: string, to: string, active: boolean) => {
      const body = await readRange(e, from, to);
      let income = 0;
      let borrowed = 0;
      let expenses = 0;
      let deducted = 0;
      for (const slice of monthSlices(from, to)) {
        const report = (await reportOf(e, slice.from, slice.to)).body;
        income += report.income;
        borrowed += report.borrowedMoney;
        expenses += report.expenses + report.cardPayments + report.debtPayments;
        if (active) deducted += Math.min(CONTRIBUTIONS_TOTAL, report.income);
      }
      const net = income - deducted;
      expect(body.ownIncome).toBeCloseTo(income, 2);
      expect(body.borrowedMoney).toBeCloseTo(borrowed, 2);
      expect(body.expenses).toBeCloseTo(expenses, 2);
      expect(body.deductedContributions).toBeCloseTo(deducted, 2);
      expect(body.netOwnIncome).toBeCloseTo(net, 2);
      expect(body.savings).toBeCloseTo(net - expenses, 2);
      // Los porcentajes salen del neto de todo el rango, no de sumar porcentajes.
      if (net === 0) {
        expect(body.committedPercentage).toBeNull();
        expect(body.savedPercentage).toBeNull();
      } else {
        expect(body.committedPercentage).toBeCloseTo((expenses / net) * 100, 6);
        expect(body.savedPercentage).toBeCloseTo(((net - expenses) / net) * 100, 6);
      }
    };

    it.each([true, false])('CA-RF43-52 «R» de octubre a diciembre (aportes activos: %s) es la suma de sus tres reportes mensuales', async (active) => {
      await seedRangeData(e);
      await e.saveContributions({ ...WORKED_EXAMPLE, active });

      await expectSumOfSlices('2026-10-01', '2026-12-31', active);
    });

    it.each([true, false])('CA-RF43-52 el rango que parte meses (15 de diciembre a 15 de enero, aportes activos: %s) es la suma de los reportes de sus dos tramos', async (active) => {
      await seedCuttingMonths();
      await e.saveContributions({ ...WORKED_EXAMPLE, active });

      await expectSumOfSlices('2026-12-15', '2027-01-15', active);
    });

    it('CA-RF43-52 el caso mes no cambia: GET /indicators?month= sigue dando lo del reporte del mes y un rango del mes completo da lo mismo', async () => {
      await seedRangeData(e);

      const month = await e.read('2026-12');
      const report = (await e.period('2026-12')).body;
      const range = await readRange(e, '2026-12-01', '2026-12-31');

      expect(month.ownIncome).toBeCloseTo(report.income, 2);
      expect(month.expenses).toBeCloseTo(report.expenses + report.cardPayments + report.debtPayments, 2);
      expect(range.ownIncome).toBeCloseTo(month.ownIncome, 2);
      expect(range.expenses).toBeCloseTo(month.expenses, 2);
    });
  });

  describe('las invariantes también valen en un rango', () => {
    interface Scenario {
      name: string;
      seed: (env: IndicatorsEnvironment) => Promise<unknown>;
      from: string;
      to: string;
    }
    const scenarios: Scenario[] = [
      { name: '«R» (CA-RF43-31)', seed: async (env) => seedRangeData(env), from: '2026-10-01', to: '2026-12-31' },
      { name: 'un rango sin movimientos (CA-RF43-35)', seed: async () => undefined, from: '2030-01-01', to: '2030-12-31' },
      {
        name: 'solo dinero recibido (CA-RF43-37)',
        seed: async (env) => {
          await seedRangeData(env);
        },
        from: '2026-12-16',
        to: '2026-12-31',
      },
      {
        name: 'egresos por encima del ingreso (CA-RF43-38)',
        seed: async (env) => {
          await env.seedIncome('2026-12-05', 3000000);
          await env.seedExpense('2026-12-10', 3750000);
        },
        from: '2026-12-01',
        to: '2026-12-31',
      },
      {
        name: 'aportes que se llevan todo el ingreso (CA-RF43-39)',
        seed: async (env) => {
          await env.seedIncome('2026-12-05', 100000);
          await env.seedExpense('2026-12-10', 50000);
        },
        from: '2026-12-01',
        to: '2026-12-31',
      },
      {
        name: 'un mes sin ingreso en medio (CA-RF43-41)',
        seed: async (env) => {
          await env.seedIncome('2026-10-05', 3000000);
          await env.seedIncome('2026-12-05', 3000000);
        },
        from: '2026-10-01',
        to: '2026-12-31',
      },
      {
        name: 'un rango que parte meses (CA-RF43-42)',
        seed: async (env) => {
          await env.seedIncome('2026-12-20', 3000000);
          await env.seedIncome('2027-01-10', 100000);
          await env.seedExpense('2026-12-22', 1000000);
        },
        from: '2026-12-15',
        to: '2027-01-15',
      },
      {
        name: 'siete años (CA-RF43-48)',
        seed: async (env) => {
          await env.seedIncome('2020-01-01', 1000000);
          await env.seedIncome('2026-12-31', 1000000);
          await env.seedExpense('2023-06-15', 500000);
        },
        from: '2020-01-01',
        to: '2026-12-31',
      },
    ];
    const cases = scenarios.flatMap((scenario) => [true, false].map((active) => ({ ...scenario, active })));

    it.each(cases)('CA-RF43-55 $name, aportes activos: $active', async ({ seed, from, to, active }) => {
      await seed(e);
      await e.saveContributions({ ...WORKED_EXAMPLE, active });

      const body = await readRange(e, from, to);

      expect(body.netOwnIncome).toBeGreaterThanOrEqual(0);
      expect(body.ownIncome - body.deductedContributions).toBeCloseTo(body.netOwnIncome, 2);
      expect(body.deductedContributions).toBeLessThanOrEqual(body.ownIncome + 1e-9);
      expect(body.savings).toBeCloseTo(body.netOwnIncome - body.expenses, 2);
      if (body.committedPercentage !== null) {
        expect(body.committedPercentage + body.savedPercentage).toBeCloseTo(100, 8);
      } else {
        expect(body.savedPercentage).toBeNull();
        expect(body.netOwnIncome).toBe(0);
      }
    });
  });
});
