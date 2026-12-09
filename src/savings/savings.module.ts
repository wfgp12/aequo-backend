import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { ReportsModule } from '../reports/reports.module.js';
import { SavingGoal, SavingGoalSchema } from './saving-goal.schema.js';
import { SavingGoalsController } from './saving-goals.controller.js';
import { SavingGoalsService } from './saving-goals.service.js';
import { SavingsProgressController } from './savings-progress.controller.js';
import { SavingsProgressService } from './savings-progress.service.js';
import { SavingsRecommendationsController } from './savings-recommendations.controller.js';
import { SavingsRecommendationsService } from './savings-recommendations.service.js';

// Registrar el modelo aquí es lo que permite que AuthService.deleteAccount() borre las metas del usuario.
// El progreso reutiliza ReportsService para no duplicar la regla de flujo de caja (ReportsModule no importa Savings).
@Module({
  imports: [
    IdempotencyModule,
    ReportsModule,
    MongooseModule.forFeature([
      { name: SavingGoal.name, schema: SavingGoalSchema },
    ]),
  ],
  controllers: [
    SavingGoalsController,
    SavingsProgressController,
    SavingsRecommendationsController,
  ],
  providers: [
    SavingGoalsService,
    SavingsProgressService,
    SavingsRecommendationsService,
  ],
})
export class SavingsModule {}
