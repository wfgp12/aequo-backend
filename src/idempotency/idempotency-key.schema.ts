import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';

const ObjectId = MongooseSchema.Types.ObjectId;

/** Las claves se olvidan solas pasado este tiempo: cubre reintentos razonables sin crecer para siempre. */
export const KEY_TTL_SECONDS = 24 * 60 * 60;

export const IdempotencyStatus = {
  /** La primera petición con esta clave todavía se está ejecutando. */
  IN_PROGRESS: 'IN_PROGRESS',
  /** Terminó bien: se guardó su respuesta para reenviarla si la petición se repite. */
  COMPLETED: 'COMPLETED',
} as const;
export type IdempotencyStatus = (typeof IdempotencyStatus)[keyof typeof IdempotencyStatus];

/**
 * Entidad anémica: solo datos. Registra una petición de creación identificada por la clave `Idempotency-Key` que
 * envía el cliente, para que repetirla no ejecute dos veces lo mismo (doble toque, reintento de red).
 */
@Schema({ collection: 'idempotencykeys', timestamps: true })
export class IdempotencyKey {
  // Se llama exactamente `userId`: así AuthService.deleteAccount() la borra y la clave es por usuario (RF-04).
  @Prop({ type: ObjectId, ref: 'User', required: true })
  userId: Types.ObjectId;

  /** El UUID del header Idempotency-Key. */
  @Prop({ type: String, required: true })
  key: string;

  /** Huella de método, ruta y cuerpo de la primera petición: distingue un reintento de una petición distinta. */
  @Prop({ type: String, required: true })
  fingerprint: string;

  @Prop({ type: String, enum: Object.values(IdempotencyStatus), required: true })
  status: IdempotencyStatus;

  /** Cuerpo de la respuesta de la primera petición, ya completada. */
  @Prop({ type: MongooseSchema.Types.Mixed, default: null })
  response: unknown;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type IdempotencyKeyDocument = HydratedDocument<IdempotencyKey>;
export const IdempotencyKeySchema = SchemaFactory.createForClass(IdempotencyKey);

// Una clave por usuario: este índice único es lo que impide que dos peticiones simultáneas con la misma clave la reclamen ambas.
IdempotencyKeySchema.index({ userId: 1, key: 1 }, { unique: true });
// Caducidad automática de las claves.
IdempotencyKeySchema.index({ createdAt: 1 }, { expireAfterSeconds: KEY_TTL_SECONDS });
