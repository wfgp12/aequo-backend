import { UnauthorizedException } from '@nestjs/common';
import { AuthService, SESSION_SECONDS } from './auth.service.js';

const MEMBER_SINCE = '2026-10-17T18:08:00.000Z';

// Lo que devuelve la API.
const savedUser = {
  id: '665f1c2e9b1d4a0012ab34cd',
  name: 'Wilhen',
  email: 'wilhen@gmail.com',
  photoUrl: 'https://foto/1.png',
  memberSince: MEMBER_SINCE,
};

// Lo que devuelve MongoDB: la fecha de creación es un Date en `createdAt`.
const { memberSince: _omitted, ...documentFields } = savedUser;
const savedDocument = { ...documentFields, createdAt: new Date(MEMBER_SINCE) };

function createService() {
  const verifyIdToken = vi.fn();
  const orFail = vi.fn().mockResolvedValue(savedDocument);
  const findOneAndUpdate = vi.fn().mockReturnValue({ orFail });
  const findById = vi.fn();
  const generate = vi.fn().mockReturnValue('jwt-propio');
  const service = new AuthService(
    { findOneAndUpdate, findById } as never,
    { generate } as never,
    { verifyIdToken } as never,
  );
  return { service, verifyIdToken, findOneAndUpdate, findById, generate };
}

describe('AuthService', () => {
  describe('login', () => {
    it('crea o recupera al usuario por UID y devuelve un JWT propio de 24 h', async () => {
      const { service, verifyIdToken, findOneAndUpdate, generate } = createService();
      verifyIdToken.mockResolvedValue({
        uid: 'uid-1',
        email: 'wilhen@gmail.com',
        name: 'Wilhen',
        picture: 'https://foto/1.png',
      });

      const response = await service.login('id-token');

      expect(verifyIdToken).toHaveBeenCalledWith('id-token', true);
      expect(findOneAndUpdate).toHaveBeenCalledWith(
        { firebaseUid: 'uid-1' },
        {
          $setOnInsert: {
            name: 'Wilhen',
            email: 'wilhen@gmail.com',
            photoUrl: 'https://foto/1.png',
          },
        },
        { upsert: true, returnDocument: 'after' },
      );
      expect(generate).toHaveBeenCalledWith(savedUser.id);
      expect(response).toEqual({
        accessToken: 'jwt-propio',
        expiresIn: SESSION_SECONDS,
        user: savedUser,
      });
      expect(SESSION_SECONDS).toBe(86400);
    });

    it('usa la parte local del correo como nombre si Google no trae displayName', async () => {
      const { service, verifyIdToken, findOneAndUpdate } = createService();
      verifyIdToken.mockResolvedValue({ uid: 'uid-2', email: 'ana.perez@gmail.com' });

      await service.login('id-token');

      expect(findOneAndUpdate.mock.calls[0][1]).toEqual({
        $setOnInsert: { name: 'ana.perez', email: 'ana.perez@gmail.com', photoUrl: null },
      });
    });
  });

  describe('getProfile', () => {
    it('devuelve solo los datos públicos del usuario de la sesión, sin el UID de Firebase', async () => {
      const { service, findById } = createService();
      findById.mockResolvedValue({ ...savedDocument, firebaseUid: 'uid-secreto', _id: 'interno' });

      const profile = await service.getProfile(savedUser.id);

      expect(findById).toHaveBeenCalledWith(savedUser.id);
      expect(profile).toEqual(savedUser);
      expect(JSON.stringify(profile)).not.toContain('uid-secreto');
    });

    it('responde 401 con el mensaje de sesión inválida si el usuario ya no existe', async () => {
      const { service, findById } = createService();
      findById.mockResolvedValue(null);

      await expect(service.getProfile('665f1c2e9b1d4a0012ab34cd')).rejects.toThrow(
        new UnauthorizedException('Sesión inválida o vencida'),
      );
    });
  });

  describe('devLogin', () => {
    it('abre sesión del usuario de prueba fijo sin verificar ningún token', async () => {
      const { service, verifyIdToken, findOneAndUpdate, generate } = createService();

      const response = await service.devLogin();

      expect(verifyIdToken).not.toHaveBeenCalled();
      expect(findOneAndUpdate.mock.calls[0][0]).toEqual({ firebaseUid: 'dev-session-user' });
      expect(findOneAndUpdate.mock.calls[0][1]).toEqual({
        $setOnInsert: { name: 'Usuario de prueba', email: 'prueba@aequo.local', photoUrl: null },
      });
      expect(generate).toHaveBeenCalledWith(savedUser.id);
      expect(response.accessToken).toBe('jwt-propio');
    });
  });

  describe('verifyIdToken', () => {
    it.each(['auth/argument-error', 'auth/id-token-expired', 'auth/id-token-revoked'])(
      'responde 401 si Firebase rechaza el token (%s)',
      async (code) => {
        const { service, verifyIdToken, findOneAndUpdate } = createService();
        verifyIdToken.mockRejectedValue(Object.assign(new Error('x'), { code }));

        await expect(service.login('malo')).rejects.toThrow(
          new UnauthorizedException('ID Token inválido o vencido'),
        );
        expect(findOneAndUpdate).not.toHaveBeenCalled();
      },
    );

    it('responde 401 si el token no trae correo', async () => {
      const { service, verifyIdToken } = createService();
      verifyIdToken.mockResolvedValue({ uid: 'uid-3' });

      await expect(service.login('sin-correo')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });

    it('propaga los errores que no son de token (no los disfraza de 401)', async () => {
      const { service, verifyIdToken } = createService();
      const networkFailure = Object.assign(new Error('red caída'), { code: 'app/network-error' });
      verifyIdToken.mockRejectedValue(networkFailure);

      await expect(service.login('token')).rejects.toBe(networkFailure);
    });
  });
});
