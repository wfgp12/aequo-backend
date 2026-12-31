import { Logger } from '@nestjs/common';
import mongoose from 'mongoose';
import { RealInMemoryCategories } from '../../test/cards/purchases-collections.js';
import { OTHER_USER_ID, USER_ID } from '../../test/common/helpers.js';
import { TransactionType } from '../transactions/transaction.enums.js';
import { CategorySchema } from './category.schema.js';
import { CategorySeeder } from './category-seeder.service.js';
import { DEFAULT_CATEGORIES } from './default-categories.js';

describe('Categorías generales iniciales', () => {
  const CategoryModel = mongoose.model('CategorySeederOnlyForTests', CategorySchema);

  it('son las del mockup: cinco de egreso, "Salario" y "Otros ingresos"', () => {
    expect(DEFAULT_CATEGORIES.map((c) => `${c.type}:${c.name}`).sort()).toEqual([
      'EXPENSE:Alimentación',
      'EXPENSE:Hogar',
      'EXPENSE:Otros egresos',
      'EXPENSE:Salud',
      'EXPENSE:Transporte',
      'INCOME:Otros ingresos',
      'INCOME:Salario',
    ]);
  });

  it('cada una trae su clave del sistema, para que el cliente la traduzca (ADR-0019); el nombre queda en español', () => {
    expect(Object.fromEntries(DEFAULT_CATEGORIES.map((c) => [c.name, c.systemKey]))).toEqual({
      Alimentación: 'FOOD',
      Transporte: 'TRANSPORT',
      Hogar: 'HOME',
      Salud: 'HEALTH',
      'Otros egresos': 'OTHER_EXPENSES',
      'Otros ingresos': 'OTHER_INCOME',
      Salario: 'SALARY',
    });
  });

  it('hay exactamente una categoría de respaldo por tipo, para reasignar los movimientos al eliminar una categoría', () => {
    for (const type of Object.values(TransactionType)) {
      const fallbacks = DEFAULT_CATEGORIES.filter((c) => c.type === type && c.isFallback);

      expect(fallbacks, `tipo ${type}`).toHaveLength(1);
    }
  });

  it('ningún nombre se repite dentro de un mismo tipo, sin distinguir mayúsculas', () => {
    const keys = DEFAULT_CATEGORIES.map((c) => `${c.type}:${c.name.toLocaleLowerCase('es')}`);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('todas son válidas según el esquema', () => {
    for (const category of DEFAULT_CATEGORIES) {
      expect(new CategoryModel(category).validateSync(), category.name).toBeUndefined();
    }
  });
});

describe('CategorySeeder', () => {
  const createScenario = (existingDefaults: number) => {
    const insertMany = vi.fn(async () => []);
    const countDocuments = vi.fn(async () => existingDefaults);
    // El arranque además completa el icono de las generales (CA-RF52-19).
    const updateOne = vi.fn(async () => ({}));
    const updateMany = vi.fn(async () => ({}));
    const seeder = new CategorySeeder({ countDocuments, insertMany, updateOne, updateMany } as never);
    return { seeder, insertMany, countDocuments };
  };

  it('siembra las generales cuando la base no tiene ninguna', async () => {
    const { seeder, insertMany, countDocuments } = createScenario(0);

    await seeder.onApplicationBootstrap();

    expect(countDocuments).toHaveBeenCalledWith({ isDefault: true });
    expect(insertMany).toHaveBeenCalledTimes(1);
    const seeded = (insertMany.mock.calls[0] as unknown as Array<Array<Record<string, unknown>>>)[0];
    expect(seeded).toHaveLength(DEFAULT_CATEGORIES.length);
    expect(seeded).toHaveLength(7);
  });

  it('las categorías sembradas son generales del sistema: sin dueño, predeterminadas y con su clave del sistema', async () => {
    const { seeder, insertMany } = createScenario(0);

    await seeder.onApplicationBootstrap();

    const seeded = (insertMany.mock.calls[0] as unknown as Array<Array<Record<string, unknown>>>)[0];
    expect(seeded.map((c) => c.systemKey).sort()).toEqual([
      'FOOD',
      'HEALTH',
      'HOME',
      'OTHER_EXPENSES',
      'OTHER_INCOME',
      'SALARY',
      'TRANSPORT',
    ]);
    for (const category of seeded) {
      expect(category.userId).toBeNull();
      expect(category.isDefault).toBe(true);
    }
    expect(seeded.filter((c) => c.isFallback)).toHaveLength(2);
  });

  it('CA-RF12-09 al sembrar deja constancia con cuántas categorías sembró, y si no siembra no dice nada', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    await createScenario(1).seeder.onApplicationBootstrap();
    expect(log).not.toHaveBeenCalled();

    await createScenario(0).seeder.onApplicationBootstrap();
    expect(log).toHaveBeenCalledWith(`Categorías generales sembradas: ${DEFAULT_CATEGORIES.length}`);
    log.mockRestore();
  });

  it('no siembra nada si ya existe alguna general, así repetir el arranque no duplica y no pisa lo que cambie el administrador', async () => {
    const { seeder, insertMany } = createScenario(1);

    await seeder.onApplicationBootstrap();

    expect(insertMany).not.toHaveBeenCalled();
  });
});

// RF-52 (issue #125): el icono de las generales al arrancar. Con la colección en memoria sobre el esquema real, para
// comprobar lo que queda guardado. El arnés admite para completarlo `updateOne`, `updateMany`, `findOneAndUpdate` o
// `find` + `save()`; no admite `bulkWrite` ni actualizaciones con pipeline.
describe('CategorySeeder: icono de las categorías', () => {
  const KEYS = ['FOOD', 'TRANSPORT', 'HOME', 'HEALTH', 'SALARY', 'OTHER_EXPENSES', 'OTHER_INCOME'];
  /** El documento guardado no tiene el campo `icon`. */
  const ABSENT = Symbol('sin icon');
  let categories: RealInMemoryCategories;

  beforeEach(() => {
    categories = new RealInMemoryCategories();
  });

  const start = () => new CategorySeeder(categories as never).onApplicationBootstrap();

  const seed = async (name: string, systemKey: string | null, icon: unknown = ABSENT, userId: string | null = null) => {
    await categories.create({
      userId: userId ? new mongoose.Types.ObjectId(userId) : null,
      name,
      type: 'EXPENSE',
      isDefault: userId === null,
      systemKey,
    });
    const record = categories.records.at(-1)!;
    if (icon === ABSENT) delete record.icon;
    else record.icon = icon;
    return record;
  };

  /** Lo guardado, sin la marca de tiempo de la última escritura. */
  const stored = () =>
    categories.records.map(({ updatedAt: _updated, ...record }) => JSON.parse(JSON.stringify(record)));
  const iconsByName = () => Object.fromEntries(categories.records.map((record) => [record.name, record.icon]));

  it('CA-RF52-18 una base nueva se siembra con el icono de cada general', async () => {
    await start();

    expect(Object.fromEntries(categories.records.map((c) => [c.systemKey, c.icon]))).toEqual(
      Object.fromEntries(KEYS.map((key) => [key, key])),
    );
  });

  it('CA-RF52-19 completa las generales sin icono según su systemKey, sin crear ni cambiar nada más', async () => {
    for (const key of KEYS) await seed(key === 'FOOD' ? 'Mercado renombrado' : `General ${key}`, key);
    const before = stored();

    await start();

    expect(stored()).toEqual(before.map((record) => ({ ...record, icon: record.systemKey })));
  });

  it('CA-RF52-20 no pisa lo que ya tiene el campo: el del administrador, null o un valor desconocido', async () => {
    await seed('Con icono', 'FOOD', 'PET');
    await seed('Con null', 'HOME', null);
    await seed('Con desconocido', 'HEALTH', 'UNICORN');
    await seed('Sin campo', 'TRANSPORT');

    await start();

    expect(iconsByName()).toEqual({
      'Con icono': 'PET',
      'Con null': null,
      'Con desconocido': 'UNICORN',
      'Sin campo': 'TRANSPORT',
    });
  });

  it('CA-RF52-21 no escribe en las propias ni en las generales sin systemKey conocido', async () => {
    await seed('Propia de A', null, ABSENT, USER_ID);
    await seed('Propia de B', 'FOOD', ABSENT, OTHER_USER_ID);
    await seed('General sin clave', null);
    await seed('General con clave desconocida', 'PETS');
    await seed('Transporte', 'TRANSPORT');
    const before = stored();

    await start();

    // Solo se completa la general conocida, que es la prueba de que el arranque sí corrió.
    expect(stored()).toEqual(before.map((r) => (r.systemKey === 'TRANSPORT' ? { ...r, icon: 'TRANSPORT' } : r)));
  });

  it('CA-RF52-22 repetir el arranque no cambia ni crea nada, tampoco lo que el administrador cambió después', async () => {
    await start();
    expect(categories.records.map((c) => c.icon)).not.toContain(undefined);
    categories.records.find((c) => c.systemKey === 'FOOD')!.icon = 'PET';
    const before = JSON.stringify(categories.records);

    await start();

    expect(JSON.stringify(categories.records)).toBe(before);
  });
});
