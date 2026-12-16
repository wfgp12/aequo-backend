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
import { CategoriesResponseDto } from './dto/categories-response.dto.js';
import { ComparisonQueryDto } from './dto/comparison-query.dto.js';
import { ComparisonResponseDto } from './dto/comparison-response.dto.js';
import { PeriodQueryDto } from './dto/period-query.dto.js';
import { PeriodResponseDto } from './dto/period-response.dto.js';
import { TrendQueryDto } from './dto/trend-query.dto.js';
import { TrendResponseDto } from './dto/trend-response.dto.js';
import { ReportsService } from './reports.service.js';

@ApiTags('reports')
@ApiBearerAuth()
@Controller('reports')
export class ReportsController {
  constructor(
    @Inject(ReportsService) private readonly reports: ReportsService,
  ) {}

  @Get('period')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Resumen numérico de un periodo',
    description: `
Devuelve los totales de dinero del usuario dueño de la sesión en un periodo (CU-07, RF-13, RF-14, RF-20). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo cuenta los movimientos propios.

**Qué periodo consulta (todos los parámetros son opcionales)**
- Sin parámetros: el **mes actual**. El día de hoy se toma en la zona del header opcional \`X-Time-Zone\` (nombre IANA, por ejemplo \`America/Bogota\`); sin el header, en UTC. Esa zona no cambia nada si se envía \`month\` o un rango, pero un nombre inválido responde \`400\` en todos los casos.
- \`month=YYYY-MM\`: ese mes completo, de su día 1 al último (febrero y años bisiestos incluidos).
- \`from=YYYY-MM-DD&to=YYYY-MM-DD\`: un rango con ambos extremos **incluidos**; puede cruzar meses y años y puede ser de un solo día. Se envían siempre los dos y \`from\` no puede ser posterior a \`to\`.
- \`month\` no se combina con \`from\` ni \`to\`: se elige un mes o un rango.
- La respuesta devuelve \`from\` y \`to\`, el periodo efectivo que se usó.

**Cómo se calculan los totales (regla de flujo de caja, ADR-014)**
- \`income\`: ingresos ordinarios. Es el *ingreso propio*: no incluye el dinero recibido.
- \`expenses\`: egresos ordinarios (gasto propio). No incluye pagos de tarjeta ni abonos a deudas, para no contar dos veces lo que ya se gastó.
- \`cardPayments\`: pagos de tarjeta, por la fecha del **pago**, no por la de la compra. Una compra con tarjeta no afecta el balance el día que se hace; lo afecta el pago.
- \`debtPayments\`: abonos a deudas.
- \`borrowedMoney\`: préstamos y avances recibidos. Se informa aparte y **no** suma al balance.
- \`balance\` = \`income − expenses − cardPayments − debtPayments\`: el dinero que entró o salió de verdad. Puede ser negativo.
- \`availableMoney\` = \`balance + borrowedMoney\`: lo que queda contando los préstamos y avances recibidos, que no son ingreso propio. Es solo del periodo consultado.

**Otras reglas**
- Los totales se calculan al consultar: registrar, editar o eliminar un movimiento se refleja de inmediato.
- Un periodo sin movimientos responde \`200\` con todos los totales en \`0\`, no un error.
- Los montos conservan la precisión completa de la suma; el redondeo al peso lo hace el cliente.
- No incluye las compras con tarjeta de crédito (módulo de tarjetas): cuentan en el gasto por categoría, no en este resumen.
`.trim(),
  })
  @ApiOkResponse({
    type: PeriodResponseDto,
    description:
      'El periodo efectivo y sus totales. Con un periodo sin movimientos, todos los totales valen 0.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`month` con un formato distinto de YYYY-MM o con un mes fuera de 01 a 12; `from` o `to` que no son YYYY-MM-DD o no existen en el calendario; `from` posterior a `to`; solo uno de los dos extremos; `month` junto con `from` o `to`; un parámetro desconocido; o un `X-Time-Zone` que no es un nombre de zona IANA válido. `message` es un arreglo con un texto por problema.',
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
  getByPeriod(
    @CurrentUser() userId: string,
    @Query() query: PeriodQueryDto,
    @TimeZone() zone: string,
  ): Promise<PeriodResponseDto> {
    return this.reports.getByPeriod(userId, query, zone);
  }

  @Get('categories')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Distribución de los gastos por categoría',
    description: `
Devuelve en qué categorías se fue el gasto del usuario dueño de la sesión en un periodo, con el total y el porcentaje de cada una; sirve para la gráfica circular (CU-07, RF-18). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo cuenta los movimientos propios.

**Qué periodo consulta:** los mismos parámetros, reglas y mensajes de error que \`GET /reports/period\`. Sin parámetros, el **mes actual** (el día de hoy se toma en la zona del header opcional \`X-Time-Zone\`, nombre IANA; sin el header, en UTC; un nombre inválido responde \`400\` aunque se envíe \`month\` o un rango); \`month=YYYY-MM\` para un mes; o \`from\` + \`to\` (\`YYYY-MM-DD\`, ambos incluidos y siempre juntos) para un rango. \`month\` no se combina con \`from\` ni \`to\`. La respuesta devuelve \`from\` y \`to\`, el periodo efectivo.

**Qué cuenta (regla de flujo de caja, ADR-014)**
- Cuenta dos fuentes: los egresos \`REGULAR\` y las **compras con tarjeta** de crédito (tipo \`PURCHASE\`), cada una por su categoría.
- Una compra con tarjeta cuenta por su valor completo, no la cuota ni los intereses, y en el mes de la compra (su \`date\`), no en el del primer pago ni en el de cada cuota. Un movimiento y una compra de la misma categoría son una sola entrada: la respuesta no distingue la fuente.
- No cuentan los ingresos de ninguna clase, el dinero recibido, los avances en efectivo (son dinero recibido, no gasto), los pagos de tarjeta ni los abonos a deudas, para no contar dos veces lo que ya se gastó: la compra ya cuenta el día que se hace y su pago después no.
- Por eso \`total\` ya no es igual a \`expenses\` de \`GET /reports/period\`: el resumen no incluye las compras (no afectan el balance hasta que se paga la tarjeta) y este reporte sí.

**Cómo se arma la respuesta**
- \`total\`: el gasto propio del periodo (egresos ordinarios más compras con tarjeta); es la suma de los \`total\` de \`categories\`.
- \`categories\`: una entrada por cada categoría con gasto en el periodo (las que no tienen gasto no aparecen), de mayor a menor \`total\` y, en empate, por \`name\` de la A a la Z. Las categorías generales y las personales del usuario cuentan igual.
- \`percentage\` = \`total\` de la categoría ÷ \`total\` × 100, sin redondear (el redondeo lo hace el cliente); con la precisión completa los porcentajes suman 100.
- \`name\` es siempre el nombre actual de la categoría: si se renombra, el reporte muestra el nombre nuevo con el mismo \`categoryId\`.
- \`systemKey\`: la clave estable de la categoría del sistema (por ejemplo \`FOOD\`), para que el cliente traduzca el nombre; \`null\` en las categorías del usuario y en \`Sin categoría\`. Siempre viene.
- Un gasto cuya categoría ya no se encuentra (no debería ocurrir: al eliminar una categoría sus movimientos pasan a "Otros") o que no tiene categoría no se pierde: se suma en una entrada con \`categoryId\` \`null\` y \`name\` \`Sin categoría\`.
- Un periodo sin gastos responde \`200\` con \`total\` 0 y \`categories\` \`[]\`, no un error.
- Se calcula al consultar: registrar, editar o eliminar un movimiento se refleja de inmediato.
`.trim(),
  })
  @ApiOkResponse({
    type: CategoriesResponseDto,
    description:
      'El periodo efectivo, el gasto total y la distribución por categoría. Con un periodo sin gastos, `total` vale 0 y `categories` es `[]`.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`month` con un formato distinto de YYYY-MM o con un mes fuera de 01 a 12; `from` o `to` que no son YYYY-MM-DD o no existen en el calendario; `from` posterior a `to`; solo uno de los dos extremos; `month` junto con `from` o `to`; un parámetro desconocido; o un `X-Time-Zone` que no es un nombre de zona IANA válido. `message` es un arreglo con un texto por problema.',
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
  getByCategory(
    @CurrentUser() userId: string,
    @Query() query: PeriodQueryDto,
    @TimeZone() zone: string,
  ): Promise<CategoriesResponseDto> {
    return this.reports.getByCategory(userId, query, zone);
  }

  @Get('trend')
  @ApiOperation({
    summary: 'Evolución del balance mes a mes',
    description: `
Devuelve el balance de cada mes del usuario dueño de la sesión, en orden cronológico, para la gráfica de evolución (CU-07, RF-19). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo cuenta los movimientos propios. Es de solo lectura.

**Qué rango consulta (ambos parámetros son opcionales e independientes)**
- \`from=YYYY-MM\` y \`to=YYYY-MM\`: primer y último mes de la serie, ambos incluidos; la serie puede cruzar años. \`from\` no puede ser posterior a \`to\`.
- Sin \`from\`, la serie empieza en el **primer mes con movimientos** del usuario; sin \`to\`, termina en el **último mes con movimientos**. No se agrega el mes actual ni se usa \`X-Time-Zone\`.
- El rango no puede abarcar más de **120 meses** (10 años), también cuando se calcula con los extremos abiertos; en ese caso se envía \`from\` para acotarlo.
- Cualquier otro parámetro (por ejemplo \`month\`) se rechaza con \`400\`.

**Cómo se arma la respuesta**
- \`from\` y \`to\`: el rango efectivo (lo enviado o, si se omitió, el primer o el último mes con movimientos).
- \`points\`: un punto \`{ period, balance }\` por **cada mes del rango**, de más antiguo a más reciente; los meses sin movimientos aparecen con \`balance\` 0.
- \`balance\` sigue la regla de flujo de caja (ADR-014): ingresos ordinarios − egresos ordinarios − pagos de tarjeta − abonos a deudas; el dinero recibido (préstamos y avances) no suma. Coincide con el \`balance\` de \`GET /reports/period?month=\` de ese mes. Puede ser negativo.
- El mes de un movimiento es el de su \`date\` (día calendario, en UTC).
- Los montos conservan la precisión completa; el redondeo lo hace el cliente.

**Otras reglas**
- Un rango sin movimientos, o un usuario sin movimientos, responde \`200\` con \`points\` \`[]\` (y \`from\`/\`to\` con lo enviado, \`null\` en lo omitido), no un error.
- Se calcula al consultar: registrar, editar o eliminar un movimiento se refleja de inmediato.
`.trim(),
  })
  @ApiOkResponse({
    type: TrendResponseDto,
    description:
      'El rango efectivo y un punto de balance por cada mes. Con un rango o un usuario sin movimientos, `points` es `[]`.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`from` o `to` que no son YYYY-MM (mes de 01 a 12); `from` posterior a `to`; un rango de más de 120 meses (también con extremos abiertos); o un parámetro desconocido. `message` es un arreglo con un texto por problema.',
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
  getTrend(
    @CurrentUser() userId: string,
    @Query() query: TrendQueryDto,
  ): Promise<TrendResponseDto> {
    return this.reports.getTrend(userId, query);
  }

  @Get('comparison')
  @ApiOperation({
    summary: 'Comparación entre periodos',
    description: `
Devuelve, mes a mes, las cifras del usuario dueño de la sesión para comparar sus periodos en una gráfica de barras o de líneas (CU-07, RF-15, RF-16). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo cuenta los movimientos propios. Es de solo lectura.

**Qué se compara (\`type\`, obligatorio)**
- \`balance\`: cada elemento de \`periods\` trae \`{ period, balance }\`.
- \`income-expenses\`: trae \`{ period, income, expenses }\`.
- \`category\`: trae \`{ period, total, categories }\`, donde \`categories\` es una lista de \`{ categoryId, name, systemKey, total, percentage }\` (\`systemKey\` es la clave estable de la categoría del sistema; \`null\` en las categorías del usuario y en \`Sin categoría\`).
- Cualquier otro valor (por ejemplo \`BALANCE\`, \`expenses\` o \`payment-method\`), o ninguno, responde \`400\` con el mensaje \`type debe ser uno de: balance, income-expenses, category\`.

**Qué rango consulta (\`from\` y \`to\` son opcionales e independientes)**
- \`from=YYYY-MM\` y \`to=YYYY-MM\`: primer y último mes del rango, ambos incluidos; puede cruzar años. \`from\` no puede ser posterior a \`to\`.
- Sin \`from\`, el rango empieza en el **primer mes con movimientos** del usuario; sin \`to\`, termina en el **último mes con movimientos**. No se agrega el mes actual ni se usa \`X-Time-Zone\`.
- El rango no puede abarcar más de **120 meses** (10 años), también cuando se calcula con los extremos abiertos; en ese caso se envía \`from\` para acotarlo.
- Cualquier otro parámetro (por ejemplo \`month\`) se rechaza con \`400\`.

**Qué meses aparecen**
- Solo los meses del rango que tienen **al menos un movimiento de cualquier clase** (también uno solo de dinero recibido o de pago de tarjeta), de más antiguo a más reciente. **Los meses sin movimientos no aparecen** (a diferencia de \`GET /reports/trend\`, que los rellena con 0).
- Con \`balance\` e \`income-expenses\` solo cuentan los movimientos (las transacciones). Con \`category\` cuentan también las compras con tarjeta: un mes que **solo tiene compras** con tarjeta aparece en \`category\` y no en los otros dos tipos, y entra al rango efectivo y al tope de 120 meses cuando los extremos están abiertos. Los avances no son gasto (pero su transacción de dinero recibido sí cuenta como movimiento del mes).
- Un mes con movimientos pero sin gastos aparece en \`category\` con \`total\` 0 y \`categories\` \`[]\`.
- \`from\` y \`to\` de la respuesta son el rango efectivo: lo enviado o, si se omitió, el primer o el último mes con movimientos.

**Cómo se calculan las cifras (regla de flujo de caja, ADR-014)**
- Cada cifra de un mes es igual a la del mismo mes en \`GET /reports/period?month=\` (\`balance\`, \`income\`, \`expenses\`) y en \`GET /reports/categories?month=\` (\`total\`, \`categories\`, con el mismo orden, los mismos porcentajes y la misma entrada \`Sin categoría\`).
- \`balance\` = ingresos ordinarios − egresos ordinarios − pagos de tarjeta − abonos a deudas; el dinero recibido no suma. Puede ser negativo.
- \`income\` es el ingreso propio (sin dinero recibido) y \`expenses\` el gasto propio (sin pagos de tarjeta ni abonos). \`balance\` e \`income-expenses\` no incluyen las compras con tarjeta: una compra no afecta el balance el día que se hace, lo afecta el pago de la tarjeta.
- Por categoría cuentan los egresos ordinarios y las compras con tarjeta (por su valor completo, en el mes de la compra); los avances, los pagos de tarjeta y los abonos no.
- El mes de un movimiento es el de su \`date\` (día calendario, en UTC).
- Los montos conservan la precisión completa; el redondeo lo hace el cliente.

**Otras reglas**
- Un rango sin movimientos, o un usuario sin movimientos, responde \`200\` con \`periods\` \`[]\` (y \`from\`/\`to\` con lo enviado, \`null\` en lo omitido), no un error.
- Se calcula al consultar: registrar, editar o eliminar un movimiento se refleja de inmediato.
`.trim(),
  })
  @ApiOkResponse({
    type: ComparisonResponseDto,
    description:
      'El tipo, el rango efectivo y una fila por cada mes con movimientos. Con un rango o un usuario sin movimientos, `periods` es `[]`.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      '`type` faltante o distinto de balance, income-expenses y category; `from` o `to` que no son YYYY-MM (mes de 01 a 12); `from` posterior a `to`; un rango de más de 120 meses (también con extremos abiertos); o un parámetro desconocido. `message` es un arreglo con un texto por problema.',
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
  comparePeriods(
    @CurrentUser() userId: string,
    @Query() query: ComparisonQueryDto,
  ): Promise<ComparisonResponseDto> {
    return this.reports.comparePeriods(userId, query);
  }
}
