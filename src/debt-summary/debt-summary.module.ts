import { Module } from '@nestjs/common';
import { CardsModule } from '../cards/cards.module.js';
import { DebtsModule } from '../debts/debts.module.js';
import { DebtSummaryController } from './debt-summary.controller.js';
import { DebtSummaryService } from './debt-summary.service.js';

// No guarda nada ni registra modelos: pide la deuda de las tarjetas a CardsService y la de los préstamos a DebtsService.
@Module({
  imports: [CardsModule, DebtsModule],
  controllers: [DebtSummaryController],
  providers: [DebtSummaryService],
})
export class DebtSummaryModule {}
