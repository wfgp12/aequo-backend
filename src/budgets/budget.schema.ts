import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  type HydratedDocument,
  Schema as MongooseSchema,
  type Types,
} from 'mongoose';
import { firstDayOfMonth } from '../common/first-day-of-month.js';

const ObjectId = MongooseSchema.Types.ObjectId;

/** Montos del presupuesto y de las obligaciones, en pesos: finitos, mayores que cero, sin tope ni redondeo. */
export const POSITIVE_AMOUNT = {
  validator: (value: number) => value > 0 && Number.isFinite(value),
  message: 'El valor debe ser mayor que cero',
};

/**
 * Entidad anémica: solo datos. Un monto por categoría de egreso y mes (RF-39); lo gastado se calcula, no se guarda.
 * Relaciones por referencia (ADR-001); que la categoría sea del usuario y de egreso lo verifica el servicio.
 */
@Schema({ collection: 'budgets', timestamps: true })
export class Budget {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: ObjectId, ref: 'Category', required: true })
  categoryId: Types.ObjectId;

  /** Mes del presupuesto: siempre el día 1 a las 00:00 UTC. */
  @Prop({ type: Date, required: true, set: firstDayOfMonth })
  period: Date;

  @Prop({ type: Number, required: true, validate: POSITIVE_AMOUNT })
  amount: number;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type BudgetDocument = HydratedDocument<Budget>;
export const BudgetSchema = SchemaFactory.createForClass(Budget);

// Un solo presupuesto por usuario, mes y categoría (CU-22 2a); el mismo índice sirve para listar el mes.
BudgetSchema.index({ userId: 1, period: 1, categoryId: 1 }, { unique: true });
