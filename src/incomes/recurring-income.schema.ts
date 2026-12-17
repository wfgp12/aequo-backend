import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';
import { PaymentMethod, TRANSACTION_PAYMENT_METHODS } from '../transactions/transaction.enums.js';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. El calendario y la generación viven en `IncomesService` y en `recurring-schedule.ts`.
 * Relaciones por referencia (ADR-001).
 */
@Schema({ collection: 'recurringincomes', timestamps: true })
export class RecurringIncome {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: ObjectId, ref: 'Category', required: true })
  categoryId: Types.ObjectId;

  @Prop({ type: String, trim: true, required: true })
  description: string;

  @Prop({ type: Number, required: true })
  amount: number;

  @Prop({ type: Number, required: true })
  dayOfMonth: number;

  @Prop({ type: Boolean, default: true })
  active: boolean;

  /** Con qué método llega el dinero; no está en el modelo lógico, pero toda transacción lo exige (D41). */
  @Prop({ type: String, enum: TRANSACTION_PAYMENT_METHODS, default: PaymentMethod.TRANSFER })
  paymentMethod: PaymentMethod;

  /**
   * El próximo mes (`YYYY-MM`) que se debe generar: todos los anteriores ya se generaron o se descartaron. Hace de mes
   * de inicio (D45) y de «meses ya atendidos» a la vez: solo avanza, y una reactivación lo adelanta, nunca lo retrasa (D48).
   */
  @Prop({ type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ })
  nextMonth: string;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type RecurringIncomeDocument = HydratedDocument<RecurringIncome>;
export const RecurringIncomeSchema = SchemaFactory.createForClass(RecurringIncome);
