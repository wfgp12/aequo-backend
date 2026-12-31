import mongoose from 'mongoose';
import { TransactionType } from '../transactions/transaction.enums.js';
import { CATEGORY_NAME_MAX_LENGTH, CategorySchema } from './category.schema.js';

// Criterio del 2.3.1: el esquema permite asociar categorías a transacciones de ingreso y de egreso.
describe('Esquema de Categoría', () => {
  const CategoryModel = mongoose.model('CategoryOnlyForTests', CategorySchema);
  const fieldsWithErrors = (data: Record<string, unknown>) =>
    Object.keys(new CategoryModel(data).validateSync()?.errors ?? {});

  it('guarda el dueño, el nombre, el tipo, las dos marcas de categoría general, la clave del sistema y el icono, y nada más', () => {
    const fields = Object.keys(CategorySchema.paths).filter(
      (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
    );

    expect(fields.sort()).toEqual(['icon', 'isDefault', 'isFallback', 'name', 'systemKey', 'type', 'userId']);
  });

  it.each(Object.values(TransactionType))('acepta una categoría de tipo %s', (type) => {
    expect(fieldsWithErrors({ name: 'Mascotas', type })).toEqual([]);
  });

  it('rechaza un tipo que no sea INCOME ni EXPENSE', () => {
    expect(fieldsWithErrors({ name: 'Mascotas', type: 'OTRO' })).toEqual(['type']);
  });

  describe('dueño (ADR-002)', () => {
    it('es opcional y vale null por defecto: así se representan las generales del sistema', () => {
      const general = new CategoryModel({ name: 'Salud', type: 'EXPENSE' });

      expect(general.userId).toBeNull();
      expect(general.validateSync()).toBeUndefined();
    });

    it('acepta el id de un usuario y rechaza un texto que no es un id', () => {
      const owner = new mongoose.Types.ObjectId();

      expect(fieldsWithErrors({ name: 'Mascotas', type: 'EXPENSE', userId: owner })).toEqual([]);
      expect(fieldsWithErrors({ name: 'Mascotas', type: 'EXPENSE', userId: 'no-es-un-id' })).toEqual(['userId']);
    });
  });

  it('CA-RF52-23 el icono es TAG por defecto y solo admite las claves de la lista', () => {
    const keys = ['TAG', 'FOOD', 'TRANSPORT', 'HOME', 'HEALTH', 'SALARY', 'OTHER_EXPENSES', 'OTHER_INCOME'];
    keys.push('PET', 'GIFT', 'EDUCATION', 'TRAVEL', 'CLOTHING', 'PHONE', 'LEISURE');
    const data = { name: 'Mascotas', type: 'EXPENSE' };

    expect(new CategoryModel(data).get('icon')).toBe('TAG');
    for (const icon of keys) expect(fieldsWithErrors({ ...data, icon }), icon).toEqual([]);
    expect(fieldsWithErrors({ ...data, icon: 'UNICORN' })).toEqual(['icon']);
  });

  describe('nombre', () => {
    it.each(['name', 'type'])('%s es obligatorio', (field) => {
      const data: Record<string, unknown> = { name: 'Mascotas', type: 'EXPENSE' };
      delete data[field];

      expect(fieldsWithErrors(data)).toContain(field);
    });

    it('se recortan los espacios de los extremos', () => {
      expect(new CategoryModel({ name: '  Mascotas  ', type: 'EXPENSE' }).name).toBe('Mascotas');
    });

    it.each(['', '   '])('rechaza un nombre vacío (%j)', (name) => {
      expect(fieldsWithErrors({ name, type: 'EXPENSE' })).toContain('name');
    });

    it(`acepta ${CATEGORY_NAME_MAX_LENGTH} caracteres y rechaza uno más`, () => {
      expect(fieldsWithErrors({ name: 'x'.repeat(CATEGORY_NAME_MAX_LENGTH), type: 'EXPENSE' })).toEqual([]);
      expect(fieldsWithErrors({ name: 'x'.repeat(CATEGORY_NAME_MAX_LENGTH + 1), type: 'EXPENSE' })).toEqual(['name']);
    });
  });

  it('isDefault e isFallback valen false por defecto: toda categoría nueva es personalizada', () => {
    const category = new CategoryModel({ name: 'Mascotas', type: 'EXPENSE' });

    expect(category.isDefault).toBe(false);
    expect(category.isFallback).toBe(false);
  });

  it('systemKey vale null por defecto: una categoría personalizada no tiene clave del sistema (ADR-0019)', () => {
    expect(new CategoryModel({ name: 'Mascotas', type: 'EXPENSE' }).systemKey).toBeNull();
  });

  it('tiene un índice por usuario y tipo para listar las categorías disponibles', () => {
    expect(CategorySchema.indexes()).toContainEqual([{ userId: 1, type: 1 }, expect.anything()]);
  });

  it('usa la colección categories y registra las fechas de creación y modificación', () => {
    expect(CategorySchema.get('collection')).toBe('categories');
    expect(CategorySchema.get('timestamps')).toBe(true);
  });
});
