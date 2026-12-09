import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { ChargeNotFoundErrorDto } from '../common/dto/error-response.dto.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { UpdateChargeDto } from './dto/update-charge.dto.js';
import { ChargeResponseDto } from './dto/charge-response.dto.js';
import { CreateChargeDto } from './dto/create-charge.dto.js';
import { ListChargesQueryDto } from './dto/list-charges-query.dto.js';
import { IdChargeParamDto, CardIdParamDto } from './dto/params.dto.js';
import { InvalidResponse, ListResponse, CommonResponses } from './api-responses.js';
import { CardsService } from './cards.service.js';

const NOT_FOUND = {
  type: ChargeNotFoundErrorDto,
  description:
    'La tarjeta de la ruta no existe o es de otro usuario (`Tarjeta no encontrada`), o el cargo no existe, es de otro usuario o es de otra tarjeta (`Cargo fijo no encontrado`).',
};
const INVALID_IDS = '`cardId` o `id` no son ids válidos. `message` es un arreglo.';

@ApiTags('cards')
@ApiBearerAuth()
@Controller('cards/:cardId/charges')
export class ChargesController {
  constructor(@Inject(CardsService) private readonly cards: CardsService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar los cargos fijos de una tarjeta',
    description: `
Devuelve los cargos fijos mensuales (suscripciones, seguros, cuota de manejo) de una tarjeta propia, en el orden en que se fueron agregando. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Filtro opcional \`active=true|false\`; sin él, todos. Un \`active\` distinto de esos dos valores o un parámetro desconocido responde \`400\`.
- No hay paginación. Una tarjeta sin cargos responde \`{ "items": [] }\`; una tarjeta ajena o inexistente responde \`404\`, no una lista vacía.
`.trim(),
  })
  @ListResponse(ChargeResponseDto, 'Objeto con la lista de cargos en `items`, del más antiguo al más reciente.')
  @InvalidResponse('`cardId` no es válido, `active` no es `true` ni `false` o se envió un parámetro desconocido.')
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  async list(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Query() query: ListChargesQueryDto,
  ): Promise<{ items: ChargeResponseDto[] }> {
    return { items: await this.cards.listCharges(userId, cardId, query) };
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Consultar un cargo fijo',
    description: `
Devuelve un cargo fijo de una tarjeta propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Si el cargo no existe, es de otro usuario o es de otra tarjeta que la de la ruta, responde \`404\` con el mismo mensaje.
`.trim(),
  })
  @ApiOkResponse({ type: ChargeResponseDto, description: 'El cargo fijo pedido.' })
  @InvalidResponse(INVALID_IDS)
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  get(@CurrentUser() userId: string, @Param() { cardId, id }: IdChargeParamDto): Promise<ChargeResponseDto> {
    return this.cards.getCharge(userId, cardId, id);
  }

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Registrar un cargo fijo en una tarjeta',
    description: `
Crea un cargo fijo mensual en una tarjeta propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- La tarjeta sale de la ruta y el dueño del JWT: el body lleva solo \`description\`, \`value\` y \`active\`; \`cardId\`, \`userId\` o cualquier otro campo responde \`400\`.
- \`value\` son pesos colombianos, mayor que cero y sin tope, sin redondear. \`active\` es opcional y vale \`true\`.
- Se pueden repetir cargos iguales en una tarjeta (no se deduplica por contenido).
- Una tarjeta ajena o inexistente responde \`404\` y no se crea nada.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\`.
`.trim(),
  })
  @ApiCreatedResponse({ type: ChargeResponseDto, description: 'Cargo fijo creado, tal como quedó guardado.' })
  @InvalidResponse(
    '`cardId` no es válido, falta un campo obligatorio, `description` está vacía o pasa de 100 caracteres, `value` no es un número positivo, `active` no es lógico o se envió un campo desconocido. `message` es un arreglo y no se guarda nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  create(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Body() dto: CreateChargeDto,
  ): Promise<ChargeResponseDto> {
    return this.cards.createCharge(userId, cardId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Editar, activar o desactivar un cargo fijo',
    description: `
Modifica un cargo fijo propio: su descripción, su valor o su estado. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. **Activar o desactivar es enviar \`active\`** (\`true\`/\`false\`); no hay rutas aparte ni hace falta enviar otros campos.

**Reglas a tener en cuenta**
- Campos opcionales \`description\`, \`value\` y \`active\`, con las mismas reglas que al crear; **al menos uno**, ninguno puede ser \`null\` y uno desconocido responde \`400\`. \`cardId\` no se puede cambiar: un cargo no se mueve de tarjeta (se elimina y se crea otro).
- Un cargo inactivo se conserva y aparece en la lista, pero deja de sumarse al total del mes de la tarjeta.
- Si el cargo no existe, es de otro usuario o de otra tarjeta que la de la ruta, responde \`404\`.
- Repetir la misma edición es inofensivo.
`.trim(),
  })
  @ApiOkResponse({ type: ChargeResponseDto, description: 'El cargo completo, ya actualizado.' })
  @InvalidResponse(
    'Un id no es válido, no se envió ningún campo, algún campo es inválido o es null, o se envió un campo desconocido (como `cardId`). `message` es un arreglo y no se cambia nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  update(
    @CurrentUser() userId: string,
    @Param() { cardId, id }: IdChargeParamDto,
    @Body() dto: UpdateChargeDto,
  ): Promise<ChargeResponseDto> {
    return this.cards.updateCharge(userId, cardId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar un cargo fijo',
    description: `
Elimina un cargo fijo propio, activo o inactivo. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente; para dejar de cobrarlo sin perderlo se desactiva con \`PATCH\`.

Si el cargo no existe, es de otro usuario o de otra tarjeta que la de la ruta, responde \`404\` (también al repetir la petición cuando ya se eliminó).
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Cargo eliminado. Sin cuerpo.' })
  @InvalidResponse(INVALID_IDS)
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  remove(@CurrentUser() userId: string, @Param() { cardId, id }: IdChargeParamDto): Promise<void> {
    return this.cards.removeCharge(userId, cardId, id);
  }
}
