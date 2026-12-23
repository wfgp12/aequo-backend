import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { Transaction, TransactionSchema } from '../transactions/transaction.schema.js';
import { Debt, DebtSchema } from './debt.schema.js';
import { DebtsController } from './debts.controller.js';
import { DebtsService } from './debts.service.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() borre las deudas del usuario.
// Transaction se lee y se escribe (cada préstamo es una) sin importar TransactionsModule, como hace CardsModule.
@Module({
  imports: [
    IdempotencyModule,
    MongooseModule.forFeature([
      { name: Debt.name, schema: DebtSchema },
      { name: Transaction.name, schema: TransactionSchema },
    ]),
  ],
  controllers: [DebtsController],
  providers: [DebtsService],
  exports: [DebtsService],
})
export class DebtsModule {}
