import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  type HydratedDocument,
  Schema as MongooseSchema,
  type Types,
} from 'mongoose';
import { firstDayOfMonth } from '../common/first-day-of-month.js';
import { POSITIVE_AMOUNT } from './budget.schema.js';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. Obligación fija de un mes (RF-40). El valor realmente pagado es del egreso que la
 * pagó, en dinero (`transactionId`) o con tarjeta (`purchaseId`). Relaciones por referencia (ADR-001).
 */
@Schema({ collection: 'fixedobligations', timestamps: true })
export class FixedObligation {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: ObjectId, ref: 'Category', required: true })
  categoryId: Types.ObjectId;

  /** Mes de la obligación: siempre el día 1 a las 00:00 UTC. */
  @Prop({ type: Date, required: true, set: firstDayOfMonth })
  period: Date;

  @Prop({
    type: String,
    required: [true, 'La descripción de la obligación es obligatoria'],
    trim: true,
    maxlength: 100,
  })
  description: string;

  @Prop({ type: Number, required: true, validate: POSITIVE_AMOUNT })
  budgetedAmount: number;

  // Pagada lleva exactamente un egreso y pendiente ninguno. Lee el documento: vale con `save()`/`validate()`, no con
  // actualizaciones por consulta (`updateOne` y similares), donde la regla la debe mantener el servicio.
  @Prop({
    type: Boolean,
    required: true,
    default: false,
    validate: {
      validator(this: FixedObligation, paid: boolean) {
        return (
          [this.transactionId, this.purchaseId].filter(Boolean).length ===
          (paid ? 1 : 0)
        );
      },
      message:
        'Una obligación pagada lleva un solo egreso y una pendiente ninguno',
    },
  })
  paid: boolean;

  @Prop({ type: ObjectId, ref: 'Transaction', default: null })
  transactionId: Types.ObjectId | null;

  @Prop({ type: ObjectId, ref: 'CreditPurchase', default: null })
  purchaseId: Types.ObjectId | null;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type FixedObligationDocument = HydratedDocument<FixedObligation>;
export const FixedObligationSchema =
  SchemaFactory.createForClass(FixedObligation);

// Obligaciones del mes. No es único: dos «Servicios» iguales en un mes son legítimos.
FixedObligationSchema.index({ userId: 1, period: 1 });

// Un egreso paga como máximo una obligación; parcial para que las pendientes (`null`) no choquen entre sí.
for (const reference of ['transactionId', 'purchaseId']) {
  FixedObligationSchema.index(
    { [reference]: 1 },
    {
      unique: true,
      partialFilterExpression: { [reference]: { $type: 'objectId' } },
    },
  );
}
