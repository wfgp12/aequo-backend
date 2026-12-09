import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { type HydratedDocument, Schema as MongooseSchema, type Types } from 'mongoose';
import { TransactionType } from '../transactions/transaction.enums.js';

const ObjectId = MongooseSchema.Types.ObjectId;

export const CATEGORY_NAME_MAX_LENGTH = 40;

/**
 * Entidad anémica: solo datos. Hay dos clases de categoría (ADR-002):
 * - **Generales del sistema**: `userId` null y `isDefault` true. Las define el administrador de la
 *   plataforma, pueden cambiar con el tiempo y ningún usuario las edita ni las elimina.
 * - **Personalizadas**: `userId` del dueño y `isDefault` false.
 * Las reglas entre campos las mantiene el servicio; el esquema solo valida cada campo.
 */
@Schema({ collection: 'categories', timestamps: true })
export class Category {
  // Opcional (ADR-002). NO inferir "es del sistema" por ser null: usar `isDefault`.
  // Se llama exactamente `userId`: así AuthService.deleteAccount() borra las categorías personales (RF-04).
  @Prop({ type: ObjectId, ref: 'User', default: null })
  userId: Types.ObjectId | null;

  @Prop({ type: String, required: true, trim: true, minlength: 1, maxlength: CATEGORY_NAME_MAX_LENGTH })
  name: string;

  /** Una categoría solo se puede usar en movimientos de su mismo tipo. */
  @Prop({ type: String, enum: Object.values(TransactionType), required: true })
  type: TransactionType;

  /** true = categoría general del sistema: nunca se puede editar ni eliminar. */
  @Prop({ type: Boolean, default: false })
  isDefault: boolean;

  /**
   * true = la general a la que se reasignan los movimientos cuando se elimina una categoría personalizada
   * (RF-12). Hay una por tipo. Se marca con un campo y no por el nombre porque el administrador puede renombrarla.
   */
  @Prop({ type: Boolean, default: false })
  isFallback: boolean;

  /**
   * Clave estable de las generales del sistema (FOOD, TRANSPORT…), para que el cliente traduzca el nombre según el
   * idioma del dispositivo (ADR-0019). Las personalizadas no la tienen: el usuario las nombra en su idioma.
   */
  @Prop({ type: String, default: null })
  systemKey: string | null;

  // Los agrega Mongoose por `timestamps: true`; no son @Prop.
  createdAt: Date;
  updatedAt: Date;
}

export type CategoryDocument = HydratedDocument<Category>;
export const CategorySchema = SchemaFactory.createForClass(Category);

// Consulta principal: las categorías de un usuario (y las generales, userId null) por tipo.
CategorySchema.index({ userId: 1, type: 1 });
