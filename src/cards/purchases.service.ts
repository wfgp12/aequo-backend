import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { runReleasingExpense } from '../budgets/expense-release.js';
import { FixedObligation } from '../budgets/fixed-obligation.schema.js';
import { CategoriesService } from '../categories/categories.service.js';
import { dayInZone } from '../common/time-zone.js';
import { FlowType, PaymentMethod, TransactionType } from '../transactions/transaction.enums.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { PurchaseType } from './credit-purchase.enums.js';
import { CreditPurchase, type CreditPurchaseDocument } from './credit-purchase.schema.js';
import { calculateInstallment, calculateLastPaymentMonth } from './credit-installment.js';
import type { UpdatePurchaseDto } from './dto/update-purchase.dto.js';
import type { PurchaseResponseDto } from './dto/purchase-response.dto.js';
import { type CreateCashAdvanceDto, CASH_ADVANCE_DESCRIPTION } from './dto/create-cash-advance.dto.js';
import type { CreatePurchaseDto } from './dto/create-purchase.dto.js';
import type { ListPurchasesQueryDto } from './dto/list-purchases-query.dto.js';
import type { InstallmentPreviewQueryDto } from './dto/installment-preview-query.dto.js';
import type { InstallmentPreviewResponseDto } from './dto/installment-preview-response.dto.js';
import { toDate, monthRange } from './dates.js';
import type { CardDocument } from './card.schema.js';
import { CardsService } from './cards.service.js';
import { validateBody } from './validate-body.js';
import { withCode } from '../common/error-catalog.js';

const MESSAGES = {
  purchaseNotFound: 'Compra no encontrada',
  categoryNotFound: 'Categoría no encontrada',
};

/**
 * Lo que el cliente puede ver de una compra o un avance: sin usuario, `_id` ni `__v`, y con la cuota y el mes del
 * último pago calculados aquí, con precisión completa (RNF-11), porque no se guardan.
 */
export function toPurchaseResponse(purchase: CreditPurchaseDocument): PurchaseResponseDto {
  return {
    id: purchase.id,
    cardId: String(purchase.cardId),
    categoryId: String(purchase.categoryId),
    type: purchase.type,
    description: purchase.description,
    value: purchase.value,
    installments: purchase.installments,
    date: purchase.date.toISOString().slice(0, 10),
    firstPayment: purchase.firstPayment.toISOString().slice(0, 7),
    lastPaymentMonth: calculateLastPaymentMonth(purchase.firstPayment, purchase.installments).toISOString().slice(0, 7),
    appliedEffectiveAnnualRate: purchase.appliedEffectiveAnnualRate,
    interestFreeSingleInstallment: purchase.interestFreeSingleInstallment,
    installment: calculateInstallment(purchase),
    createdAt: purchase.createdAt.toISOString(),
    updatedAt: purchase.updatedAt.toISOString(),
  };
}

/** Lo que de una edición de avance cambia también en su transacción de dinero recibido. */
function transactionChanges(cashAdvance: CreditPurchaseDocument, sent: UpdatePurchaseDto) {
  return {
    ...(sent.description === undefined ? {} : { description: cashAdvance.description }),
    ...(sent.value === undefined ? {} : { amount: cashAdvance.value }),
    ...(sent.date === undefined ? {} : { date: cashAdvance.date }),
  };
}

/**
 * Los datos que comparten compras y avances. La tasa y la bandera salen de la tarjeta, nunca del cliente; sin
 * `date` es hoy en la zona del cliente. `firstPayment` llega como mes o fecha: el esquema lo lleva al día 1 del mes.
 */
function purchaseData(card: CardDocument, dto: CreateCashAdvanceDto, zone: string) {
  return {
    userId: card.userId,
    cardId: card._id,
    value: dto.value,
    installments: dto.installments,
    date: toDate(dto.date ?? dayInZone(new Date(), zone)),
    firstPayment: new Date(dto.firstPayment),
    appliedEffectiveAnnualRate: card.effectiveAnnualRate,
    interestFreeSingleInstallment: card.interestFreeSingleInstallment,
  };
}

/**
 * Compras a cuotas y avances en efectivo de una tarjeta. La compra no es una transacción (ADR-014); el avance sí
 * genera una de dinero recibido. La atomicidad entre ambas es por compensación: si falla la segunda escritura se
 * deshace la primera y el error sube (un corte del proceso entre las dos no queda cubierto; haría falta una
 * transacción de MongoDB, que pide un conjunto de réplicas).
 */
@Injectable()
export class PurchasesService {
  constructor(
    @InjectModel(CreditPurchase.name) private readonly purchases: Model<CreditPurchase>,
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
    @InjectModel(FixedObligation.name) private readonly obligations: Model<FixedObligation>,
    @Inject(CardsService) private readonly cards: CardsService,
    @Inject(CategoriesService) private readonly categories: CategoriesService,
  ) {}

  /** Registra una compra en una tarjeta propia. Copia la tasa y la bandera de la tarjeta: cambiarlas después no la recalcula. */
  async registerPurchase(userId: string, cardId: string, dto: CreatePurchaseDto, zone: string) {
    const card = await this.cards.getOwned(userId, cardId);
    const category = await this.expenseCategory(userId, dto.categoryId);
    const purchase = await this.purchases.create({
      ...purchaseData(card, dto, zone),
      type: PurchaseType.PURCHASE,
      description: dto.description,
      categoryId: category._id,
    });
    return toPurchaseResponse(purchase);
  }

  /**
   * Registra un avance: la compra diferida (en la categoría general de respaldo de egresos) y su transacción de
   * dinero recibido (ADR-014). La transacción va primero para guardar su id en el avance; si falla el avance, se borra.
   */
  async registerCashAdvance(userId: string, cardId: string, dto: CreateCashAdvanceDto, zone: string) {
    const card = await this.cards.getOwned(userId, cardId);
    const fallback = await this.categories.findFallback(TransactionType.EXPENSE);
    const data = purchaseData(card, dto, zone);
    const description = dto.description ?? CASH_ADVANCE_DESCRIPTION;
    // Sin categoría ni deuda (valores por defecto null): no es ingreso propio ni cuenta por categoría.
    const transaction = await this.transactions.create({
      userId: card.userId,
      type: TransactionType.INCOME,
      amount: dto.value,
      date: data.date,
      paymentMethod: PaymentMethod.CASH,
      description,
      flowType: FlowType.BORROWED_MONEY,
      cardId: card._id,
    });
    try {
      const cashAdvance = await this.purchases.create({
        ...data,
        type: PurchaseType.CASH_ADVANCE,
        description,
        categoryId: fallback._id,
        transactionId: transaction._id,
      });
      return toPurchaseResponse(cashAdvance);
    } catch (error) {
      await this.transactions.deleteOne({ _id: transaction._id });
      throw error;
    }
  }

  /** Las compras y avances de una tarjeta propia, lo más reciente primero, con filtros opcionales por tipo y mes. */
  async list(userId: string, cardId: string, { type, month }: ListPurchasesQueryDto) {
    const card = await this.cards.getOwned(userId, cardId);
    const purchases = await this.purchases
      .find({
        userId: card.userId,
        cardId: card._id,
        ...(type ? { type } : {}),
        ...(month ? { date: monthRange(month) } : {}),
      })
      .sort({ date: -1, createdAt: -1, _id: -1 });
    return purchases.map(toPurchaseResponse);
  }

  /**
   * La cuota y el mes del último pago de una compra o avance que aún no se guarda, con la tasa y la bandera actuales
   * de la tarjeta (las que copiaría al guardarse). Solo lee la tarjeta: no escribe ni guarda nada en caché.
   */
  async preview(
    userId: string,
    cardId: string,
    { value, installments, firstPayment }: InstallmentPreviewQueryDto,
  ): Promise<InstallmentPreviewResponseDto> {
    const card = await this.cards.getOwned(userId, cardId);
    const purchase = { value: Number(value), installments: Number(installments) };
    const { effectiveAnnualRate: appliedEffectiveAnnualRate, interestFreeSingleInstallment } = card;
    return {
      installment: calculateInstallment({ ...purchase, appliedEffectiveAnnualRate, interestFreeSingleInstallment }),
      lastPaymentMonth: calculateLastPaymentMonth(new Date(firstPayment), purchase.installments).toISOString().slice(0, 7),
      appliedEffectiveAnnualRate,
      interestFreeSingleInstallment,
    };
  }

  async get(userId: string, cardId: string, id: string) {
    return toPurchaseResponse(await this.getOwned(userId, cardId, id));
  }

  /**
   * Edita una compra o un avance propio; solo cambia lo que llega. Nunca vuelve a copiar la tasa ni la bandera de la
   * tarjeta (la cuota se recalcula con las de la compra). En un avance, `description`, `value` y `date` se
   * reflejan también en su transacción; la categoría de un avance no se edita.
   */
  async update(userId: string, cardId: string, id: string, dto: UpdatePurchaseDto) {
    const sent = validateBody(dto) as UpdatePurchaseDto;
    const purchase = await this.getOwned(userId, cardId, id);
    const { categoryId, date, firstPayment, ...direct } = sent;
    if (categoryId !== undefined) {
      if (purchase.type === PurchaseType.CASH_ADVANCE) {
        throw new BadRequestException(['categoryId no se puede editar en un avance: la fija el servidor']);
      }
      purchase.categoryId = (await this.expenseCategory(userId, categoryId))._id;
    }
    Object.assign(purchase, direct);
    if (date !== undefined) purchase.date = toDate(date);
    if (firstPayment !== undefined) purchase.firstPayment = new Date(firstPayment);
    await this.persist(purchase, sent);
    return toPurchaseResponse(purchase);
  }

  /**
   * Elimina una compra o un avance propio; el avance se lleva su transacción de dinero recibido (y solo esa). Si la compra
   * pagaba una obligación fija, esta vuelve a pendiente (D17).
   */
  async remove(userId: string, cardId: string, id: string): Promise<void> {
    const purchase = await this.getOwned(userId, cardId, id);
    if (!purchase.transactionId) {
      await runReleasingExpense(this.obligations, userId, { purchaseId: purchase._id }, () =>
        this.purchases.deleteOne({ _id: purchase._id }),
      );
      return;
    }
    const transaction = await this.transactions.findOneAndDelete({
      _id: purchase.transactionId,
      userId: purchase.userId,
    });
    try {
      await this.purchases.deleteOne({ _id: purchase._id });
    } catch (error) {
      // Se recrea con el mismo _id para que el avance siga apuntando a ella.
      if (transaction) await this.transactions.create(transaction.toObject());
      throw error;
    }
  }

  /** Guarda la compra; si es un avance con cambios en su transacción, la actualiza antes y la restaura si falla el guardado. */
  private async persist(purchase: CreditPurchaseDocument, sent: UpdatePurchaseDto): Promise<void> {
    const changes = purchase.transactionId ? transactionChanges(purchase, sent) : {};
    if (Object.keys(changes).length === 0) {
      await purchase.save();
      return;
    }
    const before = await this.transactions.findOneAndUpdate(
      { _id: purchase.transactionId, userId: purchase.userId },
      changes,
    );
    try {
      await purchase.save();
    } catch (error) {
      if (before) {
        await this.transactions.updateOne(
          { _id: before._id },
          { description: before.description, amount: before.amount, date: before.date },
        );
      }
      throw error;
    }
  }

  /** La categoría de la compra: general o del usuario (404 si no) y de egresos (400 si es de ingresos). */
  private async expenseCategory(userId: string, id: string) {
    const category = await this.categories.findAvailable(userId, id);
    if (!category) throw withCode('CATEGORY_NOT_FOUND', new NotFoundException(MESSAGES.categoryNotFound));
    if (category.type !== TransactionType.EXPENSE) {
      throw new BadRequestException(['categoryId debe ser una categoría de egresos: una compra es un gasto']);
    }
    return category;
  }

  /** La compra solo si es del usuario y de la tarjeta de la ruta; si no, 404 (de la tarjeta primero, luego de la compra). */
  private async getOwned(userId: string, cardId: string, id: string) {
    const card = await this.cards.getOwned(userId, cardId);
    const purchase = await this.purchases.findOne({
      _id: new Types.ObjectId(id),
      cardId: card._id,
      userId: card.userId,
    });
    if (!purchase) throw withCode('PURCHASE_NOT_FOUND', new NotFoundException(MESSAGES.purchaseNotFound));
    return purchase;
  }
}
