import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { FixedObligation, FixedObligationSchema } from '../budgets/fixed-obligation.schema.js';
import { CategoriesModule } from '../categories/categories.module.js';
import { IdempotencyModule } from '../idempotency/idempotency.module.js';
import { Transaction, TransactionSchema } from '../transactions/transaction.schema.js';
import { RecurringCharge, RecurringChargeSchema } from './recurring-charge.schema.js';
import { ChargesController } from './charges.controller.js';
import { CreditPurchase, CreditPurchaseSchema } from './credit-purchase.schema.js';
import { PurchasesController } from './purchases.controller.js';
import { PurchasesService } from './purchases.service.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { Card, CardSchema } from './card.schema.js';
import { CardsController } from './cards.controller.js';
import { CardsService } from './cards.service.js';

// Registrar los modelos aquí es lo que permite que AuthService.deleteAccount() borre las tarjetas, cargos y compras del usuario.
// Transaction se lee y se escribe (pagos de una tarjeta y la transacción de dinero recibido de un avance) sin importar
// TransactionsModule, como hace ReportsModule. FixedObligation, para devolver a pendiente la obligación que pagaba una
// compra que se elimina (D17). CategoriesModule da la validación de la categoría de una compra.
@Module({
  imports: [
    IdempotencyModule,
    CategoriesModule,
    MongooseModule.forFeature([
      { name: Card.name, schema: CardSchema },
      { name: RecurringCharge.name, schema: RecurringChargeSchema },
      { name: CreditPurchase.name, schema: CreditPurchaseSchema },
      { name: Transaction.name, schema: TransactionSchema },
      { name: FixedObligation.name, schema: FixedObligationSchema },
    ]),
  ],
  controllers: [CardsController, ChargesController, PurchasesController, PaymentsController],
  providers: [CardsService, PurchasesService, PaymentsService],
  exports: [CardsService],
})
export class CardsModule {}
