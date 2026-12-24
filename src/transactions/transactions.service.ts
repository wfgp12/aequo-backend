import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import type { CategoryDocument } from '../categories/category.schema.js';
import { CategoriesService, toCategorySummary } from '../categories/categories.service.js';
import { runReleasingExpense } from '../budgets/expense-release.js';
import { FixedObligation } from '../budgets/fixed-obligation.schema.js';
import { CreditPurchase } from '../cards/credit-purchase.schema.js';
import { withCode } from '../common/error-catalog.js';
import { decodeCursor, encodeCursor } from './cursor.js';
import type { CreateTransactionDto } from './dto/create-transaction.dto.js';
import type { LastPaymentMethodResponseDto } from './dto/last-payment-method-response.dto.js';
import { DEFAULT_LIMIT, type ListTransactionsQueryDto } from './dto/list-transactions-query.dto.js';
import type { TransactionResponseDto } from './dto/transaction-response.dto.js';
import type { TransactionsPageResponseDto } from './dto/transactions-page-response.dto.js';
import type { UpdateTransactionDto } from './dto/update-transaction.dto.js';
import { FlowType, PaymentMethod, TransactionType } from './transaction.enums.js';
import { Transaction, type TransactionDocument } from './transaction.schema.js';

/** Las fechas se guardan a medianoche UTC del día indicado, así que un día YYYY-MM-DD se compara tal cual. */
const toDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

/**
 * Lo que el cliente puede ver de una transacción, con su categoría (para mostrar el nombre sin otra petición).
 * La fecha sale como YYYY-MM-DD, sin hora ni zona.
 */
export function toTransactionResponse(
  transaction: TransactionDocument,
  category: CategoryDocument | null,
): TransactionResponseDto {
  return {
    id: transaction.id,
    type: transaction.type,
    amount: transaction.amount,
    date: transaction.date.toISOString().slice(0, 10),
    categoryId: transaction.categoryId?.toString() ?? null,
    category: category ? toCategorySummary(category) : null,
    paymentMethod: transaction.paymentMethod,
    description: transaction.description,
    flowType: transaction.flowType,
    createdAt: transaction.createdAt.toISOString(),
  };
}

@Injectable()
export class TransactionsService {
  constructor(
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
    @InjectModel(FixedObligation.name) private readonly obligations: Model<FixedObligation>,
    @InjectModel(CreditPurchase.name) private readonly purchases: Model<CreditPurchase>,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  /**
   * Con qué pagó el usuario la última vez, según cuándo lo registró (no la fecha del movimiento). Cuentan los movimientos
   * ordinarios no generados por un ingreso recurrente y, en los egresos, las compras con tarjeta; un avance tiene
   * `transactionId` y no cuenta.
   */
  async lastPaymentMethod(userId: string, type: TransactionType): Promise<LastPaymentMethodResponseDto> {
    const owner = new Types.ObjectId(userId);
    // ponytail: ordena por createdAt sin índice propio; son los registros de una persona. Índice {userId, createdAt} si se nota.
    const [transaction, purchase] = await Promise.all([
      this.transactions
        .findOne({ userId: owner, type, flowType: FlowType.REGULAR, recurringIncomeId: null })
        .sort({ createdAt: -1 }),
      type === TransactionType.EXPENSE
        ? this.purchases.findOne({ userId: owner, transactionId: null }).sort({ createdAt: -1 })
        : null,
    ]);
    if (purchase && (!transaction || purchase.createdAt > transaction.createdAt)) {
      return { paymentMethod: PaymentMethod.CREDIT_CARD, cardId: String(purchase.cardId) };
    }
    return { paymentMethod: transaction?.paymentMethod ?? null, cardId: null };
  }

  /**
   * Registra una transacción ordinaria del usuario. La categoría debe existir, ser general o del usuario y ser del
   * mismo tipo que el movimiento. El balance del periodo no se guarda: se calcula al consultarlo, así que crear la
   * transacción ya lo refleja. La fecha se guarda a medianoche UTC del día indicado.
   */
  async create(userId: string, dto: CreateTransactionDto): Promise<TransactionResponseDto> {
    const category = await this.categories.findAvailable(userId, dto.categoryId);
    if (!category || category.type !== dto.type) {
      throw new BadRequestException([
        'categoryId debe ser una categoría general o tuya del mismo tipo que el movimiento',
      ]);
    }
    const transaction = await this.transactions.create({
      userId: new Types.ObjectId(userId),
      type: dto.type,
      amount: dto.amount,
      date: toDate(dto.date),
      categoryId: category._id,
      paymentMethod: dto.paymentMethod,
      description: dto.description ?? '',
      flowType: FlowType.REGULAR,
    });
    return toTransactionResponse(transaction, category);
  }

  /**
   * Edita cualquier campo de una transacción propia, incluido el tipo (RF-08). Solo cambia lo que llega. El resultado
   * debe quedar coherente: la categoría final tiene que existir, ser general o del usuario y ser del tipo final del
   * movimiento; por eso, al cambiar el tipo hay que enviar también una categoría del nuevo tipo.
   */
  async update(userId: string, id: string, dto: UpdateTransactionDto): Promise<TransactionResponseDto> {
    if (Object.values(dto).every((value) => value === undefined)) {
      throw new BadRequestException(['Debes enviar al menos un campo para modificar']);
    }
    const transaction = await this.findOwned(userId, id, 'modificar');
    const type = dto.type ?? transaction.type;
    const category = await this.categories.findAvailable(userId, dto.categoryId ?? String(transaction.categoryId));
    if (!category || category.type !== type) {
      throw new BadRequestException([
        dto.type !== undefined && dto.categoryId === undefined
          ? 'categoryId es obligatorio al cambiar el tipo: envía una categoría del nuevo tipo'
          : 'categoryId debe ser una categoría general o tuya del mismo tipo que el movimiento',
      ]);
    }

    const previousType = transaction.type;
    transaction.type = type;
    transaction.categoryId = category._id;
    if (dto.amount !== undefined) transaction.amount = dto.amount;
    if (dto.date !== undefined) transaction.date = toDate(dto.date);
    if (dto.paymentMethod !== undefined) transaction.paymentMethod = dto.paymentMethod;
    if (dto.description !== undefined) transaction.description = dto.description;
    await this.save(userId, transaction, previousType);
    return toTransactionResponse(transaction, category);
  }

  /**
   * Elimina una transacción propia. El balance y los reportes se calculan al consultarlos, así que ya no la cuentan.
   * Si pagaba una obligación fija, esta vuelve a pendiente (D17).
   */
  async remove(userId: string, id: string): Promise<void> {
    const transaction = await this.findOwned(userId, id, 'eliminar');
    await runReleasingExpense(this.obligations, userId, { transactionId: transaction._id }, () =>
      this.transactions.deleteOne({ _id: transaction._id }),
    );
  }

  /** Guarda la edición; si el egreso pasa a ingreso deja de servir para pagar una obligación, que vuelve a pendiente (D17). */
  private async save(userId: string, transaction: TransactionDocument, previousType: TransactionType): Promise<void> {
    if (previousType === TransactionType.EXPENSE && transaction.type === TransactionType.INCOME) {
      await runReleasingExpense(this.obligations, userId, { transactionId: transaction._id }, () =>
        transaction.save(),
      );
      return;
    }
    await transaction.save();
  }

  /**
   * La transacción solo si es del usuario (404 si no existe o es de otro, sin distinguirlos) y es ordinaria: las que
   * generan los módulos de tarjetas y deudas (pagos, abonos, préstamos y avances) se gestionan desde esos módulos.
   */
  private async findOwned(userId: string, id: string, action: 'modificar' | 'eliminar') {
    const transaction = await this.transactions.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });
    if (!transaction) {
      throw withCode('TRANSACTION_NOT_FOUND', new NotFoundException('Transacción no encontrada'));
    }
    if (transaction.flowType !== FlowType.REGULAR) {
      throw withCode(
        'TRANSACTION_OWNED_BY_OTHER_MODULE',
        new ConflictException(
          `Esta transacción la genera otro módulo (tarjetas o deudas) y no se puede ${action} desde aquí`,
        ),
      );
    }
    return transaction;
  }

  /**
   * Una página de las transacciones del usuario, de la más reciente a la más antigua. La paginación es por cursor
   * (la posición de la última entregada) para que sea estable aunque se registren movimientos mientras se hace scroll.
   * Se pide una más del límite para saber si hay otra página sin hacer un conteo.
   */
  async list(userId: string, query: ListTransactionsQueryDto): Promise<TransactionsPageResponseDto> {
    const { from, to, type, categoryId, paymentMethod, cursor } = query;
    const limit = query.limit ?? DEFAULT_LIMIT;
    if (from && to && from > to) {
      throw new BadRequestException(['from no puede ser posterior a to']);
    }
    const position = cursor ? decodeCursor(cursor) : null;
    if (cursor && !position) {
      throw new BadRequestException(['cursor no es válido: usa el nextCursor de la página anterior']);
    }

    const conditions: Array<Record<string, unknown>> = [{ userId: new Types.ObjectId(userId) }];
    if (type) conditions.push({ type });
    if (categoryId) conditions.push({ categoryId: new Types.ObjectId(categoryId) });
    if (paymentMethod) conditions.push({ paymentMethod });
    if (from) conditions.push({ date: { $gte: toDate(from) } });
    if (to) conditions.push({ date: { $lte: toDate(to) } });
    if (position) {
      conditions.push({
        $or: [
          { date: { $lt: position.date } },
          { date: position.date, _id: { $lt: new Types.ObjectId(position.id) } },
        ],
      });
    }

    const found = await this.transactions
      .find({ $and: conditions })
      .sort({ date: -1, _id: -1 })
      .limit(limit + 1);
    const page = found.slice(0, limit);

    const ids = [...new Set(page.flatMap((t) => (t.categoryId ? [String(t.categoryId)] : [])))];
    const categories = await this.categories.findByIds(ids);
    const last = page.at(-1);
    return {
      items: page.map((t) =>
        toTransactionResponse(t, t.categoryId ? (categories.get(String(t.categoryId)) ?? null) : null),
      ),
      nextCursor: found.length > limit && last ? encodeCursor(last.date, last.id) : null,
    };
  }
}
