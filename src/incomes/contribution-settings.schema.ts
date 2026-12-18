import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. El cálculo vive en `contributions.ts` y el guardado en `ContributionsService`.
 * Un documento por usuario (RF-45, D60): los porcentajes son sobre la misma base de cotización.
 */
@Schema({ collection: 'contributionsettings', timestamps: true })
export class ContributionSettings {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04). Único: un
  // documento por usuario, y es lo que frena al segundo de dos guardados simultáneos de un usuario nuevo.
  @Prop({ type: ObjectId, ref: 'User', required: true, unique: true })
  userId: Types.ObjectId;

  @Prop({ type: Boolean, default: false })
  active: boolean;

  @Prop({ type: Number, default: 0, min: 0 })
  contributionBase: number;

  @Prop({ type: Number, default: 0, min: 0, max: 100 })
  healthPercentage: number;

  @Prop({ type: Number, default: 0, min: 0, max: 100 })
  pensionPercentage: number;

  @Prop({ type: Number, default: 0, min: 0, max: 100 })
  arlPercentage: number;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type ContributionSettingsDocument = HydratedDocument<ContributionSettings>;
export const ContributionSettingsSchema = SchemaFactory.createForClass(ContributionSettings);
