import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';
import { InterestType } from './debt.enums.js';

const ObjectId = MongooseSchema.Types.ObjectId;

export const CREDITOR_MAX = 50;

/** Comparar acreedores sin distinguir mayúsculas (sí tildes): la usan el índice y las consultas. */
export const CREDITOR_COLLATION = { locale: 'es', strength: 2 };

/** Qué valor de interés admite cada tipo: nada, una fracción (0,02 = 2 %) o un monto en pesos. */
export const VALID_VALUE: Record<InterestType, (value: number) => boolean> = {
  [InterestType.NO_INTEREST]: (value) => value === 0,
  [InterestType.RATE]: (value) => value > 0 && value <= 1,
  [InterestType.FIXED_AMOUNT]: (value) => value > 0 && Number.isFinite(value),
};

/**
 * Entidad anémica: solo datos. No guarda lo prestado ni lo abonado: se calculan a partir de las transacciones
 * con `debtId` (ADR-014).
 */
@Schema({ collection: 'debts', timestamps: true })
export class Debt {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true, index: true })
  userId: Types.ObjectId;

  @Prop({
    type: String,
    required: [true, 'El nombre del acreedor es obligatorio'],
    trim: true,
    maxlength: CREDITOR_MAX,
  })
  creditor: string;

  @Prop({ type: String, enum: Object.values(InterestType), required: true, default: InterestType.NO_INTEREST })
  interestType: InterestType;

  // La regla depende de `interestType` y lee el documento: vale con `save()`/`validate()`, no con actualizaciones
  // por consulta (`updateOne` y similares), donde `this` no es la deuda.
  @Prop({
    type: Number,
    required: true,
    default: 0,
    validate: {
      validator(this: Debt, value: number) {
        return VALID_VALUE[this.interestType]?.(value) ?? false;
      },
      message: 'El valor del interés no corresponde al tipo de interés',
    },
  })
  interestValue: number;

  @Prop({ type: Boolean, required: true, default: false })
  settled: boolean;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type DebtDocument = HydratedDocument<Debt>;
export const DebtSchema = SchemaFactory.createForClass(Debt);

// Una sola deuda activa por usuario y acreedor, sin distinguir mayúsculas (RF-35); las saldadas no estorban.
DebtSchema.index(
  { userId: 1, creditor: 1 },
  { unique: true, partialFilterExpression: { settled: false }, collation: CREDITOR_COLLATION },
);
