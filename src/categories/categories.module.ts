import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Budget, BudgetSchema } from '../budgets/budget.schema.js';
import { FixedObligation, FixedObligationSchema } from '../budgets/fixed-obligation.schema.js';
import { CreditPurchase, CreditPurchaseSchema } from '../cards/credit-purchase.schema.js';
import { RecurringIncome, RecurringIncomeSchema } from '../incomes/recurring-income.schema.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { Transaction, TransactionSchema } from '../transactions/transaction.schema.js';
import { CategoriesController } from './categories.controller.js';
import { CategoriesService } from './categories.service.js';
import { Category, CategorySchema } from './category.schema.js';
import { CategorySeeder } from './category-seeder.service.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() borre las categorías personales.
// Se registra también el de Transaction (el mismo esquema) para contar y reasignar movimientos sin que
// CategoriesModule dependa de TransactionsModule, que a su vez depende de este; y el de CreditPurchase, para
// reasignar también las compras con tarjeta (RF-12); y los de Budget y FixedObligation, para eliminar los presupuestos de
// la categoría y pasar sus obligaciones a la de respaldo (D11); y el de RecurringIncome, para pasar también sus ingresos
// recurrentes (D51).
@Module({
  imports: [
    IdempotencyModule,
    MongooseModule.forFeature([
      { name: Category.name, schema: CategorySchema },
      { name: Transaction.name, schema: TransactionSchema },
      { name: CreditPurchase.name, schema: CreditPurchaseSchema },
      { name: Budget.name, schema: BudgetSchema },
      { name: FixedObligation.name, schema: FixedObligationSchema },
      { name: RecurringIncome.name, schema: RecurringIncomeSchema },
    ]),
  ],
  controllers: [CategoriesController],
  providers: [CategoriesService, CategorySeeder],
  exports: [MongooseModule, CategoriesService],
})
export class CategoriesModule {}
