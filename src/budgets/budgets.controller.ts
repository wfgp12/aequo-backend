import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { InvalidResponse, ListResponse, CommonResponses } from '../cards/api-responses.js';
import { BudgetNotFoundErrorDto, ResourceNotFoundErrorDto } from '../common/dto/error-response.dto.js';
import { BudgetSummaryService } from './budget-summary.service.js';
import { BudgetsService } from './budgets.service.js';
import { BudgetResponseDto } from './dto/budget-response.dto.js';
import { BudgetSummaryResponseDto } from './dto/budget-summary-response.dto.js';
import { BudgetIdParamDto, PeriodQueryDto } from './dto/params.dto.js';
import { PutBudgetDto } from './dto/put-budget.dto.js';

@ApiTags('budgets')
@ApiBearerAuth()
@Controller('budgets')
export class BudgetsController {
  constructor(
    @Inject(BudgetsService) private readonly budgets: BudgetsService,
    @Inject(BudgetSummaryService) private readonly summaries: BudgetSummaryService,
  ) {}

  @Get('summary')
  @ApiOperation({
    summary: 'Consultar el pendiente por pagar y el presupuesto frente a real de un mes',
    description: `
Devuelve lo que falta por pagar en un mes (RF-41) y la comparación por categoría entre lo presupuestado y lo real (RF-42, CU-24). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Se calcula al consultar: no guarda ni modifica nada, no lleva \`Idempotency-Key\` y no usa \`X-Time-Zone\`. \`period\` (\`YYYY-MM\`) es obligatorio. Los montos van en pesos, sin redondear.

**Pendiente por pagar (\`pending\`)**
- **Obligaciones:** suma \`budgetedAmount\` de las obligaciones fijas del mes sin pagar. Una pagada deja de sumar, sin importar el valor, el mes o la categoría del egreso que la pagó.
- **Tarjetas:** por cada una, el estimado del mes (el \`total\` de su proyección: cuotas vigentes de compras y avances más los cargos fijos activos) menos los pagos de tarjeta del mes, nunca negativo. Pagar de más una tarjeta no resta a otra. Si falta menos de medio peso, está pagada. Los cargos fijos no tienen historial: uno activo también cuenta en meses pasados.
- No se arrastra lo de meses anteriores, ni se cuentan las deudas con personas. Un pago cuenta en el mes de su fecha: la cuota de diciembre pagada el 2 de enero deja diciembre pendiente y hace que enero muestre menos de lo que se debe.
- Una obligación y un cargo fijo que sean el mismo gasto suman los dos hasta que la obligación se marque como pagada.

**Presupuesto frente a real (\`categories\`)**
- Salen las categorías con presupuesto, obligación o gasto en el mes, por nombre sin distinguir mayúsculas ni tildes; el gasto cuya categoría no se encuentra va en «Sin categoría», al final.
- \`budgeted\`: el presupuesto de la categoría o, si no tiene, la suma de sus obligaciones del mes; no se suman entre sí. Sin ninguno, \`budgeted\` y \`difference\` van en \`null\`.
- \`actual\`: el mismo de GET /reports/categories. Cuentan los egresos ordinarios y las compras con tarjeta (por su valor completo, en el mes de la compra); no cuentan los avances, los abonos a deudas, los pagos de tarjeta ni los cargos fijos. Una obligación pagada desde otro mes o categoría cuenta donde está el movimiento.
- \`difference\` es \`actual − budgeted\` (positivo: se excedió).
- \`percentage\` es \`actual / budgeted × 100\`, sin redondear y sin tope (puede pasar de 100); \`null\` sin presupuestado. \`totals\` no lo trae.
- **Lo proyectado** (\`projected\`): con gasto, lo gastado más las obligaciones pendientes; sin gasto, el mayor entre el presupuesto y las pendientes.
- \`totals\` suma \`budgeted\` (los \`null\` como 0), \`actual\` y \`projected\`.
`.trim(),
  })
  @ApiOkResponse({ type: BudgetSummaryResponseDto, description: 'El pendiente por pagar y la comparación del mes.' })
  @InvalidResponse('Falta `period`, no es `YYYY-MM` o se envió un parámetro desconocido. `message` es un arreglo.')
  @CommonResponses()
  summary(@CurrentUser() userId: string, @Query() { period }: PeriodQueryDto): Promise<BudgetSummaryResponseDto> {
    return this.summaries.summarize(userId, period);
  }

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
- Solo guarda el monto presupuestado: lo gastado, lo pendiente y la comparación con el real se consultan en \`GET /budgets/summary\`. No hay copia de un mes a otro.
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
