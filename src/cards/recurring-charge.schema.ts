import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: cargo fijo mensual asociado a una tarjeta (suscripciones, seguros, cuota de manejo).
 * Se pueden repetir descripciones en la misma tarjeta, por eso no hay índice único. Relaciones por referencia (ADR-001).
 */
@Schema({ collection: 'recurringcharges', timestamps: true })
export class RecurringCharge {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({ type: ObjectId, ref: 'Card', required: true, index: true })
  cardId: Types.ObjectId;

  @Prop({ type: String, required: [true, 'La descripción del cargo es obligatoria'], trim: true, maxlength: 100 })
  description: string;

  /** Monto mensual en pesos colombianos: mayor que cero, sin tope. */
  @Prop({
    type: Number,
    required: true,
    validate: { validator: (value: number) => value > 0, message: 'El valor del cargo debe ser mayor que cero' },
  })
  value: number;

  /** Un cargo inactivo se conserva pero deja de sumarse a la proyección de pagos. */
  @Prop({ type: Boolean, default: true })
  active: boolean;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type RecurringChargeDocument = HydratedDocument<RecurringCharge>;
export const RecurringChargeSchema = SchemaFactory.createForClass(RecurringCharge);
