import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FixedObligation, FixedObligationSchema } from '../budgets/fixed-obligation.schema.js';
import { CreditPurchase, CreditPurchaseSchema } from '../cards/credit-purchase.schema.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { Transaction, TransactionSchema } from './transaction.schema.js';
import { TransactionsController } from './transactions.controller.js';
import { TransactionsService } from './transactions.service.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() lo descubra y lo borre. FixedObligation se
// registra para devolver a pendiente la obligación que pagaba un egreso que se elimina o deja de serlo (D17).
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Transaction.name, schema: TransactionSchema },
      { name: FixedObligation.name, schema: FixedObligationSchema },
      { name: CreditPurchase.name, schema: CreditPurchaseSchema },
    ]),
    CategoriesModule,
    IdempotencyModule,
  ],
  controllers: [TransactionsController],
  providers: [TransactionsService],
  exports: [MongooseModule],
})
export class TransactionsModule {}
