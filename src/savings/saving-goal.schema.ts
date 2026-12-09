import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import {
  type HydratedDocument,
  Schema as MongooseSchema,
  type Types,
} from 'mongoose';
import { firstDayOfMonth } from '../common/first-day-of-month.js';
import { GoalType } from './saving-goal.enums.js';

const ObjectId = MongooseSchema.Types.ObjectId;

/**
 * Entidad anémica: solo datos. Es una instancia mensual (una por usuario y periodo), no una meta única:
 * el acumulado histórico se calcula sumando `actualSavings`, no se guarda. Relaciones por referencia (ADR-001).
 * Los montos están en pesos colombianos; el tope de 100 para PERCENTAGE depende de `goalType`.
 */
@Schema({ collection: 'savinggoals', timestamps: true })
export class SavingGoal {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la encuentra y la borra sola (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  @Prop({ type: String, enum: Object.values(GoalType), required: true })
  goalType: GoalType;

  /** Porcentaje (0 < valor <= 100) o monto fijo en pesos (> 0, sin tope), según `goalType`. */
  @Prop({
    type: Number,
    required: true,
    validate: [
      {
        validator: (value: number) => value > 0,
        message: 'El valor de la meta debe ser mayor que cero',
      },
      {
        validator(this: { goalType?: GoalType }, value: number) {
          return this.goalType !== GoalType.PERCENTAGE || value <= 100;
        },
        message: 'Un porcentaje de ahorro no puede pasar de 100',
      },
    ],
  })
  targetValue: number;

  /** Mes de la meta: siempre el día 1 a las 00:00 UTC. */
  @Prop({ type: Date, required: true, set: firstDayOfMonth })
  period: Date;

  /** Ahorro efectivo del periodo; puede ser negativo si se gastó más de lo ingresado. */
  @Prop({ type: Number, default: 0 })
  actualSavings: number;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type SavingGoalDocument = HydratedDocument<SavingGoal>;
export const SavingGoalSchema = SchemaFactory.createForClass(SavingGoal);

// Una sola meta por usuario y mes.
SavingGoalSchema.index({ userId: 1, period: 1 }, { unique: true });
