import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { AppModule } from '../app.module.js';
import { IdempotencyKey } from '../idempotency/idempotency-key.schema.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { DebtsModule } from './debts.module.js';
import { testingModuleWithBudgetModels } from '../../test/budgets/budgets-collections.js';

// Paquete 6.1.1 (RF-34): el módulo de deudas registra el modelo y la aplicación lo carga.
describe('DebtsModule', () => {
  it('CA-RF34-12 registra el modelo con el nombre Debt', async () => {
    const inMemoryDebts = { mark: 'in-memory-debts' };
    // Si el módulo no registra el modelo, reemplazar un proveedor inexistente no hace nada y `get` falla.
    const token = getModelToken('Debt');
    const testingModule = await testingModuleWithBudgetModels({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), DebtsModule],
    })
      .overrideProvider(token)
      .useValue(inMemoryDebts)
      .overrideProvider(getModelToken(Transaction.name))
      .useValue({})
      .overrideProvider(getModelToken(IdempotencyKey.name))
      .useValue({})
      .compile();

    expect(testingModule.get(token, { strict: false })).toBe(inMemoryDebts);

    await testingModule.close();
  });

  // Sin esto el modelo no existe en la aplicación y eliminar la cuenta dejaría las deudas huérfanas (RF-04).
  it('CA-RF34-12 AppModule importa DebtsModule', () => {
    expect(Reflect.getMetadata('imports', AppModule)).toContain(DebtsModule);
  });
});
