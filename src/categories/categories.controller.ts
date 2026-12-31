import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import {
  ConflictErrorDto,
  ForbiddenErrorDto,
  InternalErrorDto,
  InvalidSessionErrorDto,
  ResourceNotFoundErrorDto,
  ValidationErrorDto,
} from '../common/dto/error-response.dto.js';
import { CategoriesService } from './categories.service.js';
import { CategoryIdParamDto } from './dto/category-id-param.dto.js';
import { CategoryResponseDto } from './dto/category-response.dto.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { ListCategoriesQueryDto } from './dto/list-categories-query.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';

const SESSION = {
  type: InvalidSessionErrorDto,
  description: 'Falta el token, es inválido, está vencido o manipulado. No se cambia nada.',
};
const INTERNAL = {
  type: InternalErrorDto,
  description: 'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
};

@ApiTags('categories')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(@Inject(CategoriesService) private readonly categories: CategoriesService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar las categorías disponibles',
    description: `
Devuelve las categorías que el usuario puede usar al registrar un movimiento: las **generales del sistema** y las **personalizadas** suyas. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Las generales (\`isDefault: true\`) las define el administrador de la plataforma: no tienen dueño y no se pueden editar ni eliminar. Las personalizadas son solo del usuario; nunca se ven las de otros.
- Cada item trae \`systemKey\`: la clave estable de las generales (\`FOOD\`, \`TRANSPORT\`, \`HOME\`, \`HEALTH\`, \`SALARY\`, \`OTHER_EXPENSES\`, \`OTHER_INCOME\`) para que el cliente traduzca el nombre según el idioma del dispositivo; \`name\` queda como respaldo. En las personalizadas vale \`null\`.
- Cada item trae \`icon\`: la clave de su icono, siempre una de la lista (\`TAG\` si no hay otra).
- Cada item trae \`entries\`: cuántas transacciones **del usuario** usan esa categoría. En las generales cuenta solo las del propio usuario.
- Cada item trae además \`usageCount\`: \`entries\` más las compras con tarjeta del usuario en esa categoría (sin avances en efectivo). El orden de la respuesta no depende de él: para mostrar primero las más usadas, el cliente ordena por \`usageCount\`.
- Orden: primero por tipo (\`EXPENSE\` antes que \`INCOME\`), dentro de cada tipo las generales antes que las personalizadas y luego por nombre, sin distinguir mayúsculas ni tildes.
- El filtro opcional \`type\` devuelve solo las de un tipo, por ejemplo para el paso de categoría de "Registrar egreso".
- No hay paginación: un usuario tiene pocas categorías.
`.trim(),
  })
  @ApiOkResponse({
    description: 'Objeto con la lista de categorías en `items`.',
    schema: {
      type: 'object',
      properties: { items: { type: 'array', items: { $ref: '#/components/schemas/CategoryResponseDto' } } },
      required: ['items'],
    },
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description: '`type` tiene un valor que no es INCOME ni EXPENSE. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiInternalServerErrorResponse(INTERNAL)
  async list(
    @CurrentUser() userId: string,
    @Query() query: ListCategoriesQueryDto,
  ): Promise<{ items: CategoryResponseDto[] }> {
    return { items: await this.categories.list(userId, query.type) };
  }

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Crear una categoría personalizada',
    description: `
Crea una categoría personalizada del usuario, indicando su nombre y su tipo (ingreso o egreso). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- La categoría queda a nombre del usuario del JWT, nunca como general del sistema. Su \`systemKey\` es siempre \`null\`.
- El nombre va de 1 a 40 caracteres (se recortan los espacios de los extremos) y no puede repetir el de otra categoría **del mismo tipo** que el usuario ya tenga o que sea general, sin distinguir mayúsculas ni tildes: si lo repite responde \`409\`. Un ingreso y un egreso sí pueden llamarse igual.
- El tipo no se puede cambiar después.
- El \`icon\` es opcional; sin él queda \`TAG\`.
- El cuerpo admite solo \`name\`, \`type\` e \`icon\`; un campo de más (por ejemplo \`systemKey\`) responde \`400\`.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; si la petición se repite con la misma clave, se devuelve la misma respuesta de la primera vez en lugar de crear otra categoría.
`.trim(),
  })
  @ApiCreatedResponse({ type: CategoryResponseDto, description: 'Categoría creada, con `entries` y `usageCount` en 0.' })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'Falta `name` o `type`, el nombre está vacío o pasa de 40 caracteres, el tipo o el icono no son válidos o hay un campo desconocido.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiConflictResponse({ type: ConflictErrorDto, description: 'Ya existe una categoría del mismo tipo con ese nombre.' })
  @ApiInternalServerErrorResponse(INTERNAL)
  create(@CurrentUser() userId: string, @Body() dto: CreateCategoryDto): Promise<CategoryResponseDto> {
    return this.categories.create(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Editar el nombre o el icono de una categoría personalizada',
    description: `
Cambia el nombre, el icono o ambos de una categoría personalizada del usuario. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Se puede cambiar \`name\` e \`icon\`; debe llegar al menos uno. El tipo es fijo y un campo de más responde \`400\`.
- Las categorías generales no se pueden modificar (\`403\`). Una categoría que no existe o es de **otro usuario** responde \`404\` con el mismo mensaje, para no revelar qué ids existen.
- El nombre solo se valida cuando llega. El nuevo nombre sigue la misma regla que al crear: no puede coincidir con otra categoría del mismo tipo (\`409\`). Cambiar solo mayúsculas o tildes del propio nombre está permitido.
- Los movimientos de la categoría no cambian: siguen apuntando a ella con sus datos nuevos.
`.trim(),
  })
  @ApiOkResponse({ type: CategoryResponseDto, description: 'Categoría ya actualizada.' })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'El id no es válido, no llega ni `name` ni `icon`, el nombre está vacío o pasa de 40 caracteres, el icono no es de la lista o hay un campo desconocido.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiForbiddenResponse({
    type: ForbiddenErrorDto,
    description: 'Es una categoría general del sistema: no se puede modificar.',
  })
  @ApiNotFoundResponse({ type: ResourceNotFoundErrorDto, description: 'La categoría no existe o es de otro usuario.' })
  @ApiConflictResponse({ type: ConflictErrorDto, description: 'Ya existe otra categoría del mismo tipo con ese nombre.' })
  @ApiInternalServerErrorResponse(INTERNAL)
  update(
    @CurrentUser() userId: string,
    @Param() { id }: CategoryIdParamDto,
    @Body() dto: UpdateCategoryDto,
  ): Promise<CategoryResponseDto> {
    return this.categories.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar una categoría personalizada',
    description: `
Elimina una categoría personalizada del usuario. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. La confirmación al usuario es responsabilidad del cliente: el borrado es inmediato y permanente.

**Qué pasa con sus movimientos**
Los movimientos del usuario que usaban la categoría **pasan automáticamente a la categoría general de respaldo del mismo tipo** ("Otros egresos" u "Otros ingresos", RF-12), en la misma operación. El cliente no tiene que hacer nada y ningún movimiento queda sin categoría. Esto es un efecto esperado, no un error.

**Reglas a tener en cuenta**
- Las categorías generales no se pueden eliminar (\`403\`). Una categoría que no existe o es de **otro usuario** responde \`404\` con el mismo mensaje.
- Los movimientos se reasignan antes de borrar la categoría. Si ocurre un fallo a mitad (\`500\`), la categoría sigue existiendo y se puede **reintentar** la misma petición.
`.trim(),
  })
  @ApiNoContentResponse({
    description: 'Categoría eliminada y sus movimientos reasignados a la general de respaldo. Sin cuerpo.',
  })
  @ApiBadRequestResponse({ type: ValidationErrorDto, description: 'El id no es un id válido. `message` es un arreglo.' })
  @ApiUnauthorizedResponse(SESSION)
  @ApiForbiddenResponse({
    type: ForbiddenErrorDto,
    description: 'Es una categoría general del sistema: no se puede eliminar.',
  })
  @ApiNotFoundResponse({ type: ResourceNotFoundErrorDto, description: 'La categoría no existe o es de otro usuario.' })
  @ApiInternalServerErrorResponse(INTERNAL)
  remove(@CurrentUser() userId: string, @Param() { id }: CategoryIdParamDto): Promise<void> {
    return this.categories.remove(userId, id);
  }
}
