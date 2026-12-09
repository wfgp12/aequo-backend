import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC, type AuthenticatedRequest } from './decorators.js';
import { invalidSession, TokenService } from './token.service.js';

/**
 * Guard global de sesión. Exige `Authorization: Bearer <accessToken>` en toda ruta que no sea @Publica().
 * Cualquier fallo (sin header, esquema distinto, token vencido o manipulado) es un 401 con el mismo mensaje.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    @Inject(TokenService) private readonly tokens: TokenService,
    @Inject(Reflector) private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = request.headers.authorization?.match(/^Bearer\s+(\S+)$/i)?.[1];
    if (!token) {
      throw invalidSession();
    }

    request.userId = (await this.tokens.validate(token)).userId;
    return true;
  }
}
