import mongoose from 'mongoose';
import { UserSchema } from './user.schema.js';

// Criterio del 1.3.1: el esquema almacena el UID de Firebase, el nombre y el correo, y el UID es único.
describe('Esquema de User', () => {
  const UserModel = mongoose.model('UserOnlyForTests', UserSchema);

  it('guarda el UID de Firebase, el nombre, el correo y la foto, y nada más (ni contraseñas)', () => {
    const fields = Object.keys(UserSchema.paths).filter(
      (field) => !['_id', '__v', 'createdAt', 'updatedAt'].includes(field),
    );

    expect(fields.sort()).toEqual(['email', 'firebaseUid', 'name', 'photoUrl']);
  });

  it('el UID de Firebase es único gracias a un índice único', () => {
    expect(UserSchema.indexes()).toContainEqual([
      { firebaseUid: 1 },
      expect.objectContaining({ unique: true }),
    ]);
  });

  it.each(['firebaseUid', 'name', 'email'])('%s es obligatorio', (field) => {
    const errors = new UserModel({}).validateSync()?.errors ?? {};

    expect(Object.keys(errors)).toContain(field);
  });

  it('con UID, nombre y correo el usuario es válido y la foto vale null por defecto', () => {
    const user = new UserModel({ firebaseUid: 'uid-1', name: 'Wilhen', email: 'w@gmail.com' });

    expect(user.validateSync()).toBeUndefined();
    expect(user.photoUrl).toBeNull();
  });

  it('usa la colección users y registra las fechas de creación y modificación', () => {
    expect(UserSchema.get('collection')).toBe('users');
    expect(UserSchema.get('timestamps')).toBe(true);
  });
});
