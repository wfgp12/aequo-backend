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
import { CumulativeQueryDto } from './dto/cumulative-query.dto.js';
import { CumulativeResponseDto } from './dto/cumulative-response.dto.js';
import { ProgressQueryDto } from './dto/progress-query.dto.js';
import { ProgressResponseDto } from './dto/progress-response.dto.js';
import { SavingsProgressService } from './savings-progress.service.js';

const SESSION = {
  type: InvalidSessionErrorDto,
  description: 'Falta el token, es inválido, está vencido o manipulado.',
};
const INTERNAL = {
  type: InternalErrorDto,
  description:
    'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
};

@ApiTags('savings')
@ApiBearerAuth()
@Controller('savings')
export class SavingsProgressController {
  constructor(
    @Inject(SavingsProgressService)
    private readonly progress: SavingsProgressService,
  ) {}

  @Get('progress')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Progreso del mes hacia la meta de ahorro',
    description: `
Calcula cuánto lleva ahorrado el usuario dueño de la sesión en un mes, cuánto puede gastar todavía sin faltar a la meta y qué tan cerca está de cumplirla (CU-08, RF-22). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo lee: no modifica metas ni transacciones.

**Qué mes calcula**
- \`month=YYYY-MM\`: ese mes. Sin parámetros, el **mes actual**; el día de hoy se toma en la zona del header opcional \`X-Time-Zone\` (nombre IANA, por ejemplo \`America/Bogota\`; sin el header, UTC). Un nombre de zona inválido responde \`400\` aunque se envíe \`month\`. No acepta rangos \`from\`/\`to\` ni parámetros desconocidos (\`400\`).

**Cómo se calcula (regla de flujo de caja, ADR-014; las cifras coinciden con \`GET /reports/period\`)**
- \`ownIncome\`: ingresos ordinarios del mes, sin el dinero recibido (préstamos y avances).
- \`expenses\`: egresos ordinarios + pagos de tarjeta + abonos a deudas del mes: el dinero que salió de verdad.
- \`monthSavings\` = \`ownIncome − expenses\` (igual al \`balance\` del reporte). Puede ser negativo.
- \`goal\`: la meta del mes, con su \`goalAmount\` en pesos (\`targetValue\` si es \`FIXED_AMOUNT\`; \`ownIncome × targetValue / 100\` si es \`PERCENTAGE\`), o \`null\` si el mes no tiene meta. La meta de otro mes nunca se usa.
- \`available\` = \`ownIncome − expenses − goalAmount\`: lo que aún se puede gastar sin faltar a la meta; negativo si ya se pasó. Sin meta, \`goalAmount\` cuenta como 0.
- \`progressPercentage\` = \`monthSavings / goalAmount × 100\`, **sin tope** (150 es una meta superada en 50 %; puede ser negativo). Es \`null\` si no hay meta o su \`goalAmount\` es 0 (por ejemplo, meta de porcentaje en un mes sin ingresos).
- Los montos conservan la precisión completa; el redondeo lo hace el cliente. Se calcula al consultar, así que cualquier cambio en movimientos o en la meta se refleja de inmediato.
`.trim(),
  })
  @ApiOkResponse({
    type: ProgressResponseDto,
    description:
      'El progreso del mes. Un mes sin movimientos ni meta devuelve ceros, `goal` y `progressPercentage` en `null`.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`month` no tiene el formato YYYY-MM, se envió `from`, `to` u otro parámetro desconocido, o `X-Time-Zone` no es una zona IANA válida. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiInternalServerErrorResponse(INTERNAL)
  getProgress(
    @CurrentUser() userId: string,
    @Query() query: ProgressQueryDto,
    @TimeZone() zone: string,
  ): Promise<ProgressResponseDto> {
    return this.progress.getProgress(userId, query, zone);
  }

  @Get('cumulative')
  @ApiOperation({
    summary: 'Ahorro real acumulado mes a mes',
    description: `
Devuelve el ahorro acumulado del usuario dueño de la sesión, sumando mes a mes lo guardado en sus metas (CU-08, RF-23). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo lee.

**Reglas a tener en cuenta**
- Suma el \`actualSavings\` **guardado** en cada meta mensual (el que se registra con \`PATCH /savings/goals/:id\`); no lo recalcula desde las transacciones.
- \`months\` va de la meta más antigua a la más reciente, con el \`actualSavings\` de cada mes y el \`cumulative\` hasta ese mes. \`total\` es el último acumulado. Un ahorro negativo resta.
- Los meses sin meta no aparecen ni aportan. Sin metas responde \`{ "total": 0, "months": [] }\`.
- \`to=YYYY-MM\` (opcional) corta la serie en ese mes, incluido. Un parámetro desconocido o un \`to\` mal escrito responde \`400\`.
- Los montos no se redondean; eso lo hace el cliente.
`.trim(),
  })
  @ApiOkResponse({
    type: CumulativeResponseDto,
    description: 'El total y la serie mensual del ahorro acumulado.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`to` no tiene el formato YYYY-MM o se envió un parámetro desconocido. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse(SESSION)
  @ApiInternalServerErrorResponse(INTERNAL)
  getCumulative(
    @CurrentUser() userId: string,
    @Query() query: CumulativeQueryDto,
  ): Promise<CumulativeResponseDto> {
    return this.progress.getCumulative(userId, query);
  }
}
