import mongoose from 'mongoose';
import {
  codesOf,
  recommendation,
  seedBaseMonthWithCategories,
} from '../../test/savings/recommendations-harness.js';
import { useProgressEnvironment } from '../../test/savings/progress-harness.js';

const ObjectId = mongoose.Types.ObjectId;

/**
 * La clave estable (`systemKey`) en los datos de `CATEGORY_SPIKE` de `GET /savings/recommendations` (RF-47, issue #93).
 * Integración con el guard de sesión real y MongoDB simulado. Criterios en `criteria/09-system-category-key.md`.
 */
describe('systemKey en el aviso de categoría disparada (RF-47, integración)', () => {
  const environment = useProgressEnvironment({ withErrors: true });

  const fetch = async () => {
    const response = await environment.recommendations('month=2026-11');
    expect(response.status).toBe(200);
    return response.body;
  };
  const fixedGoal = () =>
    environment.seedGoal({
      goalType: 'FIXED_AMOUNT',
      targetValue: 250_000,
      period: '2026-11',
    });
  /** La categoría general `Alimentación`, como la deja la siembra del arranque. */
  const systemFood = () => {
    const _id = new ObjectId();
    environment.categories.docs.push({
      _id,
      userId: null,
      name: 'Alimentación',
      type: 'EXPENSE',
      isDefault: true,
      isFallback: false,
      systemKey: 'FOOD',
    });
    return _id.toString();
  };

  it('CA-RF47-07 el aviso de una categoría general trae su clave', async () => {
    const food = systemFood();
    await fixedGoal();
    environment.income('2026-11-01', 3_000_000);
    environment.expenseIn(food, '2026-10-15', 400_000);
    environment.expenseIn(food, '2026-11-15', 600_000);

    const body = await fetch();

    expect(codesOf(body)).toEqual(['CATEGORY_SPIKE', 'GOAL_MET']);
    expect(recommendation(body, 'CATEGORY_SPIKE')).toEqual({
      code: 'CATEGORY_SPIKE',
      message:
        'Tu gasto en Alimentación subió $200.000 (50 %) frente al mes anterior.',
      data: {
        categoryId: food,
        name: 'Alimentación',
        systemKey: 'FOOD',
        monthSpending: 600_000,
        previousMonthSpending: 400_000,
        increase: 200_000,
        increasePercentage: 50,
      },
    });
    expect(recommendation(body, 'GOAL_MET')?.data).not.toHaveProperty(
      'systemKey',
    );
  });

  it('CA-RF47-08 el aviso de una categoría propia trae systemKey null', async () => {
    const { market } = seedBaseMonthWithCategories(environment);
    await fixedGoal();
    environment.expenseIn(market, '2026-10-15', 400_000);

    const body = await fetch();

    const spike = recommendation(body, 'CATEGORY_SPIKE');
    expect(spike?.data.categoryId).toBe(market);
    expect(spike?.data).toHaveProperty('systemKey', null);
  });
});
