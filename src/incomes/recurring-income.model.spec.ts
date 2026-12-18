import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { AppModule } from '../app.module.js';
import { IncomesModule } from './incomes.module.js';
import { RecurringIncomeSchema } from './recurring-income.schema.js';

// Paquete 7.2.1 (RF-44): el modelo del ingreso recurrente y su registro en la aplicación. Los nombres de los campos
// que guardan el mes de inicio y los meses ya atendidos no se fijan (D54).
describe('Modelo de ingreso recurrente', () => {
  const path = (name: string) => RecurringIncomeSchema.path(name) as any;

  it('CA-RF44-36 la colección es recurringincomes y guarda las marcas de creación y modificación', () => {
    expect(RecurringIncomeSchema.options.collection).toBe('recurringincomes');
    expect(RecurringIncomeSchema.options.timestamps).toBe(true);
  });

  it.each([
    ['userId', 'User'],
    ['categoryId', 'Category'],
  ])('CA-RF44-36 %s es un ObjectId con referencia a %s (ADR-001, RF-04)', (field, reference) => {
    expect(path(field).instance).toBe('ObjectId');
    expect(path(field).options.ref).toBe(reference);
  });

  it('CA-RF44-36 guarda los campos del modelo lógico', () => {
    for (const field of ['userId', 'categoryId', 'description', 'amount', 'dayOfMonth', 'active', 'paymentMethod']) {
      expect(RecurringIncomeSchema.path(field), `falta el campo ${field}`).toBeDefined();
    }
  });
});

describe('IncomesModule', () => {
  it('CA-RF44-36 registra el modelo RecurringIncome', async () => {
    const model = {};
    const builder = Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), IncomesModule],
    });
    // Los modelos de los que dependen sus servicios; reemplazar uno que no se registra no hace nada.
    for (const name of [
      'Budget',
      'Card',
      'Category',
      'ContributionSettings',
      'CreditPurchase',
      'FixedObligation',
      'IdempotencyKey',
      'RecurringCharge',
      'SavingGoal',
      'Transaction',
      'User',
    ]) {
      builder.overrideProvider(getModelToken(name)).useValue({});
    }
    // Si el módulo no registra el modelo, reemplazar un proveedor inexistente no hace nada y `get` falla.
    const testingModule = await builder.overrideProvider(getModelToken('RecurringIncome')).useValue(model).compile();

    expect(testingModule.get(getModelToken('RecurringIncome'), { strict: false })).toBe(model);

    await testingModule.close();
  });

  // Sin esto el modelo no existe en la aplicación y eliminar la cuenta dejaría los datos huérfanos (RF-04).
  it('CA-RF44-36 AppModule importa IncomesModule', () => {
    expect(Reflect.getMetadata('imports', AppModule)).toContain(IncomesModule);
  });
});
