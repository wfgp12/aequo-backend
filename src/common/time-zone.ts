import { applyDecorators, BadRequestException, createParamDecorator, type ExecutionContext } from '@nestjs/common';
import { ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';

export const TIME_ZONE_HEADER = 'X-Time-Zone';
export const DEFAULT_TIME_ZONE = 'UTC';

/** Una zona IANA es válida si `Intl` la conoce; así no hace falta una lista propia ni dependencias. */
function isValidZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Zona horaria del cliente (header `X-Time-Zone`, nombre IANA) para decidir qué día y mes es "hoy". Sin el header
 * se usa UTC. Una zona inválida responde 400 siempre, también si la petición trae `month` o un rango.
 */
export const TimeZone = createParamDecorator((_data: unknown, context: ExecutionContext): string => {
  const zone = context.switchToHttp().getRequest<Request>().header(TIME_ZONE_HEADER);
  if (zone === undefined) return DEFAULT_TIME_ZONE;
  if (!isValidZone(zone)) {
    throw new BadRequestException([
      `${TIME_ZONE_HEADER} debe ser un nombre de zona horaria IANA válido, por ejemplo America/Bogota`,
    ]);
  }
  return zone;
});

/** El día `YYYY-MM-DD` de `instant` visto desde la zona IANA dada (la fecha de "hoy" del cliente). */
export const dayInZone = (instant: Date, zone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    instant,
  );

/** Documenta el header en Swagger; se aplica a los endpoints que usan `@TimeZone()`. */
export const ApiTimeZone = () =>
  applyDecorators(
    ApiHeader({
      name: TIME_ZONE_HEADER,
      required: false,
      example: 'America/Bogota',
      description:
        'Zona horaria del cliente (nombre IANA). Solo decide qué día o mes es "hoy" cuando la petición no lo trae: el "mes actual" si no se envía `month` ni `from`/`to`, la `date` de una compra, avance o pago si no se envía, el mes de la deuda pendiente y la fecha del próximo pago de las tarjetas, o hasta qué día corre el interés en `GET /debts` y `GET /debt-summary`; en los demás casos no cambia nada. Sin el header se usa UTC. Un nombre inválido responde `400`, también si se envía `month`, un rango o `date`.',
    }),
  );
