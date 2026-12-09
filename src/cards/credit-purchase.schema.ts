import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';
import { firstDayOfMonth } from '../common/first-day-of-month.js';
import { PurchaseType } from './credit-purchase.enums.js';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. Guarda la compra a cuotas y el avance en efectivo (`type`). Todo lo derivado
 * (cuota, interés, saldo, mes del último pago) se calcula, no se guarda (RNF-11). La compra copia la tasa y la
 * bandera de la tarjeta al registrarse, así que editar la tarjeta no recalcula compras anteriores (ADR-014).
 * Relaciones por referencia (ADR-001); que la tarjeta y la categoría existan y sean del usuario lo verifica el servicio.
 */
@Schema({ collection: 'creditpurchases', timestamps: true })
export class CreditPurchase {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: ObjectId, ref: 'Card', required: true })
  cardId: Types.ObjectId;

  @Prop({ type: ObjectId, ref: 'Category', required: true })
  categoryId: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(PurchaseType), required: true, default: PurchaseType.PURCHASE })
  type: PurchaseType;

  @Prop({ type: String, required: [true, 'La descripción de la compra es obligatoria'], trim: true, maxlength: 200 })
  description: string;

  /** Valor total en pesos, sin redondear. */
  @Prop({
    type: Number,
    required: true,
    validate: { validator: (value: number) => value > 0, message: 'El valor de la compra debe ser mayor que cero' },
  })
  value: number;

  @Prop({
    type: Number,
    required: true,
    min: 1,
    max: 60,
    validate: { validator: Number.isInteger, message: 'El número de cuotas debe ser un entero' },
  })
  installments: number;

  /** Fecha de la compra, tal cual llega: la compra cuenta en el mes de esta fecha (ADR-014). */
  @Prop({ type: Date, required: true })
  date: Date;

  /** Mes del primer pago: siempre el día 1 a las 00:00 UTC. */
  @Prop({ type: Date, required: true, set: firstDayOfMonth })
  firstPayment: Date;

  /** Tasa efectiva anual copiada de la tarjeta, como fracción (0,2921 = 29,21 %). 0 es válido. */
  @Prop({ type: Number, required: true, min: 0, max: 1 })
  appliedEffectiveAnnualRate: number;

  /** Bandera copiada de la tarjeta. Sin valor por defecto: si el servicio olvida copiarla, no se guarda. */
  @Prop({ type: Boolean, required: true })
  interestFreeSingleInstallment: boolean;

  /** Solo los avances: su transacción de dinero recibido. Sin ella el avance no se podría editar ni eliminar (ADR-014). */
  @Prop({ type: ObjectId, ref: 'Transaction' })
  transactionId?: Types.ObjectId;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type CreditPurchaseDocument = HydratedDocument<CreditPurchase>;
export const CreditPurchaseSchema = SchemaFactory.createForClass(CreditPurchase);

// Gasto por categoría del mes (usuario y fecha) y compras de una tarjeta (proyección, total del mes). No únicos.
CreditPurchaseSchema.index({ userId: 1, date: -1 });
CreditPurchaseSchema.index({ cardId: 1 });
