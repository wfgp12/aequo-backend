import { RecurringChargeSchema } from '../../src/cards/recurring-charge.schema.js';
import { CardSchema } from '../../src/cards/card.schema.js';
import { InMemoryCollection, type Doc } from '../common/in-memory-collection.js';

/**
 * Colecciones en memoria de tarjetas y cargos fijos, sobre los esquemas reales de 5.1.1. Viven aparte del arnés
 * (`cards-harness.ts`) para poder usarse sin importar el módulo de tarjetas. Están en test/ (no es producción).
 */

/**
 * Colección `cards` con su índice único `{ userId, name }` que no distingue mayúsculas (collation `strength` 2):
 * un segundo documento con el mismo usuario y el mismo nombre falla con E11000 (código 11000), que es lo que frena a la
 * segunda de dos peticiones simultáneas.
 */
export class InMemoryCards extends InMemoryCollection {
  constructor() {
    super(CardSchema, 'Card', [
      {
        name: 'userId_1_name_1',
        key: (record: Doc) => `${String(record.userId)}|${String(record.name).toLocaleLowerCase('es')}`,
      },
    ]);
  }
}

/** Colección `recurringcharges`: sin índices únicos (dos cargos iguales en una tarjeta son legítimos). */
export class InMemoryCharges extends InMemoryCollection {
  constructor() {
    super(RecurringChargeSchema, 'RecurringCharge');
  }
}
