import {
  BadRequestException,
  type CallHandler,
  ConflictException,
  type ExecutionContext,
  Inject,
  Injectable,
  Logger,
  type NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import type { Response } from 'express';
import { type Model, Types } from 'mongoose';
import { catchError, from, map, mergeMap, type Observable, of, throwError } from 'rxjs';
import type { AuthenticatedRequest } from '../auth/decorators.js';
import { computeFingerprint } from './fingerprint.js';
import { IdempotencyKey, IdempotencyStatus } from './idempotency-key.schema.js';
import { withCode } from '../common/error-catalog.js';

export const IDEMPOTENCY_HEADER = 'idempotency-key';
export const REPLAYED_HEADER = 'Idempotent-Replayed';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
/** Una clave "en proceso" más vieja que esto se da por abandonada (el servidor se cayó a mitad) y se puede reclamar de nuevo. */
const MAX_IN_PROGRESS_MS = 2 * 60 * 1000;
const DUPLICATE_KEY_ERROR = 11000;

/**
 * Evita que una misma petición de creación se ejecute dos veces (doble toque, reintento de red). El cliente envía un
 * `Idempotency-Key` (UUID) por acción del usuario y el servidor reclama esa clave ANTES de ejecutar:
 * - clave nueva → se ejecuta, y si termina bien se guarda su respuesta;
 * - misma clave y misma petición ya terminada → se reenvía la respuesta guardada sin ejecutar nada (Idempotent-Replayed: true);
 * - misma clave mientras la primera sigue en proceso → 409;
 * - misma clave con otro método, ruta o cuerpo → 422;
 * - si la primera falla (400, 500…) la clave se libera para poder reintentar.
 * Se aplica con @Idempotent(). Debe correr tras el guard de sesión: la clave es por usuario.
 */
@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  private readonly logger = new Logger(IdempotencyInterceptor.name);

  constructor(
    @InjectModel(IdempotencyKey.name) private readonly keys: Model<IdempotencyKey>,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const http = context.switchToHttp();
    const request = http.getRequest<AuthenticatedRequest>();
    const key = request.headers[IDEMPOTENCY_HEADER];

    if (key === undefined) {
      if (this.config.get<string>('IDEMPOTENCY_REQUIRED') === 'true') {
        throw new BadRequestException([
          'Idempotency-Key es obligatorio: envía un UUID distinto por cada acción del usuario',
        ]);
      }
      return next.handle();
    }
    if (typeof key !== 'string' || !UUID.test(key)) {
      throw new BadRequestException(['Idempotency-Key debe ser un UUID (por ejemplo, el de crypto.randomUUID())']);
    }

    const fingerprint = computeFingerprint(request.method, request.path, request.body);
    const claim = await this.claim(new Types.ObjectId(request.userId), key, fingerprint);
    if (claim.replayed) {
      http.getResponse<Response>().setHeader(REPLAYED_HEADER, 'true');
      return of(claim.response);
    }

    return next.handle().pipe(
      catchError((error) => from(this.release(claim.id)).pipe(mergeMap(() => throwError(() => error)))),
      mergeMap((body) => from(this.complete(claim.id, body)).pipe(map(() => body))),
    );
  }

  /** Reclama la clave de forma atómica (el índice único decide) o resuelve qué hacer con una que ya existe. */
  private async claim(
    userId: Types.ObjectId,
    key: string,
    fingerprint: string,
  ): Promise<{ replayed: false; id: Types.ObjectId } | { replayed: true; response: unknown }> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const created = await this.keys.create({ userId, key, fingerprint, status: IdempotencyStatus.IN_PROGRESS });
        return { replayed: false, id: created._id };
      } catch (error) {
        if ((error as { code?: number }).code !== DUPLICATE_KEY_ERROR) {
          throw error;
        }
      }
      const existing = await this.keys.findOne({ userId, key });
      if (!existing) {
        continue; // se liberó entre medias: se vuelve a intentar reclamarla
      }
      if (existing.fingerprint !== fingerprint) {
        throw withCode(
          'IDEMPOTENCY_KEY_REUSED',
          new UnprocessableEntityException(
            'La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva',
          ),
        );
      }
      if (existing.status === IdempotencyStatus.COMPLETED) {
        return { replayed: true, response: existing.response };
      }
      if (Date.now() - existing.createdAt.getTime() > MAX_IN_PROGRESS_MS) {
        await this.keys.deleteOne({ _id: existing._id });
        continue;
      }
      break;
    }
    throw withCode(
      'IDEMPOTENCY_IN_PROGRESS',
      new ConflictException('La petición ya se está procesando: espera su resultado antes de reintentar'),
    );
  }

  /**
   * Guarda la respuesta. Si no se pudiera guardar, no se falla la petición (ya se ejecutó): la clave queda "en proceso"
   * y bloquea reintentos con ese mismo UUID hasta que se dé por abandonada.
   */
  private async complete(id: Types.ObjectId, response: unknown): Promise<void> {
    try {
      await this.keys.updateOne({ _id: id }, { status: IdempotencyStatus.COMPLETED, response: response ?? null });
    } catch (error) {
      this.logger.error(`No se pudo guardar la respuesta de la clave ${String(id)}`, error as Error);
    }
  }

  private async release(id: Types.ObjectId): Promise<void> {
    try {
      await this.keys.deleteOne({ _id: id });
    } catch (error) {
      this.logger.error(`No se pudo liberar la clave ${String(id)}`, error as Error);
    }
  }
}
