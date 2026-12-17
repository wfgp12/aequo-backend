import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';
import { FlowType, type PaymentMethod, TRANSACTION_PAYMENT_METHODS, TransactionType } from './transaction.enums.js';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. Las reglas entre campos (por ejemplo, CARD_PAYMENT exige `cardId` y
 * DEBT_PAYMENT exige `debtId`) las valida el servicio al crear o editar (paquete 2.2.1), no el esquema.
 * Relaciones por referencia (ADR-001). Los montos están en pesos colombianos.
 */
@Schema({ collection: 'transactions', timestamps: true })
export class Transaction {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(TransactionType), required: true })
  type: TransactionType;

  @Prop({
    type: Number,
    required: true,
    validate: { validator: (amount: number) => amount > 0, message: 'El monto debe ser mayor que cero' },
  })
  amount: number;

  @Prop({ type: Date, required: true })
  date: Date;

  /** Obligatoria en las ordinarias (la valida el servicio); los pagos de tarjeta y abonos no cuentan por categoría. */
  @Prop({ type: ObjectId, ref: 'Category', default: null })
  categoryId: Types.ObjectId | null;

  @Prop({ type: String, enum: TRANSACTION_PAYMENT_METHODS, required: true })
  paymentMethod: PaymentMethod;

  @Prop({ type: String, trim: true, default: '' })
  description: string;

  @Prop({
    type: String,
    enum: Object.values(FlowType),
    default: FlowType.REGULAR,
    required: true,
  })
  flowType: FlowType;

  /** Tarjeta asociada: pagos de tarjeta y avances en efectivo. */
  @Prop({ type: ObjectId, ref: 'Card', default: null })
  cardId: Types.ObjectId | null;

  /** Deuda asociada: préstamos recibidos y abonos. */
  @Prop({ type: ObjectId, ref: 'Debt', default: null })
  debtId: Types.ObjectId | null;

  /**
   * Ingreso recurrente que generó la transacción y el mes (`YYYY-MM`) que cubre (RF-44). Solo las generadas los llevan;
   * el índice único de abajo es lo que impide que un ingreso genere un mismo mes dos veces, aunque lleguen peticiones
   * simultáneas. No se muestran al cliente.
   */
  @Prop({ type: ObjectId, ref: 'RecurringIncome' })
  recurringIncomeId?: Types.ObjectId;

  @Prop({ type: String })
  recurringMonth?: string;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type TransactionDocument = HydratedDocument<Transaction>;
export const TransactionSchema = SchemaFactory.createForClass(Transaction);

// Consulta principal: las transacciones de un usuario por periodo (listado, balance y reportes).
TransactionSchema.index({ userId: 1, date: -1 });

// Una transacción por ingreso recurrente y mes. Parcial: las demás transacciones no llevan `recurringIncomeId` y no entran.
TransactionSchema.index(
  { recurringIncomeId: 1, recurringMonth: 1 },
  { unique: true, partialFilterExpression: { recurringIncomeId: { $type: 'objectId' } } },
);
