import { Logger } from '@nestjs/common';
import mongoose from 'mongoose';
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
    const seeder = new CategorySeeder({ countDocuments, insertMany } as never);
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
