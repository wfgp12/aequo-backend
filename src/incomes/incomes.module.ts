import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CategoriesModule } from '../categories/categories.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { Transaction, TransactionSchema } from '../transactions/transaction.schema.js';
import { ContributionSettings, ContributionSettingsSchema } from './contribution-settings.schema.js';
import { ContributionsController } from './contributions.controller.js';
import { ContributionsService } from './contributions.service.js';
import { IncomesService } from './incomes.service.js';
import { RecurringIncome, RecurringIncomeSchema } from './recurring-income.schema.js';
import { RecurringIncomesController } from './recurring-incomes.controller.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() borre los ingresos recurrentes. La
// generación escribe transacciones: registra su modelo (el mismo esquema) para no depender de TransactionsModule, como
// hace ReportsModule. CategoriesModule, que no depende de este, valida las categorías y completa sus respuestas.
// Los aportes (RF-45) guardan su configuración aquí y piden el ingreso propio del mes a ReportsService.
@Module({
  imports: [
    IdempotencyModule,
    CategoriesModule,
    ReportsModule,
    MongooseModule.forFeature([
      { name: RecurringIncome.name, schema: RecurringIncomeSchema },
      { name: Transaction.name, schema: TransactionSchema },
      { name: ContributionSettings.name, schema: ContributionSettingsSchema },
    ]),
  ],
  controllers: [RecurringIncomesController, ContributionsController],
  providers: [IncomesService, ContributionsService],
  // Los indicadores (RF-43) leen la configuración de aportes.
  exports: [ContributionsService],
})
export class IncomesModule {}
