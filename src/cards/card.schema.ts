import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. La tarjeta guarda la tasa vigente; cada compra copia la que se le aplicó
 * (`creditpurchases.appliedEffectiveAnnualRate`), así que cambiarla aquí no recalcula compras anteriores (ADR-014).
 */
@Schema({ collection: 'cards', timestamps: true })
export class Card {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, required: [true, 'El nombre de la tarjeta es obligatorio'], trim: true, maxlength: 50 })
  name: string;

  /** Tasa efectiva anual como fracción (0,2921 = 29,21 %). 0 es válido: tarjeta sin interés. */
  @Prop({ type: Number, required: true, min: 0, max: 1 })
  effectiveAnnualRate: number;

  /** Si es true, una compra a una sola cuota no paga interés (cuota = valor). */
  @Prop({ type: Boolean, default: false })
  interestFreeSingleInstallment: boolean;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type CardDocument = HydratedDocument<Card>;
export const CardSchema = SchemaFactory.createForClass(Card);

// Un nombre por usuario, sin distinguir mayúsculas (collation strength 2).
CardSchema.index({ userId: 1, name: 1 }, { unique: true, collation: { locale: 'es', strength: 2 } });
