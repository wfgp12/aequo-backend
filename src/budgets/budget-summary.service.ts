import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { CardsService } from '../cards/cards.service.js';
import { CategoriesService } from '../categories/categories.service.js';
import { ReportsService } from '../reports/reports.service.js';
import { calculateBudgetSummary } from './budget-summary.js';
import { Budget } from './budget.schema.js';
import type { BudgetSummaryResponseDto } from './dto/budget-summary-response.dto.js';
import { FixedObligation } from './fixed-obligation.schema.js';
import { toPeriod } from './period.js';

const NO_CATEGORY = 'Sin categoría';

/** Por nombre, sin distinguir mayúsculas ni tildes. */
const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, 'es', { sensitivity: 'base' });

/**
 * Reúne los datos del mes y los pasa a `calculateBudgetSummary` (RF-41, RF-42). El estimado de cada tarjeta es el de su
 * proyección y lo gastado el del reporte por categoría, para que las cifras coincidan. Solo lee.
 */
@Injectable()
export class BudgetSummaryService {
  constructor(
    @InjectModel(Budget.name) private readonly budgets: Model<Budget>,
    @InjectModel(FixedObligation.name) private readonly obligations: Model<FixedObligation>,
    @Inject(CardsService) private readonly cards: CardsService,
    @Inject(ReportsService) private readonly reports: ReportsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  async summarize(userId: string, period: string): Promise<BudgetSummaryResponseDto> {
    const filter = { userId: new Types.ObjectId(userId), period: toPeriod(period) };
    const [budgets, obligations, spending, cards] = await Promise.all([
      this.budgets.find(filter),
      this.obligations.find(filter),
      this.reports.getByCategory(userId, { month: period }),
      this.cardsOfMonth(userId, period),
    ]);
    const { pending, categories, totals } = calculateBudgetSummary({
      budgets: budgets.map(({ categoryId, amount }) => ({ categoryId: String(categoryId), amount })),
      obligations: obligations.map(({ categoryId, budgetedAmount, paid }) => ({
        categoryId: String(categoryId),
        budgetedAmount,
        paid,
      })),
      spending: spending.categories.map(({ categoryId, total }) => ({ categoryId, amount: total })),
      cards,
    });
    const cardNames = new Map(cards.map(({ cardId, name }) => [cardId, name]));
    return {
      period,
      pending: {
        ...pending,
        byCard: pending.byCard.map((card) => ({ ...card, name: cardNames.get(card.cardId)! })).sort(byName),
      },
      categories: await this.describe(categories),
      totals,
    };
  }

  /** El estimado y lo pagado de cada tarjeta del usuario en el mes. */
  private async cardsOfMonth(userId: string, month: string) {
    const cards = await this.cards.listOwned(userId);
    // ponytail: unas consultas por tarjeta; si un usuario llegara a tener muchas, leer compras, cargos y pagos de una vez.
    return Promise.all(
      cards.map(async ({ id, name }) => {
        // Con el mes dado, la zona no influye.
        const { total, paid } = await this.cards.projectPayments(userId, id, { month }, 'UTC');
        return { cardId: id, name, estimated: total, paid };
      }),
    );
  }

  /** Pone nombre y `systemKey` a cada categoría y las ordena por nombre, con «Sin categoría» al final. */
  private async describe(entries: ReturnType<typeof calculateBudgetSummary>['categories']) {
    const found = await this.categories.findByIds(entries.flatMap(({ categoryId }) => categoryId ?? []));
    return entries
      .map((entry) => {
        const category = found.get(String(entry.categoryId));
        return { ...entry, name: category?.name ?? NO_CATEGORY, systemKey: category?.systemKey ?? null };
      })
      .sort((a, b) => Number(a.categoryId === null) - Number(b.categoryId === null) || byName(a, b));
  }
}
