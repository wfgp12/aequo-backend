import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import {
  ConflictErrorDto,
  GoalNotFoundErrorDto,
  InternalErrorDto,
  InvalidSessionErrorDto,
  ValidationErrorDto,
} from '../common/dto/error-response.dto.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { CreateSavingGoalDto } from './dto/create-saving-goal.dto.js';
import { ListSavingGoalsQueryDto } from './dto/list-saving-goals-query.dto.js';
import { SavingGoalIdParamDto } from './dto/saving-goal-id-param.dto.js';
import { SavingGoalResponseDto } from './dto/saving-goal-response.dto.js';
import { UpdateSavingGoalDto } from './dto/update-saving-goal.dto.js';
import { SavingGoalsService } from './saving-goals.service.js';

const SESSION = {
  type: InvalidSessionErrorDto,
  description:
    'Falta el token, es inválido, está vencido o manipulado. No se cambia nada.',
};
const INTERNAL = {
  type: InternalErrorDto,
  description:
    'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
};
const NOT_FOUND = {
  type: GoalNotFoundErrorDto,
  description: 'La meta no existe o es de otro usuario.',
};

@ApiTags('savings')
@ApiBearerAuth()
@Controller('savings/goals')
export class SavingGoalsController {
  constructor(
    @Inject(SavingGoalsService) private readonly goals: SavingGoalsService,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Listar las metas de ahorro',
    description: `
Devuelve las metas de ahorro mensuales del usuario dueño de la sesión, de la más reciente a la más antigua. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo se ven las metas propias.

**Reglas a tener en cuenta**
- Cada mes tiene su propia meta (una por usuario y mes); el resultado es un historial de metas, no una meta única.
- Filtros opcionales \`from\` y \`to\` (\`YYYY-MM\`, ambos **incluidos**). \`from\` no puede ser posterior a \`to\`. Un parámetro desconocido responde \`400\`.
- No hay paginación: un usuario tiene como mucho una meta por mes. Sin metas la respuesta es \`{ "items": [] }\`, no \`404\`.
`.trim(),
  })
  @ApiOkResponse({
    description:
      'Objeto con la lista de metas en `items`, ordenadas por `period` descendente.',
    schema: {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: { $ref: '#/components/schemas/SavingGoalResponseDto' },
        },
      },
      required: ['items'],
    },
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`from` o `to` no tienen el formato YYYY-MM, `from` es posterior a `to` o se envió un parámetro desconocido. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiInternalServerErrorResponse(INTERNAL)
  async list(
    @CurrentUser() userId: string,
    @Query() query: ListSavingGoalsQueryDto,
  ): Promise<{ items: SavingGoalResponseDto[] }> {
    return { items: await this.goals.list(userId, query) };
  }

  @Get(':id')
  @ApiOperation({
    summary: 'Consultar una meta de ahorro',
    description: `
Devuelve una meta de ahorro propia por su id. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje, para no revelar qué ids existen.
`.trim(),
  })
  @ApiOkResponse({
    type: SavingGoalResponseDto,
    description: 'La meta de ahorro pedida.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description: 'El id no es un id válido. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiInternalServerErrorResponse(INTERNAL)
  get(
    @CurrentUser() userId: string,
    @Param() { id }: SavingGoalIdParamDto,
  ): Promise<SavingGoalResponseDto> {
    return this.goals.get(userId, id);
  }

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Definir la meta de ahorro de un mes',
    description: `
Crea la meta de ahorro de un mes para el usuario dueño de la sesión. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- La meta queda a nombre del usuario del JWT. El body no lleva ningún id de usuario y debe contener solo los campos documentados; uno de más responde \`400\`.
- \`goalType\` es \`PERCENTAGE\` (del ingreso propio del mes; \`targetValue\` mayor que 0 y hasta 100) o \`FIXED_AMOUNT\` (pesos colombianos, sin tope). El valor no se redondea.
- \`period\` es el mes: \`YYYY-MM\`, o una fecha real \`YYYY-MM-DD\` sin hora de la que se toma solo el mes. Siempre se devuelve como \`YYYY-MM\`.
- **Una meta por usuario y mes:** si ya existe una para ese mes responde \`409\`, incluso con dos peticiones simultáneas. Para cambiarla se usa \`PATCH\`.
- \`actualSavings\` es opcional: el ahorro efectivo del mes en pesos (puede ser negativo). Vale 0 si no se envía.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; si la petición se repite con la misma clave se devuelve la misma respuesta de la primera vez con \`Idempotent-Replayed: true\`.
`.trim(),
  })
  @ApiCreatedResponse({
    type: SavingGoalResponseDto,
    description: 'Meta creada, tal como quedó guardada.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'Falta un campo obligatorio, `goalType` no es válido, `targetValue` no es positivo o pasa de 100 en un porcentaje, `period` está mal escrito o se envió un campo desconocido. `message` es un arreglo con un texto por problema y no se guarda nada.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description: 'Ya existe una meta de ahorro para ese mes.',
  })
  @ApiInternalServerErrorResponse(INTERNAL)
  create(
    @CurrentUser() userId: string,
    @Body() dto: CreateSavingGoalDto,
  ): Promise<SavingGoalResponseDto> {
    return this.goals.create(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Editar una meta de ahorro',
    description: `
Modifica una meta de ahorro propia: ajustar su valor o tipo, registrar el ahorro real del mes o moverla a otro mes. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. También se pueden editar las metas de meses pasados.

**Reglas a tener en cuenta**
- Campos opcionales \`goalType\`, \`targetValue\`, \`period\` y \`actualSavings\`, con las mismas reglas que al crear; **al menos uno**, ninguno puede ser \`null\` y uno desconocido responde \`400\`. Solo cambia lo que se envía.
- **Al cambiar \`goalType\` hay que enviar también \`targetValue\`**: el valor se valida contra el tipo nuevo (un porcentaje no pasa de 100). Si solo se envía el valor, se valida contra el tipo guardado. Si falta, \`400\` con un mensaje que empieza por \`targetValue\`.
- **Mover de mes:** \`period\` puede cambiar la meta a otro mes. Si ese mes ya tiene meta responde \`409\` y no se cambia nada; moverla a su propio mes no es conflicto.
- \`actualSavings\` se puede dejar en positivo, negativo o 0.
- Si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje.
- Repetir la misma edición es inofensivo.
`.trim(),
  })
  @ApiOkResponse({
    type: SavingGoalResponseDto,
    description: 'La meta completa, ya actualizada.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'El id no es válido, no se envió ningún campo, algún campo es inválido o es null, se cambió el tipo sin enviar el valor, el porcentaje pasa de 100 o se envió un campo desconocido. `message` es un arreglo y no se cambia nada.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description: 'El mes al que se quiere mover la meta ya tiene otra.',
  })
  @ApiInternalServerErrorResponse(INTERNAL)
  update(
    @CurrentUser() userId: string,
    @Param() { id }: SavingGoalIdParamDto,
    @Body() dto: UpdateSavingGoalDto,
  ): Promise<SavingGoalResponseDto> {
    return this.goals.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar una meta de ahorro',
    description: `
Elimina una meta de ahorro propia, también de un mes pasado. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. La confirmación al usuario es responsabilidad del cliente: el borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- Una meta con ahorro registrado (\`actualSavings\` distinto de 0, positivo o negativo) no se elimina: responde \`409\`. Para eliminarla primero hay que dejar su \`actualSavings\` en 0 con \`PATCH\`.
- Si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje (nunca \`409\`). Repetir la petición cuando ya se eliminó responde \`404\`.
- Tras eliminarla, el usuario puede volver a definir la meta de ese mes.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Meta eliminada. Sin cuerpo.' })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description: 'El id no es un id válido. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description: 'La meta tiene ahorro registrado: no se puede eliminar.',
  })
  @ApiInternalServerErrorResponse(INTERNAL)
  remove(
    @CurrentUser() userId: string,
    @Param() { id }: SavingGoalIdParamDto,
  ): Promise<void> {
    return this.goals.remove(userId, id);
  }
}
