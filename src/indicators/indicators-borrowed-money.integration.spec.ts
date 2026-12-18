import { expectIndicators, type Figures, useIndicatorsEnvironment, WORKED_EXAMPLE } from '../../test/indicators/indicators-harness.js';

// Paquete 7.3.1 (RF-43, ADR-014): el dinero recibido por préstamos o avances en efectivo se informa aparte y nunca es
// ingreso propio, sea cual sea la vía por la que se registró. Casos CA-RF43-03 a 08. Criterio del WBS: «los préstamos y
// avances nunca forman parte del ingreso propio en ningún caso de prueba».
describe('Indicadores: el dinero recibido nunca es ingreso propio (integración)', () => {
  const e = useIndicatorsEnvironment();

  /** Las cifras del mes base (3.000.000 de ingreso, 1.200.000 de egresos) con el dinero recibido que se indique. */
  const base = (borrowedMoney: number): Figures => ({
    period: '2026-12',
    ownIncome: 3000000,
    deductedContributions: 0,
    netOwnIncome: 3000000,
    borrowedMoney,
    expenses: 1200000,
    savings: 1800000,
    committedPercentage: 40,
    savedPercentage: 60,
  });

  it('CA-RF43-03 un préstamo recibido (POST /debts/loans) no es ingreso propio: 3.000.000 y no 4.000.000, con 40 % y 60 %', async () => {
    await e.seedBase();

    const body = await e.read('2026-12');

    expectIndicators(body, base(1000000));
    // Sobre 4.000.000 serían 30 % y 70 %: el préstamo no entra en la base.
    expect(body.committedPercentage).not.toBeCloseTo(30, 2);
  });

  it('CA-RF43-03 sin el préstamo (al eliminarlo) todo es igual salvo borrowedMoney, que pasa a 0', async () => {
    const { debt, loan } = (await e.seedBase())!;
    const withLoan = await e.read('2026-12');

    const deleted = await e.send('delete', `/debts/${debt.id}/loans/${loan.id}`);
    expect(deleted.status).toBe(204);
    const withoutLoan = await e.read('2026-12');

    expect({ ...withLoan, borrowedMoney: 0 }).toEqual({ ...withoutLoan, borrowedMoney: 0 });
    expect(withLoan.borrowedMoney).toBe(1000000);
    expect(withoutLoan.borrowedMoney).toBe(0);
  });

  it('CA-RF43-04 un avance en efectivo de tarjeta no es ingreso propio ni es un egreso', async () => {
    await e.seedBase({ loan: false });
    const card = await e.seedCard();
    await e.cashAdvance(card, 500000, '2026-12-10');

    expectIndicators(await e.read('2026-12'), base(500000));
  });

  it('CA-RF43-05 una transacción BORROWED_MONEY guardada directo, sin deuda ni tarjeta, no es ingreso propio', async () => {
    await e.seedBase({ loan: false });
    await e.seedBorrowed('2026-12-12', 250000);

    expectIndicators(await e.read('2026-12'), base(250000));
  });

  it('CA-RF43-05 una transacción BORROWED_MONEY con la categoría «Salario» tampoco es ingreso propio: no se decide por categoría', async () => {
    await e.seedBase({ loan: false });
    await e.seedBorrowed('2026-12-12', 250000, { categoryId: e.salary._id });

    expectIndicators(await e.read('2026-12'), base(250000));
  });

  it('CA-RF43-05 con aportes activos la transacción BORROWED_MONEY (con categoría «Salario») ni es ingreso propio ni cambia lo descontado', async () => {
    await e.seedIncome('2026-12-05', 3000000);
    await e.seedExpense('2026-12-10', 1414780);
    await e.seedBorrowed('2026-12-12', 250000, { categoryId: e.salary._id });
    await e.saveContributions(WORKED_EXAMPLE);

    expectIndicators(await e.read('2026-12'), {
      period: '2026-12',
      ownIncome: 3000000,
      deductedContributions: 170440,
      netOwnIncome: 2829560,
      borrowedMoney: 250000,
      expenses: 1414780,
      savings: 1414780,
      committedPercentage: 50,
      savedPercentage: 50,
    });
  });

  it('CA-RF43-06 préstamo, avance y transacción recibida en el mismo mes suman 1.750.000 aparte y no tocan nada más', async () => {
    await e.seedBase();
    const card = await e.seedCard();
    await e.cashAdvance(card, 500000, '2026-12-10');
    await e.seedBorrowed('2026-12-12', 250000);

    expectIndicators(await e.read('2026-12'), base(1750000));
  });

  it('CA-RF43-06 un mes con solo dinero recibido da ingreso propio 0 y porcentajes null, no 100', async () => {
    const card = await e.seedCard();
    await e.loan(1000000, '2027-03-02');
    await e.cashAdvance(card, 500000, '2027-03-10');
    await e.seedBorrowed('2027-03-12', 250000);

    expectIndicators(await e.read('2027-03'), {
      period: '2027-03',
      ownIncome: 0,
      deductedContributions: 0,
      netOwnIncome: 0,
      borrowedMoney: 1750000,
      expenses: 0,
      savings: 0,
      committedPercentage: null,
      savedPercentage: null,
    });
  });

  it('CA-RF43-07 el dinero recibido que luego se gasta cuenta como egreso: 2.400.000 sobre 3.000.000 dan 80 % y 20 %', async () => {
    await e.seedIncome('2026-12-05', 3000000);
    await e.loan(1000000, '2026-12-08');
    await e.seedExpense('2026-12-10', 2400000);

    const body = await e.read('2026-12');

    expectIndicators(body, {
      period: '2026-12',
      ownIncome: 3000000,
      deductedContributions: 0,
      netOwnIncome: 3000000,
      borrowedMoney: 1000000,
      expenses: 2400000,
      savings: 600000,
      committedPercentage: 80,
      savedPercentage: 20,
    });
    // Contando el préstamo como ingreso daría (4.000.000 − 2.400.000) / 4.000.000 = 40 %.
    expect(body.savedPercentage).not.toBeCloseTo(40, 2);
  });

  it('CA-RF43-08 el dinero recibido de otros meses y de otros usuarios no aparece', async () => {
    await e.seedBase({ loan: false });
    const card = await e.seedCard();
    await e.loan(1000000, '2026-11-30');
    await e.cashAdvance(card, 500000, '2027-01-01');
    await e.loan(700000, '2026-12-15', { token: e.otherToken });

    const body = await e.read('2026-12');

    expectIndicators(body, base(0));
    expect(await e.read('2026-12', { token: e.otherToken })).toMatchObject({ borrowedMoney: 700000, ownIncome: 0 });
  });
});
