import { applyDecorators, type Type } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { InternalErrorDto, InvalidSessionErrorDto, ValidationErrorDto } from '../common/dto/error-response.dto.js';

/** Las respuestas 401 y 500, iguales en todas las rutas de tarjetas y cargos. */
export const CommonResponses = () =>
  applyDecorators(
    ApiUnauthorizedResponse({
      type: InvalidSessionErrorDto,
      description: 'Falta el token, es inválido, está vencido o manipulado. No se cambia nada.',
    }),
    ApiInternalServerErrorResponse({
      type: InternalErrorDto,
      description: 'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
    }),
  );

/** Un 400 de validación; `message` es siempre un arreglo. */
export const InvalidResponse = (description: string) =>
  ApiBadRequestResponse({ type: ValidationErrorDto, description });

/** Respuesta 200 de un listado: `{ items: [...] }` con el DTO indicado, sin paginación. */
export const ListResponse = (dto: Type, description: string) =>
  ApiOkResponse({
    description,
    schema: {
      type: 'object',
      properties: { items: { type: 'array', items: { $ref: `#/components/schemas/${dto.name}` } } },
      required: ['items'],
    },
  });
