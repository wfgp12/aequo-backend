import {
  EMPTY,
  expectIndicators,
  type Figures,
  OTHER_USER_ID,
  seedEverything,
  useIndicatorsEnvironment,
  WORKED_EXAMPLE,
} from '../../test/indicators/indicators-harness.js';

// Paquete 7.3.1 (RF-43): coherencia con los endpoints que ya existen, mes y zona horaria, consulta inválida, sesión,
// usuarios aislados y que leer no cambie nada. Casos CA-RF43-19 y 21 a 26. Lo compartido con los reportes, el ahorro y
// los aportes se compara a través de esos endpoints públicos, no de su implementación.
describe('Indicadores: coherencia, consulta y lectura (integración)', () => {
  const e = useIndicatorsEnvironment();

  describe('las cifras compartidas son las de los otros endpoints', () => {
    const everything = () => seedEverything(e);

    it('CA-RF43-19 ownIncome, borrowedMoney, expenses y savings coinciden con los reportes y con el progreso del ahorro', async () => {
      await everything();

      const body = await e.read('2026-12');
      const period = (await e.period('2026-12')).body;
      const progress = (await e.progress('2026-12')).body;
      const summary = (await e.summary('2026-12')).body;

      expect(body.ownIncome).toBeCloseTo(period.income, 2);
      expect(body.ownIncome).toBeCloseTo(progress.ownIncome, 2);
      expect(body.ownIncome).toBeCloseTo(summary.ownIncome, 2);
      expect(body.borrowedMoney).toBeCloseTo(period.borrowedMoney, 2);
      expect(body.expenses).toBeCloseTo(progress.expenses, 2);
      expect(body.expenses).toBeCloseTo(period.expenses + period.cardPayments + period.debtPayments, 2);
      expect(body.savings).toBeCloseTo(progress.monthSavings, 2);
      expect(body.savings).toBeCloseTo(period.balance, 2);
      expect(body.netOwnIncome).toBeCloseTo(summary.netOwnIncome, 2);
      // Y las cifras no son vacías: el escenario tiene de todo.
      expect(body.ownIncome).toBeCloseTo(3500000, 2);
      expect(body.borrowedMoney).toBeCloseTo(1500000, 2);
      expect(body.expenses).toBeCloseTo(1320000, 2);
    });

    it('CA-RF43-19 sin aportes activos availableMoney del reporte es savings + borrowedMoney', async () => {
      await everything();

      const body = await e.read('2026-12');
      const period = (await e.period('2026-12')).body;

      expect(period.availableMoney).toBeCloseTo(body.savings + body.borrowedMoney, 2);
    });

    it('CA-RF43-19 con el ejemplo trabajado el neto y lo descontado son los del resumen de aportes, y savings es monthSavings − lo descontado', async () => {
      await everything();
      await e.saveContributions(WORKED_EXAMPLE);

      const body = await e.read('2026-12');
      const period = (await e.period('2026-12')).body;
      const progress = (await e.progress('2026-12')).body;
      const summary = (await e.summary('2026-12')).body;

      expect(body.ownIncome).toBeCloseTo(period.income, 2);
      expect(body.deductedContributions).toBeCloseTo(summary.deducted, 2);
      expect(body.deductedContributions).toBeCloseTo(170440, 2);
      expect(body.netOwnIncome).toBeCloseTo(summary.netOwnIncome, 2);
      expect(body.savings).toBeCloseTo(progress.monthSavings - summary.deducted, 2);
      expect(body.savings).toBeCloseTo(progress.monthSavings - 170440, 2);
      // La identidad del reporte se rompe con los aportes: así lo dice la documentación (CA-RF43-28).
      expect(period.availableMoney).not.toBeCloseTo(body.savings + body.borrowedMoney, 2);
    });
  });

  describe('el mes y la zona horaria', () => {
    const seedTwoMonths = async () => {
      await e.seedIncome('2026-11-10', 2000000);
      await e.seedExpense('2026-11-12', 500000);
      await e.seedIncome('2026-12-10', 3000000);
      await e.seedExpense('2026-12-12', 1200000);
    };
    const november: Figures = {
      period: '2026-11',
      ownIncome: 2000000,
      deductedContributions: 0,
      netOwnIncome: 2000000,
      borrowedMoney: 0,
      expenses: 500000,
      savings: 1500000,
      committedPercentage: 25,
      savedPercentage: 75,
    };
    const december: Figures = {
      period: '2026-12',
      ownIncome: 3000000,
      deductedContributions: 0,
      netOwnIncome: 3000000,
      borrowedMoney: 0,
      expenses: 1200000,
      savings: 1800000,
      committedPercentage: 40,
      savedPercentage: 60,
    };

    it('CA-RF43-21 sin month usa el mes actual en la zona del cliente: a las 03:00 UTC del 1 de diciembre en Bogotá todavía es noviembre', async () => {
      await seedTwoMonths();
      e.todayIs('2026-12-01T03:00:00.000Z');

      const response = await e.indicators(undefined, { zone: 'America/Bogota' });

      expect(response.status, JSON.stringify(response.body)).toBe(200);
      expectIndicators(response.body, november);
    });

    it('CA-RF43-21 sin month y sin el header usa UTC: ya es diciembre', async () => {
      await seedTwoMonths();
      e.todayIs('2026-12-01T03:00:00.000Z');

      const response = await e.indicators();

      expect(response.status).toBe(200);
      expectIndicators(response.body, december);
    });

    it('CA-RF43-21 con month la zona no cambia nada', async () => {
      await seedTwoMonths();
      e.todayIs('2026-12-01T03:00:00.000Z');

      expectIndicators(await e.read('2026-12', { zone: 'America/Bogota' }), december);
      expectIndicators(await e.read('2026-11', { zone: 'Asia/Tokyo' }), november);
    });
  });

  describe('consulta inválida', () => {
    const invalid: [string, string, { zone?: string }?][] = [
      ['month 2026-13', '?month=2026-13'],
      ['month 2026-1', '?month=2026-1'],
      ['month 2026-12-01', '?month=2026-12-01'],
      ['month abc', '?month=abc'],
      ['month vacío', '?month='],
      ['el parámetro desconocido period', '?period=2026-12'],
      ['el parámetro desconocido from', '?from=2026-12'],
      ['una zona inexistente', '', { zone: 'Marte/Olimpo' }],
      ['una zona vacía', '', { zone: '' }],
      ['una zona inexistente con month', '?month=2026-12', { zone: 'Marte/Olimpo' }],
    ];

    it.each(invalid)('CA-RF43-22 %s responde 400 VALIDATION_ERROR con message en arreglo', async (_name, query, options) => {
      await e.seedBase();
      const before = e.counts();

      const response = await e.indicatorsQuery(query, options);

      expect(response.status, JSON.stringify(response.body)).toBe(400);
      expect(response.body.code).toBe('VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
      expect(e.counts()).toEqual(before);
    });
  });

  describe('se calcula al leer', () => {
    it('CA-RF43-23 editar el egreso, eliminar el préstamo y eliminar el ingreso se reflejan en la lectura siguiente', async () => {
      const income = await e.seedIncome('2026-12-05', 3000000);
      const expense = await e.seedExpense('2026-12-10', 1200000);
      const { debt, loan } = (await e.loan(1000000, '2026-12-08')) as { debt: { id: string }; loan: { id: string } };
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

      const edited = await e.send('patch', `/transactions/${expense.id}`, { amount: 1500000 });
      expect(edited.status, JSON.stringify(edited.body)).toBe(200);
      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 1000000,
        expenses: 1500000,
        savings: 1500000,
        committedPercentage: 50,
        savedPercentage: 50,
      });

      // Un préstamo no se elimina desde /transactions: responde 409, y se elimina desde su deuda.
      expect((await e.send('delete', `/transactions/${loan.id}`)).status).toBe(409);
      const deletedLoan = await e.send('delete', `/debts/${debt.id}/loans/${loan.id}`);
      expect(deletedLoan.status).toBe(204);
      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 3000000,
        deductedContributions: 0,
        netOwnIncome: 3000000,
        borrowedMoney: 0,
        expenses: 1500000,
        savings: 1500000,
        committedPercentage: 50,
        savedPercentage: 50,
      });

      const deletedIncome = await e.send('delete', `/transactions/${income.id}`);
      expect(deletedIncome.status).toBe(204);
      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 0,
        deductedContributions: 0,
        netOwnIncome: 0,
        borrowedMoney: 0,
        expenses: 1500000,
        savings: -1500000,
        committedPercentage: null,
        savedPercentage: null,
      });
    });
  });

  describe('cada usuario se calcula solo', () => {
    it('CA-RF43-24 dos usuarios con movimientos y aportes distintos en el mismo mes reciben cada uno lo suyo', async () => {
      // Usuario A: 3.000.000 de ingreso, 1.414.780 de egresos y el ejemplo trabajado (aportes de 170.440).
      // Usuario B: 2.000.000 de ingreso, 480.000 de egresos y aportes de 80.000 (otra base y otros porcentajes).
      await e.seedIncome('2026-12-05', 3000000);
      await e.seedExpense('2026-12-10', 1414780);
      await e.saveContributions(WORKED_EXAMPLE);
      await e.seedIncome('2026-12-06', 2000000, {}, OTHER_USER_ID);
      await e.seedExpense('2026-12-07', 480000, {}, OTHER_USER_ID);
      await e.saveContributions(
        { active: true, contributionBase: 1000000, healthPercentage: 4, pensionPercentage: 4, arlPercentage: 0 },
        { token: e.otherToken },
      );

      expectIndicators(await e.read('2026-12'), {
        period: '2026-12',
        ownIncome: 3000000,
        deductedContributions: 170440,
        netOwnIncome: 2829560,
        borrowedMoney: 0,
        expenses: 1414780,
        savings: 1414780,
        committedPercentage: 50,
        savedPercentage: 50,
      });
      expectIndicators(await e.read('2026-12', { token: e.otherToken }), {
        period: '2026-12',
        ownIncome: 2000000,
        deductedContributions: 80000,
        netOwnIncome: 1920000,
        borrowedMoney: 0,
        expenses: 480000,
        savings: 1440000,
        committedPercentage: 25,
        savedPercentage: 75,
      });
    });

    it('CA-RF43-24 un usuario sin movimientos recibe los ceros mientras el otro tiene datos', async () => {
      await e.seedBase();

      expectIndicators(await e.read('2026-12', { token: e.otherToken }), { ...EMPTY, period: '2026-12' });
      expect((await e.read('2026-12')).ownIncome).toBe(3000000);
    });
  });

  describe('sesión', () => {
    it.each([
      ['sin token', null],
      ['con un token inválido', 'no-es-un-token'],
    ])('CA-RF43-25 %s responde 401 INVALID_SESSION', async (_name, token) => {
      const response = await e.indicators('2026-12', { token });

      expect(response.status).toBe(401);
      expect(response.body.code).toBe('INVALID_SESSION');
    });
  });

  describe('leer no cambia nada', () => {
    it('CA-RF43-26 leer varias veces, con y sin Idempotency-Key, no escribe nada, no genera ingresos recurrentes vencidos y no cambia las demás respuestas', async () => {
      await e.seedBase();
      await e.saveContributions(WORKED_EXAMPLE);
      // Un ingreso recurrente que ya venció (día 15) y todavía no se generó: leer no debe crearlo.
      e.todayIs('2026-12-10');
      const recurring = await e.send('post', '/recurring-incomes', {
        categoryId: e.salary.id,
        description: 'Salario',
        amount: 3500000,
        dayOfMonth: 15,
      });
      expect(recurring.status, JSON.stringify(recurring.body)).toBe(201);
      e.todayIs('2026-12-20');

      const snapshot = async () => {
        const read = async (promise: PromiseLike<{ status: number; body: unknown }>) => {
          const { status, body } = await promise;
          return { status, body };
        };
        return {
          period: await read(e.period('2026-12')),
          progress: await read(e.progress('2026-12')),
          summary: await read(e.summary('2026-12')),
          budget: await read(e.budgetSummary('2026-12')),
          transactions: await read(e.send('get', '/transactions')),
          settings: await read(e.send('get', '/contributions/settings')),
        };
      };
      const before = await snapshot();
      const counts = e.counts();
      const recurringBefore = JSON.stringify(e.recurringIncomes.docs);

      const first = await e.indicators('2026-12');
      const second = await e.indicators('2026-12', { key: 'a1b2c3d4-0000-4000-8000-000000000001' });
      const third = await e.indicators('2026-12', { key: 'a1b2c3d4-0000-4000-8000-000000000001' });

      expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
      expect(second.body).toEqual(first.body);
      expect(third.body).toEqual(first.body);
      for (const response of [first, second, third]) expect(response.headers['idempotent-replayed']).toBeUndefined();
      // El ingreso propio es el de los datos base (3.000.000): la generación vencida de 3.500.000 no se hizo al leer.
      expect(first.body.ownIncome).toBe(3000000);
      expect(e.counts()).toEqual(counts);
      expect(JSON.stringify(e.recurringIncomes.docs)).toBe(recurringBefore);
      expect(await snapshot()).toEqual(before);
    });
  });
});
