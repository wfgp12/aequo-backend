import { Inject, Injectable } from '@nestjs/common';
import { calculateContributions } from '../incomes/contributions.js';
import { ContributionsService } from '../incomes/contributions.service.js';
import { ReportsService } from '../reports/reports.service.js';
import type { IndicatorsResponseDto } from './dto/indicators-response.dto.js';
import { calculateIndicators } from './indicators.js';

@Injectable()
export class IndicatorsService {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(ContributionsService) private readonly contributions: ContributionsService,
  ) {}

  /**
   * Los indicadores del mes (RF-43). Solo lee y no guarda nada: lee el reporte del mes una sola vez (así se aplica una
   * sola vez la regla de flujo de caja, ADR-014) y le aplica los aportes con la configuración guardada. Los egresos son
   * los mismos de `GET /savings/progress`. Sin `month`, el mes actual en la zona dada.
   */
  async get(userId: string, month: string | undefined, zone: string): Promise<IndicatorsResponseDto> {
    const [report, settings] = await Promise.all([
      this.reports.getByPeriod(userId, { month }, zone),
      this.contributions.get(userId),
    ]);
    const { deducted } = calculateContributions(settings, report.income);
    return {
      // `from` llega como YYYY-MM-DD (primer día del mes), de ahí que los primeros 7 caracteres sean el mes.
      period: report.from.slice(0, 7),
      ...calculateIndicators({
        ownIncome: report.income,
        deductedContributions: deducted,
        borrowedMoney: report.borrowedMoney,
        expenses: report.expenses + report.cardPayments + report.debtPayments,
      }),
    };
  }
}
