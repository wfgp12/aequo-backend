import {
  near,
  OTHER_USER_ID,
  THIRD_USER_ID,
  useProgressEnvironment,
} from '../../test/savings/progress-harness.js';

/**
 * Cálculo del progreso del mes (RF-22): GET /savings/progress. Integración con el guard de sesión real y MongoDB simulado.
 * El "mes base" (2026-11): ingreso propio 3.000.000, egresos 2.700.000 (1.200.000 + 600.000 + pago de tarjeta 700.000 +
 * abono 200.000), préstamo recibido 500.000 que no cuenta, ahorro del mes 300.000.
 */
describe('GET /savings/progress: cálculo del disponible y del avance (RF-22, integración)', () => {
  const environment = useProgressEnvironment();

  const progress = async (month = '2026-11') => {
    const response = await environment.progress(`month=${month}`);
    expect(response.status).toBe(200);
    return response.body;
  };

  describe('cálculo con meta', () => {
    it('CA-RF22-01 meta de porcentaje: disponible y avance', async () => {
      environment.seedBaseMonth();
      const goalId = await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const body = await progress();

      expect(body.period).toBe('2026-11');
      near(body.ownIncome, 3_000_000);
      near(body.expenses, 2_700_000);
      near(body.monthSavings, 300_000);
      expect(body.goal).toMatchObject({
        id: goalId,
        goalType: 'PERCENTAGE',
        targetValue: 20,
      });
      near(body.goal.goalAmount, 600_000);
      near(body.available, -300_000);
      near(body.progressPercentage, 50);
    });

    it('CA-RF22-02 meta de monto fijo excedida', async () => {
      environment.seedBaseMonth();
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 200_000,
        period: '2026-11',
      });

      const body = await progress();

      near(body.goal.goalAmount, 200_000);
      near(body.available, 100_000);
      near(body.progressPercentage, 150);
    });

    it('CA-RF22-03 meta cumplida exactamente', async () => {
      environment.seedBaseMonth();
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 300_000,
        period: '2026-11',
      });

      const body = await progress();

      near(body.available, 0);
      near(body.progressPercentage, 100);
    });

    it('CA-RF22-04 meta de porcentaje excedida', async () => {
      environment.income('2026-11-01', 2_800_000);
      environment.income('2026-11-15', 200_000);
      environment.borrowedMoney('2026-11-08', 500_000);
      environment.expense('2026-11-03', 1_200_000);
      environment.expense('2026-11-10', 800_000);
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const body = await progress();

      near(body.monthSavings, 1_000_000);
      near(body.goal.goalAmount, 600_000);
      near(body.available, 400_000);
      near(body.progressPercentage, (1_000_000 / 600_000) * 100, 6);
    });
  });

  describe('sin meta, sin ingreso y valores extremos', () => {
    it('CA-RF22-05 mes sin meta: se calcula el disponible sin meta y se indica', async () => {
      environment.seedBaseMonth();

      const response = await environment.progress('month=2026-11');

      expect(response.status).toBe(200);
      expect(response.body.goal).toBeNull();
      expect(response.body.progressPercentage).toBeNull();
      near(response.body.ownIncome, 3_000_000);
      near(response.body.expenses, 2_700_000);
      near(response.body.monthSavings, 300_000);
      near(response.body.available, 300_000);
    });

    it('CA-RF22-06 la meta de otro mes no se usa', async () => {
      environment.seedBaseMonth();
      environment.income('2026-12-05', 1_000_000);
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-12',
      });

      const november = await progress('2026-11');
      expect(november.goal).toBeNull();
      near(november.available, 300_000);

      const december = await progress('2026-12');
      expect(december.goal).not.toBeNull();
      near(december.goal.goalAmount, 200_000);
    });

    it('CA-RF22-07 mes sin movimientos, meta de porcentaje: división por cero', async () => {
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const body = await progress();

      near(body.ownIncome, 0);
      near(body.expenses, 0);
      near(body.monthSavings, 0);
      near(body.goal.goalAmount, 0);
      near(body.available, 0);
      expect(body.progressPercentage).toBeNull();
    });

    it('CA-RF22-08 mes sin movimientos, meta de monto fijo', async () => {
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 300_000,
        period: '2026-11',
      });

      const body = await progress();

      near(body.monthSavings, 0);
      near(body.available, -300_000);
      near(body.progressPercentage, 0);
    });

    it.each(['2026-11', '2031-05'])(
      'CA-RF22-09 mes sin movimientos y sin meta (%s)',
      async (month) => {
        const body = await progress(month);

        for (const field of [
          'ownIncome',
          'expenses',
          'monthSavings',
          'available',
        ])
          near(body[field], 0);
        expect(body.goal).toBeNull();
        expect(body.progressPercentage).toBeNull();
      },
    );

    it('CA-RF22-10 gastos sin ingreso propio y meta de porcentaje', async () => {
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });
      environment.expense('2026-11-12', 100_000);

      const body = await progress();

      near(body.ownIncome, 0);
      near(body.goal.goalAmount, 0);
      near(body.monthSavings, -100_000);
      near(body.available, -100_000);
      expect(body.progressPercentage).toBeNull();
    });

    it('CA-RF22-11 ahorro del mes negativo', async () => {
      environment.income('2026-11-01', 1_000_000);
      environment.expense('2026-11-05', 1_250_000);
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const body = await progress();

      near(body.monthSavings, -250_000);
      near(body.goal.goalAmount, 200_000);
      near(body.available, -450_000);
      near(body.progressPercentage, -125);
    });

    it('CA-RF22-12 monto fijo mayor que el ingreso propio', async () => {
      environment.income('2026-11-01', 1_000_000);
      await environment.seedGoal({
        goalType: 'FIXED_AMOUNT',
        targetValue: 1_500_000,
        period: '2026-11',
      });

      const body = await progress();

      near(body.available, -500_000);
      near(body.progressPercentage, (1_000_000 / 1_500_000) * 100, 6);
    });

    it('CA-RF22-13 sin redondeo: la precisión completa llega al cliente (RNF-11)', async () => {
      environment.income('2026-11-01', 1_254_700);
      environment.cardPayment('2026-11-10', 119_802.13);
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 12.5,
        period: '2026-11',
      });

      const body = await progress();

      near(body.expenses, 119_802.13, 2);
      near(body.monthSavings, 1_134_897.87, 2);
      near(body.goal.goalAmount, 156_837.5, 2);
      near(body.available, 978_060.37, 2);
      near(body.progressPercentage, 723.6138, 3);
    });
  });

  describe('reglas de flujo de caja (ADR-014)', () => {
    it('CA-RF22-14 el dinero recibido no es ingreso propio', async () => {
      environment.seedBaseMonth();
      await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });

      const body = await progress();
      near(body.ownIncome, 3_000_000);
      near(body.goal.goalAmount, 600_000);

      environment.borrowedMoney('2026-10-12', 500_000);
      const onlyLoan = await progress('2026-10');
      near(onlyLoan.ownIncome, 0);
      near(onlyLoan.monthSavings, 0);
    });

    it('CA-RF22-15 los pagos de tarjeta y los abonos a deudas son salidas de dinero del mes', async () => {
      environment.income('2026-11-01', 1_000_000);
      environment.cardPayment('2026-11-10', 119_802.13);
      environment.debtPayment('2026-11-12', 80_000);

      const body = await progress();

      near(body.expenses, 199_802.13, 2);
      near(body.monthSavings, 800_197.87, 2);
      near(body.available, 800_197.87, 2);
    });

    it('CA-RF22-16 las cifras coinciden con GET /reports/period', async () => {
      environment.seedBaseMonth();

      const savingsResponse = await environment.progress('month=2026-11');
      const reportResponse = await environment.report('month=2026-11');
      expect(savingsResponse.status).toBe(200);
      expect(reportResponse.status).toBe(200);
      const savings = savingsResponse.body;
      const report = reportResponse.body;

      near(savings.ownIncome, report.income);
      near(savings.monthSavings, report.balance);
      near(
        savings.expenses,
        report.expenses + report.cardPayments + report.debtPayments,
      );
    });
  });

  describe('datos de otros usuarios y consistencia', () => {
    it('CA-RF22-21 los datos de otro usuario nunca cuentan', async () => {
      environment.seedBaseMonth();
      const goalId = await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });
      environment.income('2026-11-02', 9_000_000, OTHER_USER_ID);
      environment.expense('2026-11-04', 4_000_000, OTHER_USER_ID);
      await environment.seedGoal(
        { goalType: 'FIXED_AMOUNT', targetValue: 1_000_000, period: '2026-11' },
        OTHER_USER_ID,
      );

      const body = await progress();

      near(body.ownIncome, 3_000_000);
      near(body.expenses, 2_700_000);
      near(body.available, -300_000);
      near(body.progressPercentage, 50);
      expect(body.goal.id).toBe(goalId);

      const blank = await environment.progress('month=2026-11', {
        token: environment.tokenFor(THIRD_USER_ID),
      });
      expect(blank.status).toBe(200);
      for (const field of [
        'ownIncome',
        'expenses',
        'monthSavings',
        'available',
      ])
        near(blank.body[field], 0);
      expect(blank.body.goal).toBeNull();
    });

    it('CA-RF22-22 el cálculo refleja de inmediato los cambios', async () => {
      environment.seedBaseMonth();
      const goalId = await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
      });
      near((await progress()).available, -300_000);

      const adjustment = await environment.updateGoal(goalId, {
        targetValue: 25,
      });
      expect(adjustment.status).toBe(200);
      near((await progress()).goal.goalAmount, 750_000);

      environment.income('2026-11-25', 500_000);
      const body = await progress();
      near(body.ownIncome, 3_500_000);
      near(body.monthSavings, 800_000);
      near(body.goal.goalAmount, 875_000);
      near(body.available, -75_000);
      near(body.progressPercentage, (800_000 / 875_000) * 100, 6);
    });

    it('CA-RF22-23 consultar el progreso no modifica nada', async () => {
      environment.seedBaseMonth();
      const goalId = await environment.seedGoal({
        goalType: 'PERCENTAGE',
        targetValue: 20,
        period: '2026-11',
        actualSavings: 150_000,
      });
      const before = JSON.stringify(environment.savedGoal(goalId));
      const transactionsBefore = environment.transactions.docs.length;

      for (let i = 0; i < 3; i++) await progress();

      expect(JSON.stringify(environment.savedGoal(goalId))).toBe(before);
      expect(environment.savedGoal(goalId)?.actualSavings).toBe(150_000);
      expect(environment.goals.docs).toHaveLength(1);
      expect(environment.transactions.docs).toHaveLength(transactionsBefore);
    });
  });
});
