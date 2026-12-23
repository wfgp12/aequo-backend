import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import { calculateContributions, type ContributionInput } from '../incomes/contributions.js';
import { ContributionsService } from '../incomes/contributions.service.js';
import type { PeriodResponseDto } from '../reports/dto/period-response.dto.js';
import { countMonths, MAX_MONTHS, monthsBetween } from '../reports/month-range.js';
import { resolvePeriod } from '../reports/period.js';
import { ReportsService } from '../reports/reports.service.js';
import type { IndicatorsQueryDto } from './dto/indicators-query.dto.js';
import type { IndicatorsResponseDto } from './dto/indicators-response.dto.js';
import { calculateIndicators, type IndicatorsFigures } from './indicators.js';

/** Último día `YYYY-MM-DD` del mes `YYYY-MM` (el día 0 del mes siguiente cubre febrero y bisiestos). */
function lastDayOf(month: string): string {
  const [year, number] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(year, number, 0)).getUTCDate()).padStart(2, '0')}`;
}

/** La parte de cada mes calendario que cae dentro de `from`..`to` (`YYYY-MM-DD`, ambos incluidos). */
function monthSlices(from: string, to: string): { from: string; to: string }[] {
  return monthsBetween(from.slice(0, 7), to.slice(0, 7)).map((month) => {
    const first = `${month}-01`;
    const last = lastDayOf(month);
    return { from: first < from ? from : first, to: last > to ? to : last };
  });
}

/**
 * Las ocho cifras a partir de los reportes de uno o varios tramos de mes (D11, D14). Los aportes se aplican tramo por
 * tramo: cada uno descuenta `min(total mensual, ingreso propio del tramo)`, sin prorrateo; el resto se suma y los
 * porcentajes salen sobre el neto del conjunto, no se promedian.
 */
function figuresOf(slices: PeriodResponseDto[], settings: ContributionInput): IndicatorsFigures {
  const sum = (pick: (slice: PeriodResponseDto) => number) => slices.reduce((total, slice) => total + pick(slice), 0);
  return calculateIndicators({
    ownIncome: sum((slice) => slice.income),
    deductedContributions: sum((slice) => calculateContributions(settings, slice.income).deducted),
    borrowedMoney: sum((slice) => slice.borrowedMoney),
    expenses: sum((slice) => slice.expenses + slice.cardPayments + slice.debtPayments),
  });
}

@Injectable()
export class IndicatorsService {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(ContributionsService) private readonly contributions: ContributionsService,
  ) {}

  /**
   * Los indicadores que pide la consulta (RF-43): con `from` y `to`, los de ese rango; si no, los de `month` (o los del
   * mes actual). Las reglas de `month`, `from` y `to` son las de `GET /reports/period`; el rango abarca como máximo
   * `MAX_MONTHS` meses calendario. La zona solo decide el mes por defecto: no mueve un rango.
   */
  async query(userId: string, query: IndicatorsQueryDto, zone: string): Promise<IndicatorsResponseDto> {
    if (!query.from && !query.to) return this.get(userId, query.month, zone);
    const { from, to } = resolvePeriod(query, new Date(), zone);
    if (countMonths(from.slice(0, 7), to.slice(0, 7)) > MAX_MONTHS) {
      throw new BadRequestException([`from y to no pueden abarcar más de ${MAX_MONTHS} meses`]);
    }
    // ponytail: una lectura de reporte por mes, hasta 120 en paralelo por el tope de MAX_MONTHS; la mejora es una sola
    // agregación por mes en `reports` que devuelva todos los tramos de una vez.
    const [reports, settings] = await Promise.all([
      Promise.all(monthSlices(from, to).map((slice) => this.reports.getByPeriod(userId, slice))),
      this.contributions.get(userId),
    ]);
    return { from, to, ...figuresOf(reports, settings) };
  }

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
    // `from` llega como YYYY-MM-DD (primer día del mes), de ahí que los primeros 7 caracteres sean el mes.
    return { period: report.from.slice(0, 7), ...figuresOf([report], settings) };
  }
}
