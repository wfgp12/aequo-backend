import { BadRequestException } from '@nestjs/common';

/** Al editar: al menos un campo y ninguno en null (a una tarjeta, cargo o compra no se le quita un dato). */
export function validateBody(dto: object): Record<string, unknown> {
  const sent = Object.entries(dto).filter(([, value]) => value !== undefined);
  const nulls = sent.filter(([, value]) => value === null).map(([field]) => `${field} no puede ser null`);
  if (nulls.length > 0) throw new BadRequestException(nulls);
  if (sent.length === 0) throw new BadRequestException(['Debes enviar al menos un campo para modificar']);
  return Object.fromEntries(sent);
}
