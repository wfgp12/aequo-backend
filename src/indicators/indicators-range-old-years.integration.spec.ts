import { useIndicatorsEnvironment } from '../../test/indicators/indicators-harness.js';
import {
  expectRange,
  rangeEmpty,
  rangeRequest,
  readRange,
  WORKED_EXAMPLE,
} from '../../test/indicators/indicators-range-harness.js';

// Issue #106 (RF-43), CA-RF43-60 (D15 opción b): un rango válido con fechas en años de tres cifras responde 200 con una
// lectura por mes y las cifras correctas, nunca 500. Los años 0000 a 0099 no se cubren aquí: siguen dando 400.
describe('Indicadores: rangos en años de tres cifras (integración)', () => {
  const e = useIndicatorsEnvironment();

  /** Un movimiento a mediodía UTC, para que la zona horaria no lo pase a otro día. */
  const noon = (date: string) => ({ date: new Date(`${date}T12:00:00.000Z`) });
  const income = (date: string, amount: number) => e.seedIncome(date, amount, noon(date));
  const expense = (date: string, amount: number) => e.seedExpense(date, amount, noon(date));

  it('CA-RF43-60 un rango de marzo a mayo del año 0500 responde 200 con las cifras de sus tres meses', async () => {
    await e.saveContributions(WORKED_EXAMPLE);
    await income('0500-03-15', 1000000);
    await income('0500-04-15', 2000000);
    await income('0500-05-30', 3000000);
    await expense('0500-04-20', 500000);

    const response = await rangeRequest(e, '0500-03-01', '0500-05-31');

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expectRange(response.body, {
      from: '0500-03-01',
      to: '0500-05-31',
      ownIncome: 6000000,
      deductedContributions: 511320,
      netOwnIncome: 5488680,
      borrowedMoney: 0,
      expenses: 500000,
      savings: 4988680,
      committedPercentage: 9.109658424247725,
      savedPercentage: 90.89034157575227,
    });
  });

  it('CA-RF43-60 un rango que cruza del año 0999 al 1000 responde 200 y el mes sin ingresos descuenta 0', async () => {
    await e.saveContributions(WORKED_EXAMPLE);
    await income('0999-11-15', 1000000);
    await income('1000-01-15', 2000000);
    await income('1000-02-28', 1000000);
    await expense('1000-01-20', 400000);

    const response = await rangeRequest(e, '0999-11-01', '1000-02-28');

    expect(response.status, JSON.stringify(response.body)).toBe(200);
    expectRange(response.body, {
      from: '0999-11-01',
      to: '1000-02-28',
      ownIncome: 4000000,
      deductedContributions: 511320,
      netOwnIncome: 3488680,
      borrowedMoney: 0,
      expenses: 400000,
      savings: 3088680,
      committedPercentage: 11.465654631551187,
      savedPercentage: 88.53434536844881,
    });
  });

  it('CA-RF43-60 el último día de un febrero bisiesto de tres cifras (0400-02-29) entra en el rango', async () => {
    await e.saveContributions(WORKED_EXAMPLE);
    await income('0400-02-29', 1000000);

    const body = await readRange(e, '0400-02-01', '0400-02-29');

    expectRange(body, {
      ...rangeEmpty('0400-02-01', '0400-02-29'),
      ownIncome: 1000000,
      deductedContributions: 170440,
      netOwnIncome: 829560,
      savings: 829560,
      committedPercentage: 0,
      savedPercentage: 100,
    });
  });

  it('CA-RF43-60 febrero del año 0500 (no bisiesto) del 1 al 28 responde 200 y cuenta el ingreso del día 28', async () => {
    await income('0500-02-28', 1000000);

    const body = await readRange(e, '0500-02-01', '0500-02-28');

    expectRange(body, {
      ...rangeEmpty('0500-02-01', '0500-02-28'),
      ownIncome: 1000000,
      netOwnIncome: 1000000,
      savings: 1000000,
      committedPercentage: 0,
      savedPercentage: 100,
    });
  });

  it('CA-RF43-60 el tope de 120 meses también cuenta años de tres cifras: 120 meses responden 200 y 121 responden 400', async () => {
    const inside = await rangeRequest(e, '0500-01-01', '0509-12-31');
    const outside = await rangeRequest(e, '0500-01-01', '0510-01-01');

    expect(inside.status, JSON.stringify(inside.body)).toBe(200);
    expect(outside.status, JSON.stringify(outside.body)).toBe(400);
    expect(outside.body.code).toBe('VALIDATION_ERROR');
    expect(outside.body.message).toContain('from y to no pueden abarcar más de 120 meses');
  }, 10000);
});
