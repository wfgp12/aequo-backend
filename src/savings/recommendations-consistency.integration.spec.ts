import {
  NO_GOAL_MESSAGE,
  codesOf,
  seedBaseMonthWithCategories,
} from '../../test/savings/recommendations-harness.js';
import {
  near,
  OTHER_USER_ID,
  THIRD_USER_ID,
  useProgressEnvironment,
} from '../../test/savings/progress-harness.js';

/**
 * GET /savings/recommendations: datos de otros usuarios, consistencia y solo lectura (RF-46, 4.2.2).
 * Integración con el guard de sesión real y MongoDB simulado.
 */
describe('GET /savings/recommendations: aislamiento, consistencia y solo lectura (RF-46, integración)', () => {
  const environment = useProgressEnvironment({ withErrors: true });

  const fetch = async (options?: { token?: string }) => {
    const response = await environment.recommendations(
      'month=2026-11',
      options,
    );
    expect(response.status).toBe(200);
    return response.body;
  };

  it('CA-RF46-58 los datos de otro usuario nunca cuentan', async () => {
    seedBaseMonthWithCategories(environment);
    await environment.seedGoal({
      goalType: 'FIXED_AMOUNT',
      targetValue: 250_000,
      period: '2026-11',
    });

    // El usuario B: gasto muy distinto, una categoría suya y la general «Otros» disparadas, y una meta enorme.
    const others = String(
      environment.categories.docs.find((c) => c.isDefault)?._id,
    );
    const marketOfB = environment.category('Mercado', OTHER_USER_ID);
    environment.income('2026-11-01', 9_000_000, OTHER_USER_ID);
    environment.expenseIn(marketOfB, '2026-10-10', 1_000_000, OTHER_USER_ID);
    environment.expenseIn(marketOfB, '2026-11-10', 4_000_000, OTHER_USER_ID);
    environment.expenseIn(others, '2026-10-12', 500_000, OTHER_USER_ID);
    environment.expenseIn(others, '2026-11-12', 4_000_000, OTHER_USER_ID);
    await environment.seedGoal(
      { goalType: 'FIXED_AMOUNT', targetValue: 5_000_000, period: '2026-11' },
      OTHER_USER_ID,
    );

    const body = await fetch();

    expect(body.recommendations).toEqual([
      {
        code: 'GOAL_MET',
        message: 'Tu meta de ahorro de $250.000 ya está cubierta.',
        data: { goalAmount: 250_000, monthSavings: 300_000, surplus: 50_000 },
      },
    ]);

    const blank = await fetch({ token: environment.tokenFor(THIRD_USER_ID) });
    expect(blank.recommendations).toEqual([
      { code: 'NO_GOAL', message: NO_GOAL_MESSAGE, data: { monthSavings: 0 } },
    ]);
  });

  it('CA-RF46-59 el resultado refleja de inmediato los cambios', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    const goalId = await environment.seedGoal({
      goalType: 'PERCENTAGE',
      targetValue: 20,
      period: '2026-11',
    });

    const initial = await fetch();
    expect(codesOf(initial)).toEqual(['GOAL_AT_RISK']);
    near(initial.recommendations[0].data.missing, 300_000);

    const adjustment = await environment.updateGoal(goalId, { targetValue: 5 });
    expect(adjustment.status).toBe(200);
    const adjusted = await fetch();
    expect(codesOf(adjusted)).toEqual(['GOAL_MET']);
    near(adjusted.recommendations[0].data.goalAmount, 150_000);

    environment.expenseIn(market, '2026-11-25', 1_000_000);
    const withSpending = await fetch();
    expect(codesOf(withSpending)).toEqual(['EXPENSES_EXCEED_INCOME']);
    near(withSpending.recommendations[0].data.expenses, 3_700_000);
    near(withSpending.recommendations[0].data.excess, 700_000);
  });

  it('CA-RF46-60 consultar no modifica nada ni exige Idempotency-Key', async () => {
    seedBaseMonthWithCategories(environment);
    const goalId = await environment.seedGoal({
      goalType: 'PERCENTAGE',
      targetValue: 20,
      period: '2026-11',
      actualSavings: 150_000,
    });
    vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');
    const snapshot = () =>
      JSON.stringify([
        environment.goals.docs,
        environment.transactions.docs,
        environment.categories.docs,
        environment.purchases.docs,
      ]);
    const before = snapshot();

    for (let i = 0; i < 3; i++) {
      const response = await environment.recommendations('month=2026-11');
      expect(response.status).toBe(200);
    }

    expect(snapshot()).toBe(before);
    expect(environment.savedGoal(goalId)?.actualSavings).toBe(150_000);
  });
});
