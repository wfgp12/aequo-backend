import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CategoriesModule } from '../categories/categories.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { Transaction, TransactionSchema } from '../transactions/transaction.schema.js';
import { IncomesService } from './incomes.service.js';
import { RecurringIncome, RecurringIncomeSchema } from './recurring-income.schema.js';
import { RecurringIncomesController } from './recurring-incomes.controller.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() borre los ingresos recurrentes. La
// generación escribe transacciones: registra su modelo (el mismo esquema) para no depender de TransactionsModule, como
// hace ReportsModule. CategoriesModule, que no depende de este, valida las categorías y completa sus respuestas.
@Module({
  imports: [
    IdempotencyModule,
    CategoriesModule,
    MongooseModule.forFeature([
      { name: RecurringIncome.name, schema: RecurringIncomeSchema },
      { name: Transaction.name, schema: TransactionSchema },
    ]),
  ],
  controllers: [RecurringIncomesController],
  providers: [IncomesService],
})
export class IncomesModule {}
