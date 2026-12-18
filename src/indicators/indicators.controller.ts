import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { CommonResponses, InvalidResponse } from '../cards/api-responses.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { IndicatorsQueryDto } from './dto/indicators-query.dto.js';
import { IndicatorsResponseDto } from './dto/indicators-response.dto.js';
import { IndicatorsService } from './indicators.service.js';

@ApiTags('indicators')
@ApiBearerAuth()
@Controller('indicators')
export class IndicatorsController {
  constructor(@Inject(IndicatorsService) private readonly indicators: IndicatorsService) {}

  // Cada regla de la descripción va en una sola línea y una sola oración: las pruebas de Swagger las buscan así.
  @Get()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Consultar los indicadores del mes',
    description: `
Calcula los indicadores de un mes (RF-43): el ingreso propio y el dinero recibido por separado, los egresos, el ahorro y los porcentajes comprometido y ahorrado. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo lee: se calcula al consultar, no guarda nada y no lleva \`Idempotency-Key\`.

**Qué mes consulta**
- \`month=YYYY-MM\`: ese mes, pasado o futuro, con o sin movimientos (un mes vacío responde \`200\` con todo en 0 y los porcentajes en \`null\`).
- Sin \`month\` se usa el mes actual según la zona horaria del header opcional \`X-Time-Zone\` (UTC sin el header).
- Un \`month\` inválido, una zona inválida o un parámetro desconocido responde \`400\`. \`period\` siempre se devuelve como \`YYYY-MM\`.

**Las cifras**
- \`ownIncome\` es el ingreso propio bruto del mes, igual al \`income\` de \`GET /reports/period\`.
- Los préstamos, los avances en efectivo y cualquier \`BORROWED_MONEY\` van aparte en \`borrowedMoney\` y nunca son ingreso propio, ni entran en el ahorro ni en los porcentajes.
- \`deductedContributions\` es lo que los aportes de seguridad social descuentan del ingreso propio (el \`deducted\` de \`GET /contributions/summary\`) y \`netOwnIncome\` es \`ownIncome − deductedContributions\`; sin configuración o desactivada valen 0 y el ingreso propio neto es igual al bruto.
- \`expenses\` incluye los egresos ordinarios, los pagos de tarjeta y los abonos a deudas, igual que \`expenses\` de \`GET /savings/progress\`, y no es el \`expenses\` de \`GET /reports/period\`.
- Una compra con tarjeta no cuenta como egreso el día de la compra: solo cuenta con el pago de la tarjeta (ADR-014).
- Las cuotas de una compra a cuotas con tarjeta no suben el porcentaje comprometido hasta el pago de la tarjeta.
- El pendiente por pagar de \`GET /budgets/summary\` no se suma: es un pronóstico, no dinero que ya salió.
- \`savings\` es el ahorro del mes, el ingreso propio neto menos los egresos, y puede ser negativo.

**Los porcentajes**
- \`committedPercentage\` es el porcentaje comprometido: los egresos (\`expenses\`) entre el ingreso propio neto (\`netOwnIncome\`) por 100.
- \`savedPercentage\` es el porcentaje ahorrado: el ahorro (\`savings\`) entre el ingreso propio neto por 100.
- Los dos porcentajes suman 100.
- \`committedPercentage\` puede pasar de 100 y \`savedPercentage\` puede ser negativo cuando se gastó más que el ingreso, porque no tienen tope.
- Si no hay ingreso propio neto (sin ingreso propio, o con aportes que lo cubren todo) los dos porcentajes son \`null\`, porque no hay base; los montos siguen como están.
- No se redondea nada: las cifras llevan la precisión completa y el cliente redondea al presentar.

**Con los aportes activos**
- Con los aportes activos \`savings\` es neto y es distinto de \`monthSavings\` de \`GET /savings/progress\`, que sigue con el ingreso bruto.
- Con los aportes activos \`availableMoney\` de \`GET /reports/period\` ya no es \`savings\` más \`borrowedMoney\`.
- Si el usuario registra además el pago real de la PILA como un egreso, los aportes se cuentan dos veces: una descontados del ingreso y otra como egreso.
`.trim(),
  })
  @ApiOkResponse({
    type: IndicatorsResponseDto,
    description: 'Las cifras del mes: ingreso propio, aportes descontados, ingreso propio neto, dinero recibido, egresos, ahorro y los dos porcentajes (`null` sin ingreso propio neto).',
  })
  @InvalidResponse(
    '`month` no es `YYYY-MM` (mes de 01 a 12) o viene vacío, se envió un parámetro desconocido o `X-Time-Zone` no es un nombre de zona IANA válido. `message` es un arreglo.',
  )
  @CommonResponses()
  get(
    @CurrentUser() userId: string,
    @Query() { month }: IndicatorsQueryDto,
    @TimeZone() zone: string,
  ): Promise<IndicatorsResponseDto> {
    return this.indicators.get(userId, month, zone);
  }
}
