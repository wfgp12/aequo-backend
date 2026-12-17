import mongoose from 'mongoose';
import { RecurringIncomeSchema } from '../../src/incomes/recurring-income.schema.js';
import { TransactionSchema } from '../../src/transactions/transaction.schema.js';
import { InMemoryCollection, type Doc, type UniqueIndex } from '../common/in-memory-collection.js';
import { aggregation } from '../savings/in-memory-collections.js';

/**
 * Colecciones en memoria del paquete 7.2.1 (RF-44). Vive en test/ (no es producción).
 *
 * Las pruebas no saben cómo evita el servicio que un mes se genere dos veces (puede ser un índice único en las
 * transacciones, una marca en el ingreso recurrente…): por eso las dos colecciones hacen cumplir los índices únicos
 * que DECLARAN sus esquemas reales, con la semántica de MongoDB (incluidos los parciales y los dispersos). Así, si el
 * servicio se apoya en un índice del esquema, la prueba lo respeta como lo haría la base; y si no se apoya en ninguno,
 * la prueba de concurrencia lo detecta.
 *
 * Operaciones que el servicio puede usar sobre ellas (las de `InMemoryCollection`): `find`, `findOne`, `findById`,
 * `create`, `insertMany`, `findOneAndUpdate`, `updateOne`, `updateMany` (con `$set`, o `$setOnInsert` con `upsert`),
 * `findOneAndDelete`, `deleteOne`, `deleteMany`, `countDocuments`, `exists` y, en transacciones, `aggregate`.
 */

const ObjectId = mongoose.Types.ObjectId;

const comparable = (value: unknown): string => {
  if (value === undefined || value === null) return 'null';
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (value instanceof ObjectId) return `id:${value.toString()}`;
  return `${typeof value}:${String(value)}`;
};

const hasType = (value: unknown, type: string): boolean => {
  if (type === 'objectId') return value instanceof ObjectId;
  if (type === 'date') return value instanceof Date;
  if (type === 'string' || type === 'bool' || type === 'boolean') return typeof value === (type === 'string' ? 'string' : 'boolean');
  if (type === 'number' || type === 'double' || type === 'int' || type === 'long') return typeof value === 'number';
  return false;
};

/** ¿Entra el documento en el índice parcial? Soporta `$type`, `$exists` e igualdad, que es lo que se usa en este repo. */
const inPartialIndex = (doc: Doc, filter: Doc | undefined): boolean =>
  !filter ||
  Object.entries(filter).every(([field, condition]) => {
    const value = doc[field];
    if (condition && typeof condition === 'object' && !(condition instanceof ObjectId) && !(condition instanceof Date)) {
      return Object.entries(condition).every(([operator, expected]) => {
        if (operator === '$type') return hasType(value, String(expected));
        if (operator === '$exists') return (value !== undefined) === Boolean(expected);
        if (operator === '$eq') return comparable(value) === comparable(expected);
        throw new Error(`El arnés de pruebas no soporta ${operator} en un índice parcial`);
      });
    }
    return comparable(value) === comparable(condition);
  });

/** Los índices únicos que declara el esquema, para que la colección en memoria los haga cumplir. */
export function uniqueIndexesOf(schema: mongoose.Schema): UniqueIndex[] {
  return schema
    .indexes()
    .filter(([, options]) => (options as Doc | undefined)?.unique)
    .map(([fields, options]) => {
      const names = Object.keys(fields);
      const { partialFilterExpression, sparse } = options as Doc;
      return {
        name: names.join('_'),
        key: (doc: Doc) => {
          const skipped = !inPartialIndex(doc, partialFilterExpression) || (sparse && names.every((n) => doc[n] === undefined));
          // Un documento fuera del índice no choca con nadie: su clave es única.
          return skipped ? `fuera-del-indice|${doc._id}` : names.map((name) => comparable(doc[name])).join('|');
        },
      };
    });
}

/** `transactions` sobre el esquema real, con los índices únicos que declare (hoy ninguno). Soporta `aggregate`. */
export class IndexedTransactions extends InMemoryCollection {
  constructor() {
    super(TransactionSchema, 'Transaction', uniqueIndexesOf(TransactionSchema));
  }

  aggregate(stages: Doc[]) {
    return aggregation(this.docs, stages);
  }
}

/**
 * `recurringincomes` sobre el esquema real. Como Mongoose, `save()` escribe solo los campos modificados (así una edición
 * no pisa lo que otra petición cambió entretanto en otros campos).
 */
export class InMemoryRecurringIncomes extends InMemoryCollection {
  constructor() {
    super(RecurringIncomeSchema, 'RecurringIncome', uniqueIndexesOf(RecurringIncomeSchema));
  }

  protected override readonly savesOnlyModified = true;
}
