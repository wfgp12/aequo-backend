import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { ReportsService } from '../reports/reports.service.js';
import type { CumulativeQueryDto } from './dto/cumulative-query.dto.js';
import type { CumulativeResponseDto } from './dto/cumulative-response.dto.js';
import type { ProgressQueryDto } from './dto/progress-query.dto.js';
import type {
  GoalProgressDto,
  ProgressResponseDto,
} from './dto/progress-response.dto.js';
import { GoalType } from './saving-goal.enums.js';
import { SavingGoal } from './saving-goal.schema.js';

/** El periodo de una meta es el día 1 de su mes a medianoche UTC. */
const toPeriod = (month: string) => new Date(`${month}-01T00:00:00.000Z`);

/** Monto de la meta en pesos: el valor fijo, o el porcentaje del ingreso propio. Sin redondear (RNF-11). */
const goalAmountOf = (
  { goalType, targetValue }: SavingGoal,
  ownIncome: number,
) =>
  goalType === GoalType.PERCENTAGE
    ? (ownIncome * targetValue) / 100
    : targetValue;

@Injectable()
export class SavingsProgressService {
  constructor(
    @InjectModel(SavingGoal.name) private readonly goals: Model<SavingGoal>,
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  /**
   * Progreso del mes hacia la meta (RF-22). Solo lee: las cifras salen del reporte del periodo, así se aplica una
   * sola vez la regla de flujo de caja (ADR-014), y la meta del mes se compara con el ahorro resultante.
   */
  async getProgress(
    userId: string,
    { month }: ProgressQueryDto,
    zone?: string,
  ): Promise<ProgressResponseDto> {
    const report = await this.reports.getByPeriod(userId, { month }, zone);
    const period = report.from.slice(0, 7);
    const ownIncome = report.income;
    const expenses =
      report.expenses + report.cardPayments + report.debtPayments;
    const monthSavings = report.balance;

    const saved = await this.goals.findOne({
      userId: new Types.ObjectId(userId),
      period: toPeriod(period),
    });
    const goalAmount = saved ? goalAmountOf(saved, ownIncome) : 0;
    const goal: GoalProgressDto | null = saved
      ? {
          id: saved.id,
          goalType: saved.goalType,
          targetValue: saved.targetValue,
          goalAmount,
        }
      : null;

    return {
      period,
      ownIncome,
      expenses,
      monthSavings,
      goal,
      available: ownIncome - expenses - goalAmount,
      progressPercentage:
        goalAmount === 0 ? null : (monthSavings / goalAmount) * 100,
    };
  }

  /**
   * Ahorro real acumulado (RF-23): suma el `actualSavings` guardado en cada meta del usuario, de la más antigua a la más
   * reciente y, si llega `to`, hasta ese mes inclusive. Los meses sin meta no aparecen ni aportan.
   */
  async getCumulative(
    userId: string,
    { to }: CumulativeQueryDto,
  ): Promise<CumulativeResponseDto> {
    const goals = await this.goals
      .find({
        userId: new Types.ObjectId(userId),
        ...(to ? { period: { $lte: toPeriod(to) } } : {}),
      })
      .sort({ period: 1 });

    let cumulative = 0;
    const months = goals.map(({ period, actualSavings }) => {
      cumulative += actualSavings;
      return {
        period: period.toISOString().slice(0, 7),
        actualSavings,
        cumulative,
      };
    });
    return { total: cumulative, months };
  }
}
