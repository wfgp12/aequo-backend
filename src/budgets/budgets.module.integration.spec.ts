import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { BudgetsModule } from './budgets.module.js';

// Paquete 7.1.1 (RF-39, RF-40): el módulo de presupuesto registra sus modelos y la aplicación lo carga.
describe('BudgetsModule', () => {
  it.each([
    ['CA-RF39-13', 'Budget'],
    ['CA-RF40-23', 'FixedObligation'],
  ])('%s registra el modelo con el nombre %s', async (_id, modelName) => {
    const models = { Budget: {}, FixedObligation: {} };
    // Si el módulo no registra el modelo, reemplazar un proveedor inexistente no hace nada y `get` falla.
    const builder = Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }),
        BudgetsModule,
      ],
    });
    // Los modelos de los que dependen sus servicios (7.1.2); reemplazar uno que no se registra no hace nada.
    for (const name of ['Card', 'Category', 'CreditPurchase', 'IdempotencyKey', 'RecurringCharge', 'RecurringIncome', 'Transaction']) {
      builder.overrideProvider(getModelToken(name)).useValue({});
    }
    const testingModule = await builder
      .overrideProvider(getModelToken('Budget'))
      .useValue(models.Budget)
      .overrideProvider(getModelToken('FixedObligation'))
      .useValue(models.FixedObligation)
      .compile();

    expect(testingModule.get(getModelToken(modelName), { strict: false })).toBe(
      models[modelName as keyof typeof models],
    );

    await testingModule.close();
  });

  // Sin esto los modelos no existen en la aplicación y eliminar la cuenta dejaría los datos huérfanos (RF-04).
  it.each(['CA-RF39-13', 'CA-RF40-23'])(
    '%s AppModule importa BudgetsModule',
    () => {
      expect(Reflect.getMetadata('imports', AppModule)).toContain(
        BudgetsModule,
      );
    },
  );
});
