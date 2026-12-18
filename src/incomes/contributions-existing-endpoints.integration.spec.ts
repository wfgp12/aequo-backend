import { expectSummary, useContributionsEnvironment, WORKED_EXAMPLE, WORKED_FIGURES } from '../../test/incomes/contributions-harness.js';

// Paquete 7.2.2 (RF-45), D59 (a): con la configuración activa ningún endpoint existente cambia su respuesta. El
// resumen de aportes es la única fuente del ingreso propio neto; esta prueba solo detecta regresiones en lo existente
// (la cifra nueva la cubren CA-RF45-12, 17 y 19).
describe('Aportes: lo existente no cambia (integración)', () => {
  const e = useContributionsEnvironment();

  /** Las respuestas (estado y cuerpo) de los endpoints que consumen el ingreso propio, todos con el mes fijado. */
  const snapshot = async () => {
    const calls: [string, string][] = [
      ['reporte del periodo', '/reports/period?month=2026-12'],
      ['reporte por categoría', '/reports/categories?month=2026-12'],
      ['comparación de balance', '/reports/comparison?type=balance&from=2026-12&to=2026-12'],
      ['evolución', '/reports/trend?from=2026-12&to=2026-12'],
      ['transacciones', '/transactions'],
      ['progreso del ahorro', '/savings/progress?month=2026-12'],
      ['recomendaciones', '/savings/recommendations?month=2026-12'],
      ['resumen del presupuesto', '/budgets/summary?period=2026-12'],
      ['ingresos recurrentes', '/recurring-incomes'],
    ];
    const answers: Record<string, { status: number; body: unknown }> = {};
    for (const [name, route] of calls) {
      const response = await e.send('get', route);
      expect(response.status, `${name}: ${JSON.stringify(response.body)}`).toBe(200);
      answers[name] = { status: response.status, body: response.body };
    }
    return answers;
  };

  beforeEach(async () => {
    e.todayIs('2026-12-10');
    await e.seedBaseIncome();
    await e.seed('2026-12-05', 800000, { type: 'EXPENSE', categoryId: e.home._id, description: 'Arriendo' });
    await e.register();
    const goal = await e.send('post', '/savings/goals', { goalType: 'PERCENTAGE', targetValue: 20, period: '2026-12' });
    expect(goal.status, JSON.stringify(goal.body)).toBe(201);
    const budget = await e.send('put', '/budgets', { categoryId: e.home.id, period: '2026-12', amount: 600000 });
    expect(budget.status, JSON.stringify(budget.body)).toBe(200);
  });

  it('CA-RF45-25 la foto de partida tiene contenido: ingreso 3.500.000, egresos 800.000, meta de 700.000 y presupuesto', async () => {
    const before = await snapshot();

    expect(before['reporte del periodo'].body).toMatchObject({ income: 3500000, expenses: 800000, balance: 2700000 });
    expect(before['progreso del ahorro'].body).toMatchObject({
      ownIncome: 3500000,
      goal: { goalAmount: 700000 },
    });
    expect((before.transacciones.body as { items: unknown[] }).items).toHaveLength(3);
    expect(
      (before['resumen del presupuesto'].body as { categories: { categoryId: string | null }[] }).categories.some(
        (category) => category.categoryId === e.home.id,
      ),
    ).toBe(true);
    expect((before['ingresos recurrentes'].body as { items: unknown[] }).items).toHaveLength(1);
  });

  it('CA-RF45-25 guardar la configuración y consultar el resumen no cambia ninguna respuesta existente y el resumen sí trae el neto', async () => {
    const before = await snapshot();
    const transactions = e.state().transactions;

    await e.save(WORKED_EXAMPLE);
    const settingsBefore = e.contributionSettings.docs[0].updatedAt;
    const summary = await e.summary('?month=2026-12');
    expect(summary.status, JSON.stringify(summary.body)).toBe(200);
    expectSummary(summary.body, WORKED_FIGURES);
    const after = await snapshot();

    expect(after).toEqual(before);
    expect(e.state().transactions).toEqual(transactions);
    expect(e.transactions.docs).toHaveLength(3);
    expect(e.contributionSettings.docs[0].updatedAt).toEqual(settingsBefore);
  });

  it('CA-RF45-25 desactivar y volver a activar tampoco cambia nada de lo existente', async () => {
    const before = await snapshot();

    await e.save(WORKED_EXAMPLE);
    await e.save({ ...WORKED_EXAMPLE, active: false });
    await e.save(WORKED_EXAMPLE);

    expect(await snapshot()).toEqual(before);
  });
});
