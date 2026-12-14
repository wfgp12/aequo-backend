import type { ModuleMetadata } from '@nestjs/common';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { BudgetSchema } from '../../src/budgets/budget.schema.js';
import { FixedObligationSchema } from '../../src/budgets/fixed-obligation.schema.js';
import { InMemoryCollection, type Doc } from '../common/in-memory-collection.js';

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
 * `Test.createTestingModule` con los modelos `Budget` y `FixedObligation` reemplazados: lo necesita toda aplicación de
 * prueba que monte categorías, transacciones o tarjetas.
 */
export const testingModuleWithBudgetModels = (
  metadata: ModuleMetadata,
  budgets = new InMemoryBudgets(),
  obligations = new InMemoryObligations(),
) =>
  Test.createTestingModule(metadata)
    .overrideProvider(getModelToken('Budget'))
    .useValue(budgets)
    .overrideProvider(getModelToken('FixedObligation'))
    .useValue(obligations);
