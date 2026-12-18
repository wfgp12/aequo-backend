import {
  expectError,
  expectSummary,
  type Figures,
  noContributions,
  OTHER_USER_ID,
  useContributionsEnvironment,
  WORKED_EXAMPLE,
  WORKED_FIGURES,
} from '../../test/incomes/contributions-harness.js';

// Paquete 7.2.2 (RF-45): el resumen del mes, con los aportes y el ingreso propio neto. Las cifras vienen de los
// criterios CA-RF45-11 a 24; el ingreso propio es el `income` de `GET /reports/period` (ADR-014).
describe('Aportes: resumen del mes (integración)', () => {
  const e = useContributionsEnvironment();

  const summaryOf = async (month: string, options?: { token?: string; zone?: string }) => {
    const response = await e.summary(`?month=${month}`, options);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body;
  };

  describe('descontar o no descontar', () => {
    it('CA-RF45-11 sin configuración el ingreso propio no cambia y no se escribe nada', async () => {
      await e.seedBaseIncome();

      let body: Record<string, unknown> = {};
      const writes = await e.countWrites(async () => {
        body = await summaryOf('2026-12');
      });

      expectSummary(body, { ...noContributions(3500000), period: '2026-12', active: false });
      expect(writes).toBe(0);
      expect(e.contributionSettings.docs).toHaveLength(0);
    });

    it('CA-RF45-12 activados se descuentan según la configuración: 80.000 + 80.000 + 10.440 de 3.500.000', async () => {
      await e.seedBaseIncome();
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-12'), { ...WORKED_FIGURES, period: '2026-12', active: true });
    });

    it('CA-RF45-13 con la configuración desactivada, aunque tenga valores, no se descuenta nada', async () => {
      await e.seedBaseIncome();
      await e.save({ ...WORKED_EXAMPLE, active: false });

      expectSummary(await summaryOf('2026-12'), { ...noContributions(3500000), period: '2026-12', active: false });
    });
  });

  describe('precisión completa', () => {
    it('CA-RF45-14 no redondea al peso: 100,4 por concepto y 301,2 en total', async () => {
      await e.seedBaseIncome();
      await e.save({
        active: true,
        contributionBase: 1004000,
        healthPercentage: 0.01,
        pensionPercentage: 0.01,
        arlPercentage: 0.01,
      });

      expectSummary(await summaryOf('2026-12'), {
        ownIncome: 3500000,
        health: 100.4,
        pension: 100.4,
        arl: 100.4,
        total: 301.2,
        deducted: 301.2,
        netOwnIncome: 3499698.8,
      });
    });

    it('CA-RF45-14 con base 1.423.500 el ARL es 7.430,67 y el total 121.310,67', async () => {
      await e.seedBaseIncome();
      await e.save({ ...WORKED_EXAMPLE, contributionBase: 1423500 });

      expectSummary(await summaryOf('2026-12'), {
        ownIncome: 3500000,
        health: 56940,
        pension: 56940,
        arl: 7430.67,
        total: 121310.67,
        deducted: 121310.67,
        netOwnIncome: 3378689.33,
      });
    });

    it('CA-RF45-16 con montos altos (999.999.999.999 al 40 %, 40 % y 20 %) conserva la precisión', async () => {
      await e.seed('2026-12-05', 999999999999);
      await e.save({
        active: true,
        contributionBase: 999999999999,
        healthPercentage: 40,
        pensionPercentage: 40,
        arlPercentage: 20,
      });

      expectSummary(await summaryOf('2026-12'), {
        ownIncome: 999999999999,
        health: 399999999999.6,
        pension: 399999999999.6,
        arl: 199999999999.8,
        total: 999999999999,
        deducted: 999999999999,
        netOwnIncome: 0,
      });
    });
  });

  describe('conceptos en cero', () => {
    const cases: [string, Record<string, unknown>, Figures][] = [
      [
        'solo salud',
        { healthPercentage: 4, pensionPercentage: 0, arlPercentage: 0 },
        { ownIncome: 3500000, health: 80000, pension: 0, arl: 0, total: 80000, deducted: 80000, netOwnIncome: 3420000 },
      ],
      [
        'solo ARL',
        { healthPercentage: 0, pensionPercentage: 0, arlPercentage: 0.522 },
        { ownIncome: 3500000, health: 0, pension: 0, arl: 10440, total: 10440, deducted: 10440, netOwnIncome: 3489560 },
      ],
      ['base 0 con 4, 4 y 0,522', { contributionBase: 0 }, noContributions(3500000)],
    ];

    it.each(cases)('CA-RF45-15 con %s', async (_name, changes, expected) => {
      await e.seedBaseIncome();
      await e.save({ ...WORKED_EXAMPLE, ...changes });

      expectSummary(await summaryOf('2026-12'), { ...expected, active: true });
    });
  });

  describe('el ingreso propio es el de los reportes', () => {
    it('CA-RF45-17 solo cuentan los ingresos ordinarios del mes: sin préstamos, egresos, pagos ni otros meses, sin importar la categoría', async () => {
      await e.seedBaseIncome();
      await e.seed('2026-12-08', 1000000, { flowType: 'BORROWED_MONEY', categoryId: null });
      await e.seed('2026-12-09', 800000, { type: 'EXPENSE', categoryId: e.home._id });
      await e.seed('2026-12-10', 200000, { type: 'EXPENSE', flowType: 'CARD_PAYMENT', categoryId: null });
      await e.seed('2026-12-11', 100000, { type: 'EXPENSE', flowType: 'DEBT_PAYMENT', categoryId: null });
      await e.seed('2026-11-20', 9000000);
      await e.seed('2027-01-10', 7000000);
      await e.save(WORKED_EXAMPLE);

      const body = await summaryOf('2026-12');

      expectSummary(body, { ...WORKED_FIGURES, period: '2026-12' });
      expect(body.ownIncome).toBe((await e.period('2026-12')).body.income);
    });

    it('CA-RF45-17 en los límites del mes cuentan el 1 y el 31 de diciembre y no el 30 de noviembre ni el 1 de enero', async () => {
      await e.seed('2026-12-01', 1000000);
      await e.seed('2026-12-31', 2000000);
      await e.seed('2026-11-30', 4000000);
      await e.seed('2027-01-01', 8000000);
      await e.save(WORKED_EXAMPLE);

      const body = await summaryOf('2026-12');

      expectSummary(body, { ...WORKED_FIGURES, ownIncome: 3000000, deducted: 170440, netOwnIncome: 2829560 });
      expect(body.ownIncome).toBe((await e.period('2026-12')).body.income);
    });

    it('CA-RF45-17 en año bisiesto el 29 de febrero cuenta en 2028-02 y el 1 de marzo no', async () => {
      await e.seed('2028-02-29', 1000000);
      await e.seed('2028-03-01', 5000000);
      await e.save(WORKED_EXAMPLE);

      const body = await summaryOf('2028-02');

      expect(body.ownIncome).toBeCloseTo(1000000, 2);
      expect(body.ownIncome).toBe((await e.period('2028-02')).body.income);
    });

    it('CA-RF45-17 el descuento sale de la base, no del ingreso: es 170.440 con 3.500.000 y con 10.000.000', async () => {
      await e.seed('2026-12-05', 10000000);
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-12'), {
        ownIncome: 10000000,
        health: 80000,
        pension: 80000,
        arl: 10440,
        total: 170440,
        deducted: 170440,
        netOwnIncome: 9829560,
      });
    });

    it('CA-RF45-18 el ingreso generado por un ingreso recurrente cuenta como ingreso propio', async () => {
      e.todayIs('2026-12-10');
      await e.register();
      e.todayIs('2026-12-15');
      const generation = await e.generate();
      expect(generation.status).toBe(201);
      expect(generation.body.items).toHaveLength(1);
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-12'), { ...WORKED_FIGURES, period: '2026-12' });
      expect(e.incomes()).toHaveLength(1);
    });
  });

  describe('lo descontado no supera el ingreso propio', () => {
    it('CA-RF45-19 con un ingreso de 100.000 los conceptos siguen la configuración, se descuentan 100.000 y el neto es 0', async () => {
      await e.seed('2026-12-05', 100000);
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-12'), {
        ownIncome: 100000,
        health: 80000,
        pension: 80000,
        arl: 10440,
        total: 170440,
        deducted: 100000,
        netOwnIncome: 0,
      });
    });

    it('CA-RF45-19 en la frontera: con 170.440 se descuenta todo y queda 0; con 170.441 se descuentan 170.440 y queda 1', async () => {
      await e.seed('2026-01-10', 170440);
      await e.seed('2026-02-10', 170441);
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-01'), {
        ownIncome: 170440,
        health: 80000,
        pension: 80000,
        arl: 10440,
        total: 170440,
        deducted: 170440,
        netOwnIncome: 0,
      });
      expectSummary(await summaryOf('2026-02'), {
        ownIncome: 170441,
        health: 80000,
        pension: 80000,
        arl: 10440,
        total: 170440,
        deducted: 170440,
        netOwnIncome: 1,
      });
    });
  });

  describe('un mes sin ingreso propio', () => {
    const owed: Figures = {
      ownIncome: 0,
      health: 80000,
      pension: 80000,
      arl: 10440,
      total: 170440,
      deducted: 0,
      netOwnIncome: 0,
    };

    it('CA-RF45-20 un mes sin movimientos no descuenta nada, el neto es 0 (no negativo) y los conceptos muestran la configuración', async () => {
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-12'), { ...owed, period: '2026-12', active: true });
    });

    it('CA-RF45-20 un mes con solo un préstamo recibido tampoco tiene ingreso propio', async () => {
      await e.seed('2026-12-08', 1000000, { flowType: 'BORROWED_MONEY', categoryId: null });
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2026-12'), { ...owed, active: true });
    });

    it('CA-RF45-20 un mes futuro (2030-01) sin ingreso propio se calcula igual', async () => {
      await e.save(WORKED_EXAMPLE);

      expectSummary(await summaryOf('2030-01'), { ...owed, period: '2030-01' });
    });

    it('CA-RF45-20 sin configuración todo es 0, el neto es 0 y la colección sigue vacía', async () => {
      expectSummary(await summaryOf('2026-12'), { ...noContributions(0), active: false });
      expect(e.contributionSettings.docs).toHaveLength(0);
    });
  });

  describe('el mes y la zona horaria', () => {
    beforeEach(async () => {
      await e.seed('2026-11-10', 2000000);
      await e.seed('2026-12-10', 3500000);
      await e.save(WORKED_EXAMPLE);
      e.todayIs('2026-12-01T03:00:00.000Z');
    });

    it('CA-RF45-21 sin month usa el mes actual en la zona del usuario: noviembre en America/Bogota', async () => {
      const response = await e.summary('', { zone: 'America/Bogota' });

      expect(response.status).toBe(200);
      expect(response.body.period).toBe('2026-11');
      expectSummary(response.body, {
        ownIncome: 2000000,
        health: 80000,
        pension: 80000,
        arl: 10440,
        total: 170440,
        deducted: 170440,
        netOwnIncome: 1829560,
      });
    });

    it('CA-RF45-21 sin month ni header usa UTC: diciembre', async () => {
      const response = await e.summary('');

      expect(response.status).toBe(200);
      expect(response.body.period).toBe('2026-12');
      expectSummary(response.body, WORKED_FIGURES);
    });

    it('CA-RF45-21 con month explícito la zona no cambia nada y period siempre es YYYY-MM', async () => {
      const response = await e.summary('?month=2026-12', { zone: 'America/Bogota' });

      expect(response.status).toBe(200);
      expect(response.body.period).toBe('2026-12');
      expectSummary(response.body, WORKED_FIGURES);
    });
  });

  describe('el primer instante del mes con zona horaria', () => {
    it('CA-RF45-21 con month explícito y X-Time-Zone un ingreso del 1 de diciembre a las 00:00 UTC cuenta en diciembre, igual que en el reporte', async () => {
      await e.seed('2026-12-01', 3500000);
      await e.save(WORKED_EXAMPLE);

      const response = await e.summary('?month=2026-12', { zone: 'America/Bogota' });

      expect(response.status).toBe(200);
      expectSummary(response.body, WORKED_FIGURES);
      expect(response.body.ownIncome).toBe((await e.period('2026-12', { zone: 'America/Bogota' })).body.income);
    });
  });

  describe('consulta inválida', () => {
    it.each([
      ['month 2026-13', '?month=2026-13', undefined],
      ['month 2026-1', '?month=2026-1', undefined],
      ['month 2026-12-01', '?month=2026-12-01', undefined],
      ['month abc', '?month=abc', undefined],
      ['month vacío', '?month=', undefined],
      ['un parámetro desconocido (period)', '?period=2026-12', undefined],
      ['una zona inválida', '?month=2026-12', 'Marte/Olimpo'],
      ['una zona inválida sin month', '', 'Marte/Olimpo'],
      ['una zona vacía', '?month=2026-12', ''],
    ])('CA-RF45-22 con %s responde 400 VALIDATION_ERROR y no cambia nada', async (_name, text, zone) => {
      await e.save(WORKED_EXAMPLE);
      const before = e.storedSettings();

      const response = await e.summary(text, zone === undefined ? undefined : { zone });

      expectError(response, 400, 'VALIDATION_ERROR');
      expect(e.storedSettings()).toEqual(before);
    });
  });

  describe('la configuración se aplica a todos los meses', () => {
    it('CA-RF45-23 al guardarla ya descuenta en enero y, al cambiarla, recalcula todos los meses sin crear otros documentos', async () => {
      await e.seed('2026-01-10', 3500000);
      await e.seed('2026-12-10', 3500000);
      expectSummary(await summaryOf('2026-01'), noContributions(3500000));

      await e.save(WORKED_EXAMPLE);
      expectSummary(await summaryOf('2026-01'), WORKED_FIGURES);

      await e.save({ ...WORKED_EXAMPLE, healthPercentage: 5 });
      for (const month of ['2026-01', '2026-12']) {
        expectSummary(await summaryOf(month), {
          ownIncome: 3500000,
          health: 100000,
          pension: 80000,
          arl: 10440,
          total: 190440,
          deducted: 190440,
          netOwnIncome: 3309560,
        });
      }
      expect(e.contributionSettings.docs).toHaveLength(1);
      expect(e.transactions.docs).toHaveLength(2);
    });

    it('CA-RF45-23 desactivarla devuelve todos los meses a deducido 0', async () => {
      await e.seed('2026-01-10', 3500000);
      await e.seed('2026-12-10', 3500000);
      await e.save(WORKED_EXAMPLE);

      await e.save({ ...WORKED_EXAMPLE, active: false });

      for (const month of ['2026-01', '2026-12']) expectSummary(await summaryOf(month), noContributions(3500000));
    });
  });

  describe('cada usuario por separado', () => {
    it('CA-RF45-24 cada uno recibe su propio ingreso propio y su propia configuración', async () => {
      await e.seed('2026-12-05', 3500000);
      await e.seed('2026-12-05', 6000000, {}, OTHER_USER_ID);
      await e.save(WORKED_EXAMPLE);
      await e.save({ ...WORKED_EXAMPLE, contributionBase: 1000000, healthPercentage: 10, pensionPercentage: 0, arlPercentage: 0 }, { token: e.otherToken });

      expectSummary(await summaryOf('2026-12'), WORKED_FIGURES);
      expectSummary(await summaryOf('2026-12', { token: e.otherToken }), {
        ownIncome: 6000000,
        health: 100000,
        pension: 0,
        arl: 0,
        total: 100000,
        deducted: 100000,
        netOwnIncome: 5900000,
      });
    });

    it('CA-RF45-24 el ingreso de otro usuario no cuenta y su configuración no se aplica a quien no la tiene', async () => {
      await e.seed('2026-12-05', 3500000);
      await e.seed('2026-12-05', 6000000, {}, OTHER_USER_ID);
      await e.save(WORKED_EXAMPLE, { token: e.otherToken });

      expectSummary(await summaryOf('2026-12'), { ...noContributions(3500000), active: false });
    });
  });
});
