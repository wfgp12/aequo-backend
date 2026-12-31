import mongoose from 'mongoose';

/**
 * Colecciones en memoria de transacciones y categorías, compartidas por los arneses de las pruebas de integración del
 * módulo de ahorro (`goals-harness.ts` y `progress-harness.ts`). El módulo de ahorro lee transacciones (para el progreso del
 * mes), así que cualquier arnés que lo monte debe sustituir también los modelos `Transaction` y `Category` que registra
 * el módulo de reportes. Vive en test/ (no es producción).
 *
 * Soportan `find`/`findOne` (con lean, select, session y sort encadenables y `await`eables), `create`, `countDocuments`
 * y `aggregate` con `$match` (sin castear ids, como MongoDB), `$group` (por un campo, por `null`, por el mes con
 * `$dateToString` `%Y-%m` o por un objeto compuesto de esas claves; con `$sum`, `$min` y `$max` sobre un campo) y `$sort`.
 */

export type Doc = Record<string, any>;
const ObjectId = mongoose.Types.ObjectId;

// ---------------------------------------------------------------------------------------------------------------------
// Evaluación de filtros y agregaciones con la semántica de MongoDB
// ---------------------------------------------------------------------------------------------------------------------

type Key = (value: unknown) => string;

/** `find` castea los ids como Mongoose: un string de id y un ObjectId iguales coinciden. */
export const flexibleKey: Key = (value) =>
  value instanceof Date ? String(value.getTime()) : String(value ?? null);
/** `aggregate` no castea nada, como MongoDB: un string no coincide con un ObjectId. */
const strictKey: Key = (value) => {
  // Como MongoDB, un campo ausente es igual a `null`.
  if (value === undefined) return strictKey(null);
  if (value instanceof Date) return `date:${value.getTime()}`;
  if (value instanceof ObjectId) return `id:${value.toString()}`;
  return `${typeof value}:${String(value)}`;
};
const isValue = (v: unknown) =>
  v === null ||
  typeof v !== 'object' ||
  v instanceof Date ||
  v instanceof ObjectId;

export function matches(doc: Doc, condition: Doc, key: Key): boolean {
  return Object.entries(condition).every(([field, expected]) => {
    if (field === '$and')
      return (expected as Doc[]).every((c) => matches(doc, c, key));
    if (field === '$or')
      return (expected as Doc[]).some((c) => matches(doc, c, key));
    const value = doc[field];
    if (isValue(expected)) return key(value) === key(expected);
    return Object.entries(expected as Doc).every(([operator, reference]) => {
      const comparable = (v: unknown) => (v instanceof Date ? v.getTime() : v);
      const left = comparable(value) as any;
      const right = comparable(reference) as any;
      if (operator === '$exists') return (value !== undefined) === Boolean(reference);
      if (operator === '$in')
        return (reference as unknown[]).some((r) => key(r) === key(value));
      if (operator === '$nin')
        return !(reference as unknown[]).some((r) => key(r) === key(value));
      if (operator === '$eq') return key(value) === key(reference);
      if (operator === '$ne') return key(value) !== key(reference);
      if (operator === '$gt') return left > right;
      if (operator === '$gte') return left >= right;
      if (operator === '$lt') return left < right;
      if (operator === '$lte') return left <= right;
      throw new Error(`Operador no soportado por la prueba: ${operator}`);
    });
  });
}

/** Una consulta que se puede `await`ear directamente, como las de Mongoose, y también encadenar con lean/select/sort/exec. */
export function queryOf<T = Doc[]>(get: (order: unknown) => T) {
  let order: unknown;
  const query = {
    lean: () => query,
    select: () => query,
    session: () => query,
    sort: (criterion: unknown) => {
      order = criterion;
      return query;
    },
    exec: async () => get(order),
    // Mongoose devuelve una consulta "thenable": por eso este objeto lo es a propósito.
    // oxlint-disable-next-line unicorn/no-thenable
    then: (ok: (v: T) => unknown, failure: (e: unknown) => unknown) =>
      Promise.resolve(get(order)).then(ok, failure),
  };
  return query;
}

function sortRows(rows: Doc[], criterion: unknown): Doc[] {
  if (!criterion || typeof criterion !== 'object') return rows;
  const pairs = Object.entries(criterion as Record<string, number>);
  return [...rows].sort((a, b) => {
    for (const [field, direction] of pairs) {
      const x = a[field] instanceof Date ? a[field].getTime() : a[field];
      const y = b[field] instanceof Date ? b[field].getTime() : b[field];
      if (x < y) return -direction;
      if (x > y) return direction;
    }
    return 0;
  });
}

/**
 * El valor de la clave de un `$group` para una fila: `null`, un campo (`"$campo"`), `{ $dateToString: { format:
 * "%Y-%m", date: "$campo" } }` (el mes en UTC, `YYYY-MM`) o un objeto compuesto de esas claves (`{ mes: ..., flujo: "$campo" }`).
 */
function keyValue(key: unknown, row: Doc): unknown {
  if (key === null) return null;
  if (typeof key === 'string' && key.startsWith('$')) return row[key.slice(1)];
  if (typeof key === 'object') {
    const formatText = (key as Doc).$dateToString;
    if (formatText) {
      if (formatText.format !== '%Y-%m')
        throw new Error(
          'La prueba solo soporta $dateToString con el formato "%Y-%m"',
        );
      return (row[String(formatText.date).slice(1)] as Date)
        .toISOString()
        .slice(0, 7);
    }
    return Object.fromEntries(
      Object.entries(key as Doc).map(([name, part]) => [
        name,
        keyValue(part, row),
      ]),
    );
  }
  throw new Error('Clave de $group no soportada por la prueba');
}

const keyOf = (value: unknown) =>
  value !== null &&
  typeof value === 'object' &&
  !(value instanceof Date) &&
  !(value instanceof ObjectId)
    ? JSON.stringify(value)
    : strictKey(value);

function accumulate(group: Doc, name: string, definition: Doc, row: Doc) {
  const { $sum, $min, $max } = definition;
  const getValue = (field: unknown) =>
    typeof field === 'string' ? row[field.slice(1)] : field;
  if ($sum !== undefined) group[name] = (group[name] ?? 0) + getValue($sum);
  else if ($min !== undefined)
    group[name] =
      group[name] === undefined
        ? getValue($min)
        : Math.min(group[name], getValue($min));
  else if ($max !== undefined)
    group[name] =
      group[name] === undefined
        ? getValue($max)
        : Math.max(group[name], getValue($max));
  else throw new Error(`Acumulador no soportado por la prueba: ${name}`);
}

function groupRows(rows: Doc[], { _id: key, ...accumulators }: Doc): Doc[] {
  const groups = new Map<string, Doc>();
  for (const row of rows) {
    const value = keyValue(key, row);
    const mapKey = keyOf(value);
    const group = groups.get(mapKey) ?? { _id: value };
    for (const [name, definition] of Object.entries(accumulators))
      accumulate(group, name, definition as Doc, row);
    groups.set(mapKey, group);
  }
  return [...groups.values()];
}

export function aggregation(docs: Doc[], stages: Doc[]) {
  return queryOf(() => {
    let rows: Doc[] = docs;
    for (const stage of stages) {
      if (stage.$match)
        rows = rows.filter((doc) =>
          matches(doc, stage.$match as Doc, strictKey),
        );
      else if (stage.$group) rows = groupRows(rows, stage.$group as Doc);
      else if (stage.$sort) rows = sortRows(rows, stage.$sort);
      else
        throw new Error(
          `Etapa no soportada por la prueba: ${Object.keys(stage).join(', ')}`,
        );
    }
    return rows;
  });
}

/** Transacciones en memoria con lo que usan el reporte, el progreso y el CRUD de transacciones. */
export class InMemoryTransactions {
  docs: Doc[] = [];

  add(userId: string, data: Doc = {}) {
    const _id = new ObjectId();
    const doc: Doc = {
      _id,
      id: _id.toString(),
      userId: new ObjectId(userId),
      type: 'EXPENSE',
      amount: 1000,
      date: new Date('2026-10-20T00:00:00.000Z'),
      categoryId: null,
      paymentMethod: 'CASH',
      description: '',
      flowType: 'REGULAR',
      cardId: null,
      debtId: null,
      createdAt: new Date('2026-10-20T15:30:00.000Z'),
      ...data,
    };
    doc.save = async () => doc;
    this.docs.push(doc);
    return doc;
  }

  async create(data: Doc) {
    return this.add(String(data.userId), data);
  }

  find(filterBy: Doc = {}) {
    return queryOf((order) =>
      sortRows(
        this.docs.filter((doc) => matches(doc, filterBy, flexibleKey)),
        order,
      ),
    );
  }

  /** Se puede `await`ear directamente o encadenar con `lean()`/`select()`/`session()`, como en Mongoose. */
  findOne(filterBy: Doc) {
    return queryOf(
      () =>
        this.docs.find((doc) => matches(doc, filterBy, flexibleKey)) ?? null,
    );
  }

  /** Como `findOne`: devuelve `{ _id }` si hay alguna transacción que cumpla el filtro, o `null`. */
  exists(filterBy: Doc) {
    return queryOf(() => {
      const doc = this.docs.find((d) => matches(d, filterBy, flexibleKey));
      return doc ? { _id: doc._id } : null;
    });
  }

  aggregate(stages: Doc[]) {
    return aggregation(this.docs, stages);
  }

  countDocuments(filterBy: Doc = {}) {
    return queryOf(
      () =>
        this.docs.filter((doc) => matches(doc, filterBy, flexibleKey)).length,
    );
  }

  async deleteOne({ _id }: Doc) {
    this.docs = this.docs.filter((doc) => String(doc._id) !== String(_id));
  }

  async deleteMany(filterBy: Doc = {}) {
    const before = this.docs.length;
    this.docs = this.docs.filter((doc) => !matches(doc, filterBy, flexibleKey));
    return { acknowledged: true, deletedCount: before - this.docs.length };
  }
}

/** Categorías generales en memoria: la siembra del arranque cuenta las predeterminadas y, con una, no siembra nada. */
export class InMemoryCategories {
  docs: Doc[] = [
    {
      _id: new ObjectId(),
      userId: null,
      name: 'Otros egresos',
      type: 'EXPENSE',
      isDefault: true,
      isFallback: true,
      systemKey: 'OTHER_EXPENSES',
    },
  ];

  async findById(id: string) {
    return this.docs.find((doc) => String(doc._id) === id) ?? null;
  }

  find(filterBy: Doc = {}) {
    return queryOf(() =>
      this.docs.filter((doc) => matches(doc, filterBy, flexibleKey)),
    );
  }

  // El arranque completa el icono de las generales (CA-RF52-19); aquí no se comprueba.
  async updateOne() {}
  async updateMany() {}

  async countDocuments() {
    return this.docs.filter((doc) => doc.isDefault).length;
  }
}

/** Fecha de calendario `YYYY-MM-DD` como se guarda: medianoche UTC. */
export const day = (text: string) => new Date(`${text}T00:00:00.000Z`);
