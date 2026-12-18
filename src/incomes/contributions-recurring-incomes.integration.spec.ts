import {
  expectSummary,
  type Figures,
  noContributions,
  useContributionsEnvironment,
  WORKED_EXAMPLE,
  WORKED_FIGURES,
} from '../../test/incomes/contributions-harness.js';

// Paquete 7.2.4: cómo se combinan los ingresos recurrentes (RF-44) y los aportes (RF-45) al cambiar de mes y al
// desactivar. Base: ingreso recurrente «Salario» de 3.500.000 el día 15 y la configuración del ejemplo trabajado
// (2.000.000; 4 %, 4 %, 0,522 %); un mes con ese ingreso da 170.440 de aportes y 3.329.560 de neto.
describe('Ingresos recurrentes y aportes juntos (integración)', () => {
  const e = useContributionsEnvironment();

  /** Un mes sin ingreso propio todavía: los conceptos siguen la configuración, pero no se descuenta nada. */
  const OWED: Figures = { ownIncome: 0, health: 80000, pension: 80000, arl: 10440, total: 170440, deducted: 0, netOwnIncome: 0 };

  const summaryOf = async (month: string | undefined, zone?: string) => {
    const response = await e.summary(month ? `?month=${month}` : '', zone ? { zone } : undefined);
    expect(response.status, JSON.stringify(response.body)).toBe(200);
    return response.body;
  };
  const generateOn = async (when: string, options?: { zone?: string }) => {
    e.todayIs(when);
    const response = await e.generate(options);
    expect(response.status, JSON.stringify(response.body)).toBe(201);
    return response.body.items as Record<string, any>[];
  };
  /** Registra el ingreso recurrente base el día dado. */
  const registerOn = async (when: string, changes: Record<string, unknown> = {}) => {
    e.todayIs(when);
    return e.register(changes);
  };

  it('CA-RF44-40 la generación no conoce los aportes: genera el monto bruto y guardar la configuración no toca ingresos ni transacciones', async () => {
    await registerOn('2026-12-10');
    await e.save(WORKED_EXAMPLE);
    const settingsStamp = e.contributionSettings.docs[0].updatedAt;

    const december = await generateOn('2026-12-15');
    const january = await generateOn('2027-01-15');

    expect(december.map((item) => item.amount)).toEqual([3500000]);
    expect(january.map((item) => item.amount)).toEqual([3500000]);
    for (const month of ['2026-12', '2027-01']) {
      const report = (await e.period(month)).body;
      expect(report.income).toBe(3500000);
      expect(report.balance).toBe(3500000);
    }
    expect(e.contributionSettings.docs[0].updatedAt).toEqual(settingsStamp);

    const before = e.state();
    e.todayIs('2027-01-20');
    await e.save({ ...WORKED_EXAMPLE, active: false });
    await e.save({ ...WORKED_EXAMPLE, healthPercentage: 5 });
    await e.save(WORKED_EXAMPLE);

    expect(e.state()).toEqual(before);
  });

  it('CA-RF45-31 cambio de mes con ingreso generado y la configuración que llega después: cada mes tiene lo suyo y nunca arrastra el anterior', async () => {
    await registerOn('2026-12-10');
    await generateOn('2026-12-15');
    expectSummary(await summaryOf('2026-12'), noContributions(3500000));

    e.todayIs('2027-01-10');
    await e.save(WORKED_EXAMPLE);
    expectSummary(await summaryOf('2026-12'), WORKED_FIGURES);
    expectSummary(await summaryOf('2027-01'), OWED);

    expect(await generateOn('2027-01-15')).toHaveLength(1);
    expectSummary(await summaryOf('2027-01'), WORKED_FIGURES);

    expect(await generateOn('2027-01-20')).toEqual([]);
    expectSummary(await summaryOf('2026-12'), WORKED_FIGURES);
    expectSummary(await summaryOf('2027-01'), WORKED_FIGURES);

    e.todayIs('2027-02-10');
    expectSummary(await summaryOf('2027-02'), OWED);
    expect(await generateOn('2027-02-15')).toHaveLength(1);
    expectSummary(await summaryOf('2027-02'), WORKED_FIGURES);
  });

  it('CA-RF45-32 desactivar y reactivar el ingreso recurrente: los meses inactivos quedan sin ingreso y los dos interruptores son independientes', async () => {
    const { id } = await registerOn('2026-12-10');
    await generateOn('2026-12-15');
    await e.save(WORKED_EXAMPLE);

    e.todayIs('2026-12-20');
    const configStamp = e.contributionSettings.docs[0].updatedAt;
    expect((await e.edit(id, { active: false })).status).toBe(200);
    expect(e.contributionSettings.docs[0].updatedAt).toEqual(configStamp);

    expect(await generateOn('2027-01-15')).toEqual([]);
    expect(await generateOn('2027-02-15')).toEqual([]);
    expectSummary(await summaryOf('2026-12'), WORKED_FIGURES);
    expectSummary(await summaryOf('2027-01'), OWED);
    expectSummary(await summaryOf('2027-02'), OWED);

    e.todayIs('2027-03-10');
    expect((await e.edit(id, { active: true })).status).toBe(200);
    const items = await generateOn('2027-03-15');
    expect(items.map((item) => item.date)).toEqual(['2027-03-15']);
    expectSummary(await summaryOf('2026-12'), WORKED_FIGURES);
    expectSummary(await summaryOf('2027-01'), OWED);
    expectSummary(await summaryOf('2027-02'), OWED);
    expectSummary(await summaryOf('2027-03'), WORKED_FIGURES);

    const recurringStamp = e.recurringIncomes.docs[0].updatedAt;
    e.todayIs('2027-03-20');
    await e.save({ ...WORKED_EXAMPLE, active: false });
    expect(e.recurringIncomes.docs[0].updatedAt).toEqual(recurringStamp);
    expectSummary(await summaryOf('2027-03'), noContributions(3500000));
  });

  describe('CA-RF45-33 una transacción generada que se edita o se elimina', () => {
    const generatedDecember = async () => {
      await registerOn('2026-12-10');
      const [december] = await generateOn('2026-12-15');
      await e.save(WORKED_EXAMPLE);
      return december.id as string;
    };

    it('CA-RF45-33 al cambiar el monto y luego pasarla a egreso, el resumen sigue lo que queda como ingreso propio', async () => {
      const id = await generatedDecember();

      expect((await e.editTransaction(id, { amount: 2000000 })).status).toBe(200);
      expectSummary(await summaryOf('2026-12'), {
        ownIncome: 2000000,
        health: 80000,
        pension: 80000,
        arl: 10440,
        total: 170440,
        deducted: 170440,
        netOwnIncome: 1829560,
      });

      expect((await e.editTransaction(id, { type: 'EXPENSE', categoryId: e.home.id })).status).toBe(200);
      expectSummary(await summaryOf('2026-12'), OWED);
    });

    it('CA-RF45-33 al pasarla a otro mes, ese mes recibe el ingreso y diciembre queda sin él', async () => {
      const id = await generatedDecember();

      expect((await e.editTransaction(id, { date: '2026-11-30' })).status).toBe(200);

      expectSummary(await summaryOf('2026-11'), WORKED_FIGURES);
      expectSummary(await summaryOf('2026-12'), OWED);
    });

    it('CA-RF45-33 al eliminarla no se vuelve a generar diciembre, y enero se genera normal', async () => {
      const id = await generatedDecember();

      expect((await e.deleteTransaction(id)).status).toBe(204);
      expect(await generateOn('2026-12-15')).toEqual([]);
      expectSummary(await summaryOf('2026-12'), OWED);

      expect(await generateOn('2027-01-15')).toHaveLength(1);
      expectSummary(await summaryOf('2027-01'), WORKED_FIGURES);
      expectSummary(await summaryOf('2026-12'), OWED);
    });
  });

  it('CA-RF45-34 en el cambio de año, la zona que genera es la zona que resume', async () => {
    await registerOn('2026-11-20', { dayOfMonth: 1 });
    await generateOn('2026-12-05');
    await e.save(WORKED_EXAMPLE);
    const instant = '2027-01-01T03:00:00.000Z';

    // En Bogotá todavía es 31 de diciembre: no hay enero y el mes actual es diciembre.
    expect(await generateOn(instant, { zone: 'America/Bogota' })).toEqual([]);
    const bogota = await summaryOf(undefined, 'America/Bogota');
    expect(bogota.period).toBe('2026-12');
    expectSummary(bogota, WORKED_FIGURES);

    // Sin el header (UTC) ya es enero.
    const created = await generateOn(instant);
    expect(created.map((item) => item.date)).toEqual(['2027-01-01']);
    const utc = await summaryOf(undefined);
    expect(utc.period).toBe('2027-01');
    expectSummary(utc, WORKED_FIGURES);

    const later = await summaryOf(undefined, 'America/Bogota');
    expect(later.period).toBe('2026-12');
    expectSummary(later, WORKED_FIGURES);
    expect(e.incomes()).toHaveLength(2);
  });

  describe('CA-RF45-35 fechas de fin de mes', () => {
    const scenarios: [string, string, string, string[], string, string][] = [
      ['2026-12-10', '2027-03-01', 'día 31 sobre meses cortos', ['2026-12-31', '2027-01-31', '2027-02-28'], '2026-12', '2027-03'],
      ['2028-01-01', '2028-03-01', 'día 31 con febrero bisiesto', ['2028-01-31', '2028-02-29'], '2028-01', '2028-03'],
    ];

    it.each(scenarios)(
      'CA-RF45-35 creado el %s y generado el %s (%s): cada fecha cuenta en su mes y el mes que falta queda sin ingreso',
      async (createdOn, generatedOn, _name, dates, firstMonth, pendingMonth) => {
        await registerOn(createdOn, { dayOfMonth: 31 });
        await e.save(WORKED_EXAMPLE);

        const items = await generateOn(generatedOn);

        expect(items.map((item) => item.date)).toEqual(dates);
        for (const date of dates) {
          const month = date.slice(0, 7);
          const body = await summaryOf(month);
          expectSummary(body, WORKED_FIGURES);
          expect(body.ownIncome).toBe((await e.period(month)).body.income);
        }
        expect(dates[0].slice(0, 7)).toBe(firstMonth);
        const pending = await summaryOf(pendingMonth);
        expectSummary(pending, OWED);
        expect(pending.ownIncome).toBe((await e.period(pendingMonth)).body.income);
      },
    );
  });
});
