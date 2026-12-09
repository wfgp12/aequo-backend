import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { withCode } from '../common/error-catalog.js';

/** Mismo mensaje para token ausente, vencido o manipulado: no se da pistas sobre el motivo. */
export const INVALID_SESSION_MESSAGE = 'Sesión inválida o vencida';

export const invalidSession = () => withCode('INVALID_SESSION', new UnauthorizedException(INVALID_SESSION_MESSAGE));

/** Emite y valida el JWT propio de la sesión (ADR-0007). El payload solo lleva `sub` (id del usuario). */
@Injectable()
export class TokenService {
  constructor(@Inject(JwtService) private readonly jwt: JwtService) {}

  generate(userId: string): string {
    return this.jwt.sign({ sub: userId });
  }

  /** Verifica firma, algoritmo y vigencia. Cualquier fallo es un 401 con el mismo mensaje. */
  async validate(token: string): Promise<{ userId: string }> {
    try {
      const { sub } = await this.jwt.verifyAsync<{ sub?: unknown }>(token);
      if (typeof sub === 'string' && sub) {
        return { userId: sub };
      }
    } catch {
      // Firma incorrecta, token vencido o malformado: se trata igual que un payload sin `sub`.
    }
    throw invalidSession();
  }
}
