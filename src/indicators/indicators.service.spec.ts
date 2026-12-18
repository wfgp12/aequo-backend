import type { ContributionsService } from '../incomes/contributions.service.js';
import type { ReportsService } from '../reports/reports.service.js';
import { IndicatorsService } from './indicators.service.js';

// Paquete 7.3.1 (RF-43), refuerzo: el servicio con dobles de los reportes y de los aportes, para fijar lo que las
// pruebas de integración ya prueban por la API: qué pide, cómo arma `period` y `expenses`, y que lee el reporte una sola vez.
describe('IndicatorsService', () => {
  const report = {
    from: '2026-12-01',
    to: '2026-12-31',
    income: 3500000,
    borrowedMoney: 400000,
    expenses: 1000000,
    cardPayments: 200000,
    debtPayments: 30000,
    balance: 0,
    availableMoney: 0,
  };
  const worked = {
    active: true,
    contributionBase: 2000000,
    healthPercentage: 4,
    pensionPercentage: 4,
    arlPercentage: 0.522,
    updatedAt: null,
  };

  const build = (settings: Record<string, unknown> = worked) => {
    const reports = { getByPeriod: vi.fn().mockResolvedValue(report) };
    const contributions = { get: vi.fn().mockResolvedValue(settings) };
    const service = new IndicatorsService(
      reports as unknown as ReportsService,
      contributions as unknown as ContributionsService,
    );
    return { service, reports, contributions };
  };

  it('CA-RF43-21 pide el reporte del mes pedido con la zona del cliente y lo lee una sola vez', async () => {
    const { service, reports, contributions } = build();

    await service.get('usuario-1', '2026-12', 'America/Bogota');

    expect(reports.getByPeriod).toHaveBeenCalledTimes(1);
    expect(reports.getByPeriod).toHaveBeenCalledWith('usuario-1', { month: '2026-12' }, 'America/Bogota');
    // El `month` llega de verdad al reporte (y no un objeto vacío, que sería el mes actual).
    expect(reports.getByPeriod.mock.calls[0][1]).toEqual({ month: '2026-12' });
    expect(Object.keys(reports.getByPeriod.mock.calls[0][1])).toEqual(['month']);
    expect(contributions.get).toHaveBeenCalledTimes(1);
    expect(contributions.get).toHaveBeenCalledWith('usuario-1');
  });

  it('CA-RF43-21 sin month se lo pide al reporte sin mes (el mes actual en la zona)', async () => {
    const { service, reports } = build();

    const result = await service.get('usuario-1', undefined, 'UTC');

    expect(reports.getByPeriod).toHaveBeenCalledWith('usuario-1', { month: undefined }, 'UTC');
    expect(reports.getByPeriod.mock.calls[0][1].month).toBeUndefined();
    // El mes que responde es el que devolvió el reporte, no el pedido.
    expect(result.period).toBe('2026-12');
  });

  it('CA-RF43-01 period son los 7 primeros caracteres de from (YYYY-MM)', async () => {
    const { service } = build();

    expect((await service.get('usuario-1', '2026-12', 'UTC')).period).toBe('2026-12');
  });

  it('CA-RF43-12 expenses suma los egresos ordinarios, los pagos de tarjeta y los abonos a deudas', async () => {
    const { service } = build();

    const result = await service.get('usuario-1', '2026-12', 'UTC');

    // 1.000.000 + 200.000 + 30.000: valores distintos para que cambiar un signo cambie la cifra.
    expect(result.expenses).toBe(1230000);
  });

  it('CA-RF43-15 aplica los aportes de la configuración sobre el ingreso del reporte', async () => {
    const { service } = build();

    const result = await service.get('usuario-1', '2026-12', 'UTC');

    expect(result.ownIncome).toBe(3500000);
    expect(result.deductedContributions).toBeCloseTo(170440, 2);
    expect(result.netOwnIncome).toBeCloseTo(3329560, 2);
    expect(result.borrowedMoney).toBe(400000);
    expect(result.savings).toBeCloseTo(3329560 - 1230000, 2);
    expect(result.committedPercentage).toBeCloseTo((1230000 / 3329560) * 100, 6);
  });

  it('CA-RF43-14 con la configuración desactivada no descuenta nada', async () => {
    const { service } = build({ ...worked, active: false });

    const result = await service.get('usuario-1', '2026-12', 'UTC');

    expect(result.deductedContributions).toBe(0);
    expect(result.netOwnIncome).toBe(3500000);
  });
});
