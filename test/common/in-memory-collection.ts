import mongoose from 'mongoose';

/**
 * Colección de MongoDB en memoria, genérica, para los arneses de integración (metas de ahorro, tarjetas y cargos…).
 * Se construye con el esquema real del módulo: un modelo real de Mongoose sin conexión da los mismos setters (trim,
 * normalización de fechas), valores por defecto y validadores que la base de verdad. Solo `create` y `save` validan, como
 * en Mongoose; las actualizaciones (`findOneAndUpdate`, `updateOne`) castean pero no validan, así que las reglas que un
 * esquema no expresa en la actualización las tiene que revisar el servicio. Vive en test/ (no es producción).
 *
 * Cada operación cede el turno al resto de peticiones antes de ejecutarse (como el viaje a la red), así dos peticiones
 * simultáneas se entrelazan de verdad: ambas pueden leer "no existe" y el índice único (error E11000, código 11000) es lo
 * que frena a la segunda.
 */

export type Doc = Record<string, any>;
const ObjectId = mongoose.Types.ObjectId;

/** Un índice único del esquema: `key` devuelve el texto que identifica al registro dentro del índice. */
export interface UniqueIndex {
  name: string;
  key: (record: Doc) => string;
}

/** `fold`: comparar texto sin distinguir mayúsculas (sí tildes), como una intercalación con `strength` 2. */
const comparable = (value: unknown, fold = false): unknown => {
  if (value instanceof Date) return value.getTime();
  if (value instanceof ObjectId) return value.toString();
  return fold && typeof value === 'string' ? value.toLocaleLowerCase('es') : value;
};

const isOperator = (expected: unknown): expected is Doc =>
  typeof expected === 'object' &&
  expected !== null &&
  !(expected instanceof Date) &&
  !(expected instanceof ObjectId) &&
  Object.keys(expected).some((key) => key.startsWith('$'));

function apply(operator: string, actual: unknown, value: unknown, fold: boolean): boolean {
  if (operator === '$exists') return (actual !== undefined) === Boolean(value);
  // Como MongoDB, un campo ausente es igual a `null`.
  const normalize = (v: unknown) => comparable(v ?? null, fold);
  const left = normalize(actual) as any;
  const right = normalize(value) as any;
  switch (operator) {
    case '$eq':
      return left === right;
    case '$ne':
      return left !== right;
    case '$gt':
      return left > right;
    case '$gte':
      return left >= right;
    case '$lt':
      return left < right;
    case '$lte':
      return left <= right;
    case '$in':
      return (value as unknown[]).map(normalize).includes(left);
    case '$nin':
      return !(value as unknown[]).map(normalize).includes(left);
    default:
      throw new Error(`El arnés de pruebas no soporta el operador ${operator}`);
  }
}

function matches(record: Doc, filter: Doc = {}, fold = false): boolean {
  return Object.entries(filter).every(([field, expected]) => {
    if (field === '$and') return (expected as Doc[]).every((sub) => matches(record, sub, fold));
    if (field === '$or') return (expected as Doc[]).some((sub) => matches(record, sub, fold));
    const actual = record[field];
    // MongoDB compara un arreglo elemento por elemento; este arnés no: un resultado falso sería peor que fallar.
    if (Array.isArray(expected) || Array.isArray(actual)) {
      throw new Error(`El arnés de pruebas no soporta filtros con arreglos (campo ${field})`);
    }
    if (isOperator(expected)) {
      return Object.entries(expected).every(([operator, value]) => apply(operator, actual, value, fold));
    }
    return comparable(actual ?? null, fold) === comparable(expected ?? null, fold);
  });
}

/** `{ period: -1 }`, `'-period'` o `[['period', -1]]` → comparador. */
function comparator(order: unknown, fold = false): (a: Doc, b: Doc) => number {
  const criteria: Array<[string, number]> = [];
  const directionOf = (direction: number | string) =>
    direction === -1 || direction === 'desc' || direction === 'descending' ? -1 : 1;
  if (typeof order === 'string') {
    for (const part of order.split(/\s+/).filter(Boolean)) {
      criteria.push(part.startsWith('-') ? [part.slice(1), -1] : [part, 1]);
    }
  } else if (Array.isArray(order)) {
    for (const [field, direction] of order as Array<[string, number | string]>)
      criteria.push([field, directionOf(direction)]);
  } else if (order && typeof order === 'object') {
    for (const [field, direction] of Object.entries(order as Record<string, number | string>)) {
      criteria.push([field, directionOf(direction)]);
    }
  }
  return (a, b) => {
    for (const [field, direction] of criteria) {
      const x = comparable(a[field]) as any;
      const y = comparable(b[field]) as any;
      if (fold && typeof x === 'string' && typeof y === 'string') {
        const difference = x.localeCompare(y, 'es', { sensitivity: 'accent' });
        if (difference !== 0) return Math.sign(difference) * direction;
        continue;
      }
      if (x < y) return -direction;
      if (x > y) return direction;
    }
    return 0;
  };
}

/** Como una Query de Mongoose: encadenable y no ejecuta nada hasta que se la espera con `await`. */
class Query<T> {
  isLean = false;
  order: unknown;
  cap: number | undefined;
  skipped = 0;
  collationOptions: Doc | undefined;

  constructor(private readonly run: (query: Query<T>) => Promise<T>) {}

  lean() {
    this.isLean = true;
    return this;
  }

  sort(order: unknown) {
    this.order = order;
    return this;
  }

  limit(cap: number) {
    this.cap = cap;
    return this;
  }

  skip(skipped: number) {
    this.skipped = skipped;
    return this;
  }

  select() {
    return this;
  }

  session() {
    return this;
  }

  collation(options?: Doc) {
    this.collationOptions = options;
    return this;
  }

  exec(): Promise<T> {
    return this.run(this);
  }

  // Una Query de Mongoose se puede `await`ear directamente; por eso este objeto es "thenable" a propósito.
  // oxlint-disable-next-line unicorn/no-thenable
  then<R1 = T, R2 = never>(ok?: (value: T) => R1 | PromiseLike<R1>, fail?: (error: unknown) => R2 | PromiseLike<R2>) {
    return this.exec().then(ok, fail);
  }

  catch<R = never>(fail: (error: unknown) => R | PromiseLike<R>) {
    return this.exec().catch(fail);
  }
}

/** Documento hidratado: `id`, `toObject()`, `save()` y `deleteOne()` como el de Mongoose, sobre los datos guardados. */
class HydratedDoc {
  [field: string]: any;

  constructor(collection: InMemoryCollection, record: Doc) {
    // No enumerable: así no se copia con `{ ...doc }` ni aparece en `toObject()`.
    Object.defineProperty(this, 'collection', { value: collection, enumerable: false });
    // Lo leído, para saber qué se modificó antes de `save()`.
    Object.defineProperty(this, 'original', { value: record, enumerable: false, writable: true });
    Object.assign(this, record);
  }

  get id(): string {
    return String(this._id);
  }

  toObject(): Doc {
    return Object.fromEntries(this.collection.fields.map((field: string) => [field, this[field]]));
  }

  toJSON(): Doc {
    return this.toObject();
  }

  save(options?: { validateModifiedOnly?: boolean }): Promise<HydratedDoc> {
    return this.collection.persist(this, options);
  }

  deleteOne() {
    return this.collection.deleteOne({ _id: this._id });
  }
}

const pause = () => new Promise<void>((resolve) => setImmediate(resolve));

export type Operation = 'read' | 'create' | 'update' | 'delete';

export const duplicateKeyError = (detail = 'indice') =>
  Object.assign(new Error(`E11000 duplicate key error ${detail}`), { code: 11000 });

let modelCounter = 0;

export class InMemoryCollection {
  records: Doc[] = [];
  /** Si es `true`, toda escritura (crear, guardar, actualizar, borrar) falla como si la base no respondiera. */
  failWrites = false;
  /**
   * Se llama al llegar cada operación, antes de ejecutarla. Si devuelve una promesa, la operación espera: así una prueba
   * detiene una petición en un punto exacto y cruza otra con ella.
   */
  onOperation?: (operation: Operation) => Promise<void> | void;
  /**
   * Si es `true`, `find`, `findOne` y `exists` respetan `.collation()` con `strength` 1 o 2: el texto se compara y se
   * ordena sin distinguir mayúsculas. Sin intercalación en la consulta, como en MongoDB, la comparación es exacta.
   */
  protected readonly honorsCollation: boolean = false;
  /**
   * Si es `true`, `save()` escribe solo los campos modificados desde que se leyó el documento, como Mongoose: así una
   * edición no pisa lo que otra petición cambió entretanto en otros campos.
   */
  protected readonly savesOnlyModified: boolean = false;
  /** Los campos que guarda el esquema (sin `__v`): lo que devuelve `toObject()`. */
  readonly fields: string[];
  private readonly model;

  constructor(
    readonly schema: mongoose.Schema,
    private readonly name: string,
    private readonly uniqueIndexes: UniqueIndex[] = [],
  ) {
    // Un modelo real de Mongoose sobre el esquema real, sin conexión.
    this.model = mongoose.createConnection().model(`${name}InMemory${modelCounter++}`, schema);
    this.fields = Object.keys(schema.paths).filter((field) => field !== '__v');
  }

  /** Lo guardado, tal cual. Para comprobar el estado de la base en las pruebas. */
  get docs(): Doc[] {
    return this.records;
  }

  private hydrate(record: Doc): HydratedDoc {
    return new HydratedDoc(this, { ...record });
  }

  private folds(query: { collationOptions?: Doc }): boolean {
    return this.honorsCollation && (query.collationOptions?.strength ?? 3) <= 2;
  }

  private result(
    query: { isLean: boolean; order: unknown; skipped: number; cap: number | undefined; collationOptions?: Doc },
    records: Doc[],
  ): any[] {
    const sorted = query.order ? [...records].sort(comparator(query.order, this.folds(query))) : [...records];
    const sliced = sorted.slice(query.skipped, query.cap ? query.skipped + query.cap : undefined);
    return sliced.map((record) => (query.isLean ? { ...record } : this.hydrate(record)));
  }

  /** El «viaje a la red» de cada operación, con el punto de control de `onOperation`. */
  private async turn(operation: Operation): Promise<void> {
    await pause();
    await this.onOperation?.(operation);
  }

  private checkWrite(): void {
    if (this.failWrites) throw new Error('Fallo simulado de la base de datos');
  }

  /** Lanza el error de clave duplicada si otro registro ya ocupa la misma clave de algún índice único. */
  private checkUniqueness(record: Doc, ignore?: Doc): void {
    for (const { name, key } of this.uniqueIndexes) {
      if (this.records.some((other) => other !== ignore && key(other) === key(record))) {
        throw duplicateKeyError(`collection: ${this.name} index: ${name}`);
      }
    }
  }

  private applyUpdate(record: Doc, update: Doc): void {
    // Solo `$set` (y `$setOnInsert` en un `upsert`): ignorar en silencio otro operador dejaría pasar una prueba por error.
    for (const operator of Object.keys(update)) {
      if (operator.startsWith('$') && operator !== '$set' && operator !== '$setOnInsert') {
        throw new Error(`El arnés de pruebas no soporta el operador de actualización ${operator}`);
      }
    }
    const changes: Doc =
      update.$set ?? Object.fromEntries(Object.entries(update).filter(([key]) => !key.startsWith('$')));
    const updated = {
      ...new this.model({ ...record, ...changes }).toObject(),
      createdAt: record.createdAt,
      updatedAt: new Date(),
    };
    this.checkUniqueness(updated, record);
    Object.assign(record, updated);
  }

  async create(data: Doc): Promise<HydratedDoc> {
    await this.turn('create');
    this.checkWrite();
    const instance = new this.model(data);
    await instance.validate();
    const now = new Date();
    const record = { ...instance.toObject(), createdAt: now, updatedAt: now };
    this.checkUniqueness(record);
    this.records.push(record);
    return this.hydrate(record);
  }

  async persist(doc: HydratedDoc, options: { validateModifiedOnly?: boolean } = {}): Promise<HydratedDoc> {
    await this.turn('update');
    this.checkWrite();
    const instance = new this.model(doc.toObject());
    const modified = () => this.fields.filter((field) => comparable(doc[field]) !== comparable(doc.original[field]));
    await instance.validate(options.validateModifiedOnly ? modified() : undefined);
    const record = this.records.find((r) => String(r._id) === String(doc._id));
    if (!record) throw new Error('El documento ya no existe');
    const changes: Doc = instance.toObject();
    if (this.savesOnlyModified) {
      for (const field of Object.keys(changes)) {
        if (comparable(doc[field]) === comparable(doc.original[field])) delete changes[field];
      }
    }
    this.applyUpdate(record, changes);
    Object.assign(doc, record);
    doc.original = { ...record };
    return doc;
  }

  find(filter: Doc = {}) {
    return new Query<any[]>(async (query) => {
      await this.turn('read');
      return this.result(
        query,
        this.records.filter((r) => matches(r, filter, this.folds(query))),
      );
    });
  }

  findOne(filter: Doc = {}) {
    return new Query<any>(async (query) => {
      await this.turn('read');
      // Como en MongoDB, `.sort()` decide cuál es «el primero»: se ordena antes de quedarse con uno.
      const found = this.records.filter((r) => matches(r, filter, this.folds(query)));
      return this.result(query, found)[0] ?? null;
    });
  }

  findById(id: unknown) {
    return this.findOne({ _id: id });
  }

  /** El alta de un `upsert`: las igualdades del filtro más `$setOnInsert` y los cambios, como en MongoDB. */
  private upsert(filter: Doc, update: Doc): Doc {
    const equalities = Object.entries(filter).filter(([key, value]) => !key.startsWith('$') && !isOperator(value));
    const changes = update.$set ?? Object.fromEntries(Object.entries(update).filter(([key]) => !key.startsWith('$')));
    const data = { ...Object.fromEntries(equalities), ...update.$setOnInsert, ...changes };
    const now = new Date();
    const record = { ...new this.model(data).toObject(), createdAt: now, updatedAt: now };
    this.checkUniqueness(record);
    this.records.push(record);
    return record;
  }

  findOneAndUpdate(filter: Doc, update: Doc, options: Doc = {}) {
    return new Query<any>(async (query) => {
      await this.turn('update');
      this.checkWrite();
      const returnsAfter = options.new === true || options.returnDocument === 'after';
      const record = this.records.find((r) => matches(r, filter));
      if (!record) {
        if (!options.upsert) return null;
        const created = this.upsert(filter, update);
        return returnsAfter ? this.result(query, [created])[0] : null;
      }
      const before = { ...record };
      this.applyUpdate(record, update);
      const returned = returnsAfter ? record : before;
      return this.result(query, [returned])[0];
    });
  }

  findByIdAndUpdate(id: unknown, update: Doc, options: Doc = {}) {
    return this.findOneAndUpdate({ _id: id }, update, options);
  }

  updateOne(filter: Doc, update: Doc, options: Doc = {}) {
    return new Query<Doc>(async () => {
      await this.turn('update');
      this.checkWrite();
      const record = this.records.find((r) => matches(r, filter));
      if (!record) {
        if (options.upsert) this.upsert(filter, update);
        return { acknowledged: true, matchedCount: 0, modifiedCount: 0, upsertedCount: options.upsert ? 1 : 0 };
      }
      this.applyUpdate(record, update);
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    });
  }

  /** Actualiza todos los registros que cumplan el filtro (con `$set` o con los campos directos). */
  updateMany(filter: Doc, update: Doc) {
    return new Query<Doc>(async () => {
      await this.turn('update');
      this.checkWrite();
      const found = this.records.filter((r) => matches(r, filter));
      for (const record of found) this.applyUpdate(record, update);
      return { acknowledged: true, matchedCount: found.length, modifiedCount: found.length };
    });
  }

  async insertMany(list: Doc[]): Promise<HydratedDoc[]> {
    const created: HydratedDoc[] = [];
    for (const data of list) created.push(await this.create(data));
    return created;
  }

  findOneAndDelete(filter: Doc) {
    return new Query<any>(async (query) => {
      await this.turn('delete');
      this.checkWrite();
      const record = this.records.find((r) => matches(r, filter));
      if (!record) return null;
      this.records = this.records.filter((r) => r !== record);
      return this.result(query, [record])[0];
    });
  }

  findByIdAndDelete(id: unknown) {
    return this.findOneAndDelete({ _id: id });
  }

  deleteOne(filter: Doc) {
    return new Query<Doc>(async () => {
      await this.turn('delete');
      this.checkWrite();
      const record = this.records.find((r) => matches(r, filter));
      if (record) this.records = this.records.filter((r) => r !== record);
      return { acknowledged: true, deletedCount: record ? 1 : 0 };
    });
  }

  deleteMany(filter: Doc = {}) {
    return new Query<Doc>(async () => {
      await this.turn('delete');
      this.checkWrite();
      const before = this.records.length;
      this.records = this.records.filter((r) => !matches(r, filter));
      return { acknowledged: true, deletedCount: before - this.records.length };
    });
  }

  countDocuments(filter: Doc = {}) {
    return new Query<number>(async () => {
      await this.turn('read');
      return this.records.filter((r) => matches(r, filter)).length;
    });
  }

  exists(filter: Doc) {
    return new Query<Doc | null>(async (query) => {
      await this.turn('read');
      const record = this.records.find((r) => matches(r, filter, this.folds(query)));
      return record ? { _id: record._id } : null;
    });
  }
}

/** Claves de idempotencia en memoria, con la garantía del índice único: dos altas simultáneas de la misma clave no pasan. */
export class InMemoryIdempotencyKeys {
  docs: Doc[] = [];

  async create(data: Doc) {
    await Promise.resolve();
    if (this.docs.some((d) => String(d.userId) === String(data.userId) && d.key === data.key)) {
      throw duplicateKeyError('collection: idempotencykeys index: userId_1_key_1');
    }
    const doc = { _id: new ObjectId(), response: null, createdAt: new Date(), ...data };
    this.docs.push(doc);
    return doc;
  }

  async findOne({ userId, key }: Doc) {
    return this.docs.find((d) => String(d.userId) === String(userId) && d.key === key) ?? null;
  }

  async updateOne({ _id }: Doc, changes: Doc) {
    Object.assign(this.docs.find((d) => String(d._id) === String(_id)) ?? {}, changes);
  }

  async deleteOne({ _id }: Doc) {
    this.docs = this.docs.filter((d) => String(d._id) !== String(_id));
  }
}
