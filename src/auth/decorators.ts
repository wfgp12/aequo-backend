import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

export const IS_PUBLIC = 'isPublic';

/** La petición, una vez que el guard validó la sesión. */
export interface AuthenticatedRequest extends Request {
  userId?: string;
}

/**
 * Las rutas son protegidas por defecto (JwtAuthGuard es global). Esta marca deja pasar sin sesión
 * solo a las rutas que no pueden exigirla: login, sesión de prueba y la ruta de plantilla.
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Id del usuario dueño de la sesión (el `sub` del JWT). Solo disponible en rutas protegidas. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<AuthenticatedRequest>().userId,
);
