import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import { ContributionSettingsSchema } from './contribution-settings.schema.js';
import { IncomesModule } from './incomes.module.js';

// Paquete 7.2.2 (RF-45): el modelo de la configuración de aportes y su registro en la aplicación (D60, D66, D67).
describe('Modelo de configuración de aportes', () => {
  const path = (name: string) => ContributionSettingsSchema.path(name) as any;
  const Model = mongoose.createConnection().model('ContributionSettingsValidation', ContributionSettingsSchema);
  const valid = () => ({
    userId: new mongoose.Types.ObjectId(),
    active: true,
    contributionBase: 2000000,
    healthPercentage: 4,
    pensionPercentage: 4,
    arlPercentage: 0.522,
  });

  it('CA-RF45-29 la colección es contributionsettings y guarda las marcas de creación y modificación', () => {
    expect(ContributionSettingsSchema.options.collection).toBe('contributionsettings');
    expect(ContributionSettingsSchema.options.timestamps).toBe(true);
  });

  it('CA-RF45-29 userId es un ObjectId obligatorio con referencia a User (ADR-001, RF-04) y tiene un índice único', () => {
    expect(path('userId').instance).toBe('ObjectId');
    expect(path('userId').options.ref).toBe('User');
    expect(path('userId').options.required).toBeTruthy();
    const unique = ContributionSettingsSchema.indexes().filter(
      ([fields, options]) => Object.keys(fields).join() === 'userId' && (options as any)?.unique,
    );
    expect(unique).toHaveLength(1);
  });

  it.each([
    ['active', 'Boolean', false],
    ['contributionBase', 'Number', 0],
    ['healthPercentage', 'Number', 0],
    ['pensionPercentage', 'Number', 0],
    ['arlPercentage', 'Number', 0],
  ])('CA-RF45-29 %s es de tipo %s y por defecto vale %s', (field, type, fallback) => {
    expect(path(field).instance).toBe(type);
    expect(new Model({ userId: new mongoose.Types.ObjectId() }).get(field)).toBe(fallback);
  });

  it('CA-RF45-29 acepta una configuración válida', async () => {
    await new Model(valid()).validate();
  });

  it.each([
    ['una base negativa', { contributionBase: -1 }],
    ['un porcentaje de salud negativo', { healthPercentage: -0.01 }],
    ['un porcentaje de pensión negativo', { pensionPercentage: -0.01 }],
    ['un porcentaje de ARL negativo', { arlPercentage: -0.01 }],
    ['un porcentaje de salud sobre 100', { healthPercentage: 100.01 }],
    ['un porcentaje de pensión sobre 100', { pensionPercentage: 100.01 }],
    ['un porcentaje de ARL sobre 100', { arlPercentage: 100.01 }],
    ['no tener userId', { userId: undefined }],
  ])('CA-RF45-29 el esquema rechaza %s', async (_name, changes) => {
    await expect(new Model({ ...valid(), ...changes }).validate()).rejects.toThrow();
  });

  it.each([
    ['base 0', { contributionBase: 0 }],
    ['porcentajes 0 y 100', { healthPercentage: 0, pensionPercentage: 100 }],
  ])('CA-RF45-29 el esquema acepta %s', async (_name, changes) => {
    await new Model({ ...valid(), ...changes }).validate();
  });
});

describe('IncomesModule (aportes)', () => {
  it('CA-RF45-29 registra el modelo ContributionSettings', async () => {
    const model = {};
    const builder = Test.createTestingModule({
      imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), IncomesModule],
    });
    // Los modelos de los que dependen sus servicios; reemplazar uno que no se registra no hace nada.
    for (const name of [
      'Budget',
      'Card',
      'Category',
      'CreditPurchase',
      'FixedObligation',
      'IdempotencyKey',
      'RecurringCharge',
      'RecurringIncome',
      'SavingGoal',
      'Transaction',
      'User',
    ]) {
      builder.overrideProvider(getModelToken(name)).useValue({});
    }
    // Si el módulo no registra el modelo, reemplazar un proveedor inexistente no hace nada y `get` falla.
    const testingModule = await builder.overrideProvider(getModelToken('ContributionSettings')).useValue(model).compile();

    expect(testingModule.get(getModelToken('ContributionSettings'), { strict: false })).toBe(model);

    await testingModule.close();
  });
});
