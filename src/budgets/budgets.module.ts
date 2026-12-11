import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Budget, BudgetSchema } from './budget.schema.js';
import {
  FixedObligation,
  FixedObligationSchema,
} from './fixed-obligation.schema.js';

// Registrar los modelos aquí es lo que permite que AuthService.deleteAccount() borre los datos del usuario.
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: Budget.name, schema: BudgetSchema },
      { name: FixedObligation.name, schema: FixedObligationSchema },
    ]),
  ],
})
export class BudgetsModule {}
