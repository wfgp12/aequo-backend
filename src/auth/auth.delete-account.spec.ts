import mongoose from 'mongoose';
import { AuthService } from './auth.service.js';

const { ObjectId } = mongoose.Schema.Types;
const USER_ID = '665f1c2e9b1d4a0012ab34cd';

// Esquemas reales de Mongoose: lo que importa es si declaran el campo `userId`.
const withUser = () => new mongoose.Schema({ userId: ObjectId, value: Number });
const withoutUser = () => new mongoose.Schema({ name: String });

function createScenario(collections: Record<string, mongoose.Schema>, failsOn?: string) {
  const calls: string[] = [];
  const models: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(collections)) {
    models[name] = {
      schema,
      deleteMany: vi.fn(async () => {
        calls.push(`deleteMany:${name}`);
        if (name === failsOn) {
          throw new Error('MongoDB no disponible');
        }
      }),
    };
  }
  const users = {
    schema: new mongoose.Schema({ firebaseUid: String }),
    deleteOne: vi.fn(async () => {
      calls.push('deleteOne:User');
      return { deletedCount: 1 };
    }),
    db: {
      modelNames: () => ['User', ...Object.keys(models)],
      model: (name: string) => (name === 'User' ? users : models[name]),
    },
  };
  const service = new AuthService(users as never, {} as never, {} as never);
  return { service, users, models, calls };
}

describe('AuthService.deleteAccount', () => {
  it('borra los datos del usuario en toda colección que declare userId y, al final, al propio usuario', async () => {
    const { service, users, models, calls } = createScenario({
      Transaction: withUser(),
      Category: withUser(),
      Card: withUser(),
      Setting: withoutUser(),
    });

    await service.deleteAccount(USER_ID);

    for (const name of ['Transaction', 'Category', 'Card']) {
      expect((models[name] as { deleteMany: unknown }).deleteMany).toHaveBeenCalledWith({
        userId: USER_ID,
      });
    }
    expect((models.Setting as { deleteMany: unknown }).deleteMany).not.toHaveBeenCalled();
    expect(users.deleteOne).toHaveBeenCalledWith({ _id: USER_ID });
    expect(calls.at(-1)).toBe('deleteOne:User');
    expect(calls).toHaveLength(4);
  });

  it('cubre sola las colecciones futuras: cualquier esquema nuevo con userId entra en el borrado', async () => {
    const { service, models } = createScenario({ CreditPurchase: withUser(), Budget: withUser() });

    await service.deleteAccount(USER_ID);

    expect((models.CreditPurchase as { deleteMany: unknown }).deleteMany).toHaveBeenCalledTimes(1);
    expect((models.Budget as { deleteMany: unknown }).deleteMany).toHaveBeenCalledTimes(1);
  });

  it('si falla el borrado de una colección no elimina al usuario y el error se propaga, para poder reintentar', async () => {
    const { service, users, calls } = createScenario(
      { Transaction: withUser(), Category: withUser() },
      'Transaction',
    );

    await expect(service.deleteAccount(USER_ID)).rejects.toThrow('MongoDB no disponible');

    expect(users.deleteOne).not.toHaveBeenCalled();
    expect(calls).toEqual(['deleteMany:Transaction']);
  });

  it('sin colecciones de datos solo elimina al usuario', async () => {
    const { service, users } = createScenario({});

    await service.deleteAccount(USER_ID);

    expect(users.deleteOne).toHaveBeenCalledTimes(1);
  });

  it('es idempotente: eliminar una cuenta que ya no existe no es un error', async () => {
    const { service, users } = createScenario({ Transaction: withUser() });
    users.deleteOne.mockResolvedValue({ deletedCount: 0 });

    await expect(service.deleteAccount(USER_ID)).resolves.toBeUndefined();
  });
});
