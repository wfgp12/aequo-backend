/// <reference types="vite/client" />
import mongoose from 'mongoose';

// Convención del CLAUDE.md §5 (ADR-0019): toda colección con datos de un usuario lo referencia con `userId`.
// AuthService.deleteAccount() solo borra las colecciones que declaran ese campo, así que esta prueba
// descubre TODOS los esquemas del proyecto y falla si alguno nuevo no lo declara (se quedaría sin borrar).
const modules = import.meta.glob('../**/*.schema.ts', { eager: true }) as Record<
  string,
  Record<string, unknown>
>;
const schemas = Object.values(modules)
  .flatMap((exported) => Object.entries(exported))
  .filter((entry): entry is [string, mongoose.Schema] => entry[1] instanceof mongoose.Schema)
  .map(([name, schema]) => ({ name, schema }));

// El usuario es el dueño de los datos: no se referencia a sí mismo.
const withUserData = schemas.filter(({ name }) => name !== 'UserSchema');

describe('Convención userId (eliminación de cuenta)', () => {
  it('descubre los esquemas del proyecto, incluido el de User', () => {
    expect(schemas.map((s) => s.name)).toContain('UserSchema');
    expect(withUserData.length).toBeGreaterThan(0);
  });

  it.each(withUserData.map((s) => [s.name, s.schema] as const))(
    '%s declara el campo userId como ObjectId',
    (_name, schema) => {
      const field = schema.path('userId');

      expect(field, 'falta el campo userId: deleteAccount no borraría esta colección').toBeDefined();
      expect(field.instance).toBe('ObjectId');
    },
  );
});
