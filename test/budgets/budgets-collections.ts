import type { ModuleMetadata } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import mongoose from 'mongoose';
import { BudgetSchema } from '../../src/budgets/budget.schema.js';
import { FixedObligationSchema } from '../../src/budgets/fixed-obligation.schema.js';
import { InMemoryCollection, type Doc } from '../common/in-memory-collection.js';
import { InMemoryCards, InMemoryCharges } from '../cards/cards-collections.js';

/** `budgets` en memoria, con su índice único `{ userId, period, categoryId }`. */
export class InMemoryBudgets extends InMemoryCollection {
  constructor() {
    super(BudgetSchema, 'Budget', [
      {
        name: 'userId_1_period_1_categoryId_1',
        key: (doc: Doc) => `${doc.userId}|${doc.period?.toISOString()}|${doc.categoryId}`,
      },
    ]);
  }
}

/** Índice único parcial: solo choca entre documentos que tienen la referencia. */
const partialUnique = (field: string) => ({
  name: `${field}_1`,
  key: (doc: Doc) => (doc[field] ? String(doc[field]) : `sin-referencia|${doc._id}`),
});

/**
 * `fixedobligations` en memoria. Como en MongoDB, las actualizaciones por consulta no pasan por la regla `paid` del
 * esquema: la tiene que mantener el servicio.
 */
export class InMemoryObligations extends InMemoryCollection {
  constructor() {
    super(FixedObligationSchema, 'FixedObligation', [partialUnique('transactionId'), partialUnique('purchaseId')]);
  }

  protected override readonly savesOnlyModified = true;
}

/**
 * `recurringincomes` sin esquema propio: la que reciben por defecto las aplicaciones de prueba que no prueban ingresos
 * recurrentes pero montan categorías (al eliminar una categoría, sus ingresos recurrentes pasan a la de respaldo, D51).
 * Las pruebas de ingresos recurrentes usan la real (`test/incomes/incomes-collections.ts`).
 */
export const looseRecurringIncomes = () =>
  new InMemoryCollection(new mongoose.Schema({}, { strict: false }), 'RecurringIncomeLoose');

/** `contributionsettings` sin esquema propio (paquete 7.2.2), por la misma razón que `looseRecurringIncomes`. */
export const looseContributionSettings = () =>
  new InMemoryCollection(new mongoose.Schema({}, { strict: false }), 'ContributionSettingsLoose');

/**
 * `Test.createTestingModule` con los modelos `Budget`, `FixedObligation` y `RecurringIncome` reemplazados: lo necesita toda
 * aplicación de prueba que monte categorías, transacciones o tarjetas. Reemplazar un modelo que ningún módulo registra
 * no hace nada, así que sirve antes y después de que exista el de ingresos recurrentes.
 */
export const testingModuleWithBudgetModels = (
  metadata: ModuleMetadata,
  budgets = new InMemoryBudgets(),
  obligations = new InMemoryObligations(),
  recurringIncomes: InMemoryCollection = looseRecurringIncomes(),
  contributionSettings: InMemoryCollection = looseContributionSettings(),
) =>
  Test.createTestingModule(metadata)
    .overrideProvider(getModelToken('Budget'))
    .useValue(budgets)
    .overrideProvider(getModelToken('FixedObligation'))
    .useValue(obligations)
    .overrideProvider(getModelToken('RecurringIncome'))
    .useValue(recurringIncomes)
    // `IncomesModule` también registra la configuración de aportes (7.2.2): sin esta, ninguna aplicación que lo monte arranca.
    .overrideProvider(getModelToken('ContributionSettings'))
    .useValue(contributionSettings)
    // Issue #132: el reporte por medio de pago lee las tarjetas, así que toda aplicación que monte reportes puede registrar
    // estos modelos. Los arneses que guardan tarjetas los vuelven a reemplazar después (gana el último).
    .overrideProvider(getModelToken('Card'))
    .useValue(new InMemoryCards())
    .overrideProvider(getModelToken('RecurringCharge'))
    .useValue(new InMemoryCharges());
