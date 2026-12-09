import { CategorySchema } from '../../src/categories/category.schema.js';
import { CreditPurchaseSchema } from '../../src/cards/credit-purchase.schema.js';
import { TransactionSchema } from '../../src/transactions/transaction.schema.js';
import { aggregation } from '../savings/in-memory-collections.js';
import { InMemoryCollection, type Doc } from '../common/in-memory-collection.js';

/**
 * Colección `creditpurchases` en memoria, sobre el esquema real de 5.2.1: sin índices únicos (dos compras iguales son
 * legítimas). Desde 3.1.5 los reportes leen las compras con `find` o con `aggregate` (`$match`, `$group` y `$sort`, como
 * las transacciones), así que soporta las dos. Está en test/ (no es producción).
 */
export class InMemoryPurchases extends InMemoryCollection {
  constructor() {
    super(CreditPurchaseSchema, 'CreditPurchase');
  }

  aggregate(stages: Doc[]) {
    return aggregation(this.docs, stages);
  }
}

/**
 * Colección `transactions` en memoria, sobre el esquema real, con lo que usan el CRUD de transacciones, los reportes
 * (`aggregate` con `$match`, `$group` y `$sort`) y los módulos que escriben en ella (tarjetas: avances). Está en test/.
 */
export class RealInMemoryTransactions extends InMemoryCollection {
  constructor() {
    super(TransactionSchema, 'Transaction');
  }

  aggregate(stages: Doc[]) {
    return aggregation(this.docs, stages);
  }
}

/** Colección `categories` en memoria, sobre el esquema real: generales (`userId` null) y personales. Está en test/. */
export class RealInMemoryCategories extends InMemoryCollection {
  constructor() {
    super(CategorySchema, 'Category');
  }
}
