import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { type Model, Types } from 'mongoose';
import { dayInZone } from '../common/time-zone.js';
import { FlowType } from '../transactions/transaction.enums.js';
import { Transaction } from '../transactions/transaction.schema.js';
import type { UpdateChargeDto } from './dto/update-charge.dto.js';
import type { UpdateCardDto } from './dto/update-card.dto.js';
import type { ChargeResponseDto } from './dto/charge-response.dto.js';
import type { CreateChargeDto } from './dto/create-charge.dto.js';
import type { CreateCardDto } from './dto/create-card.dto.js';
import type { ListChargesQueryDto } from './dto/list-charges-query.dto.js';
import type { ProjectionQueryDto } from './dto/projection-query.dto.js';
import type { ProjectionResponseDto } from './dto/projection-response.dto.js';
import type { CardResponseDto } from './dto/card-response.dto.js';
import { RecurringCharge, type RecurringChargeDocument } from './recurring-charge.schema.js';
import { CreditPurchase } from './credit-purchase.schema.js';
import { calculateInstallmentDetails } from './installment-details.js';
import { monthRange } from './dates.js';
import { calculateProjection } from './card-projection.js';
import { Card, type CardDocument } from './card.schema.js';
import { validateBody } from './validate-body.js';
import { withCode } from '../common/error-catalog.js';

const MESSAGES = {
  cardNotFound: 'Tarjeta no encontrada',
  chargeNotFound: 'Cargo fijo no encontrado',
  duplicateName: 'Ya existe una tarjeta con ese nombre',
  withPayments: 'No se puede eliminar una tarjeta que ya tiene pagos registrados',
  withPurchases: 'No se puede eliminar una tarjeta que ya tiene compras registradas',
};

/** Lo que el cliente puede ver de una tarjeta: sin usuario, `_id` ni `__v`. */
export function toCardResponse(card: CardDocument): CardResponseDto {
  return {
    id: card.id,
    name: card.name,
    effectiveAnnualRate: card.effectiveAnnualRate,
    interestFreeSingleInstallment: card.interestFreeSingleInstallment,
    createdAt: card.createdAt.toISOString(),
    updatedAt: card.updatedAt.toISOString(),
  };
}

/** Lo que el cliente puede ver de un cargo fijo: sin usuario, `_id` ni `__v`. */
export function toChargeResponse(charge: RecurringChargeDocument): ChargeResponseDto {
  return {
    id: charge.id,
    cardId: String(charge.cardId),
    description: charge.description,
    value: charge.value,
    active: charge.active,
    createdAt: charge.createdAt.toISOString(),
    updatedAt: charge.updatedAt.toISOString(),
  };
}

/** El índice único `{ userId, name }` frena las carreras: su error de clave duplicada (11000) es un 409. */
function asConflict(error: unknown): never {
  if ((error as { code?: number })?.code === 11000)
    throw withCode('CARD_ALREADY_EXISTS', new ConflictException(MESSAGES.duplicateName));
  throw error;
}

@Injectable()
export class CardsService {
  constructor(
    @InjectModel(Card.name) private readonly cards: Model<Card>,
    @InjectModel(RecurringCharge.name) private readonly charges: Model<RecurringCharge>,
    @InjectModel(Transaction.name) private readonly transactions: Model<Transaction>,
    @InjectModel(CreditPurchase.name) private readonly purchases: Model<CreditPurchase>,
  ) {}

  // ------------------------------------------------------------------------------------------------ tarjetas

  /** Crea una tarjeta. El nombre es único por usuario sin distinguir mayúsculas: repetido (incluso simultáneo) es 409. */
  async create(userId: string, dto: CreateCardDto): Promise<CardResponseDto> {
    try {
      const card = await this.cards.create({ userId: new Types.ObjectId(userId), ...dto });
      return toCardResponse(card);
    } catch (error) {
      return asConflict(error);
    }
  }

  /** Las tarjetas del usuario por nombre, sin distinguir mayúsculas (la intercalación hace el orden en la base). */
  async list(userId: string): Promise<CardResponseDto[]> {
    const cards = await this.cards
      .find({ userId: new Types.ObjectId(userId) })
      .collation({ locale: 'es', strength: 2 })
      .sort({ name: 1 });
    return cards.map(toCardResponse);
  }

  async get(userId: string, id: string): Promise<CardResponseDto> {
    return toCardResponse(await this.getOwned(userId, id));
  }

  /**
   * Edita una tarjeta propia; solo cambia lo que llega. Aquí se cambia también la tasa (RF-25): no toca nada más, las
   * compras ya registradas llevan copiada la suya. Un nombre repetido, también por carrera, es 409 y no cambia nada.
   */
  async update(userId: string, id: string, dto: UpdateCardDto): Promise<CardResponseDto> {
    const changes = validateBody(dto);
    const card = await this.getOwned(userId, id);
    Object.assign(card, changes);
    try {
      await card.save();
    } catch (error) {
      return asConflict(error);
    }
    return toCardResponse(card);
  }

  /**
   * Elimina una tarjeta propia y, en cascada, sus cargos fijos. Con compras o avances no se elimina nada (se
   * comprueba antes que los pagos: un avance tiene una transacción con su `cardId` y pasaría por «pago»). Con
   * pagos registrados (transacciones con su `cardId`) tampoco: borrarla dejaría pagos que cuentan en el balance
   * apuntando a una tarjeta inexistente.
   */
  async remove(userId: string, id: string): Promise<void> {
    const card = await this.getOwned(userId, id);
    if (await this.purchases.exists({ cardId: card._id }))
      throw withCode('CARD_HAS_PURCHASES', new ConflictException(MESSAGES.withPurchases));
    const withPayments = await this.transactions.exists({
      userId: new Types.ObjectId(userId),
      cardId: card._id,
    });
    if (withPayments) throw withCode('CARD_HAS_PAYMENTS', new ConflictException(MESSAGES.withPayments));
    await this.cards.deleteOne({ _id: card._id });
    await this.charges.deleteMany({ cardId: card._id });
  }

  // ------------------------------------------------------------------------------------------- proyección

  /**
   * Total del mes, saldo pendiente y proyección de una tarjeta propia (RF-30, RF-31), más lo pagado en el mes de
   * referencia y su diferencia con el total (RF-32). El cálculo es de `calculateProjection`; los pagos no lo alteran.
   * `details` desglosa por compra las cuotas del mes de referencia con esas mismas compras (`calculateInstallmentDetails`).
   * Sin `month`, el de referencia es el actual en la zona del cliente.
   */
  async projectPayments(
    userId: string,
    cardId: string,
    { month }: ProjectionQueryDto,
    zone: string,
  ): Promise<ProjectionResponseDto> {
    const card = await this.getOwned(userId, cardId);
    const filter = { userId: card.userId, cardId: card._id };
    const reference = month ?? dayInZone(new Date(), zone).slice(0, 7);
    const [purchases, charges, payments] = await Promise.all([
      this.purchases.find(filter),
      this.charges.find(filter),
      this.paymentsOf(card, reference),
    ]);
    const projection = calculateProjection({ month: reference, purchases, charges });
    const paid = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const details = calculateInstallmentDetails({ month: reference, purchases });
    return { cardId: String(card._id), ...projection, details, paid, difference: paid - projection.total };
  }

  /** Los pagos de una tarjeta (transacciones `CARD_PAYMENT`), el más reciente primero; con `month`, solo los de ese mes. */
  paymentsOf(card: CardDocument, month?: string) {
    return this.transactions
      .find({
        userId: card.userId,
        cardId: card._id,
        flowType: FlowType.CARD_PAYMENT,
        ...(month ? { date: monthRange(month) } : {}),
      })
      .sort({ date: -1, createdAt: -1, _id: -1 });
  }

  // -------------------------------------------------------------------------------------------- cargos fijos

  /** Crea un cargo fijo en una tarjeta propia. El dueño sale del JWT y la tarjeta de la ruta. */
  async createCharge(userId: string, cardId: string, dto: CreateChargeDto): Promise<ChargeResponseDto> {
    const card = await this.getOwned(userId, cardId);
    const charge = await this.charges.create({ userId: card.userId, cardId: card._id, ...dto });
    return toChargeResponse(charge);
  }

  /** Los cargos de una tarjeta propia en el orden en que se agregaron, con filtro opcional por `active`. */
  async listCharges(userId: string, cardId: string, { active }: ListChargesQueryDto) {
    const card = await this.getOwned(userId, cardId);
    const charges = await this.charges
      .find({ userId: card.userId, cardId: card._id, ...(active ? { active: active === 'true' } : {}) })
      .sort({ createdAt: 1 });
    return charges.map(toChargeResponse);
  }

  async getCharge(userId: string, cardId: string, id: string): Promise<ChargeResponseDto> {
    return toChargeResponse(await this.getOwnedCharge(userId, cardId, id));
  }

  /** Edita un cargo propio; solo cambia lo que llega. Activar o desactivar es editar `active`. */
  async updateCharge(
    userId: string,
    cardId: string,
    id: string,
    dto: UpdateChargeDto,
  ): Promise<ChargeResponseDto> {
    const changes = validateBody(dto);
    const charge = await this.getOwnedCharge(userId, cardId, id);
    Object.assign(charge, changes);
    await charge.save();
    return toChargeResponse(charge);
  }

  async removeCharge(userId: string, cardId: string, id: string): Promise<void> {
    const charge = await this.getOwnedCharge(userId, cardId, id);
    await this.charges.deleteOne({ _id: charge._id });
  }

  /** La tarjeta solo si es del usuario: una inexistente y una ajena dan el mismo 404, para no revelar qué ids existen. */
  async getOwned(userId: string, id: string) {
    const card = await this.cards.findOne({
      _id: new Types.ObjectId(id),
      userId: new Types.ObjectId(userId),
    });
    if (!card) throw withCode('CARD_NOT_FOUND', new NotFoundException(MESSAGES.cardNotFound));
    return card;
  }

  /** El cargo solo si es del usuario y de la tarjeta de la ruta; si no, 404 (de la tarjeta primero, luego del cargo). */
  private async getOwnedCharge(userId: string, cardId: string, id: string) {
    const card = await this.getOwned(userId, cardId);
    const charge = await this.charges.findOne({
      _id: new Types.ObjectId(id),
      cardId: card._id,
      userId: card.userId,
    });
    if (!charge) throw withCode('CHARGE_NOT_FOUND', new NotFoundException(MESSAGES.chargeNotFound));
    return charge;
  }
}
