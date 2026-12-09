import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { CategoriesModule } from '../categories/categories.module.js';
import {
  Transaction,
  TransactionSchema,
} from '../transactions/transaction.schema.js';
import { ReportsController } from './reports.controller.js';
import { ReportsService } from './reports.service.js';

// Lee transacciones: registra su modelo (el mismo esquema) para no depender de TransactionsModule. Los nombres de
// las categorías los pide a CategoriesService.
@Module({
  imports: [
    CategoriesModule,
    MongooseModule.forFeature([
      { name: Transaction.name, schema: TransactionSchema },
    ]),
  ],
  controllers: [ReportsController],
  providers: [ReportsService],
  exports: [ReportsService],
})
export class ReportsModule {}
