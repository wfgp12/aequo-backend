import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CardsModule } from '../cards/cards.module.js';
import { CreditPurchase, CreditPurchaseSchema } from '../cards/credit-purchase.schema.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { Transaction, TransactionSchema } from '../transactions/transaction.schema.js';
import { BudgetSummaryService } from './budget-summary.service.js';
import { Budget, BudgetSchema } from './budget.schema.js';
import { BudgetsController } from './budgets.controller.js';
import { BudgetsService } from './budgets.service.js';
import { FixedObligation, FixedObligationSchema } from './fixed-obligation.schema.js';
import { ObligationsController } from './obligations.controller.js';
import { ObligationsService } from './obligations.service.js';

// Registrar los modelos aquí es lo que permite que AuthService.deleteAccount() borre los datos del usuario.
// Transaction y CreditPurchase se leen (y la primera se escribe al pagar con un egreso nuevo) sin importar
// TransactionsModule, como hace ReportsModule. CardsModule y ReportsModule se importan para que el resumen use la misma
// proyección y el mismo gasto por categoría; ninguno importa este módulo, así que no hay dependencias circulares.
@Module({
  imports: [
    IdempotencyModule,
    CategoriesModule,
    CardsModule,
    ReportsModule,
    MongooseModule.forFeature([
      { name: Budget.name, schema: BudgetSchema },
      { name: FixedObligation.name, schema: FixedObligationSchema },
      { name: Transaction.name, schema: TransactionSchema },
      { name: CreditPurchase.name, schema: CreditPurchaseSchema },
    ]),
  ],
  controllers: [BudgetsController, ObligationsController],
  providers: [BudgetsService, BudgetSummaryService, ObligationsService],
})
export class BudgetsModule {}
