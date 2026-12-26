import { Controller, Get, INestApplication, Res } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { Response } from 'express';
import request from 'supertest';
// Precarga de lo que usa `main.ts`: la primera carga es lenta y no debe contar en el tiempo del primer test.
import '@nestjs/swagger';

// La aplicación real pide MongoDB y Firebase; aquí solo interesa cómo `main.ts` configura CORS.
vi.mock('./app.module.js', () => ({ AppModule: class {} }));

@Controller('probe')
class ProbeController {
  @Get()
  replayed(@Res({ passthrough: true }) response: Response) {
    response.setHeader('Idempotent-Replayed', 'true');
    return {};
  }
}

const WEB = 'http://localhost:8081';
const PAGES = 'https://wfgp12.github.io';
const OTHER = 'https://otro.example';

let app: INestApplication;

/** Arranca `src/main.ts` tal cual, sobre una aplicación mínima y sin abrir puerto. */
async function bootWith(corsOrigins: string | undefined) {
  vi.stubEnv('CORS_ORIGINS', corsOrigins);
  const moduleRef = await Test.createTestingModule({
    controllers: [ProbeController],
  }).compile();
  app = moduleRef.createNestApplication();
  vi.spyOn(app, 'listen').mockImplementation(() => app.init() as never);
  vi.spyOn(NestFactory, 'create').mockResolvedValue(app);
  vi.resetModules();
  await import('./main.js');
}

const get = (origin: string) =>
  request(app.getHttpServer()).get('/probe').set('Origin', origin);

const preflight = (origin: string) =>
  request(app.getHttpServer())
    .options('/probe')
    .set('Origin', origin)
    .set('Access-Control-Request-Method', 'POST')
    .set('Access-Control-Request-Headers', 'authorization,idempotency-key');

afterEach(async () => {
  await app.close();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('CORS con el que arranca la aplicación', () => {
  it('CA-RF06-43 un origen permitido puede leer Idempotent-Replayed', async () => {
    await bootWith(`${WEB},${PAGES}`);

    for (const origin of [WEB, PAGES]) {
      const response = await get(origin);

      expect(response.headers['idempotent-replayed']).toBe('true');
      expect(response.headers['access-control-expose-headers']).toBe(
        'Idempotent-Replayed',
      );
    }
  });

  it('CA-RF06-44 solo los orígenes de CORS_ORIGINS están permitidos', async () => {
    await bootWith(`${WEB},${PAGES}`);

    for (const origin of [WEB, PAGES]) {
      const response = await get(origin);
      const options = await preflight(origin);

      expect(response.headers['access-control-allow-origin']).toBe(origin);
      expect(response.headers).not.toHaveProperty(
        'access-control-allow-credentials',
      );
      expect(options.status).toBe(204);
      expect(options.headers['access-control-allow-origin']).toBe(origin);
      expect(options.headers['access-control-allow-headers']).toBe(
        'authorization,idempotency-key',
      );
    }
    for (const response of [await get(OTHER), await preflight(OTHER)]) {
      expect(response.headers).not.toHaveProperty(
        'access-control-allow-origin',
      );
    }
  });

  it('CA-RF06-45 sin CORS_ORIGINS no se permite ningún origen', async () => {
    await bootWith(undefined);

    for (const response of [await get(WEB), await preflight(WEB)]) {
      expect(response.headers).not.toHaveProperty(
        'access-control-allow-origin',
      );
    }
  });
});
