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
import { UsuarioActual } from '../auth/decoradores.js';
import {
  ErrorInternoDto,
  ErrorSesionInvalidaDto,
  ErrorValidacionDto,
} from '../common/dto/error-respuesta.dto.js';
import { ApiZonaHoraria, ZonaHoraria } from '../common/zona-horaria.js';
import { RecomendacionesQueryDto } from './dto/recomendaciones-query.dto.js';
import { RecomendacionesRespuestaDto } from './dto/recomendaciones-respuesta.dto.js';
import { RecomendacionesAhorroService } from './recomendaciones-ahorro.service.js';

@ApiTags('ahorro')
@ApiBearerAuth()
@Controller('ahorro')
export class RecomendacionesAhorroController {
  constructor(
    @Inject(RecomendacionesAhorroService)
    private readonly recomendaciones: RecomendacionesAhorroService,
  ) {}

  @Get('recomendaciones')
  @ApiZonaHoraria()
  @ApiOperation({
    summary: 'Recomendaciones de ahorro del mes',
    description: `
Devuelve los avisos de ahorro del mes para el usuario dueño de la sesión (CU-08, RF-46): si no tiene meta, si gasta más de lo que gana, si su meta está en riesgo o cubierta y qué categoría se disparó. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo lee: se calcula al consultar, no se guarda nada, no es un \`POST\` y no lleva \`Idempotency-Key\`.

**Qué mes calcula**
- \`mes=YYYY-MM\`: ese mes. Sin parámetros, el **mes actual**; el día de hoy se toma en la zona del header opcional \`X-Zona-Horaria\` (nombre IANA, por ejemplo \`America/Bogota\`; sin el header, UTC). Un nombre de zona inválido responde \`400\` aunque se envíe \`mes\`. No acepta \`desde\`/\`hasta\` ni parámetros desconocidos (\`400\`). Un mes futuro o sin movimientos responde \`200\`, no \`404\`.

**De dónde salen las cifras (regla de flujo de caja, ADR-014)**
- Ingreso propio, egresos y monto de la meta son los de \`GET /ahorro/progreso\` (sin el dinero recibido; egresos = ordinarios + pagos de tarjeta + abonos).
- El gasto por categoría es el de \`GET /reportes/categorias\` del mes y del **mes anterior** calendario (enero compara con diciembre del año previo). Ese gasto incluye las compras con tarjeta, por su valor completo y en el mes de la compra, junto con los egresos ordinarios; no incluye los avances, los pagos de tarjeta ni los abonos. La entrada "Sin categoría" no genera avisos. Las compras con tarjeta no cambian \`ahorroDelMes\` (no son egresos hasta que se paga la tarjeta), pero sí pueden disparar el aviso \`CATEGORIA_DISPARADA\` de su categoría.

**Las reglas (la lista sale en este orden fijo)**
1. \`SIN_META\`: el mes no tiene meta. \`datos\`: \`ahorroDelMes\`.
2. \`GASTOS_SUPERAN_INGRESO\`: con ingreso propio mayor que 0, los egresos lo superan. \`datos\`: \`ingresoPropio\`, \`egresos\`, \`exceso\`.
3. \`META_EN_RIESGO\`: hay meta mayor que 0 y el ahorro del mes no la alcanza. No se suma a \`GASTOS_SUPERAN_INGRESO\`: si ese aviso aparece, este no. \`datos\`: \`montoMeta\`, \`ahorroDelMes\`, \`faltante\`.
4. \`CATEGORIA_DISPARADA\`: una categoría gastó 30 % o más que el mes anterior (con gasto el mes anterior). Solo se avisa la de **mayor aumento en pesos**; con empate gana la de mayor gasto del mes y luego la de nombre primero. \`datos\`: \`categoriaId\`, \`nombre\`, \`gastoMes\`, \`gastoMesAnterior\`, \`aumento\`, \`porcentajeAumento\`.
5. \`META_CUBIERTA\`: hay meta mayor que 0 y el ahorro del mes la alcanza. \`datos\`: \`montoMeta\`, \`ahorroDelMes\`, \`excedente\`.

Una meta de monto 0 no es "sin meta" y no genera aviso de meta. Si ninguna regla aplica, \`recomendaciones\` es una lista vacía (\`[]\`) y es una respuesta válida. Los montos de \`datos\` conservan la precisión completa; \`mensaje\` los redondea al peso.
`.trim(),
  })
  @ApiOkResponse({
    type: RecomendacionesRespuestaDto,
    description:
      'El mes calculado y sus recomendaciones (puede ser una lista vacía).',
  })
  @ApiBadRequestResponse({
    type: ErrorValidacionDto,
    description:
      '`mes` no tiene el formato YYYY-MM, se envió `desde`, `hasta` u otro parámetro desconocido, o `X-Zona-Horaria` no es una zona IANA válida. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse({
    type: ErrorSesionInvalidaDto,
    description: 'Falta el token, es inválido, está vencido o manipulado.',
  })
  @ApiInternalServerErrorResponse({
    type: ErrorInternoDto,
    description:
      'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
  })
  obtener(
    @UsuarioActual() usuarioId: string,
    @Query() consulta: RecomendacionesQueryDto,
    @ZonaHoraria() zona: string,
  ): Promise<RecomendacionesRespuestaDto> {
    return this.recomendaciones.obtener(usuarioId, consulta, zona);
  }
}
