import { Body, Controller, Get, Inject, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { CommonResponses, InvalidResponse } from '../cards/api-responses.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { ContributionsService } from './contributions.service.js';
import { ContributionSettingsResponseDto, ContributionsSummaryResponseDto } from './dto/contribution-response.dto.js';
import {
  ContributionSettingsQueryDto,
  ContributionsSummaryQueryDto,
  PutContributionSettingsDto,
} from './dto/contribution-settings.dto.js';

@ApiTags('contributions')
@ApiBearerAuth()
@Controller('contributions')
export class ContributionsController {
  constructor(@Inject(ContributionsService) private readonly contributions: ContributionsService) {}

  @Get('settings')
  @ApiOperation({
    summary: 'Consultar la configuración de aportes',
    description: `
Devuelve la configuración de aportes de seguridad social (salud, pensión y ARL) del usuario (RF-45, CU-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Hay una sola configuración por usuario y no tiene \`id\`. Sin una guardada (el usuario nunca la ha guardado) responde \`200\` con los valores por defecto: \`active\` \`false\`, \`contributionBase\` 0, los tres porcentajes en 0 y \`updatedAt\` \`null\`. Consultar no crea nada.
- Desactivada conserva su base y sus porcentajes, pero no descuenta nada en \`GET /contributions/summary\`.
- No admite parámetros (ni \`month\`): cualquiera responde \`400\`. No usa \`X-Time-Zone\`.
`.trim(),
  })
  @ApiOkResponse({ type: ContributionSettingsResponseDto, description: 'La configuración guardada o, sin ninguna, los valores por defecto con `updatedAt` en `null`.' })
  @InvalidResponse('Se envió un parámetro de consulta, que esta ruta no admite. `message` es un arreglo.')
  @CommonResponses()
  get(@CurrentUser() userId: string, @Query() _query: ContributionSettingsQueryDto): Promise<ContributionSettingsResponseDto> {
    return this.contributions.get(userId);
  }

  @Put('settings')
  @ApiOperation({
    summary: 'Guardar la configuración de aportes',
    description: `
Crea o reemplaza la configuración de aportes del usuario (RF-45, CU-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- **Crea o reemplaza:** hay una sola configuración por usuario, siempre responde \`200\` y no necesita \`Idempotency-Key\` (si se envía, se ignora) porque el cuerpo reemplaza todo lo anterior, sin mezclar valores, y repetir la petición es inofensivo. Dos peticiones simultáneas dejan un solo documento. Cada guardado actualiza \`updatedAt\`, aunque los valores sean idénticos.
- Body: los cinco campos son obligatorios (\`active\`, \`contributionBase\`, \`healthPercentage\`, \`pensionPercentage\` y \`arlPercentage\`); un campo desconocido (como \`userId\`) o un parámetro de consulta responde \`400\`.
- \`contributionBase\` está en pesos colombianos: de 0 a 999.999.999.999 y con 2 decimales como mucho. Cada porcentaje va de 0 a 100 y con 3 decimales como mucho (la ARL suele tener tres, como 0,522); los tres juntos no pueden sumar más de 100. Se guardan sin redondear.
- Desactivarla (\`active\` \`false\`) conserva la base y los porcentajes, que se validan igual que si estuviera activa.
- **Aplica a todos los meses**, también a los pasados: no se guarda nada por mes, así que guardarla de nuevo recalcula cada mes en \`GET /contributions/summary\`. El cliente debe avisarlo antes de guardar.
- No usa \`X-Time-Zone\`.
`.trim(),
  })
  @ApiOkResponse({ type: ContributionSettingsResponseDto, description: 'La configuración ya guardada, con su `updatedAt`.' })
  @InvalidResponse(
    'Falta un campo, `active` no es verdadero o falso, `contributionBase` o un porcentaje no es un número dentro de su rango y de sus decimales, los tres porcentajes suman más de 100, se envió un campo desconocido o un parámetro de consulta. `message` es un arreglo y no se guarda nada.',
  )
  @CommonResponses()
  save(
    @CurrentUser() userId: string,
    @Body() dto: PutContributionSettingsDto,
    @Query() _query: ContributionSettingsQueryDto,
  ): Promise<ContributionSettingsResponseDto> {
    return this.contributions.save(userId, dto);
  }

  @Get('summary')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Consultar los aportes y el ingreso propio neto de un mes',
    description: `
Calcula los aportes de seguridad social de un mes y el ingreso propio neto (RF-45, CU-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Los aportes se descuentan del ingreso propio aquí y en \`GET /indicators\`: los reportes, el balance, el ahorro, las recomendaciones y el presupuesto siguen con el ingreso bruto.

**Qué mes consulta**
- \`month=YYYY-MM\`: ese mes. Sin \`month\`, el mes actual según el header opcional \`X-Time-Zone\` (nombre IANA, por ejemplo \`America/Bogota\`); sin el header, en UTC. Un \`month\` inválido, un nombre de zona inválido o un parámetro desconocido responde \`400\`. \`period\` siempre se devuelve como \`YYYY-MM\`.

**Cómo se calcula (al consultar; no se guarda ni se escribe nada)**
- El resumen se calcula al consultar, con la configuración y el ingreso propio de ese momento: no se guarda ni se escribe nada, y el ingreso propio neto es el que consumen también los indicadores.
- \`ownIncome\`: el ingreso propio del mes, igual al \`income\` de \`GET /reports/period?month=\` (ingresos ordinarios, sin el dinero recibido, sin importar la categoría ni si se generaron desde un ingreso recurrente).
- Cada concepto es la **base** de cotización por su **porcentaje** dividido entre 100: \`health\` (salud), \`pension\` (pensión) y \`arl\`. \`total\` es la suma exacta de los tres. La base no depende del ingreso registrado.
- \`deducted\` es lo que realmente se descuenta: el menor entre \`total\` e \`ownIncome\`, así que nunca supera el ingreso propio. \`netOwnIncome\` = \`ownIncome − deducted\` (el ingreso propio neto) y nunca es negativo.
- **Un mes sin ingreso propio** (sin movimientos, solo con dinero recibido o futuro) responde \`200\` con \`ownIncome\`, \`deducted\` y \`netOwnIncome\` en 0; los conceptos y \`total\` siguen lo que dice la configuración.
- Sin configuración guardada o desactivada (\`active\` \`false\`), los conceptos, \`total\` y \`deducted\` valen 0 y \`netOwnIncome\` es igual a \`ownIncome\`.
- La configuración es la de hoy y aplica a todos los meses, también a los pasados.
- **No se redondea nada:** las cifras llevan la precisión completa y el cliente redondea al peso al presentar; la suma de los conceptos redondeados puede diferir en un peso del total redondeado.
`.trim(),
  })
  @ApiOkResponse({ type: ContributionsSummaryResponseDto, description: 'El mes, el ingreso propio, los aportes y el ingreso propio neto.' })
  @InvalidResponse(
    '`month` no es `YYYY-MM` (mes de 01 a 12) o viene vacío, se envió un parámetro desconocido o `X-Time-Zone` no es un nombre de zona IANA válido. `message` es un arreglo.',
  )
  @CommonResponses()
  summary(
    @CurrentUser() userId: string,
    @Query() { month }: ContributionsSummaryQueryDto,
    @TimeZone() zone: string,
  ): Promise<ContributionsSummaryResponseDto> {
    return this.contributions.summary(userId, month, zone);
  }
}
