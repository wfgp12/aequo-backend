import { STATUS_CODES } from 'node:http';
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Inject, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { ERROR_ACTIONS, errorCodeOf, type ErrorCode } from './error-catalog.js';

/** El de la excepción de Nest o el 4xx del lector del cuerpo (marcado con `expose`); cualquier otra cosa es un 500. */
function statusOf(exception: unknown): number {
  if (exception instanceof HttpException) return exception.getStatus();
  const { expose, statusCode } = (exception ?? {}) as { expose?: boolean; statusCode?: number };
  return expose && statusCode ? statusCode : 500;
}

function messageOf(exception: unknown): string | string[] {
  if (!(exception instanceof HttpException)) return (exception as Error).message;
  const response = exception.getResponse();
  return typeof response === 'string' ? response : (response as { message: string | string[] }).message;
}

/** El código con el que se lanzó la excepción o, en los errores genéricos, el que corresponde a su forma. */
function codeOf(exception: unknown, status: number, isValidation: boolean, hasRoute: boolean): ErrorCode {
  const marked = errorCodeOf(exception);
  if (marked) return marked;
  if (status === 400 && isValidation) return 'VALIDATION_ERROR';
  if (status === 404 && !hasRoute) return 'ROUTE_NOT_FOUND';
  return 'HTTP_ERROR';
}

/** Una `action` sin valor no llega al cliente: JSON omite la propiedad. */
function buildBody(exception: unknown, status: number, hasRoute: boolean) {
  // En un 5xx nada de la excepción sale en la respuesta: podría traer datos internos.
  const internal = status >= 500;
  const message = internal ? 'Internal server error' : messageOf(exception);
  const code = internal ? 'INTERNAL_ERROR' : codeOf(exception, status, Array.isArray(message), hasRoute);
  return { statusCode: status, error: STATUS_CODES[status], message, code, action: ERROR_ACTIONS[code] };
}

/** Da a toda respuesta de error la forma `{ statusCode, error, message, code, action? }`. */
@Catch()
export class ErrorsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ErrorsFilter.name);

  constructor(@Inject(HttpAdapterHost) private readonly adapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const status = statusOf(exception);
    if (status >= 500) this.logger.error(exception);
    // Sin `route`, el 404 es de Express: ninguna ruta ni método coincidió.
    const hasRoute = Boolean(http.getRequest<{ route?: unknown }>().route);
    this.adapterHost.httpAdapter.reply(http.getResponse(), buildBody(exception, status, hasRoute), status);
  }
}
