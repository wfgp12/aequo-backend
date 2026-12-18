import {
  EMPTY,
  expectIndicators,
  type Figures,
  seedBoundaries,
  seedEverything,
  useIndicatorsEnvironment,
  WORKED_EXAMPLE,
} from '../../test/indicators/indicators-harness.js';

// Paquete 7.3.1 (RF-43): las cifras de los indicadores del mes por la API real (`GET /indicators`), con el guard de
// sesión real y colecciones en memoria. Casos CA-RF43-01, 02, 14 a 18, 20 y 29. Las cifras salen de los criterios.
describe('Indicadores: cifras del mes (integración)', () => {
  const e = useIndicatorsEnvironment();

  describe('los datos base', () => {
    it('CA-RF43-01 ingreso propio 3.000.000, dinero recibido 1.000.000 aparte, egresos 1.200.000: 40 % comprometido y 60 % ahorrado', async () => {
      await e.seedBase();

      const response = await e.indicators('2026-12');

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectIndicators(response.body, {
        period: '2026-12',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 1000000,
        expenses: 1200000,
        savings: 1800000,
        committedPercentage: 40,
        savedPercentage: 60,
      });
    });

    it('CA-RF43-01 period es siempre YYYY-MM y no trae claves de más (ni balance, ni availableMoney, ni userId)', async () => {
      await e.seedBase();

      const body = await e.read('2026-12');

      expect(body.period).toMatch(/^\d{4}-(0[1-9]|1[0-2])$/);
      for (const extra of ['_id', 'id', 'userId', 'balance', 'availableMoney', 'income']) expect(body).not.toHaveProperty(extra);
    });
  });

  describe('un mes sin datos', () => {
    it.each(['2030-01', '2020-01'])('CA-RF43-02 el mes %s sin movimientos responde 200 con ceros y porcentajes null', async (month) => {
      const response = await e.indicators(month);

      expect(response.status).toBe(200);
      expectIndicators(response.body, { ...EMPTY, period: month });
    });

    it('CA-RF43-02 un usuario sin movimientos recibe los ceros aunque otro tenga datos en el mismo mes', async () => {
      await e.seedBase();

      const body = await e.read('2026-12', { token: e.otherToken });

      expectIndicators(body, { ...EMPTY, period: '2026-12' });
    });

    it('CA-RF43-02 con aportes activos y un mes vacío no se descuenta nada: deductedContributions 0, neto 0 y porcentajes null', async () => {
      await e.saveContributions(WORKED_EXAMPLE);

      expectIndicators(await e.read('2026-12'), { ...EMPTY, period: '2026-12' });
      const summary = await e.summary('2026-12');
      expect(summary.body.total).toBeCloseTo(170440, 2);
      expect(summary.body.deducted).toBe(0);
    });

    it('CA-RF43-02 con aportes activos y un mes con solo un préstamo no se descuenta nada y no hay base', async () => {
      await e.saveContributions(WORKED_EXAMPLE);
      await e.loan(1000000, '2026-12-08');

      expectIndicators(await e.read('2026-12'), { ...EMPTY, borrowedMoney: 1000000, period: '2026-12' });
      const summary = (await e.summary('2026-12')).body;
      expect(summary.total).toBeCloseTo(170440, 2);
      expect(summary.deducted).toBe(0);
    });
  });

  describe('los aportes y la base de los porcentajes', () => {
    it.each([
      ['sin configuración guardada', undefined],
      ['con el ejemplo trabajado guardado y desactivado', { ...WORKED_EXAMPLE, active: false }],
    ])('CA-RF43-14 %s el neto es igual al bruto y las cifras son las del caso base', async (_name, configuration) => {
      await e.seedBase();
      if (configuration) await e.saveContributions(configuration);

      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 1000000,
        expenses: 1200000,
        savings: 1800000,
        committedPercentage: 40,
        savedPercentage: 60,
      });
    });

    it('CA-RF43-15 con aportes activos los porcentajes son sobre el ingreso propio neto: 50 % y 50 %', async () => {
      await e.seedIncome('2026-12-05', 3000000);
      await e.seedIncome('2026-12-20', 500000, { categoryId: e.otherIncome._id });
      await e.loan(1000000, '2026-12-08');
      await e.seedExpense('2026-12-10', 1664780);
      await e.saveContributions(WORKED_EXAMPLE);

      const body = await e.read('2026-12');

      expectIndicators(body, {
        period: '2026-12',
        ownIncome: 3500000,
        deductedContributions: 170440,
        netOwnIncome: 3329560,
        borrowedMoney: 1000000,
        expenses: 1664780,
        savings: 1664780,
        committedPercentage: 50,
        savedPercentage: 50,
      });
      const summary = (await e.summary('2026-12')).body;
      expect(body.ownIncome).toBeCloseTo(summary.ownIncome, 2);
      expect(body.deductedContributions).toBeCloseTo(summary.deducted, 2);
      expect(body.netOwnIncome).toBeCloseTo(summary.netOwnIncome, 2);
    });

    it('CA-RF43-16 si los aportes se llevan todo el ingreso (100.000 contra 170.440) el neto es 0 y los porcentajes son null', async () => {
      await e.seedIncome('2026-12-05', 100000);
      await e.seedExpense('2026-12-10', 50000);
      await e.saveContributions(WORKED_EXAMPLE);

      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 100000,
        deductedContributions: 100000,
        netOwnIncome: 0,
        borrowedMoney: 0,
        expenses: 50000,
        savings: -50000,
        committedPercentage: null,
        savedPercentage: null,
      });
    });

    it('CA-RF43-16 con un ingreso de exactamente 170.440 el neto es 0 y los porcentajes son null', async () => {
      await e.seedIncome('2026-12-05', 170440);
      await e.seedExpense('2026-12-10', 50000);
      await e.saveContributions(WORKED_EXAMPLE);

      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 170440,
        deductedContributions: 170440,
        netOwnIncome: 0,
        borrowedMoney: 0,
        expenses: 50000,
        savings: -50000,
        committedPercentage: null,
        savedPercentage: null,
      });
    });

    it('CA-RF43-16 con 170.441 (frontera estricta) el neto es 1 y los porcentajes existen y no tienen tope', async () => {
      await e.seedIncome('2026-12-05', 170441);
      await e.seedExpense('2026-12-10', 50000);
      await e.saveContributions(WORKED_EXAMPLE);

      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 170441,
        deductedContributions: 170440,
        netOwnIncome: 1,
        borrowedMoney: 0,
        expenses: 50000,
        savings: -49999,
        committedPercentage: 5000000,
        savedPercentage: -4999900,
      });
    });
  });

  describe('valores límite de los porcentajes', () => {
    it('CA-RF43-17 sin ingreso propio (solo un préstamo y un egreso de 200.000) los porcentajes son null estrictos y el JSON los trae', async () => {
      await e.loan(1000000, '2026-12-08');
      await e.seedExpense('2026-12-10', 200000);

      const response = await e.indicators('2026-12');

      expect(response.status).toBe(200);
      expectIndicators(response.body, {
        period: '2026-12',
        ownIncome: 0,
        deductedContributions: 0,
        netOwnIncome: 0,
        borrowedMoney: 1000000,
        expenses: 200000,
        savings: -200000,
        committedPercentage: null,
        savedPercentage: null,
      });
      // `null` en el JSON (ni 0, ni una clave ausente): `NaN` e `Infinity` se verían como `null` pero nunca como número.
      expect(response.text).toContain('"committedPercentage":null');
      expect(response.text).toContain('"savedPercentage":null');
    });

    const limits: [string, number, Figures][] = [
      [
        'sin egresos',
        0,
        { ownIncome: 3000000, deductedContributions: 0, netOwnIncome: 3000000, borrowedMoney: 0, expenses: 0, savings: 3000000, committedPercentage: 0, savedPercentage: 100 },
      ],
      [
        'egresos iguales al ingreso (3.000.000)',
        3000000,
        { ownIncome: 3000000, deductedContributions: 0, netOwnIncome: 3000000, borrowedMoney: 0, expenses: 3000000, savings: 0, committedPercentage: 100, savedPercentage: 0 },
      ],
      [
        'egresos por encima del ingreso (3.750.000)',
        3750000,
        { ownIncome: 3000000, deductedContributions: 0, netOwnIncome: 3000000, borrowedMoney: 0, expenses: 3750000, savings: -750000, committedPercentage: 125, savedPercentage: -25 },
      ],
    ];

    it.each(limits)('CA-RF43-18 %s', async (_name, expense, expected) => {
      await e.seedIncome('2026-12-05', 3000000);
      if (expense > 0) await e.seedExpense('2026-12-10', expense);

      const body = await e.read('2026-12');

      expectIndicators(body, { ...expected, period: '2026-12' });
      expect(body.committedPercentage + body.savedPercentage).toBeCloseTo(100, 8);
    });

    it('CA-RF43-18 no redondea: 1.000.000 sobre 3.000.000 dan 33,333333 y 66,666667', async () => {
      await e.seedIncome('2026-12-05', 3000000);
      await e.seedExpense('2026-12-10', 1000000);

      const body = await e.read('2026-12');

      expect(body.committedPercentage).toBeCloseTo(33.333333, 6);
      expect(body.savedPercentage).toBeCloseTo(66.666667, 6);
      // Redondeado a 2 decimales sería 33,33: la diferencia con el valor completo es de 0,0033.
      expect(Math.abs(body.committedPercentage - 33.33)).toBeGreaterThan(0.003);
    });
  });

  describe('fronteras de mes', () => {
    it('CA-RF43-20 solo cuentan los movimientos del mes: 2026-12 con sus fronteras (ingresos, egresos, préstamo y avance)', async () => {
      await seedBoundaries(e);

      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 1500000,
        deductedContributions: 0,
        netOwnIncome: 1500000,
        borrowedMoney: 550000,
        expenses: 300000,
        savings: 1200000,
        committedPercentage: 20,
        savedPercentage: 80,
      });
    });

    it('CA-RF43-20 febrero de 2028 cuenta el 29 y no cuenta el 1 de marzo', async () => {
      await e.seedIncome('2028-02-29', 2000000);
      await e.seedExpense('2028-02-29', 500000);
      await e.loan(300000, '2028-02-29');
      await e.seedIncome('2028-03-01', 777000);

      expectIndicators(await e.read('2028-02'), {
        period: '2028-02',
        ownIncome: 2000000,
        deductedContributions: 0,
        netOwnIncome: 2000000,
        borrowedMoney: 300000,
        expenses: 500000,
        savings: 1500000,
        committedPercentage: 25,
        savedPercentage: 75,
      });
    });
  });

  describe('el neto nunca es negativo y las tres cifras de ingreso suman', () => {
    const scenarios: { name: string; seed: () => Promise<unknown> }[] = [
      { name: 'los datos base (CA-RF43-01)', seed: () => e.seedBase() },
      {
        name: 'con dos ingresos, un préstamo y un egreso (CA-RF43-15)',
        seed: async () => {
          await e.seedIncome('2026-12-05', 3000000);
          await e.seedIncome('2026-12-20', 500000, { categoryId: e.otherIncome._id });
          await e.loan(1000000, '2026-12-08');
          await e.seedExpense('2026-12-10', 1664780);
        },
      },
      {
        name: 'con un ingreso menor que los aportes (CA-RF43-16)',
        seed: async () => {
          await e.seedIncome('2026-12-05', 100000);
          await e.seedExpense('2026-12-10', 50000);
        },
      },
      {
        name: 'sin ingreso propio y con un préstamo (CA-RF43-17)',
        seed: async () => {
          await e.loan(1000000, '2026-12-08');
          await e.seedExpense('2026-12-10', 200000);
        },
      },
      { name: 'con un mes vacío (CA-RF43-02)', seed: async () => undefined },
      { name: 'con de todo y otro usuario (CA-RF43-19)', seed: () => seedEverything(e) },
      { name: 'con las fronteras del mes (CA-RF43-20)', seed: () => seedBoundaries(e) },
    ];
    const cases = scenarios.flatMap((scenario) => [true, false].map((active) => ({ ...scenario, active })));

    it.each(cases)('CA-RF43-29 $name, aportes activos: $active', async ({ seed, active }) => {
      await seed();
      await e.saveContributions({ ...WORKED_EXAMPLE, active });

      const body = await e.read('2026-12');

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
