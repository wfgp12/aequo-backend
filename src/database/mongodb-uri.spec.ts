import { buildMongoUri } from './mongodb-uri.js';

describe('buildMongoUri', () => {
  it('arma la URI de Atlas con la base aequo', () => {
    expect(
      buildMongoUri({ user: 'aequo_user', password: 'abc123', host: 'cluster0.ab1cd.mongodb.net' }),
    ).toBe(
      'mongodb+srv://aequo_user:abc123@cluster0.ab1cd.mongodb.net/aequo?retryWrites=true&w=majority',
    );
  });

  it('codifica los caracteres especiales de usuario y clave', () => {
    const uri = buildMongoUri({
      user: 'ana@mail',
      password: 'p@ss:w/rd#?%',
      host: 'cluster0.ab1cd.mongodb.net',
    });

    expect(uri).toContain('ana%40mail:p%40ss%3Aw%2Frd%23%3F%25@cluster0');
    expect(new URL(uri).password).toBe('p%40ss%3Aw%2Frd%23%3F%25');
  });
});
