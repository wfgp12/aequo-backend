import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { InvalidResponse, ListResponse, CommonResponses } from '../cards/api-responses.js';
import { BudgetNotFoundErrorDto, ResourceNotFoundErrorDto } from '../common/dto/error-response.dto.js';
import { BudgetsService } from './budgets.service.js';
import { BudgetResponseDto } from './dto/budget-response.dto.js';
import { BudgetIdParamDto, PeriodQueryDto } from './dto/params.dto.js';
import { PutBudgetDto } from './dto/put-budget.dto.js';

@ApiTags('budgets')
@ApiBearerAuth()
@Controller('budgets')
export class BudgetsController {
  constructor(@Inject(BudgetsService) private readonly budgets: BudgetsService) {}

  @Put()
  @ApiOperation({
    summary: 'Definir el presupuesto de una categoría en un mes',
    description: `
Define cuánto se piensa gastar en una categoría de egresos durante un mes (RF-39, CU-22). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- **Crea o reemplaza:** hay un solo presupuesto por usuario, mes y categoría. Si ya existe, se le cambia el monto y se conserva su \`id\`; si no, se crea. Siempre responde \`200\`. Repetir la misma petición es inofensivo, por eso no usa \`Idempotency-Key\` ni responde \`409\`; dos peticiones simultáneas dejan un solo presupuesto.
- Body: \`categoryId\`, \`period\` y \`amount\`, los tres obligatorios; un campo desconocido (como \`userId\`) responde \`400\`.
- \`period\` es \`YYYY-MM\` o una fecha real \`YYYY-MM-DD\` de la que solo se toma el mes; siempre se devuelve como \`YYYY-MM\`. \`amount\` está en pesos colombianos: mayor que cero, máximo 999.999.999.999 y con 2 decimales como mucho; se guarda sin redondear.
- **Categoría:** debe ser general o del usuario (si no existe o es de otro usuario, \`404\` \`CATEGORY_NOT_FOUND\`) y de egresos (una de ingresos responde \`400\`).
- Solo guarda el monto presupuestado: lo gastado, lo pendiente y la comparación con el real no están aquí. No hay copia de un mes a otro.
- Al eliminar una categoría personalizada, sus presupuestos se eliminan (los de las demás categorías no cambian).
`.trim(),
  })
  @ApiOkResponse({ type: BudgetResponseDto, description: 'El presupuesto, ya creado o actualizado.' })
  @InvalidResponse(
    '`categoryId` no es un id válido o es una categoría de ingresos, `period` no es `YYYY-MM` ni una fecha real, `amount` no es un número mayor que cero con máximo 999.999.999.999 y 2 decimales, falta un campo o se envió uno desconocido. `message` es un arreglo y no se guarda nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: ResourceNotFoundErrorDto,
    description: 'La categoría no existe o es de otro usuario (`CATEGORY_NOT_FOUND`). No se guarda nada.',
  })
  define(@CurrentUser() userId: string, @Body() dto: PutBudgetDto): Promise<BudgetResponseDto> {
    return this.budgets.define(userId, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'Consultar los presupuestos de un mes',
    description: `
Devuelve los presupuestos del usuario en un mes (RF-39). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- \`period\` (\`YYYY-MM\`) es obligatorio; sin él, con una fecha completa, con un mes inválido o con un parámetro desconocido responde \`400\`.
- Solo salen los presupuestos propios del mes, en orden de creación (el más antiguo primero), sin paginar. Un mes sin presupuestos responde \`{ "items": [] }\`.
- Cada uno trae solo el monto presupuestado: no incluye lo gastado ni ningún total.
`.trim(),
  })
  @ListResponse(BudgetResponseDto, 'Objeto con los presupuestos del mes en `items`, el más antiguo primero.')
  @InvalidResponse('Falta `period`, no es `YYYY-MM` o se envió un parámetro desconocido. `message` es un arreglo.')
  @CommonResponses()
  list(@CurrentUser() userId: string, @Query() { period }: PeriodQueryDto): Promise<{ items: BudgetResponseDto[] }> {
    return this.budgets.list(userId, period);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar un presupuesto',
    description: `
Elimina un presupuesto propio (RF-39). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- Si el presupuesto no existe o es de otro usuario responde \`404\` \`BUDGET_NOT_FOUND\`, sin distinguirlos; por eso repetir la petición cuando ya se eliminó también responde \`404\`.
- No toca ninguna transacción, compra ni obligación.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Presupuesto eliminado. Sin cuerpo.' })
  @InvalidResponse('`id` no es un id válido. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse({
    type: BudgetNotFoundErrorDto,
    description: 'El presupuesto no existe o es de otro usuario (`BUDGET_NOT_FOUND`).',
  })
  remove(@CurrentUser() userId: string, @Param() { id }: BudgetIdParamDto): Promise<void> {
    return this.budgets.remove(userId, id);
  }
}
