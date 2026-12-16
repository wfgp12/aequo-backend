import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { PurchaseType } from '../cards/credit-purchase.enums.js';
import { CreditPurchase } from '../cards/credit-purchase.schema.js';
import { CategoriesService } from '../categories/categories.service.js';
import {
  FlowType,
  TransactionType,
} from '../transactions/transaction.enums.js';
import { Transaction } from '../transactions/transaction.schema.js';
import type {
  CategoriesResponseDto,
  CategorySpendingDto,
} from './dto/categories-response.dto.js';
import {
  type ComparisonQueryDto,
  ComparisonType,
} from './dto/comparison-query.dto.js';
import type {
  ComparisonPeriodDto,
  ComparisonResponseDto,
} from './dto/comparison-response.dto.js';
import type { PeriodQueryDto } from './dto/period-query.dto.js';
import type { PeriodResponseDto } from './dto/period-response.dto.js';
import type { TrendQueryDto } from './dto/trend-query.dto.js';
import type { TrendResponseDto } from './dto/trend-response.dto.js';
import { monthsBetween, validateMonthRange } from './month-range.js';
import { type Period, resolvePeriod } from './period.js';

/** Las fechas se guardan a medianoche UTC del día indicado, así que un día YYYY-MM-DD se compara tal cual. */
const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

const NO_CATEGORY = 'Sin categoría';

interface Totals {
  income: number;
  expenses: number;
  cardPayments: number;
  debtPayments: number;
  borrowedMoney: number;
}

const emptyTotals = (): Totals => ({
  income: 0,
  expenses: 0,
  cardPayments: 0,
  debtPayments: 0,
  borrowedMoney: 0,
});

/** Regla de flujo de caja (ADR-014): suma un movimiento en el total que le corresponde. Compartida por el resumen y la evolución. */
function addEntry(
  totals: Totals,
  { type, amount, flowType }: Pick<Transaction, 'type' | 'amount' | 'flowType'>,
): void {
  if (flowType === FlowType.CARD_PAYMENT) totals.cardPayments += amount;
  else if (flowType === FlowType.DEBT_PAYMENT) totals.debtPayments += amount;
  else if (flowType === FlowType.BORROWED_MONEY) totals.borrowedMoney += amount;
  else if (type === TransactionType.INCOME) totals.income += amount;
  else totals.expenses += amount;
}

/** El dinero que entró o salió de verdad: el dinero recibido no suma. */
const balanceOf = (t: Totals) =>
  t.income - t.expenses - t.cardPayments - t.debtPayments;

interface CategorySpend {
  _id: Types.ObjectId | null;
  total: number;
}

interface MonthSpend {
  _id: { month: string; categoryId: Types.ObjectId | null };
  total: number;
}

const byTotalAndName = (a: CategorySpendingDto, b: CategorySpendingDto) =>
  b.total - a.total || a.name.localeCompare(b.name, 'es');

/**
 * Rango efectivo de una serie por meses: los extremos que no se envían son el primer y el último mes con movimientos.
 * Devuelve también los meses con movimientos dentro del rango (en orden), o `null` si no hay ninguno.
 */
function effectiveRange(
  monthsWithEntries: string[],
  from?: string,
  to?: string,
) {
  const months = [...monthsWithEntries].sort((a, b) => a.localeCompare(b));
  const start = from ?? months[0];
  const end = to ?? months.at(-1);
  if (!start || !end || start > end) return null;
  validateMonthRange(start, end);

  const inside = months.filter((month) => month >= start && month <= end);
  return inside.length > 0 ? { from: start, to: end, months: inside } : null;
}

/** Las cifras de un mes para la comparación de balance o de ingresos y egresos. */
const monthSummary = (
  type: ComparisonType,
  period: string,
  totals: Totals,
): ComparisonPeriodDto =>
  type === ComparisonType.BALANCE
    ? { period, balance: balanceOf(totals) }
    : { period, income: totals.income, expenses: totals.expenses };

/**
 * Reparte el gasto por categoría: total, porcentaje de cada una y entrada "Sin categoría" para el gasto cuya categoría
 * no se encuentra. Recibe los grupos de las dos fuentes (egresos y compras con tarjeta) y une los de una misma categoría
 * en una sola entrada. Compartida por el reporte por categoría y la comparación, para que sus cifras coincidan.
 */
function distributeSpending(
  groups: CategorySpend[],
  names: Map<string, { _id: unknown; name: string; systemKey?: string | null }>,
): { total: number; categories: CategorySpendingDto[] } {
  const total = groups.reduce((sum, { total: spent }) => sum + spent, 0);
  const byCategory = new Map<string, CategorySpendingDto>();
  let uncategorized = 0;
  for (const { _id, total: spent } of groups) {
    const category = _id ? names.get(String(_id)) : undefined;
    if (!category) {
      uncategorized += spent;
      continue;
    }
    const id = String(category._id);
    const entry = byCategory.get(id) ?? {
      categoryId: id,
      name: category.name,
      systemKey: category.systemKey ?? null,
      total: 0,
      percentage: 0,
    };
    entry.total += spent;
    byCategory.set(id, entry);
  }
  const entries = [...byCategory.values()];
  if (uncategorized > 0) {
    entries.push({
      categoryId: null,
      name: NO_CATEGORY,
      systemKey: null,
      total: uncategorized,
      percentage: 0,
    });
  }

  const categories = entries
    .map((entry) => ({ ...entry, percentage: (entry.total / total) * 100 }))
    .sort(byTotalAndName);
  return { total, categories };
}

@Injectable()
export class ReportsService {
  constructor(
    @InjectModel(Transaction.name)
    private readonly transactions: Model<Transaction>,
    @InjectModel(CreditPurchase.name)
    private readonly purchases: Model<CreditPurchase>,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  /**
   * Resumen numérico del periodo (RF-13, RF-14, RF-20) con la regla de flujo de caja de ADR-014. Se calcula al
   * consultar, no se guarda, así que crear, editar o eliminar un movimiento se refleja de inmediato. Las peticiones
   * inválidas se rechazan antes de consultar la base. Los totales conservan la precisión completa (RNF-11).
   */
  async getByPeriod(
    userId: string,
    query: PeriodQueryDto,
    zone?: string,
  ): Promise<PeriodResponseDto> {
    const period = resolvePeriod(query, new Date(), zone);
    const entries = await this.transactions
      .find({
        userId: new Types.ObjectId(userId),
        date: { $gte: toDate(period.from), $lte: toDate(period.to) },
      })
      .select('type amount flowType')
      .lean();

    const totals = emptyTotals();
    for (const entry of entries) addEntry(totals, entry);
    const balance = balanceOf(totals);
    // Lo que queda en el bolsillo: préstamos y avances no son ingreso propio ni suman al balance, pero se pueden gastar.
    return {
      ...period,
      ...totals,
      balance,
      availableMoney: balance + totals.borrowedMoney,
    };
  }

  /**
   * Evolución del balance mes a mes (RF-19): un punto por cada mes del rango, con los meses vacíos en 0. Usa la misma
   * regla de flujo de caja que `getByPeriod` (ADR-014), así que cada punto coincide con el resumen de su mes. Sin
   * `from` o `to`, el extremo es el primer o el último mes con movimientos del usuario; el mes actual no se agrega.
   * Un rango sin movimientos no es un error: responde la serie vacía con los extremos que se enviaron.
   */
  async getTrend(
    userId: string,
    { from, to }: TrendQueryDto,
  ): Promise<TrendResponseDto> {
    if (from && to) validateMonthRange(from, to);
    const totals = await this.totalsByMonth(userId);
    const range = effectiveRange([...totals.keys()], from, to);
    if (!range) return { from: from ?? null, to: to ?? null, points: [] };

    const points = monthsBetween(range.from, range.to).map((period) => {
      const ofMonth = totals.get(period);
      return { period, balance: ofMonth ? balanceOf(ofMonth) : 0 };
    });
    return { from: range.from, to: range.to, points };
  }

  /**
   * Comparación entre meses (RF-15, RF-16): una fila por cada mes del rango con al menos un movimiento de cualquier
   * clase, del más antiguo al más reciente, con las cifras del `type` pedido. Las reglas del rango son las de la
   * evolución, y las cifras de cada mes las mismas de `getByPeriod` y `getByCategory` (ADR-014). Solo en
   * `type=category` cuentan también las compras con tarjeta: un mes con solo compras es un mes con movimientos.
   */
  async comparePeriods(
    userId: string,
    { type, from, to }: ComparisonQueryDto,
  ): Promise<ComparisonResponseDto> {
    if (from && to) validateMonthRange(from, to);
    const totals = await this.totalsByMonth(userId);
    const purchases =
      type === ComparisonType.CATEGORY
        ? await this.purchasesByMonth(userId)
        : [];
    const months = new Set([
      ...totals.keys(),
      ...purchases.map(({ _id }) => _id.month),
    ]);
    const range = effectiveRange([...months], from, to);
    if (!range)
      return { type, from: from ?? null, to: to ?? null, periods: [] };

    const periods =
      type === ComparisonType.CATEGORY
        ? await this.categoriesByMonth(userId, range.months, purchases)
        : range.months.map((period) =>
            monthSummary(type, period, totals.get(period) ?? emptyTotals()),
          );
    return { type, from: range.from, to: range.to, periods };
  }

  /** Totales por clase de cada mes (`YYYY-MM`, en UTC) con movimientos del usuario; MongoDB suma por mes, tipo y flujo. */
  private async totalsByMonth(userId: string): Promise<Map<string, Totals>> {
    const groups = await this.transactions.aggregate<{
      _id: { month: string; type: TransactionType; flowType: FlowType };
      amount: number;
    }>([
      { $match: { userId: new Types.ObjectId(userId) } },
      {
        $group: {
          _id: {
            month: { $dateToString: { format: '%Y-%m', date: '$date' } },
            type: '$type',
            flowType: '$flowType',
          },
          amount: { $sum: '$amount' },
        },
      },
    ]);

    const totalsByMonth = new Map<string, Totals>();
    for (const { _id, amount } of groups) {
      const totals = totalsByMonth.get(_id.month) ?? emptyTotals();
      addEntry(totals, { ..._id, amount });
      totalsByMonth.set(_id.month, totals);
    }
    return totalsByMonth;
  }

  /** Valor de las compras con tarjeta de cada mes y categoría (`YYYY-MM`, en UTC); los avances no son gasto. */
  private purchasesByMonth(userId: string) {
    return this.purchases.aggregate<MonthSpend>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          type: PurchaseType.PURCHASE,
        },
      },
      {
        $group: {
          _id: {
            month: { $dateToString: { format: '%Y-%m', date: '$date' } },
            categoryId: '$categoryId',
          },
          total: { $sum: '$value' },
        },
      },
    ]);
  }

  /** Gasto propio de cada mes dado (egresos y compras con tarjeta), repartido por categoría como `getByCategory`. */
  private async categoriesByMonth(
    userId: string,
    months: string[],
    purchases: MonthSpend[],
  ): Promise<ComparisonPeriodDto[]> {
    const expenses = await this.transactions.aggregate<MonthSpend>([
      {
        $match: {
          userId: new Types.ObjectId(userId),
          type: TransactionType.EXPENSE,
          flowType: FlowType.REGULAR,
        },
      },
      {
        $group: {
          _id: {
            month: { $dateToString: { format: '%Y-%m', date: '$date' } },
            categoryId: '$categoryId',
          },
          total: { $sum: '$amount' },
        },
      },
    ]);
    const groups = [...expenses, ...purchases].filter(({ _id }) =>
      months.includes(_id.month),
    );
    const ids = new Set(
      groups.flatMap(({ _id }) =>
        _id.categoryId ? [String(_id.categoryId)] : [],
      ),
    );
    const names = await this.categories.findByIds([...ids]);

    return months.map((period) => {
      const ofMonth = groups
        .filter(({ _id }) => _id.month === period)
        .map(({ _id, total }) => ({ _id: _id.categoryId, total }));
      return { period, ...distributeSpending(ofMonth, names) };
    });
  }

  /**
   * Distribución del gasto propio del periodo por categoría (RF-18). Suma los egresos ordinarios y las compras con
   * tarjeta (por su valor completo, en el mes de la compra); ADR-014: los pagos de tarjeta, los abonos y los avances se
   * excluyen para no contar dos veces. El gasto cuya categoría ya no se encuentra, o que no tiene, se reúne en una
   * entrada "Sin categoría" para que las entradas siempre sumen el total.
   */
  async getByCategory(
    userId: string,
    query: PeriodQueryDto,
    zone?: string,
  ): Promise<CategoriesResponseDto> {
    const period = resolvePeriod(query, new Date(), zone);
    const groups = await this.sumSpendingByCategory(userId, period);
    const names = await this.categories.findByIds(
      groups.flatMap(({ _id }) => (_id ? [String(_id)] : [])),
    );

    return { ...period, ...distributeSpending(groups, names) };
  }

  private async sumSpendingByCategory(userId: string, { from, to }: Period) {
    const user = new Types.ObjectId(userId);
    const date = { $gte: toDate(from), $lte: toDate(to) };
    const regular = {
      type: TransactionType.EXPENSE,
      flowType: FlowType.REGULAR,
    };
    const [expenses, purchases] = await Promise.all([
      this.transactions.aggregate<CategorySpend>([
        { $match: { userId: user, ...regular, date } },
        { $group: { _id: '$categoryId', total: { $sum: '$amount' } } },
      ]),
      this.purchases.aggregate<CategorySpend>([
        { $match: { userId: user, type: PurchaseType.PURCHASE, date } },
        { $group: { _id: '$categoryId', total: { $sum: '$value' } } },
      ]),
    ]);
    return [...expenses, ...purchases];
  }
}
