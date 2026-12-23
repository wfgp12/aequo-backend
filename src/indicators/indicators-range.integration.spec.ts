import { expectIndicators, useIndicatorsEnvironment } from '../../test/indicators/indicators-harness.js';
import {
  BOUNDARY_RANGE,
  expectFigures,
  expectRange,
  figuresOf,
  MONTH_KEYS,
  RANGE_KEYS,
  RANGE_R,
  rangeEmpty,
  rangeRequest,
  readRange,
  reportOf,
  seedBoundaryDays,
  seedRangeData,
  WORKED_EXAMPLE,
} from '../../test/indicators/indicators-range-harness.js';

// Issue #106 (RF-43): `GET /indicators` con `from` y `to` opcionales, por la API real con el guard de sesión real y
// colecciones en memoria. Casos CA-RF43-31 a 39, 44 y 58 (las cifras de un rango sin aportes y su coherencia con el
// reporte del mismo rango). Las cifras salen de los criterios; `GET /reports/period` es el oráculo.
describe('Indicadores: rango de fechas (integración)', () => {
  const e = useIndicatorsEnvironment();

  describe('un rango válido', () => {
    it('CA-RF43-31 los datos «R» de octubre a diciembre dan 9.000.000 de ingreso propio, 750.000 recibidos, 4.100.000 de egresos y 45,56 % / 54,44 %', async () => {
      await seedRangeData(e);

      const response = await rangeRequest(e, '2026-10-01', '2026-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, RANGE_R);
    });

    it('CA-RF43-31 la respuesta tiene exactamente diez claves (from, to y las ocho cifras), sin period ni balance, availableMoney, _id o userId', async () => {
      await seedRangeData(e);

      const body = await readRange(e, '2026-10-01', '2026-12-31');

      expect(Object.keys(body).sort()).toEqual(RANGE_KEYS);
      for (const extra of ['period', '_id', 'id', 'userId', 'balance', 'availableMoney', 'income']) {
        expect(body).not.toHaveProperty(extra);
      }
    });

    it('CA-RF43-31 from y to son cadenas YYYY-MM-DD iguales a las enviadas', async () => {
      await seedRangeData(e);

      const body = await readRange(e, '2026-10-01', '2026-12-31');

      expect(typeof body.from).toBe('string');
      expect(typeof body.to).toBe('string');
      expect(body.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(body.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect([body.from, body.to]).toEqual(['2026-10-01', '2026-12-31']);
    });

    it('CA-RF43-31 nada del 30 de septiembre ni del 1 de enero entra en ninguna cifra (ingresos, egresos y avance incluidos)', async () => {
      await seedRangeData(e);

      const body = await readRange(e, '2026-10-01', '2026-12-31');

      // Con lo de fuera el ingreso propio sería 21.000.000, los egresos 10.100.000 y lo recibido 1.650.000.
      expect(body.ownIncome).toBeCloseTo(9000000, 2);
      expect(body.expenses).toBeCloseTo(4100000, 2);
      expect(body.borrowedMoney).toBeCloseTo(750000, 2);
    });
  });

  describe('el caso mes no cambia y un rango de un mes completo da lo mismo', () => {
    it('CA-RF43-32 GET /indicators?month= responde las mismas nueve claves y la misma forma: period y ninguna clave from ni to', async () => {
      await seedRangeData(e);

      const response = await e.indicators('2026-12');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expect(Object.keys(response.body).sort()).toEqual(MONTH_KEYS);
      expectIndicators(response.body, {
        period: '2026-12',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 250000,
        expenses: 1500000,
        savings: 1500000,
        committedPercentage: 50,
        savedPercentage: 50,
      });
      expect(response.body).not.toHaveProperty('from');
      expect(response.body).not.toHaveProperty('to');
    });

    it('CA-RF43-32 sin ningún parámetro responde la forma del mes con period igual al mes actual en la zona', async () => {
      await seedRangeData(e);
      e.todayIs('2026-12-15');

      const response = await e.indicators();

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expect(Object.keys(response.body).sort()).toEqual(MONTH_KEYS);
      expect(response.body.period).toBe('2026-12');
    });

    it('CA-RF43-32 con from y to de todo diciembre (un mes completo) responde la forma de rango, no la del mes, con las mismas ocho cifras', async () => {
      await seedRangeData(e);

      const month = await e.read('2026-12');
      const range = await readRange(e, '2026-12-01', '2026-12-31');

      expect(Object.keys(range).sort()).toEqual(RANGE_KEYS);
      expect(range).not.toHaveProperty('period');
      expect([range.from, range.to]).toEqual(['2026-12-01', '2026-12-31']);
      expectFigures(range, month);
    });

    it('CA-RF43-32 con los aportes activos el mes y el rango del mes completo dan lo mismo: 170.440 descontados y 2.829.560 de neto', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);

      const month = await e.read('2026-12');
      const range = await readRange(e, '2026-12-01', '2026-12-31');

      expect(range.deductedContributions).toBeCloseTo(170440, 2);
      expect(range.netOwnIncome).toBeCloseTo(2829560, 2);
      expectFigures(range, month);
    });

    it('CA-RF43-32 febrero de 2028 (bisiesto, 29 días): el mes y el rango del 1 al 29 dan lo mismo, 25 % y 75 %', async () => {
      await e.seedIncome('2028-02-10', 2000000);
      await e.seedExpense('2028-02-12', 500000);

      const month = await e.read('2028-02');
      const range = await readRange(e, '2028-02-01', '2028-02-29');

      expect(month.committedPercentage).toBeCloseTo(25, 6);
      expect(month.savedPercentage).toBeCloseTo(75, 6);
      expectFigures(range, month);
    });
  });

  describe('extremos, un solo día y cruce de meses', () => {
    const seedDays = async () => {
      for (const [date, income, expense] of [
        ['2026-12-09', 100000, 10000],
        ['2026-12-10', 200000, 20000],
        ['2026-12-20', 400000, 40000],
        ['2026-12-21', 800000, 80000],
      ] as const) {
        await e.seedIncome(date, income);
        await e.seedExpense(date, expense);
      }
    };

    it('CA-RF43-33 ambos extremos cuentan: del 10 al 20 entran el 10 y el 20 y no el 9 ni el 21', async () => {
      await seedDays();

      expectRange(await readRange(e, '2026-12-10', '2026-12-20'), {
        from: '2026-12-10',
        to: '2026-12-20',
        ownIncome: 600000,
        deductedContributions: 0,
        netOwnIncome: 600000,
        borrowedMoney: 0,
        expenses: 60000,
        savings: 540000,
        committedPercentage: 10,
        savedPercentage: 90,
      });
    });

    it('CA-RF43-33 un solo día es un rango válido: del 10 al 10 cuenta solo el 10', async () => {
      await seedDays();

      expectRange(await readRange(e, '2026-12-10', '2026-12-10'), {
        from: '2026-12-10',
        to: '2026-12-10',
        ownIncome: 200000,
        deductedContributions: 0,
        netOwnIncome: 200000,
        borrowedMoney: 0,
        expenses: 20000,
        savings: 180000,
        committedPercentage: 10,
        savedPercentage: 90,
      });
    });

    it('CA-RF43-34 un rango que cruza el año: del 15 de diciembre de 2026 al 15 de enero de 2027 cuenta cuatro ingresos y cuatro egresos', async () => {
      for (const date of ['2026-12-14', '2026-12-15', '2026-12-31', '2027-01-01', '2027-01-15', '2027-01-16']) {
        await e.seedIncome(date, 1000000);
        await e.seedExpense(date, 100000);
      }

      expectRange(await readRange(e, '2026-12-15', '2027-01-15'), {
        from: '2026-12-15',
        to: '2027-01-15',
        ownIncome: 4000000,
        deductedContributions: 0,
        netOwnIncome: 4000000,
        borrowedMoney: 0,
        expenses: 400000,
        savings: 3600000,
        committedPercentage: 10,
        savedPercentage: 90,
      });
    });

    it('CA-RF43-34 el día bisiesto cuenta: del 28 de febrero al 1 de marzo de 2028 entran el 28, el 29 y el 1', async () => {
      for (const date of ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02']) {
        await e.seedIncome(date, 1000000);
      }
      await e.seedExpense('2028-02-29', 300000);

      expectRange(await readRange(e, '2028-02-28', '2028-03-01'), {
        from: '2028-02-28',
        to: '2028-03-01',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 0,
        expenses: 300000,
        savings: 2700000,
        committedPercentage: 10,
        savedPercentage: 90,
      });
    });
  });

  describe('un rango sin movimientos', () => {
    it.each([
      ['en el futuro', '2030-01-01', '2030-12-31'],
      ['en el pasado', '2020-01-01', '2020-03-31'],
    ])('CA-RF43-35 un rango %s sin movimientos responde 200 con ceros y porcentajes null, con from y to tal cual', async (_name, from, to) => {
      await e.seedIncome('2026-12-05', 3000000);

      const response = await rangeRequest(e, from, to);

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, rangeEmpty(from, to));
    });

    it('CA-RF43-35 un usuario que nunca registró nada recibe los ceros', async () => {
      expectRange(await readRange(e, '2026-10-01', '2026-12-31'), rangeEmpty('2026-10-01', '2026-12-31'));
    });

    it('CA-RF43-35 un rango que termina después de hoy (from en el pasado, to en el futuro) se acepta', async () => {
      e.todayIs('2026-12-10');
      await e.seedIncome('2026-12-05', 3000000);
      await e.seedExpense('2026-12-08', 600000);

      const response = await rangeRequest(e, '2026-12-01', '2027-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, {
        from: '2026-12-01',
        to: '2027-12-31',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 0,
        expenses: 600000,
        savings: 2400000,
        committedPercentage: 20,
        savedPercentage: 80,
      });
    });
  });

  describe('los egresos de un rango: regulares, pagos de tarjeta y abonos a deudas', () => {
    it.each([
      ['octubre a diciembre', '2026-10-01', '2026-12-31', 4100000],
      ['noviembre (el pago de la tarjeta)', '2026-11-01', '2026-11-30', 1600000],
      ['diciembre (el abono a la deuda)', '2026-12-01', '2026-12-31', 1500000],
      ['octubre (la compra con tarjeta no es egreso)', '2026-10-01', '2026-10-31', 1000000],
    ])('CA-RF43-36 %s: expenses es lo regular más los pagos de tarjeta más los abonos, igual que en el reporte del mismo rango', async (_name, from, to, expenses) => {
      await seedRangeData(e);

      const body = await readRange(e, from, to);
      const report = (await reportOf(e, from, to)).body;

      expect(body.expenses).toBeCloseTo(expenses, 2);
      expect(body.expenses).toBeCloseTo(report.expenses + report.cardPayments + report.debtPayments, 2);
    });

    it('CA-RF43-36 noviembre da 1.600.000 de egresos, 1.400.000 de ahorro, 53,333333 % comprometido y 46,666667 % ahorrado', async () => {
      await seedRangeData(e);

      expectRange(await readRange(e, '2026-11-01', '2026-11-30'), {
        from: '2026-11-01',
        to: '2026-11-30',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 0,
        expenses: 1600000,
        savings: 1400000,
        committedPercentage: 53.333333,
        savedPercentage: 46.666667,
      });
    });

    it('CA-RF43-36 diciembre da 1.500.000 de egresos (1.200.000 + 300.000 del abono), 50 % y 50 %', async () => {
      await seedRangeData(e);

      const body = await readRange(e, '2026-12-01', '2026-12-31');

      expect(body.expenses).toBeCloseTo(1500000, 2);
      expect(body.committedPercentage).toBeCloseTo(50, 6);
      expect(body.savedPercentage).toBeCloseTo(50, 6);
    });

    it('CA-RF43-36 octubre no cuenta la compra con tarjeta de 600.000 del 12 de octubre: su pago cuenta en noviembre, en el rango que contiene la fecha del pago', async () => {
      await seedRangeData(e);

      const october = await readRange(e, '2026-10-01', '2026-10-31');
      const november = await readRange(e, '2026-11-01', '2026-11-30');

      const novemberCardPayment = november.expenses - 1400000; // egresos de noviembre menos su egreso ordinario
      expect(october.expenses).toBeCloseTo(1000000, 2);
      expect(novemberCardPayment).toBeCloseTo(200000, 2);
    });

    it('CA-RF43-36 el pendiente por pagar y las cuotas de la compra no se suman a los egresos', async () => {
      await seedRangeData(e);
      const before = await readRange(e, '2026-10-01', '2026-12-31');

      const obligation = await e.send('post', '/fixed-obligations', {
        categoryId: e.home.id,
        period: '2026-12',
        description: 'Arriendo',
        budgetedAmount: 500000,
      });
      expect(obligation.status, JSON.stringify(obligation.body)).toBe(201);
      const after = await readRange(e, '2026-10-01', '2026-12-31');

      expect(after.expenses).toBeCloseTo(before.expenses, 2);
      expect(after.expenses).toBeCloseTo(4100000, 2);
    });
  });

  describe('los préstamos y los avances nunca son ingreso propio en un rango', () => {
    it('CA-RF43-37 un préstamo, un avance y una transacción BORROWED_MONEY con la categoría «Salario» suman 850.000 recibidos y no tocan el ingreso, los egresos ni los porcentajes', async () => {
      await seedRangeData(e);
      await e.seedBorrowed('2026-11-12', 100000, { categoryId: e.salary._id });

      expectRange(await readRange(e, '2026-10-01', '2026-12-31'), { ...RANGE_R, borrowedMoney: 850000 });
    });

    it('CA-RF43-37 un rango con solo dinero recibido (el avance del 20 de diciembre) da ingreso propio 0, recibido 250.000 y porcentajes null, no 100', async () => {
      await seedRangeData(e);

      expectRange(await readRange(e, '2026-12-16', '2026-12-31'), {
        ...rangeEmpty('2026-12-16', '2026-12-31'),
        borrowedMoney: 250000,
      });
    });

    it('CA-RF43-37 pagar la deuda del préstamo dentro del rango cuenta como egreso y no quita el préstamo del dinero recibido ni lo devuelve al ingreso propio', async () => {
      await seedRangeData(e);

      const body = await readRange(e, '2026-10-01', '2026-12-31');

      // El préstamo de 500.000 sigue en lo recibido aunque se abonaron 300.000 de la deuda; el abono es un egreso.
      expect(body.borrowedMoney).toBeCloseTo(750000, 2);
      expect(body.ownIncome).toBeCloseTo(9000000, 2);
      expect(body.expenses).toBeCloseTo(4100000, 2);
    });
  });

  describe('los porcentajes de un rango', () => {
    it.each([
      ['sin egresos', 0, 0, 100, 3000000],
      ['con egresos iguales al ingreso', 3000000, 100, 0, 0],
      ['con egresos por encima del ingreso (sin tope)', 3750000, 125, -25, -750000],
      ['con 1.000.000 de egresos (sin redondear)', 1000000, 33.333333, 66.666667, 2000000],
    ])('CA-RF43-38 %s', async (_name, expense, committed, saved, savings) => {
      await e.seedIncome('2026-12-05', 3000000);
      if (expense > 0) await e.seedExpense('2026-12-10', expense);

      const body = await readRange(e, '2026-12-01', '2026-12-31');

      expectRange(body, {
        from: '2026-12-01',
        to: '2026-12-31',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 0,
        expenses: expense,
        savings,
        committedPercentage: committed,
        savedPercentage: saved,
      });
      expect(body.committedPercentage + body.savedPercentage).toBeCloseTo(100, 8);
      expect(body.savings).toBeCloseTo(body.netOwnIncome - body.expenses, 2);
    });

    it('CA-RF43-38 el porcentaje es sobre el ingreso de todo el rango y no el promedio de los meses: 62,5 % y 37,5 % (promediando saldría 75 % y 25 %)', async () => {
      await e.seedIncome('2026-10-05', 3000000);
      await e.seedExpense('2026-10-10', 1500000);
      await e.seedIncome('2026-11-05', 1000000);
      await e.seedExpense('2026-11-10', 1000000);

      expectRange(await readRange(e, '2026-10-01', '2026-11-30'), {
        from: '2026-10-01',
        to: '2026-11-30',
        ownIncome: 4000000,
        deductedContributions: 0,
        netOwnIncome: 4000000,
        borrowedMoney: 0,
        expenses: 2500000,
        savings: 1500000,
        committedPercentage: 62.5,
        savedPercentage: 37.5,
      });
    });
  });

  describe('un rango sin ingreso propio neto', () => {
    it('CA-RF43-39 un rango con solo un abono y un avance (del 11 al 31 de diciembre) da ingreso 0 y los dos porcentajes null estrictos', async () => {
      await seedRangeData(e);

      const response = await rangeRequest(e, '2026-12-11', '2026-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, {
        from: '2026-12-11',
        to: '2026-12-31',
        ownIncome: 0,
        deductedContributions: 0,
        netOwnIncome: 0,
        borrowedMoney: 250000,
        expenses: 300000,
        savings: -300000,
        committedPercentage: null,
        savedPercentage: null,
      });
      // `null` en el JSON (ni 0, ni una clave ausente).
      expect(response.text).toContain('"committedPercentage":null');
      expect(response.text).toContain('"savedPercentage":null');
    });

    it('CA-RF43-39 si los aportes se llevan todo el ingreso de un rango de un mes (100.000 contra 170.440) el neto es 0 y los porcentajes son null', async () => {
      await e.seedIncome('2026-12-05', 100000);
      await e.seedExpense('2026-12-10', 50000);
      await e.saveContributions(WORKED_EXAMPLE);

      const response = await rangeRequest(e, '2026-12-01', '2026-12-31');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, {
        from: '2026-12-01',
        to: '2026-12-31',
        ownIncome: 100000,
        deductedContributions: 100000,
        netOwnIncome: 0,
        borrowedMoney: 0,
        expenses: 50000,
        savings: -50000,
        committedPercentage: null,
        savedPercentage: null,
      });
      expect(response.text).toContain('"committedPercentage":null');
      expect(response.text).toContain('"savedPercentage":null');
    });
  });

  describe('coherencia con el reporte del mismo rango', () => {
    it.each([
      ['octubre a diciembre', '2026-10-01', '2026-12-31'],
      ['solo noviembre', '2026-11-01', '2026-11-30'],
    ])('CA-RF43-44 %s: ingreso, recibido, egresos, from, to, savings y availableMoney coinciden con GET /reports/period', async (_name, from, to) => {
      await seedRangeData(e);

      const body = await readRange(e, from, to);
      const report = (await reportOf(e, from, to)).body;

      expect(body.ownIncome).toBeCloseTo(report.income, 2);
      expect(body.borrowedMoney).toBeCloseTo(report.borrowedMoney, 2);
      expect(body.expenses).toBeCloseTo(report.expenses + report.cardPayments + report.debtPayments, 2);
      expect([body.from, body.to]).toEqual([report.from, report.to]);
      expect(body.savings).toBeCloseTo(report.balance, 2);
      expect(report.availableMoney).toBeCloseTo(body.savings + body.borrowedMoney, 2);
    });

    it('CA-RF43-44 con los aportes activos el ingreso y lo recibido siguen igual al reporte, savings es el balance menos lo descontado y availableMoney ya no es savings + borrowedMoney', async () => {
      await seedRangeData(e);
      await e.saveContributions(WORKED_EXAMPLE);

      const body = await readRange(e, '2026-11-01', '2026-11-30');
      const report = (await reportOf(e, '2026-11-01', '2026-11-30')).body;

      expect(body.deductedContributions).toBeGreaterThan(0);
      expect(body.ownIncome).toBeCloseTo(report.income, 2);
      expect(body.borrowedMoney).toBeCloseTo(report.borrowedMoney, 2);
      expect(body.savings).toBeCloseTo(report.balance - body.deductedContributions, 2);
      expect(Math.abs(report.availableMoney - (body.savings + body.borrowedMoney))).toBeGreaterThan(1);
    });

    it('CA-RF43-44 un rango que es exactamente un mes da las mismas ocho cifras que GET /indicators?month=', async () => {
      await seedRangeData(e);

      const month = await e.read('2026-11');
      const range = await readRange(e, '2026-11-01', '2026-11-30');

      expect(figuresOf(range)).toEqual(figuresOf(month));
    });
  });

  describe('lo recibido, los pagos de tarjeta y los abonos en el día exacto de from y de to', () => {
    it('CA-RF43-58 entran los del día 10 y el 20 y no los del 9 ni el 21: recibido 550.000, egresos 350.000, ahorro 650.000, 35 % y 65 %', async () => {
      await seedBoundaryDays(e);

      const response = await rangeRequest(e, '2026-12-10', '2026-12-20');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectRange(response.body, BOUNDARY_RANGE);
      const report = (await reportOf(e, '2026-12-10', '2026-12-20')).body;
      expect(response.body.borrowedMoney).toBeCloseTo(report.borrowedMoney, 2);
      expect(response.body.expenses).toBeCloseTo(report.expenses + report.cardPayments + report.debtPayments, 2);
    });
  });
});
