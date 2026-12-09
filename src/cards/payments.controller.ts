import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { PaymentNotFoundErrorDto, CardNotFoundErrorDto } from '../common/dto/error-response.dto.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { CreatePaymentDto } from './dto/create-payment.dto.js';
import { ListPaymentsQueryDto } from './dto/list-payments-query.dto.js';
import { RegisteredPaymentResponseDto, PaymentResponseDto } from './dto/payment-response.dto.js';
import { IdPaymentParamDto, CardIdParamDto } from './dto/params.dto.js';
import { PaymentsService } from './payments.service.js';
import { InvalidResponse, ListResponse, CommonResponses } from './api-responses.js';

const CARD_NOT_FOUND = {
  type: CardNotFoundErrorDto,
  description: 'La tarjeta de la ruta no existe o es de otro usuario (`Tarjeta no encontrada`).',
};

@ApiTags('cards')
@ApiBearerAuth()
@Controller('cards/:cardId/payments')
export class PaymentsController {
  constructor(@Inject(PaymentsService) private readonly payments: PaymentsService) {}

  @Post()
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Registrar el pago de una tarjeta y compararlo con el total estimado del mes',
    description: `
Registra un pago de una tarjeta propia (RF-32, CU-18) y devuelve cuánto falta o sobra frente al total estimado del mes. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Qué se guarda**
- Un pago **es un egreso**: se guarda como una transacción del usuario de \`type\` \`EXPENSE\`, \`flowType\` \`CARD_PAYMENT\`, el \`cardId\` de la ruta y **sin categoría** (\`categoryId\` \`null\`). El \`id\` de la respuesta es el de esa transacción. No hay colección aparte y la tarjeta, sus compras y sus cargos no cambian.
- **Efecto en los reportes (ADR-014):** el pago afecta el **balance del mes de su \`date\`** (\`cardPayments\` en \`GET /reports/period\`) y **no** aparece en el gasto por categoría, para no contar dos veces la compra. Una **compra con tarjeta no es un pago** ni mueve el balance el día de la compra: lo mueve este pago. Se ve en \`GET /transactions\`, pero solo se gestiona desde la tarjeta (en \`/transactions\` responde \`409\`).

**Body:** \`value\` obligatorio; \`date\`, \`paymentMethod\` y \`description\` opcionales. El tipo, la clasificación y la tarjeta los fija el servidor: enviarlos (o \`userId\`, \`categoryId\`, \`comparison\`…) responde \`400\`, y \`null\` en un campo opcional también.
- \`value\`: pesos colombianos, mayor que cero, **con máximo 2 decimales** (es dinero que salió de verdad) y a lo sumo \`999999999999\`.
- \`date\`: \`YYYY-MM-DD\` real, pasada o futura. Sin ella es **hoy** en la zona del header opcional \`X-Time-Zone\` (UTC sin el header; un nombre inválido responde \`400\` siempre). Se guarda a las 00:00 UTC.
- \`paymentMethod\`: \`CASH\`, \`DEBIT\` o \`TRANSFER\`; sin él es \`TRANSFER\`. \`CREDIT_CARD\` no se acepta: no se paga una tarjeta con otra tarjeta de crédito.
- \`description\`: de 1 a 200 caracteres (se recortan los espacios); sin ella es \`Pago de tarjeta\`.

**La \`comparison\` de la respuesta**
- \`month\`: el mes de la **\`date\` del pago** (no el mes actual).
- \`estimated\`: el total estimado de la tarjeta para ese mes (cuotas vigentes más cargos fijos activos): el mismo \`total\` de \`GET /cards/:cardId/projection\`.
- \`paid\`: la suma de **todos** los pagos de **esta** tarjeta cuya fecha cae en ese mes, con el nuevo incluido. No cuentan los avances, las compras, los abonos ni los pagos de otras tarjetas.
- \`difference\` = \`paid − estimated\`: **negativa** falta por pagar, **positiva** se pagó de más, \`0\` es exacto. Los montos llegan **sin redondear** (RNF-11): pagar el estimado redondeado al peso deja una diferencia mínima, no cero.
- Si el pago se guardó pero no se pudo calcular la comparación, responde \`201\` igual con \`comparison\` \`null\` (el error queda en el log del servidor): **no lo registres de nuevo** y consulta \`paid\` y \`difference\` con \`GET /cards/:cardId/projection?month=\` del mes del pago. Repetir la petición con la misma \`Idempotency-Key\` devuelve esa misma respuesta, sin recalcular.

**Reglas a tener en cuenta**
- Se puede pagar menos o más que el estimado, en partes (varios pagos en el mes se suman), en un mes sin estimado (tarjeta vacía) o con fecha pasada o futura. El pago **no descuenta el \`outstandingBalance\`** ni se asigna a una cuota concreta.
- Un pago equivocado no se edita: se elimina con \`DELETE /cards/:cardId/payments/:id\` y se registra de nuevo.
- **Orden de las comprobaciones:** sesión (\`401\`), formato de \`cardId\`, del body y de \`X-Time-Zone\` (\`400\`) y, por último, la tarjeta (\`404\`, igual para una ajena o inexistente, nunca \`403\`): un body inválido no revela si la tarjeta existe.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\` y no se crea otra transacción. Dos pagos iguales con claves distintas son legítimos (dos pagos parciales del mismo valor).
- La escritura es una sola: si algo falla antes o al guardar, responde \`500\`, no queda nada y la misma clave se puede reintentar.
`.trim(),
  })
  @ApiCreatedResponse({
    type: RegisteredPaymentResponseDto,
    description:
      'Pago registrado, con la comparación del mes de su fecha ya incluyéndolo (`comparison` es `null` si no se pudo calcular).',
  })
  @InvalidResponse(
    '`cardId` no es válido, falta `value` o no es un número mayor que cero con máximo 2 decimales y a lo sumo 999999999999, `date` no es `YYYY-MM-DD` real, `paymentMethod` no es `CASH`, `DEBIT` ni `TRANSFER`, `description` está vacía o pasa de 200 caracteres, algún campo opcional es `null`, `X-Time-Zone` no es una zona IANA válida o se envió un campo desconocido. `message` es un arreglo y no se guarda nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(CARD_NOT_FOUND)
  register(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Body() dto: CreatePaymentDto,
    @TimeZone() zone: string,
  ): Promise<RegisteredPaymentResponseDto> {
    return this.payments.register(userId, cardId, dto, zone);
  }

  @Get()
  @ApiOperation({
    summary: 'Listar los pagos de una tarjeta',
    description: `
Devuelve los pagos registrados de una tarjeta propia (RF-32). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Sirve para que el cliente conozca los ids de los pagos y pueda eliminar uno equivocado.

**Reglas a tener en cuenta**
- Solo trae los pagos de **esta** tarjeta (transacciones \`CARD_PAYMENT\` con su \`cardId\`): no incluye avances, compras, egresos ordinarios, abonos ni pagos de otras tarjetas.
- Orden: por \`date\` descendente y, a igual fecha, el registrado más recientemente primero.
- Filtro opcional \`month\` (\`YYYY-MM\`, el mes de la **fecha del pago**). Un \`month\` inválido o repetido, o cualquier otro parámetro, responde \`400\`.
- Cada pago es el mismo objeto que devuelve el registro, **sin** \`comparison\`: el estimado depende de datos que cambian. Para ver lo pagado frente al total de un mes usa \`GET /cards/:cardId/projection\`.
- No hay paginación. Sin pagos responde \`{ "items": [] }\`, no \`404\`; una tarjeta ajena o inexistente responde \`404\`.
- Es una lectura sin efectos: no guarda nada y no lleva \`Idempotency-Key\`.
`.trim(),
  })
  @ListResponse(PaymentResponseDto, 'Objeto con la lista de pagos en `items`, el más reciente primero.')
  @InvalidResponse(
    '`cardId` no es válido, `month` no es `YYYY-MM` o está repetido, o se envió un parámetro desconocido. `message` es un arreglo.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(CARD_NOT_FOUND)
  async list(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Query() query: ListPaymentsQueryDto,
  ): Promise<{ items: PaymentResponseDto[] }> {
    return { items: await this.payments.list(userId, cardId, query) };
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar un pago de una tarjeta',
    description: `
Elimina un pago propio de una tarjeta (RF-32). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente: así se corrige un pago equivocado (se elimina y se registra de nuevo; los pagos no se editan).

**Reglas a tener en cuenta**
- Se borra la transacción del pago y solo esa: el balance del mes vuelve a su valor anterior y \`paid\` baja en la proyección. Las compras, avances y cargos de la tarjeta no se tocan.
- Si la tarjeta no existe o es de otro usuario, responde \`404\` \`Tarjeta no encontrada\`. Si el pago no existe, es de otro usuario, es de otra tarjeta o el id es de una transacción que no es un pago de esta tarjeta (un avance, un egreso ordinario), responde \`404\` \`Pago no encontrado\` y no se toca nada. Repetir la petición cuando ya se eliminó responde \`404\`.
- Con pagos registrados una tarjeta no se puede eliminar (\`409\` en \`DELETE /cards/:id\`): primero se eliminan sus pagos con esta ruta.
- Los pagos no se pueden eliminar desde \`/transactions\` (responde \`409\`).
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Pago eliminado. Sin cuerpo.' })
  @InvalidResponse('`cardId` o `id` no son ids válidos. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse({
    type: PaymentNotFoundErrorDto,
    description:
      'La tarjeta de la ruta no existe o es de otro usuario (`Tarjeta no encontrada`), o el pago no existe, es de otro usuario, es de otra tarjeta o no es un pago de tarjeta (`Pago no encontrado`).',
  })
  remove(@CurrentUser() userId: string, @Param() { cardId, id }: IdPaymentParamDto): Promise<void> {
    return this.payments.remove(userId, cardId, id);
  }
}
