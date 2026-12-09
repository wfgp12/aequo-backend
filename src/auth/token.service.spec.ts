import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { INVALID_SESSION_MESSAGE, TokenService } from './token.service.js';

const SECRET = 'secreto-solo-para-pruebas';
const USER_ID = '665f1c2e9b1d4a0012ab34cd';

// Misma configuración que AuthModule: solo HS256 y vigencia de 24 h.
const createJwt = (secret = SECRET) =>
  new JwtService({
    secret,
    signOptions: { algorithm: 'HS256', expiresIn: 86400 },
    verifyOptions: { algorithms: ['HS256'] },
  });

const encode = (object: object) => Buffer.from(JSON.stringify(object)).toString('base64url');

describe('TokenService', () => {
  const tokens = new TokenService(createJwt());

  const expectRejection = (token: string) =>
    expect(tokens.validate(token)).rejects.toThrow(new UnauthorizedException(INVALID_SESSION_MESSAGE));

  describe('generate', () => {
    it('emite un JWT cuyo payload lleva el id del usuario y vence en 24 h', async () => {
      const token = tokens.generate(USER_ID);

      const payload = await createJwt().verifyAsync(token);
      expect(payload.sub).toBe(USER_ID);
      expect(payload.exp - payload.iat).toBe(86400);
    });
  });

  describe('generate (contenido del token)', () => {
    it('el payload solo lleva el id (sub) y las fechas iat y exp, sin datos personales', async () => {
      const payload = await createJwt().verifyAsync(tokens.generate(USER_ID));

      expect(Object.keys(payload).sort()).toEqual(['exp', 'iat', 'sub']);
    });

    it('emite tokens distintos para usuarios distintos', () => {
      expect(tokens.generate('usuario-a')).not.toBe(tokens.generate('usuario-b'));
    });
  });

  describe('validate', () => {
    it('acepta un token emitido por el propio servicio y devuelve el id del usuario', async () => {
      await expect(tokens.validate(tokens.generate(USER_ID))).resolves.toEqual({
        userId: USER_ID,
      });
    });

    it('rechaza un token vencido', async () => {
      const expired = createJwt().sign({ sub: USER_ID }, { expiresIn: -10 });

      await expectRejection(expired);
    });

    it('rechaza un token manipulado (payload cambiado con la firma original)', async () => {
      const [header, , signature] = tokens.generate(USER_ID).split('.');
      const tampered = [header, encode({ sub: 'otro-usuario', exp: 9999999999 }), signature].join('.');

      await expectRejection(tampered);
    });

    it('rechaza un token firmado con otro secreto', async () => {
      await expectRejection(createJwt('otro-secreto').sign({ sub: USER_ID }));
    });

    it('rechaza un token sin firma con algoritmo "none"', async () => {
      const unsigned = `${encode({ alg: 'none', typ: 'JWT' })}.${encode({ sub: USER_ID })}.`;

      await expectRejection(unsigned);
    });

    it('rechaza un token firmado con otro algoritmo aunque use el secreto correcto', async () => {
      const hs512 = new JwtService({ secret: SECRET, signOptions: { algorithm: 'HS512' } });

      await expectRejection(hs512.sign({ sub: USER_ID }));
    });

    describe('vigencia de 24 h', () => {
      afterEach(() => vi.useRealTimers());

      it('lo acepta justo antes de cumplirse las 24 h y lo rechaza una vez cumplidas', async () => {
        vi.useFakeTimers({ toFake: ['Date'] });
        vi.setSystemTime(new Date('2026-10-20T12:00:00Z'));
        const token = tokens.generate(USER_ID);

        vi.setSystemTime(new Date('2026-10-21T11:59:58Z'));
        await expect(tokens.validate(token)).resolves.toEqual({ userId: USER_ID });

        vi.setSystemTime(new Date('2026-10-21T12:00:01Z'));
        await expectRejection(token);
      });
    });

    it('rechaza un token válido que no trae `sub`', async () => {
      await expectRejection(createJwt().sign({ otro: 'dato' }));
    });

    it.each(['', 'no-es-un-jwt', 'a.b.c'])('rechaza un texto que no es un JWT (%j)', async (garbage) => {
      await expectRejection(garbage);
    });

    it('usa el mismo mensaje en todos los casos, sin dar pistas del motivo', async () => {
      const expired = createJwt().sign({ sub: USER_ID }, { expiresIn: -10 });

      const errors = await Promise.all(
        [expired, 'basura'].map((t) => tokens.validate(t).catch((e: UnauthorizedException) => e.message)),
      );

      expect(new Set(errors)).toEqual(new Set([INVALID_SESSION_MESSAGE]));
    });
  });
});
