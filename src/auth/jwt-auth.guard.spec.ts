import { Controller, Get, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CurrentUser, Public } from './decorators.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { TokenService } from './token.service.js';

const SECRET = 'secreto-solo-para-pruebas';
const USER_ID = '665f1c2e9b1d4a0012ab34cd';
const ERROR_401 = { statusCode: 401, message: 'Sesión inválida o vencida', error: 'Unauthorized' };

@Controller('test')
class TestController {
  @Get('protected')
  protectedRoute(@CurrentUser() userId: string) {
    return { userId };
  }

  @Public()
  @Get('public')
  publicRoute() {
    return { ok: true };
  }
}

const jwtOptions = {
  secret: SECRET,
  signOptions: { algorithm: 'HS256' as const, expiresIn: 86400 },
  verifyOptions: { algorithms: ['HS256' as const] },
};

describe('JwtAuthGuard (guard global de sesión)', () => {
  let app: INestApplication;
  let tokens: TokenService;

  beforeAll(async () => {
    const testingModule = await Test.createTestingModule({
      imports: [JwtModule.register(jwtOptions)],
      controllers: [TestController],
      providers: [TokenService, { provide: APP_GUARD, useClass: JwtAuthGuard }],
    }).compile();
    app = testingModule.createNestApplication({ logger: false });
    await app.init();
    tokens = app.get(TokenService);
  });

  afterAll(() => app.close());

  const protectedRoute = (authorization?: string) => {
    const req = request(app.getHttpServer()).get('/test/protected');
    return authorization === undefined ? req : req.set('Authorization', authorization);
  };

  describe('ruta protegida con sesión válida', () => {
    it('responde 200 y deja el id del usuario disponible con @CurrentUser()', async () => {
      await protectedRoute(`Bearer ${tokens.generate(USER_ID)}`).expect(200, { userId: USER_ID });
    });

    it('acepta el esquema Bearer sin distinguir mayúsculas', async () => {
      await protectedRoute(`bearer ${tokens.generate(USER_ID)}`).expect(200);
    });
  });

  describe('ruta protegida sin sesión válida: siempre 401 con el mismo cuerpo', () => {
    const cases: Array<[string, () => string | undefined]> = [
      ['sin header Authorization', () => undefined],
      ['header vacío', () => ''],
      ['esquema distinto de Bearer', () => `Basic ${tokens.generate(USER_ID)}`],
      ['Bearer sin token', () => 'Bearer'],
      ['Bearer con espacios y sin token', () => 'Bearer    '],
      ['token que no es un JWT', () => 'Bearer no-es-un-jwt'],
      ['token vencido', () => `Bearer ${new JwtService(jwtOptions).sign({ sub: USER_ID }, { expiresIn: -10 })}`],
      [
        'token manipulado',
        () => {
          const [header, , signature] = tokens.generate(USER_ID).split('.');
          const payload = Buffer.from(JSON.stringify({ sub: 'otro', exp: 9999999999 })).toString('base64url');
          return `Bearer ${[header, payload, signature].join('.')}`;
        },
      ],
      [
        'token firmado con otro secreto',
        () => `Bearer ${new JwtService({ ...jwtOptions, secret: 'otro' }).sign({ sub: USER_ID })}`,
      ],
    ];

    it.each(cases)('%s', async (_name, authorization) => {
      const { status, body } = await protectedRoute(authorization());

      expect(status).toBe(401);
      expect(body).toEqual(ERROR_401);
    });
  });

  it('deja pasar sin sesión a las rutas marcadas con @Public()', async () => {
    await request(app.getHttpServer()).get('/test/public').expect(200, { ok: true });
  });
});
