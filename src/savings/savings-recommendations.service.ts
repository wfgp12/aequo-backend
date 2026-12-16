import { Inject, Injectable } from '@nestjs/common';
import { ReportsService } from '../reports/reports.service.js';
import type { RecommendationsQueryDto } from './dto/recommendations-query.dto.js';
import type { RecommendationsResponseDto } from './dto/recommendations-response.dto.js';
import { generateRecommendations } from './recommendations.js';
import { SavingsProgressService } from './savings-progress.service.js';

/** Mes calendario anterior de un `YYYY-MM`, sin restar a una fecha (evita errores con los días 29, 30 y 31). */
const previousMonth = (period: string): string => {
  const [year, month] = period.split('-').map(Number);
  return month === 1
    ? `${year - 1}-12`
    : `${year}-${String(month - 1).padStart(2, '0')}`;
};

/** Recomendaciones de ahorro del mes (RF-46): reúne las cifras ya calculadas y aplica las reglas de 4.2.1. */
@Injectable()
export class SavingsRecommendationsService {
  constructor(
    @Inject(SavingsProgressService)
    private readonly progress: SavingsProgressService,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  /**
   * Solo lee y no guarda nada (ADR-0015). Ingreso, egresos y meta salen del progreso, y el gasto por categoría del
   * reporte por categoría de cada mes (mismas cifras que ve el usuario; ADR-014: incluye las compras con tarjeta, 3.1.5).
   */
  async get(
    userId: string,
    { month }: RecommendationsQueryDto,
    zone?: string,
  ): Promise<RecommendationsResponseDto> {
    const { period, ownIncome, expenses, goal } =
      await this.progress.getProgress(userId, { month }, zone);
    const [current, previous] = await Promise.all([
      this.reports.getByCategory(userId, { month: period }),
      this.reports.getByCategory(userId, { month: previousMonth(period) }),
    ]);
    const previousSpending = new Map(
      previous.categories.map(({ categoryId, total }) => [categoryId, total]),
    );

    // El orden del reporte (mayor gasto, luego nombre) desempata de forma estable (E5). Se omiten «Sin categoría»
    // (E2) y las categorías sin gasto este mes: no pueden dispararse.
    const spendingByCategory = current.categories.flatMap(
      ({ categoryId, name, systemKey, total }) =>
        categoryId
          ? [
              {
                categoryId,
                name,
                systemKey,
                monthSpending: total,
                previousMonthSpending: previousSpending.get(categoryId) ?? 0,
              },
            ]
          : [],
    );

    return {
      period,
      recommendations: generateRecommendations({
        ownIncome,
        expenses,
        goalAmount: goal?.goalAmount ?? null,
        spendingByCategory,
      }),
    };
  }
}
