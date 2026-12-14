import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { AuthModule } from '../auth/auth.module.js';
import { FIREBASE_AUTH } from '../auth/firebase-auth.provider.js';
import { Category } from '../categories/category.schema.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.schema.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { User } from '../users/user.schema.js';
import { TEST_JWT_SECRET } from '../../test/common/helpers.js';
import { RecurringCharge } from './recurring-charge.schema.js';
import { Card } from './card.schema.js';
import { CardsModule } from './cards.module.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

// Paquete 5.2.1 (RF-26, RF-28): el módulo de tarjetas registra el modelo de las compras.
describe('CardsModule: registro del modelo CreditPurchase', () => {
  beforeEach(() => {
    vi.stubEnv('JWT_SECRET', TEST_JWT_SECRET);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('CA-RF26-30 CardsModule registra el modelo CreditPurchase con el nombre de su clase', async () => {
    const inMemoryPurchases = { brand: 'in-memory-purchases' };
    // El token se arma con el texto, no con la clase, para no depender del archivo del esquema. Si el módulo no registra
    // el modelo, reemplazar un proveedor inexistente no hace nada y `get` falla porque no lo encuentra.
    const purchasesToken = getModelToken('CreditPurchase');
    const testingModule = await testingModuleWithBudgetModels({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        AuthModule,
        CardsModule,
      ],
    })
      .overrideProvider(getModelToken(User.name))
      .useValue({})
      .overrideProvider(getModelToken(Card.name))
      .useValue({})
      .overrideProvider(getModelToken(RecurringCharge.name))
      .useValue({})
      .overrideProvider(getModelToken(Transaction.name))
      .useValue({})
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue({})
      .overrideProvider(getModelToken(Category.name))
      .useValue({})
      .overrideProvider(purchasesToken)
      .useValue(inMemoryPurchases)
      .overrideProvider(FIREBASE_AUTH)
      .useValue({})
      .compile();

    expect(() => testingModule.get(purchasesToken, { strict: false })).not.toThrow();
    expect(testingModule.get(purchasesToken, { strict: false })).toBe(inMemoryPurchases);

    await testingModule.close();
  });
});
