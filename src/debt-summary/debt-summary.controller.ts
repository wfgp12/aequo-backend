import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { CommonResponses, InvalidResponse } from '../cards/api-responses.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { DebtSummaryService } from './debt-summary.service.js';
import { DebtSummaryQueryDto } from './dto/debt-summary-query.dto.js';
import { DebtSummaryResponseDto } from './dto/debt-summary-response.dto.js';

@ApiTags('debt-summary')
@ApiBearerAuth()
@Controller('debt-summary')
export class DebtSummaryController {
  constructor(@Inject(DebtSummaryService) private readonly summary: DebtSummaryService) {}

  @Get()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Consultar cuánto debe el usuario en tarjetas y préstamos',
    description: `
Devuelve lo que el usuario debe hoy en total (RF-48): \`cards\` (tarjetas de crédito), \`loans\` (préstamos recibidos de personas) y \`total\` (la suma). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo lee: se calcula al consultar, no se guarda nada y no lleva \`Idempotency-Key\`.

**Las tres cifras**
- \`cards\` es la suma del \`totalDebt\` de todas las tarjetas del usuario, igual que en \`GET /cards\`: las dos rutas no pueden discrepar.
- \`totalDebt\` de una tarjeta es \`O + max(0, I − max(0, P − F))\` con las cifras del mes de hoy: \`O\` es la suma de las cuotas, con sus intereses, de los meses posteriores; \`I\`, las cuotas del mes; \`F\`, los cargos fijos activos; \`P\`, los pagos de la tarjeta fechados en el mes.
- Un cargo fijo (una suscripción, un seguro) no es deuda: una tarjeta con solo un cargo fijo debe 0.
- Los pagos del mes cubren primero los cargos fijos y luego las cuotas del mes, y un pago por encima del total del mes no baja las cuotas de los meses siguientes.
- Las cuotas de meses anteriores no se cuentan: un pago atrasado de un mes anterior deja de verse cuando el mes cambia.
- \`loans\` es lo que el usuario debe a otros: el \`totalOwed\` de \`GET /debts\`, la suma de los saldos positivos (préstamos más su interés hasta hoy, menos los abonos). Una deuda con saldo negativo (dinero a favor) vale 0 y no resta de las demás.
- \`total\` es \`cards + loans\`.

**Qué significa \`total\`**
- Es deuda comprometida, no lo que costaría saldarla hoy.
- \`cards\` incluye los intereses de las cuotas futuras, que todavía no se han causado.
- \`loans\` acumula interés solo hasta hoy.
- El dinero de un avance o un préstamo recibido no baja la deuda: el avance se debe en sus cuotas con interés y el préstamo en su saldo.

**Hoy y la zona horaria**
- \`hoy\` sale del header opcional \`X-Time-Zone\` (nombre de zona IANA, por ejemplo \`America/Bogota\`; UTC sin el header) y decide el mes de las tarjetas y hasta qué día corre el interés de los préstamos.
- Una zona inválida o vacía responde \`400\`. No hay parámetro \`month\` ni ningún otro: enviar uno responde \`400\`.

**Otras reglas**
- Los montos llegan sin redondear (RNF-11): el cliente redondea al mostrarlos.
- Un usuario sin tarjetas ni deudas recibe \`{ "cards": 0, "loans": 0, "total": 0 }\`, no un error.
- Si falla cualquiera de las dos lecturas responde \`500\` sin cifras parciales.
- Cada usuario ve solo lo suyo: no hay ids en la ruta, así que nunca responde \`404\`.
- Las cifras no se guardan: se calculan en cada consulta con lo que haya en ese momento.
`.trim(),
  })
  @ApiOkResponse({
    type: DebtSummaryResponseDto,
    description: 'Lo que debe el usuario en tarjetas (`cards`), en préstamos (`loans`) y en total (`total`).',
  })
  @InvalidResponse(
    '`X-Time-Zone` no es un nombre de zona IANA válido, o se envió un parámetro de query (esta ruta no admite ninguno). `message` es un arreglo.',
  )
  @CommonResponses()
  get(
    @CurrentUser() userId: string,
    @Query() _query: DebtSummaryQueryDto,
    @TimeZone() zone: string,
  ): Promise<DebtSummaryResponseDto> {
    return this.summary.get(userId, zone);
  }
}
