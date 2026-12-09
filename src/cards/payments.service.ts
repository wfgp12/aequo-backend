import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { dayInZone } from '../common/time-zone.js';
import { FlowType, TransactionType } from '../transactions/transaction.enums.js';
import { Transaction, type TransactionDocument } from '../transactions/transaction.schema.js';
import { type CreatePaymentDto, PAYMENT_DESCRIPTION, DEFAULT_PAYMENT_METHOD } from './dto/create-payment.dto.js';
import type { ListPaymentsQueryDto } from './dto/list-payments-query.dto.js';
import type { PaymentComparisonDto, RegisteredPaymentResponseDto, PaymentResponseDto } from './dto/payment-response.dto.js';
import { toDate } from './dates.js';
import { CardsService } from './cards.service.js';
import { withCode } from '../common/error-catalog.js';

const MESSAGES = { paymentNotFound: 'Pago no encontrado' };

/** Lo que el cliente puede ver de un pago: sin usuario, `_id`, `__v`, tipo, monto ni clasificación. */
export function toPaymentResponse(payment: TransactionDocument): PaymentResponseDto {
  return {
    id: payment.id,
    cardId: String(payment.cardId),
    value: payment.amount,
    date: payment.date.toISOString().slice(0, 10),
    paymentMethod: payment.paymentMethod,
    description: payment.description,
    createdAt: payment.createdAt.toISOString(),
  };
}

/**
 * Pagos de una tarjeta (RF-32). Un pago **es** una transacción de egreso `CARD_PAYMENT` con el `cardId` y sin
 * categoría (ADR-014): afecta el balance del mes de su fecha y no el gasto por categoría. No hay colección propia.
 * La escritura es una sola, así que no hay nada que compensar si falla; y una vez hecha, la petición ya no responde
 * error (liberaría la clave de idempotencia y el reintento duplicaría el pago).
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
    @Inject(CardsService) private readonly cards: CardsService,
  ) {}

  /**
   * Registra un pago en una tarjeta propia y lo compara con el total estimado del mes de su fecha. La comparación
   * reutiliza la proyección (no se calcula otra vez) y ya incluye el pago nuevo.
   */
  async register(
    userId: string,
    cardId: string,
    dto: CreatePaymentDto,
    zone: string,
  ): Promise<RegisteredPaymentResponseDto> {
    const card = await this.cards.getOwned(userId, cardId);
    // Sin categoría ni deuda (valores por defecto null): el pago no cuenta por categoría.
    const payment = await this.transactions.create({
      userId: card.userId,
      type: TransactionType.EXPENSE,
      amount: dto.value,
      date: toDate(dto.date ?? dayInZone(new Date(), zone)),
      paymentMethod: dto.paymentMethod ?? DEFAULT_PAYMENT_METHOD,
      description: dto.description ?? PAYMENT_DESCRIPTION,
      flowType: FlowType.CARD_PAYMENT,
      cardId: card._id,
    });
    const month = payment.date.toISOString().slice(0, 7);
    return { ...toPaymentResponse(payment), comparison: await this.compare(userId, cardId, month, zone) };
  }

  /** Lo pagado frente al estimado del mes, con el pago ya guardado: si falla, se registra el error y va `null`. */
  private async compare(
    userId: string,
    cardId: string,
    month: string,
    zone: string,
  ): Promise<PaymentComparisonDto | null> {
    try {
      const {
        total: estimated,
        paid,
        difference,
      } = await this.cards.projectPayments(userId, cardId, { month }, zone);
      return { month, estimated, paid, difference };
    } catch (error) {
      this.logger.error(error);
      return null;
    }
  }

  /** Los pagos de una tarjeta propia, el más reciente primero, con filtro opcional por el mes de su fecha. */
  async list(userId: string, cardId: string, { month }: ListPaymentsQueryDto): Promise<PaymentResponseDto[]> {
    const card = await this.cards.getOwned(userId, cardId);
    return (await this.cards.paymentsOf(card, month)).map(toPaymentResponse);
  }

  /** Elimina un pago propio de esa tarjeta; una transacción que no es un pago suyo da 404 y no se toca. */
  async remove(userId: string, cardId: string, id: string): Promise<void> {
    const card = await this.cards.getOwned(userId, cardId);
    const deleted = await this.transactions.findOneAndDelete({
      _id: new Types.ObjectId(id),
      userId: card.userId,
      cardId: card._id,
      flowType: FlowType.CARD_PAYMENT,
    });
    if (!deleted) throw withCode('CARD_PAYMENT_NOT_FOUND', new NotFoundException(MESSAGES.paymentNotFound));
  }
}
