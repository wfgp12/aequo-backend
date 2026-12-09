import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CategoriesModule } from '../categories/categories.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { Transaction, TransactionSchema } from './transaction.schema.js';
import { TransactionsController } from './transactions.controller.js';
import { TransactionsService } from './transactions.service.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() lo descubra y lo borre.
@Module({
  imports: [
    MongooseModule.forFeature([{ name: Transaction.name, schema: TransactionSchema }]),
    CategoriesModule,
    IdempotencyModule,
  ],
  controllers: [TransactionsController],
  providers: [TransactionsService],
  exports: [MongooseModule],
})
export class TransactionsModule {}
