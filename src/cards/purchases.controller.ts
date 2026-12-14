import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { PurchaseNotFoundErrorDto, CardNotFoundErrorDto } from '../common/dto/error-response.dto.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { PurchasesService } from './purchases.service.js';
import { UpdatePurchaseDto } from './dto/update-purchase.dto.js';
import { PurchaseResponseDto } from './dto/purchase-response.dto.js';
import { CreateCashAdvanceDto } from './dto/create-cash-advance.dto.js';
import { CreatePurchaseDto } from './dto/create-purchase.dto.js';
import { ListPurchasesQueryDto } from './dto/list-purchases-query.dto.js';
import { IdPurchaseParamDto, CardIdParamDto } from './dto/params.dto.js';
import { InstallmentPreviewQueryDto } from './dto/installment-preview-query.dto.js';
import { InstallmentPreviewResponseDto } from './dto/installment-preview-response.dto.js';
import { InvalidResponse, ListResponse, CommonResponses } from './api-responses.js';

const NOT_FOUND = {
  type: PurchaseNotFoundErrorDto,
  description:
    'La tarjeta de la ruta no existe o es de otro usuario (`Tarjeta no encontrada`); la compra no existe, es de otro usuario o es de otra tarjeta (`Compra no encontrada`); o la categoría enviada no existe o es de otro usuario (`Categoría no encontrada`).',
};
const NOT_FOUND_WITHOUT_CATEGORY = {
  ...NOT_FOUND,
  description:
    'La tarjeta de la ruta no existe o es de otro usuario (`Tarjeta no encontrada`), o la compra no existe, es de otro usuario o es de otra tarjeta (`Compra no encontrada`).',
};
const INVALID_IDS = '`cardId` o `id` no son ids válidos. `message` es un arreglo.';
const PURCHASE_FIELDS =
  '`description` vacía o de más de 200 caracteres, `value` que no es un número mayor que cero, `installments` que no es un entero de 1 a 60, `firstPayment` que no es `YYYY-MM` ni una fecha real, `date` que no es `YYYY-MM-DD` real';

@ApiTags('cards')
@ApiBearerAuth()
@Controller('cards/:cardId')
export class PurchasesController {
  constructor(@Inject(PurchasesService) private readonly purchases: PurchasesService) {}

  @Post('purchases')
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Registrar una compra a cuotas con la tarjeta',
    description: `
Registra una compra a cuotas en una tarjeta propia (RF-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- **Una compra con tarjeta no es una transacción** (ADR-014): no cambia el balance ni los reportes de ingresos y egresos el día de la compra; lo afecta el pago de la tarjeta.
- Body: \`description\`, \`categoryId\`, \`value\`, \`installments\` y \`firstPayment\` obligatorios, y \`date\` opcional. La tarjeta sale de la ruta y el dueño del JWT; \`userId\`, \`cardId\`, \`type\`, \`appliedEffectiveAnnualRate\`, \`interestFreeSingleInstallment\` o cualquier otro campo responde \`400\`.
- \`value\` son pesos colombianos, mayor que cero, con decimales y sin redondear. \`installments\` es un entero de 1 a 60. \`firstPayment\` es \`YYYY-MM\` o una fecha real \`YYYY-MM-DD\` de la que se toma el mes (se guarda el día 1); puede ser anterior, igual o posterior al mes de la compra.
- \`date\` es un día \`YYYY-MM-DD\`, pasado o futuro. Sin ella la compra es de **hoy** en la zona del header opcional \`X-Time-Zone\` (UTC sin el header; un nombre inválido responde \`400\`). La compra cuenta en el gasto por categoría del mes de su \`date\`.
- **La compra copia la tasa y la bandera de la tarjeta** (\`appliedEffectiveAnnualRate\`, \`interestFreeSingleInstallment\`) al registrarse; cambiar después la tarjeta no recalcula las compras anteriores (RF-25).
- **\`installment\` y \`lastPaymentMonth\` se calculan al responder y no se guardan** (RF-27): \`installment = V·i / (1 − (1 + i)^(−n))\` con \`i = (1 + EA)^(1/12) − 1\`, o \`V / n\` si la tasa es 0 o si es una sola cuota en una tarjeta con \`interestFreeSingleInstallment\`. Llegan sin redondear.
- **Categoría:** debe existir y ser general o del usuario (si no, \`404\` \`Categoría no encontrada\`) y ser de egresos (si es de ingresos, \`400\` con un mensaje que empieza por \`categoryId\`).
- Una tarjeta ajena o inexistente responde \`404\` y no se guarda nada. Se validan primero los datos (\`400\`), luego la tarjeta y luego la categoría.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\`. Dos compras iguales con claves distintas son legítimas.
`.trim(),
  })
  @ApiCreatedResponse({
    type: PurchaseResponseDto,
    description: 'Compra registrada, con su cuota y su mes del último pago.',
  })
  @InvalidResponse(
    `\`cardId\` no es válido, falta un campo obligatorio, ${PURCHASE_FIELDS}, \`categoryId\` no es un id válido o es una categoría de ingresos, \`X-Time-Zone\` no es una zona IANA válida o se envió un campo desconocido. \`message\` es un arreglo y no se guarda nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  registerPurchase(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Body() dto: CreatePurchaseDto,
    @TimeZone() zone: string,
  ): Promise<PurchaseResponseDto> {
    return this.purchases.registerPurchase(userId, cardId, dto, zone);
  }

  @Post('cash-advances')
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Registrar un avance en efectivo con la tarjeta',
    description: `
Registra un avance en efectivo en una tarjeta propia (RF-28, CU-15). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Crea dos cosas a la vez: la **compra diferida a cuotas** (\`type\` \`CASH_ADVANCE\`) y una **transacción de dinero recibido**.

**Reglas a tener en cuenta**
- Body: \`value\`, \`installments\` y \`firstPayment\` obligatorios; \`date\` y \`description\` opcionales. Con las mismas reglas que en una compra (\`value\` mayor que cero, \`installments\` de 1 a 60, \`firstPayment\` \`YYYY-MM\` o fecha real, \`date\` \`YYYY-MM-DD\` o, sin ella, hoy en la zona de \`X-Time-Zone\`).
- \`description\` opcional: sin ella es \`Avance en efectivo\`. **No lleva \`categoryId\`**: la categoría es siempre la general de respaldo de egresos y enviar \`categoryId\` (o \`type\`, \`cardId\`, \`appliedEffectiveAnnualRate\`…) responde \`400\`.
- **La transacción** es del usuario, de \`type\` \`INCOME\`, con \`amount\` = \`value\`, la misma \`date\` y \`description\`, \`paymentMethod\` \`CASH\`, \`flowType\` \`BORROWED_MONEY\` y el \`cardId\` de la tarjeta. Es **dinero recibido, no ingreso propio**: aparece en \`borrowedMoney\` de \`GET /reports/period\` y no suma a \`ingresos\` ni al balance (ADR-014). Se ve en \`GET /transactions\`, pero solo se edita o elimina desde la tarjeta (en \`/transactions\` responde \`409\`).
- Las cuotas del avance cuentan igual que las de una compra: copia la tasa y la bandera de la tarjeta, y \`installment\` y \`lastPaymentMonth\` se calculan al responder.
- **Todo o nada:** si falla el guardado de una de las dos partes no queda ninguna, responde \`500\` y la misma \`Idempotency-Key\` se puede reintentar.
- Una tarjeta ajena o inexistente responde \`404\` y no se guarda nada.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\` y no se crea una segunda transacción.
`.trim(),
  })
  @ApiCreatedResponse({
    type: PurchaseResponseDto,
    description: 'Avance registrado: la compra de `type` `CASH_ADVANCE`, con su cuota y su mes del último pago.',
  })
  @InvalidResponse(
    `\`cardId\` no es válido, falta un campo obligatorio, ${PURCHASE_FIELDS}, \`X-Time-Zone\` no es una zona IANA válida o se envió un campo desconocido (como \`categoryId\`). \`message\` es un arreglo y no se guarda nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND_WITHOUT_CATEGORY)
  registerCashAdvance(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Body() dto: CreateCashAdvanceDto,
    @TimeZone() zone: string,
  ): Promise<PurchaseResponseDto> {
    return this.purchases.registerCashAdvance(userId, cardId, dto, zone);
  }

  @Get('purchases')
  @ApiOperation({
    summary: 'Listar las compras y avances de una tarjeta',
    description: `
Devuelve las compras a cuotas y los avances de una tarjeta propia, con su cuota y su mes del último pago. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Orden: por \`date\` descendente y, a igual fecha, la registrada más recientemente primero.
- Filtros opcionales: \`type\` (\`PURCHASE\` o \`CASH_ADVANCE\`) y \`month\` (\`YYYY-MM\`, el mes de la **fecha de la compra**, no el del primer pago). Un valor inválido o un parámetro desconocido responde \`400\`.
- Cada compra trae la \`installment\` calculada con **su propia** tasa (\`appliedEffectiveAnnualRate\`), sin redondear.
- No hay paginación. Una tarjeta sin compras responde \`{ "items": [] }\`; una tarjeta ajena o inexistente responde \`404\`.
`.trim(),
  })
  @ListResponse(PurchaseResponseDto, 'Objeto con la lista de compras y avances en `items`, la más reciente primero.')
  @InvalidResponse(
    '`cardId` no es válido, `type` no es `PURCHASE` ni `CASH_ADVANCE`, `month` no es `YYYY-MM` o se envió un parámetro desconocido. `message` es un arreglo.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND_WITHOUT_CATEGORY)
  async list(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Query() query: ListPurchasesQueryDto,
  ): Promise<{ items: PurchaseResponseDto[] }> {
    return { items: await this.purchases.list(userId, cardId, query) };
  }

  @Get('installment-preview')
  @ApiOperation({
    summary: 'Vista previa de la cuota de una compra o avance antes de guardar',
    description: `
Calcula la cuota estimada y el mes del último pago de una compra o un avance que el usuario **todavía no guardó** (RF-27, CU-14 y CU-15), para mostrarlos en el resumen previo. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- **Es una vista previa sin efectos:** no guarda compra, avance ni transacción, no cambia nada en la base y se puede repetir con cada cambio del formulario. No lleva \`Idempotency-Key\` ni \`X-Time-Zone\`; si llegan, se ignoran.
- **Usa la tasa y la bandera actuales de la tarjeta**, las mismas que copiarán \`POST …/purchases\` y \`POST …/cash-advances\` al guardar (la respuesta las devuelve en \`appliedEffectiveAnnualRate\` y \`interestFreeSingleInstallment\`). El cliente no elige la tasa: \`effectiveAnnualRate\`, \`appliedEffectiveAnnualRate\` o \`interestFreeSingleInstallment\` en la query responden \`400\`. Cambiar la tasa de la tarjeta después no recalcula las compras ya guardadas.
- **Fórmula:** \`i = (1 + EA)^(1/12) − 1\` y \`installment = V·i / (1 − (1 + i)^(−n))\`; es \`V / n\` si la tasa es 0 o si es una sola cuota en una tarjeta con \`interestFreeSingleInstallment\`. La \`installment\` llega **sin redondear** (RNF-11) y \`lastPaymentMonth\` es \`YYYY-MM\`: el mes de \`firstPayment\` más \`installments − 1\` meses.
- **Query, los tres obligatorios:** \`value\` es un decimal con punto (\`1254700\`, \`100.5\`), finito y mayor que cero; \`installments\` es un entero de 1 a 60; \`firstPayment\` es \`YYYY-MM\` o una fecha real \`YYYY-MM-DD\` (solo se toma el mes, sin restricción respecto de hoy). No se aceptan comas, signos, notación científica ni parámetros repetidos, y cualquier otro parámetro responde \`400\`.
- **Orden de las comprobaciones:** sesión (\`401\`), formato del id y de la query (\`400\`) y, por último, la tarjeta (\`404\`): una consulta inválida no revela si la tarjeta existe.
- Una tarjeta ajena o inexistente responde \`404\` con el mismo mensaje, nunca \`403\`.
`.trim(),
  })
  @ApiOkResponse({
    type: InstallmentPreviewResponseDto,
    description: 'La cuota estimada, el mes del último pago y la tasa y la bandera actuales de la tarjeta.',
  })
  @InvalidResponse(
    '`cardId` no es válido, falta `value`, `installments` o `firstPayment`, alguno es inválido o está repetido, o se envió un parámetro desconocido. `message` es un arreglo con un texto por problema que empieza por el nombre del parámetro.',
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: CardNotFoundErrorDto,
    description: 'La tarjeta de la ruta no existe o es de otro usuario (`Tarjeta no encontrada`).',
  })
  preview(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Query() query: InstallmentPreviewQueryDto,
  ): Promise<InstallmentPreviewResponseDto> {
    return this.purchases.preview(userId, cardId, query);
  }

  @Get('purchases/:id')
  @ApiOperation({
    summary: 'Consultar una compra o un avance',
    description: `
Devuelve una compra o un avance de una tarjeta propia, con su cuota y su mes del último pago. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Si no existe, es de otro usuario o es de otra tarjeta que la de la ruta, responde \`404\` con el mismo mensaje.
`.trim(),
  })
  @ApiOkResponse({ type: PurchaseResponseDto, description: 'La compra o el avance pedido.' })
  @InvalidResponse(INVALID_IDS)
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND_WITHOUT_CATEGORY)
  get(
    @CurrentUser() userId: string,
    @Param() { cardId, id }: IdPurchaseParamDto,
  ): Promise<PurchaseResponseDto> {
    return this.purchases.get(userId, cardId, id);
  }

  @Patch('purchases/:id')
  @ApiOperation({
    summary: 'Editar una compra o un avance',
    description: `
Modifica una compra o un avance propio (RF-33). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Campos opcionales \`description\`, \`categoryId\`, \`value\`, \`installments\`, \`firstPayment\` y \`date\`, con las mismas reglas que al registrar; **al menos uno**, ninguno puede ser \`null\` y uno desconocido (\`cardId\`, \`type\`, \`appliedEffectiveAnnualRate\`, \`interestFreeSingleInstallment\`, \`installment\`, \`lastPaymentMonth\`…) responde \`400\`. Para mover una compra de tarjeta se elimina y se registra otra.
- **Editar nunca vuelve a copiar la tasa ni la bandera de la tarjeta** (ADR-014): la \`installment\` y el \`lastPaymentMonth\` se recalculan con los datos nuevos y la tasa que la compra ya tenía.
- **Avances:** \`categoryId\` no se edita (\`400\`). Cambiar \`description\`, \`value\` o \`date\` actualiza también su transacción de dinero recibido (\`amount\`, \`date\` y \`description\`); cambiar solo \`installments\` o \`firstPayment\` no la toca. Si falla el guardado de una de las dos partes no cambia ninguna y responde \`500\`.
- \`categoryId\` en una compra: debe existir y ser general o del usuario (\`404\` \`Categoría no encontrada\`) y de egresos (\`400\`).
- Si la tarjeta o la compra no existen, son de otro usuario o la compra es de otra tarjeta, responde \`404\`.
- Repetir la misma edición es inofensivo.
`.trim(),
  })
  @ApiOkResponse({ type: PurchaseResponseDto, description: 'La compra o el avance completo, ya actualizado.' })
  @InvalidResponse(
    `Un id no es válido, no se envió ningún campo, algún campo es inválido o es null (${PURCHASE_FIELDS}), \`categoryId\` no es un id válido, es una categoría de ingresos o se envió en un avance, o se envió un campo desconocido. \`message\` es un arreglo y no se cambia nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  update(
    @CurrentUser() userId: string,
    @Param() { cardId, id }: IdPurchaseParamDto,
    @Body() dto: UpdatePurchaseDto,
  ): Promise<PurchaseResponseDto> {
    return this.purchases.update(userId, cardId, id, dto);
  }

  @Delete('purchases/:id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar una compra o un avance',
    description: `
Elimina una compra o un avance propio (RF-33). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- Eliminar un **avance** elimina también su transacción de dinero recibido, y solo esa. Si falla una de las dos partes no se borra ninguna y responde \`500\`.
- Si la tarjeta o la compra no existen, son de otro usuario o la compra es de otra tarjeta, responde \`404\` (también al repetir la petición cuando ya se eliminó).
- Si la compra pagaba una obligación fija (\`POST /fixed-obligations/:id/payment\`), la obligación vuelve a pendiente.
- Una tarjeta con compras o avances no se puede eliminar (\`409\` en \`DELETE /cards/:id\`): primero se eliminan sus compras.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Compra o avance eliminado. Sin cuerpo.' })
  @InvalidResponse(INVALID_IDS)
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND_WITHOUT_CATEGORY)
  remove(@CurrentUser() userId: string, @Param() { cardId, id }: IdPurchaseParamDto): Promise<void> {
    return this.purchases.remove(userId, cardId, id);
  }
}
