import { Module } from '@nestjs/common';
import { IncomesModule } from '../incomes/incomes.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { IndicatorsController } from './indicators.controller.js';
import { IndicatorsService } from './indicators.service.js';

// No guarda nada: pide el reporte del mes a ReportsService y la configuración de aportes a ContributionsService.
@Module({
  imports: [ReportsModule, IncomesModule],
  controllers: [IndicatorsController],
  providers: [IndicatorsService],
})
export class IndicatorsModule {}
