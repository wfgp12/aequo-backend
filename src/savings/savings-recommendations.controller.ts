import { Controller, Get, Inject, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiInternalServerErrorResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import {
  InternalErrorDto,
  InvalidSessionErrorDto,
  ValidationErrorDto,
} from '../common/dto/error-response.dto.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { RecommendationsQueryDto } from './dto/recommendations-query.dto.js';
import { RecommendationsResponseDto } from './dto/recommendations-response.dto.js';
import { SavingsRecommendationsService } from './savings-recommendations.service.js';

@ApiTags('savings')
@ApiBearerAuth()
@Controller('savings')
export class SavingsRecommendationsController {
  constructor(
    @Inject(SavingsRecommendationsService)
    private readonly recommendations: SavingsRecommendationsService,
  ) {}

  @Get('recommendations')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Recomendaciones de ahorro del mes',
    description: `
Devuelve los avisos de ahorro del mes para el usuario dueño de la sesión (CU-08, RF-46): si no tiene meta, si gasta más de lo que gana, si su meta está en riesgo o cubierta y qué categoría se disparó. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo lee: se calcula al consultar, no se guarda nada, no es un \`POST\` y no lleva \`Idempotency-Key\`.

**Qué mes calcula**
- \`month=YYYY-MM\`: ese mes. Sin parámetros, el **mes actual**; el día de hoy se toma en la zona del header opcional \`X-Time-Zone\` (nombre IANA, por ejemplo \`America/Bogota\`; sin el header, UTC). Un nombre de zona inválido responde \`400\` aunque se envíe \`month\`. No acepta \`from\`/\`to\` ni parámetros desconocidos (\`400\`). Un mes futuro o sin movimientos responde \`200\`, no \`404\`.

**De dónde salen las cifras (regla de flujo de caja, ADR-014)**
- Ingreso propio, egresos y monto de la meta son los de \`GET /savings/progress\` (sin el dinero recibido; egresos = ordinarios + pagos de tarjeta + abonos).
- El gasto por categoría es el de \`GET /reports/categories\` del mes y del **mes anterior** calendario (enero compara con diciembre del año previo). Ese gasto incluye las compras con tarjeta, por su valor completo y en el mes de la compra, junto con los egresos ordinarios; no incluye los avances, los pagos de tarjeta ni los abonos. La entrada "Sin categoría" no genera avisos. Las compras con tarjeta no cambian \`monthSavings\` (no son egresos hasta que se paga la tarjeta), pero sí pueden disparar el aviso \`CATEGORY_SPIKE\` de su categoría.

**Las reglas (la lista sale en este orden fijo)**
1. \`NO_GOAL\`: el mes no tiene meta. \`data\`: \`monthSavings\`.
2. \`EXPENSES_EXCEED_INCOME\`: con ingreso propio mayor que 0, los egresos lo superan. \`data\`: \`ownIncome\`, \`expenses\`, \`excess\`.
3. \`GOAL_AT_RISK\`: hay meta mayor que 0 y el ahorro del mes no la alcanza. No se suma a \`EXPENSES_EXCEED_INCOME\`: si ese aviso aparece, este no. \`data\`: \`goalAmount\`, \`monthSavings\`, \`missing\`.
4. \`CATEGORY_SPIKE\`: una categoría gastó 30 % o más que el mes anterior (con gasto el mes anterior). Solo se avisa la de **mayor aumento en pesos**; con empate gana la de mayor gasto del mes y luego la de nombre primero. \`data\`: \`categoryId\`, \`name\`, \`systemKey\` (la clave estable de las categorías generales, como \`FOOD\`, para traducir el nombre; \`null\` en las del usuario), \`monthSpending\`, \`previousMonthSpending\`, \`increase\`, \`increasePercentage\`.
5. \`GOAL_MET\`: hay meta mayor que 0 y el ahorro del mes la alcanza. \`data\`: \`goalAmount\`, \`monthSavings\`, \`surplus\`.

Una meta de monto 0 no es "sin meta" y no genera aviso de meta. Si ninguna regla aplica, \`recommendations\` es una lista vacía (\`[]\`) y es una respuesta válida. Los montos de \`data\` conservan la precisión completa; \`message\` los redondea al peso.
`.trim(),
  })
  @ApiOkResponse({
    type: RecommendationsResponseDto,
    description:
      'El mes calculado y sus recomendaciones (puede ser una lista vacía).',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`month` no tiene el formato YYYY-MM, se envió `from`, `to` u otro parámetro desconocido, o `X-Time-Zone` no es una zona IANA válida. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse({
    type: InvalidSessionErrorDto,
    description: 'Falta el token, es inválido, está vencido o manipulado.',
  })
  @ApiInternalServerErrorResponse({
    type: InternalErrorDto,
    description:
      'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
  })
  get(
    @CurrentUser() userId: string,
    @Query() query: RecommendationsQueryDto,
    @TimeZone() zone: string,
  ): Promise<RecommendationsResponseDto> {
    return this.recommendations.get(userId, query, zone);
  }
}
