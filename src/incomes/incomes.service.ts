import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { isDuplicateKey } from '../budgets/budget-errors.js';
import { toDate } from '../cards/dates.js';
import { validateBody } from '../cards/validate-body.js';
import { CategoriesService } from '../categories/categories.service.js';
import { withCode } from '../common/error-catalog.js';
import { dayInZone } from '../common/time-zone.js';
import { FlowType, TransactionType } from '../transactions/transaction.enums.js';
import { Transaction, type TransactionDocument } from '../transactions/transaction.schema.js';
import { toTransactionResponse } from '../transactions/transactions.service.js';
import type { CreateRecurringIncomeDto } from './dto/create-recurring-income.dto.js';
import type { GenerationResponseDto, RecurringIncomeResponseDto } from './dto/recurring-income-response.dto.js';
import type { UpdateRecurringIncomeDto } from './dto/update-recurring-income.dto.js';
import { RecurringIncome, type RecurringIncomeDocument } from './recurring-income.schema.js';
import { dueMonths, effectiveDate, firstMonth, followingMonth } from './recurring-schedule.js';

export function toRecurringIncomeResponse(income: RecurringIncomeDocument): RecurringIncomeResponseDto {
  return {
    id: income.id,
    categoryId: String(income.categoryId),
    description: income.description,
    amount: income.amount,
    dayOfMonth: income.dayOfMonth,
    paymentMethod: income.paymentMethod,
    active: income.active,
    createdAt: income.createdAt.toISOString(),
    updatedAt: income.updatedAt.toISOString(),
  };
}

const notFound = () =>
  withCode(
    'RECURRING_INCOME_NOT_FOUND',
    // Stryker disable next-line StringLiteral: el texto del 404 no es parte del contrato; se fijan code y action.
    new NotFoundException('Ingreso recurrente no encontrado'),
  );

/**
 * Ingresos recurrentes (RF-44). Un mes de un ingreso se genera una sola vez, aunque lleguen varias generaciones a la
 * vez o una escritura falle a medias, apoyándose en la base y no en bloqueos del proceso:
 *  - el índice único de `transactions` (ingreso + mes) impide crear dos veces el mismo mes;
 *  - `nextMonth` del ingreso recuerda qué meses ya se atendieron, para que una transacción que el usuario elimine o
 *    edite no vuelva a generarse (D47); solo avanza, con una escritura condicionada a que no haya avanzado ya.
 * Cada mes se crea primero la transacción y después se avanza `nextMonth`: si se corta entre las dos, repetir la
 * generación encuentra la transacción (clave duplicada) y solo avanza (D55).
 */
@Injectable()
export class IncomesService {
  constructor(
    @InjectModel(RecurringIncome.name) private readonly incomes: Model<RecurringIncome>,
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  /** Registra un ingreso recurrente. No genera nada: el primer mes se fija ahora (D45) y se genera en la próxima llamada. */
  async create(userId: string, dto: CreateRecurringIncomeDto, zone: string): Promise<RecurringIncomeResponseDto> {
    const category = await this.findIncomeCategory(userId, dto.categoryId);
    const income = await this.incomes.create({
      userId: new Types.ObjectId(userId),
      categoryId: category._id,
      description: dto.description,
      amount: dto.amount,
      dayOfMonth: dto.dayOfMonth,
      paymentMethod: dto.paymentMethod,
      nextMonth: firstMonth(dayInZone(new Date(), zone), dto.dayOfMonth),
    });
    return toRecurringIncomeResponse(income);
  }

  /** Los del usuario, activos e inactivos, el más antiguo primero. */
  async list(userId: string): Promise<{ items: RecurringIncomeResponseDto[] }> {
    const incomes = await this.incomes.find({ userId: new Types.ObjectId(userId) }).sort({ createdAt: 1, _id: 1 });
    return { items: incomes.map(toRecurringIncomeResponse) };
  }

  /**
   * Edita lo que llega y no crea ni toca ninguna transacción (D49). Es una actualización de esos campos y no un guardado
   * del documento, para no pisar el `nextMonth` que una generación avance entretanto. Orden de los errores (D53):
   * cuerpo, ingreso y, al final, categoría.
   */
  async update(
    userId: string,
    id: string,
    dto: UpdateRecurringIncomeDto,
    zone: string,
  ): Promise<RecurringIncomeResponseDto> {
    const { categoryId, ...direct } = validateBody(dto) as UpdateRecurringIncomeDto;
    let current = await this.findOwned(userId, id);
    const changes: Partial<RecurringIncome> = { ...direct };
    if (categoryId !== undefined) changes.categoryId = (await this.findIncomeCategory(userId, categoryId))._id;
    const today = dayInZone(new Date(), zone);
    for (;;) {
      const reactivating = direct.active === true && !current.active;
      // Reactivar no rellena los meses inactivos (D48): el mes de inicio se vuelve a calcular, sin retroceder. La
      // escritura exige que siga inactivo y con el `nextMonth` leído; si otra petición se adelantó, se relee y se reevalúa.
      const restart = firstMonth(today, direct.dayOfMonth ?? current.dayOfMonth);
      const guard = reactivating ? { active: false, nextMonth: current.nextMonth } : {};
      const set = reactivating && restart > current.nextMonth ? { ...changes, nextMonth: restart } : changes;
      const updated = await this.incomes.findOneAndUpdate(
        { ...this.ownedFilter(userId, id), ...guard },
        { $set: set },
        { returnDocument: 'after' },
      );
      if (updated) return toRecurringIncomeResponse(updated);
      // Sin guardia, no coincidir es que ya no existe; con ella, quizá solo cambió: se relee (404 si ya no existe).
      if (!reactivating) throw notFound();
      current = await this.findOwned(userId, id);
    }
  }

  /** Elimina el ingreso; las transacciones ya generadas se conservan (D52). */
  async remove(userId: string, id: string): Promise<void> {
    const { deletedCount } = await this.incomes.deleteOne(this.ownedFilter(userId, id));
    if (deletedCount === 0) throw notFound();
  }

  /**
   * Crea las transacciones de los meses vencidos de los ingresos activos del usuario (D42, D46) y devuelve las que creó
   * esta llamada, de la fecha más antigua a la más reciente.
   */
  async generate(userId: string, zone: string): Promise<GenerationResponseDto> {
    const today = dayInZone(new Date(), zone);
    const incomes = await this.incomes
      .find({ userId: new Types.ObjectId(userId), active: true })
      .sort({ createdAt: 1, _id: 1 });
    const created: TransactionDocument[] = [];
    for (const income of incomes) created.push(...(await this.generateFor(income, today)));

    created.sort((a, b) => a.date.getTime() - b.date.getTime());
    const categories = await this.categories.findByIds([...new Set(created.map((t) => String(t.categoryId)))]);
    return { items: created.map((t) => toTransactionResponse(t, categories.get(String(t.categoryId)) ?? null)) };
  }

  /** Los meses vencidos de un ingreso, en orden. Devuelve solo las transacciones que creó esta llamada. */
  private async generateFor(income: RecurringIncomeDocument, today: string): Promise<TransactionDocument[]> {
    const created: TransactionDocument[] = [];
    for (const month of dueMonths(income.nextMonth, income.dayOfMonth, today)) {
      const transaction = await this.createTransaction(income, month);
      if (transaction) created.push(transaction);
      // Si no avanzó, otra generación ya lo hizo (y seguirá con los demás meses) o el ingreso se desactivó o eliminó.
      const { matchedCount } = await this.incomes.updateOne(
        { _id: income._id, active: true, nextMonth: { $lte: month } },
        { $set: { nextMonth: followingMonth(month) } },
      );
      if (matchedCount === 0) break;
    }
    if (created.length > 0) await this.followCategory(income, created);
    return created;
  }

  /** La transacción del mes, o `null` si ya existe (otra generación, o una a la que se le cortó la escritura del aviso). */
  private async createTransaction(income: RecurringIncomeDocument, month: string): Promise<TransactionDocument | null> {
    try {
      return await this.transactions.create({
        userId: income.userId,
        type: TransactionType.INCOME,
        amount: income.amount,
        date: toDate(effectiveDate(month, income.dayOfMonth)),
        categoryId: income.categoryId,
        paymentMethod: income.paymentMethod,
        description: income.description,
        flowType: FlowType.REGULAR,
        recurringIncomeId: income._id,
        recurringMonth: month,
      });
    } catch (error) {
      if (isDuplicateKey(error)) return null;
      throw error;
    }
  }

  /**
   * Si la categoría del ingreso cambió mientras se generaba (se eliminó, y `CategoriesService.remove()` pasó primero el
   * ingreso a «Otros ingresos» y después las transacciones), las recién creadas con la categoría vieja la siguen: así
   * ninguna queda apuntando a una categoría que ya no existe.
   */
  private async followCategory(income: RecurringIncomeDocument, created: TransactionDocument[]): Promise<void> {
    const current = await this.incomes.findOne({ _id: income._id });
    if (!current || String(current.categoryId) === String(income.categoryId)) return;
    await this.transactions.updateMany(
      { _id: { $in: created.map((t) => t._id) }, categoryId: income.categoryId },
      { $set: { categoryId: current.categoryId } },
    );
    for (const transaction of created) transaction.categoryId = current.categoryId;
  }

  private ownedFilter(userId: string, id: string) {
    return { _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) };
  }

  private async findOwned(userId: string, id: string) {
    const income = await this.incomes.findOne(this.ownedFilter(userId, id));
    if (!income) throw notFound();
    return income;
  }

  /** La categoría, si el usuario puede usarla (general o suya; 404 si no) y es de ingresos (400 si es de egresos). */
  private async findIncomeCategory(userId: string, id: string) {
    const category = await this.categories.findAvailable(userId, id);
    if (!category) {
      throw withCode(
        'CATEGORY_NOT_FOUND',
        // Stryker disable next-line StringLiteral: el texto del 404 no es parte del contrato.
        new NotFoundException('Categoría no encontrada'),
      );
    }
    if (category.type !== TransactionType.INCOME) {
      throw new BadRequestException(['categoryId debe ser una categoría de ingresos']);
    }
    return category;
  }
}
