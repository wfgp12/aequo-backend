import { ConfigModule } from '@nestjs/config';
import { getModelToken } from '@nestjs/mongoose';
import { Test } from '@nestjs/testing';
import { User } from '../users/user.schema.js';
import { Transaction } from '../transactions/transaction.schema.js';
import { RealInMemoryTransactions } from '../../test/cards/purchases-collections.js';
import { AuthModule } from './auth.module.js';
import { FIREBASE_AUTH } from './firebase-auth.provider.js';

const compileAuth = () =>
  Test.createTestingModule({
    imports: [ConfigModule.forRoot({ ignoreEnvFile: true, isGlobal: true }), AuthModule],
  })
    .overrideProvider(getModelToken(User.name))
    .useValue({})
    // El perfil cuenta las transacciones del usuario (paquete 108): `AuthModule` registra su modelo.
    .overrideProvider(getModelToken(Transaction.name))
    .useValue(new RealInMemoryTransactions())
    .overrideProvider(FIREBASE_AUTH)
    .useValue({})
    .compile();

describe('Configuración de la sesión', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('con JWT_SECRET el módulo de auth arranca', async () => {
    vi.stubEnv('JWT_SECRET', 'secreto-solo-para-pruebas');

    await expect(compileAuth()).resolves.toBeDefined();
  });

  it('sin JWT_SECRET el módulo falla al arrancar: nunca se firma con un secreto por defecto', async () => {
    vi.stubEnv('JWT_SECRET', undefined);

    await expect(compileAuth()).rejects.toThrow(/JWT_SECRET/);
  });
});
