import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IdempotencyInterceptor } from './idempotency.interceptor.js';
import { IdempotencyKey, IdempotencyKeySchema } from './idempotency-key.schema.js';

// Los módulos con peticiones de creación lo importan para poder usar @Idempotent(). Registrar el modelo aquí también
// permite que AuthService.deleteAccount() borre las claves del usuario.
@Module({
  imports: [MongooseModule.forFeature([{ name: IdempotencyKey.name, schema: IdempotencyKeySchema }])],
  providers: [IdempotencyInterceptor],
  exports: [MongooseModule, IdempotencyInterceptor],
})
export class IdempotencyModule {}
