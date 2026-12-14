import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { toDate } from '../cards/dates.js';
import { PurchaseType } from '../cards/credit-purchase.enums.js';
import { CreditPurchase } from '../cards/credit-purchase.schema.js';
import { validateBody } from '../cards/validate-body.js';
import { CategoriesService } from '../categories/categories.service.js';
import { withCode } from '../common/error-catalog.js';
import {
  FlowType,
  TransactionType,
} from '../transactions/transaction.enums.js';
import { Transaction } from '../transactions/transaction.schema.js';
import {
  alreadyPaid,
  expenseInUse,
  findExpenseCategory,
  isDuplicateKey,
  obligationNotFound,
} from './budget-errors.js';
import type { CreateObligationDto } from './dto/create-obligation.dto.js';
import type {
  ObligationResponseDto,
  ObligationPaymentDto,
} from './dto/obligation-response.dto.js';
import type {
  ObligationExpenseDto,
  PayObligationDto,
} from './dto/pay-obligation.dto.js';
import type { UpdateObligationDto } from './dto/update-obligation.dto.js';
import { type Expense, PENDING } from './expense-release.js';
import {
  FixedObligation,
  type FixedObligationDocument,
} from './fixed-obligation.schema.js';
import { periodText, toPeriod } from './period.js';

/** Lo que el cliente puede ver de una obligación; `payment` sale del egreso asociado y no se guarda. */
export function toObligationResponse(
  obligation: FixedObligationDocument,
  payment: ObligationPaymentDto | null,
): ObligationResponseDto {
  return {
    id: obligation.id,
    categoryId: String(obligation.categoryId),
    period: periodText(obligation.period),
    description: obligation.description,
    budgetedAmount: obligation.budgetedAmount,
    paid: obligation.paid,
    transactionId: obligation.transactionId
      ? String(obligation.transactionId)
      : null,
    purchaseId: obligation.purchaseId ? String(obligation.purchaseId) : null,
    payment,
    createdAt: obligation.createdAt.toISOString(),
    updatedAt: obligation.updatedAt.toISOString(),
  };
}

const day = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Obligaciones fijas del mes (RF-40). Pagada o pendiente lo decide solo este servicio: el validador del esquema no
 * protege las actualizaciones por consulta (`findOneAndUpdate`, `updateOne`), así que cada cambio de estado es una
 * escritura condicionada al estado esperado y comprueba después que el egreso siga siendo válido.
 */
@Injectable()
export class ObligationsService {
  private readonly logger = new Logger(ObligationsService.name);

  constructor(
    @InjectModel(FixedObligation.name)
    private readonly obligations: Model<FixedObligation>,
    @InjectModel(Transaction.name)
    private readonly transactions: Model<Transaction>,
    @InjectModel(CreditPurchase.name)
    private readonly purchases: Model<CreditPurchase>,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  /** Registra una obligación pendiente. No crea ningún egreso. */
  async create(
    userId: string,
    dto: CreateObligationDto,
  ): Promise<ObligationResponseDto> {
    const category = await findExpenseCategory(
      this.categories,
      userId,
      dto.categoryId,
    );
    const obligation = await this.obligations.create({
      userId: new Types.ObjectId(userId),
      categoryId: category._id,
      period: toPeriod(dto.period),
      description: dto.description,
      budgetedAmount: dto.budgetedAmount,
    });
    return toObligationResponse(obligation, null);
  }

  /** Las obligaciones del usuario en un mes, la más antigua primero, con el resumen del egreso de las pagadas. */
  async list(
    userId: string,
    period: string,
  ): Promise<{ items: ObligationResponseDto[] }> {
    const obligations = await this.obligations
      .find({ userId: new Types.ObjectId(userId), period: toPeriod(period) })
      .sort({ createdAt: 1, _id: 1 });
    return { items: await this.present(userId, obligations) };
  }

  /**
   * Edita una obligación, también si está pagada (D19): solo cambia lo que llega y no toca el egreso. Es una
   * actualización de esos campos y no un guardado del documento, para no pisar un pago que llegue entretanto.
   */
  async update(
    userId: string,
    id: string,
    dto: UpdateObligationDto,
  ): Promise<ObligationResponseDto> {
    const { categoryId, period, ...direct } = validateBody(
      dto,
    ) as UpdateObligationDto;
    const changes: Partial<FixedObligation> = { ...direct };
    if (categoryId !== undefined) {
      changes.categoryId = (
        await findExpenseCategory(this.categories, userId, categoryId)
      )._id;
    }
    if (period !== undefined) changes.period = toPeriod(period);
    const obligation = await this.obligations.findOneAndUpdate(
      this.ownedFilter(userId, id),
      { $set: changes },
      { returnDocument: 'after' },
    );
    if (!obligation) throw obligationNotFound();
    return (await this.present(userId, [obligation]))[0];
  }

  /** Elimina una obligación, también pagada (D19): el egreso que la pagó se conserva. */
  async remove(userId: string, id: string): Promise<void> {
    const { deletedCount } = await this.obligations.deleteOne(
      this.ownedFilter(userId, id),
    );
    if (deletedCount === 0) throw obligationNotFound();
  }

  /**
   * Marca la obligación como pagada con un egreso existente (`transactionId`), una compra con tarjeta (`purchaseId`) o
   * uno que se crea ahora (`expense`, D14). Orden de los errores (D24): cuerpo, obligación, ya pagada y, al final, los
   * del egreso. Si algo falla después de crear el egreso, se borra: nunca queda uno suelto.
   */
  async pay(
    userId: string,
    id: string,
    dto: PayObligationDto,
  ): Promise<ObligationResponseDto> {
    if (
      [dto.transactionId, dto.purchaseId, dto.expense].filter(
        (option) => option !== undefined,
      ).length !== 1
    ) {
      throw new BadRequestException([
        'Envía exactamente una de estas opciones: transactionId, purchaseId o expense',
      ]);
    }
    const obligation = await this.findOwned(userId, id);
    if (obligation.paid) throw alreadyPaid();
    const expense = await this.resolveExpense(userId, obligation, dto);
    try {
      return await this.markPaid(userId, obligation, expense);
    } catch (error) {
      if (dto.expense && 'transactionId' in expense) {
        await this.transactions
          .deleteOne({ _id: expense.transactionId })
          .catch((cleanupError: unknown) =>
            this.logger.error(
              `No se pudo eliminar el egreso ${expense.transactionId} creado al pagar la obligación ${id}`,
              cleanupError instanceof Error ? cleanupError.stack : cleanupError,
            ),
          );
      }
      throw error;
    }
  }

  /** Deshace el pago (D18): vuelve a pendiente y conserva el egreso. Sobre una pendiente no cambia nada. */
  async undoPayment(userId: string, id: string): Promise<void> {
    const { matchedCount } = await this.obligations.updateOne(
      this.ownedFilter(userId, id),
      { $set: PENDING },
    );
    if (matchedCount === 0) throw obligationNotFound();
  }

  private ownedFilter(userId: string, id: string) {
    return { _id: new Types.ObjectId(id), userId: new Types.ObjectId(userId) };
  }

  private async findOwned(userId: string, id: string) {
    const obligation = await this.obligations.findOne(
      this.ownedFilter(userId, id),
    );
    if (!obligation) throw obligationNotFound();
    return obligation;
  }

  /** El egreso con el que se paga: el enviado, validado, o el que se crea ahora con la categoría de la obligación. */
  private async resolveExpense(
    userId: string,
    obligation: FixedObligationDocument,
    { expense, transactionId, purchaseId }: PayObligationDto,
  ): Promise<Expense> {
    if (expense)
      return {
        transactionId: (await this.createExpense(obligation, expense))._id,
      };
    const reference = new Types.ObjectId(transactionId ?? purchaseId);
    const resolved: Expense = transactionId
      ? { transactionId: reference }
      : { purchaseId: reference };
    await this.summaryOf(userId, resolved);
    return resolved;
  }

  private createExpense(
    obligation: FixedObligationDocument,
    expense: ObligationExpenseDto,
  ) {
    return this.transactions.create({
      userId: obligation.userId,
      type: TransactionType.EXPENSE,
      amount: expense.amount,
      date: toDate(expense.date),
      categoryId: obligation.categoryId,
      paymentMethod: expense.paymentMethod,
      description: expense.description?.trim() || obligation.description,
      flowType: FlowType.REGULAR,
    });
  }

  /**
   * Escribe el pago solo si la obligación sigue pendiente y comprueba después que el egreso exista aún (otra petición
   * pudo eliminarlo, o pasarlo a ingreso, entre la lectura y la escritura): si no, la devuelve a pendiente.
   */
  private async markPaid(
    userId: string,
    obligation: FixedObligationDocument,
    expense: Expense,
  ) {
    const claimed = await this.claim(userId, obligation._id, expense);
    try {
      return toObligationResponse(
        claimed,
        await this.summaryOf(userId, expense),
      );
    } catch (error) {
      // Si la devolución a pendiente también falla, solo se registra: al cliente le llega el error real.
      await this.obligations
        .updateOne(
          { _id: claimed._id, userId: claimed.userId, ...expense },
          { $set: PENDING },
        )
        .catch((restoreError: unknown) =>
          this.logger.error(
            `No se pudo devolver a pendiente la obligación ${String(claimed._id)}`,
            restoreError instanceof Error ? restoreError.stack : restoreError,
          ),
        );
      throw error;
    }
  }

  /** Cada egreso paga como máximo una obligación: lo garantiza el índice único, cuyo error de clave duplicada es un 409. */
  private async claim(userId: string, id: Types.ObjectId, expense: Expense) {
    const filter = { _id: id, userId: new Types.ObjectId(userId), paid: false };
    const update = { $set: { ...PENDING, paid: true, ...expense } };
    const claimed = await this.obligations
      .findOneAndUpdate(filter, update, { returnDocument: 'after' })
      .catch((error: unknown) => {
        throw isDuplicateKey(error) ? expenseInUse() : error;
      });
    if (claimed) return claimed;
    // Otra petición se adelantó: ya la pagó o la eliminó.
    throw (await this.obligations.exists({ _id: id, userId: filter.userId }))
      ? alreadyPaid()
      : obligationNotFound();
  }

  /** El resumen del egreso, si existe, es del usuario y sirve para pagar (D16); 404 si no existe y 400 si no sirve. */
  private async summaryOf(
    userId: string,
    expense: Expense,
  ): Promise<ObligationPaymentDto> {
    const owner = new Types.ObjectId(userId);
    if ('transactionId' in expense) {
      const transaction = await this.transactions.findOne({
        _id: expense.transactionId,
        userId: owner,
      });
      if (!transaction)
        throw withCode(
          'TRANSACTION_NOT_FOUND',
          // Stryker disable next-line StringLiteral: el texto del 404 no es parte del contrato; se fijan code y action.
          new NotFoundException('Transacción no encontrada'),
        );
      if (
        transaction.type !== TransactionType.EXPENSE ||
        transaction.flowType !== FlowType.REGULAR
      ) {
        throw new BadRequestException([
          'transactionId debe ser un egreso ordinario: no sirven ingresos, pagos de tarjeta ni abonos a deudas',
        ]);
      }
      return {
        amount: transaction.amount,
        date: day(transaction.date),
        cardId: null,
      };
    }
    const purchase = await this.purchases.findOne({
      _id: expense.purchaseId,
      userId: owner,
    });
    if (!purchase)
      throw withCode(
        'PURCHASE_NOT_FOUND',
        // Stryker disable next-line StringLiteral: el texto del 404 no es parte del contrato; se fijan code y action.
        new NotFoundException('Compra no encontrada'),
      );
    if (purchase.type !== PurchaseType.PURCHASE) {
      throw new BadRequestException([
        'purchaseId debe ser una compra: un avance en efectivo no sirve para pagar',
      ]);
    }
    return {
      amount: purchase.value,
      date: day(purchase.date),
      cardId: String(purchase.cardId),
    };
  }

  /** Las respuestas de varias obligaciones, con el resumen del egreso de las pagadas leído en una sola consulta por tipo. */
  private async present(
    userId: string,
    obligations: FixedObligationDocument[],
  ): Promise<ObligationResponseDto[]> {
    const idsOf = (key: 'transactionId' | 'purchaseId') =>
      obligations.flatMap((obligation) =>
        obligation[key] ? [obligation[key]] : [],
      );
    const owner = new Types.ObjectId(userId);
    const [transactions, purchases] = await Promise.all([
      this.transactions.find({
        _id: { $in: idsOf('transactionId') },
        userId: owner,
      }),
      this.purchases.find({ _id: { $in: idsOf('purchaseId') }, userId: owner }),
    ]);
    const payments = new Map<string, ObligationPaymentDto>();
    for (const transaction of transactions) {
      payments.set(String(transaction._id), {
        amount: transaction.amount,
        date: day(transaction.date),
        cardId: null,
      });
    }
    for (const purchase of purchases) {
      payments.set(String(purchase._id), {
        amount: purchase.value,
        date: day(purchase.date),
        cardId: String(purchase.cardId),
      });
    }
    return obligations.map((obligation) => {
      const expenseId = obligation.transactionId ?? obligation.purchaseId;
      return toObligationResponse(
        obligation,
        (expenseId && payments.get(String(expenseId))) || null,
      );
    });
  }
}
