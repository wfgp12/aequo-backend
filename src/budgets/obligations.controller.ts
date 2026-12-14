import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { InvalidResponse, ListResponse, CommonResponses } from '../cards/api-responses.js';
import {
  ObligationConflictErrorDto,
  ObligationNotFoundErrorDto,
  ResourceNotFoundErrorDto,
} from '../common/dto/error-response.dto.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { CreateObligationDto } from './dto/create-obligation.dto.js';
import { ObligationResponseDto } from './dto/obligation-response.dto.js';
import { ObligationIdParamDto, PeriodQueryDto } from './dto/params.dto.js';
import { PayObligationDto } from './dto/pay-obligation.dto.js';
import { UpdateObligationDto } from './dto/update-obligation.dto.js';
import { ObligationsService } from './obligations.service.js';

const NOT_FOUND = {
  type: ObligationNotFoundErrorDto,
  description:
    'La obligación no existe o es de otro usuario (`OBLIGATION_NOT_FOUND`), o la categoría enviada no existe o es de otro usuario (`CATEGORY_NOT_FOUND`). No se cambia nada.',
};
const OBLIGATION_ONLY = {
  type: ObligationNotFoundErrorDto,
  description: 'La obligación no existe o es de otro usuario (`OBLIGATION_NOT_FOUND`). No se cambia nada.',
};
const OBLIGATION_FIELDS =
  '`description` vacía o de más de 100 caracteres, `budgetedAmount` que no es un número mayor que cero con máximo 999.999.999.999 y 2 decimales, `period` que no es `YYYY-MM` ni una fecha real, `categoryId` que no es un id válido o es una categoría de ingresos';

@ApiTags('fixed-obligations')
@ApiBearerAuth()
@Controller('fixed-obligations')
export class ObligationsController {
  constructor(@Inject(ObligationsService) private readonly obligations: ObligationsService) {}

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Registrar una obligación fija del mes',
    description: `
Registra un pago fijo que el usuario espera hacer en un mes, como el arriendo o un servicio (RF-40, CU-23). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Nace **pendiente**: \`paid\` \`false\`, \`transactionId\`, \`purchaseId\` y \`payment\` en \`null\`. No crea ninguna transacción; el egreso real se asocia después con \`POST /fixed-obligations/:id/payment\`.
- Body: \`categoryId\`, \`period\`, \`description\` y \`budgetedAmount\`, los cuatro obligatorios. \`paid\`, \`transactionId\`, \`purchaseId\` o cualquier campo desconocido responde \`400\`.
- \`description\` es de 1 a 100 caracteres, sin los espacios de los extremos. Dos obligaciones iguales en el mismo mes son legítimas. \`period\` es \`YYYY-MM\` o una fecha real \`YYYY-MM-DD\` (se toma el mes) y se devuelve como \`YYYY-MM\`. \`budgetedAmount\` está en pesos colombianos: mayor que cero, máximo 999.999.999.999 y con 2 decimales como mucho.
- **Categoría:** debe ser general o del usuario (si no existe o es de otro usuario, \`404\` \`CATEGORY_NOT_FOUND\`) y de egresos (una de ingresos responde \`400\`).
- **Las cuotas de préstamos con personas (módulo de deudas) no se registran como obligación:** sus abonos no sirven para pagarla, así que quedaría pendiente para siempre; y si se paga con otro egreso aparte, se descuenta dos veces.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\`. Dos obligaciones iguales con claves distintas son dos.
`.trim(),
  })
  @ApiCreatedResponse({ type: ObligationResponseDto, description: 'La obligación registrada, pendiente.' })
  @InvalidResponse(
    `Falta un campo obligatorio, ${OBLIGATION_FIELDS}, o se envió un campo desconocido (como \`paid\`, \`transactionId\` o \`purchaseId\`). \`message\` es un arreglo y no se guarda nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: ResourceNotFoundErrorDto,
    description: 'La categoría no existe o es de otro usuario (`CATEGORY_NOT_FOUND`). No se guarda nada.',
  })
  create(@CurrentUser() userId: string, @Body() dto: CreateObligationDto): Promise<ObligationResponseDto> {
    return this.obligations.create(userId, dto);
  }

  @Get()
  @ApiOperation({
    summary: 'Consultar las obligaciones fijas de un mes',
    description: `
Devuelve las obligaciones fijas del usuario en un mes, con su estado (RF-40, CU-23). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- \`period\` (\`YYYY-MM\`) es obligatorio; sin él, con una fecha completa, con un mes inválido o con un parámetro desconocido responde \`400\`.
- Solo salen las propias del mes, en orden de creación (la más antigua primero), sin paginar. Un mes sin obligaciones responde \`{ "items": [] }\`.
- Cada una trae \`paid\`, sus referencias y \`payment\`: \`null\` en las pendientes y, en las pagadas, \`{ amount, date, cardId }\` del egreso que las pagó, leído al responder. Con un egreso en dinero \`cardId\` es \`null\`; con una compra con tarjeta, \`amount\` es el valor total de la compra (no la cuota) y \`cardId\` es su tarjeta. Si se edita el egreso, el resumen muestra lo nuevo.
- No trae totales, pendiente por pagar ni la comparación con el presupuesto.
`.trim(),
  })
  @ListResponse(ObligationResponseDto, 'Objeto con las obligaciones del mes en `items`, la más antigua primero.')
  @InvalidResponse('Falta `period`, no es `YYYY-MM` o se envió un parámetro desconocido. `message` es un arreglo.')
  @CommonResponses()
  list(
    @CurrentUser() userId: string,
    @Query() { period }: PeriodQueryDto,
  ): Promise<{ items: ObligationResponseDto[] }> {
    return this.obligations.list(userId, period);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Editar una obligación fija',
    description: `
Modifica una obligación propia (RF-40). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Campos opcionales \`categoryId\`, \`period\`, \`description\` y \`budgetedAmount\`, con las mismas reglas que al registrar; **al menos uno**, ninguno puede ser \`null\` y uno desconocido (\`paid\`, \`transactionId\`, \`purchaseId\`…) responde \`400\`. Solo cambia lo que llega.
- **También se puede editar una pagada:** sigue pagada con el mismo egreso y el egreso no se toca. \`paid\` y las referencias solo cambian con \`…/payment\`.
- Una categoría que no existe o es de otro usuario responde \`404\` \`CATEGORY_NOT_FOUND\`; una de ingresos, \`400\`.
- Repetir la misma edición es inofensivo.
`.trim(),
  })
  @ApiOkResponse({ type: ObligationResponseDto, description: 'La obligación completa, ya actualizada.' })
  @InvalidResponse(
    `\`id\` no es válido, no se envió ningún campo, algún campo es inválido o es null (${OBLIGATION_FIELDS}) o se envió un campo desconocido. \`message\` es un arreglo y no se cambia nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  update(
    @CurrentUser() userId: string,
    @Param() { id }: ObligationIdParamDto,
    @Body() dto: UpdateObligationDto,
  ): Promise<ObligationResponseDto> {
    return this.obligations.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar una obligación fija',
    description: `
Elimina una obligación propia (RF-40). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- **También se puede eliminar una pagada:** el egreso o la compra que la pagó se conserva intacto.
- Si no existe o es de otro usuario responde \`404\` \`OBLIGATION_NOT_FOUND\`; por eso repetir la petición cuando ya se eliminó también responde \`404\`.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Obligación eliminada. Sin cuerpo.' })
  @InvalidResponse('`id` no es un id válido. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse(OBLIGATION_ONLY)
  remove(@CurrentUser() userId: string, @Param() { id }: ObligationIdParamDto): Promise<void> {
    return this.obligations.remove(userId, id);
  }

  @Post(':id/payment')
  @Idempotent()
  @ApiOperation({
    summary: 'Marcar una obligación como pagada',
    description: `
Asocia a la obligación el egreso que la pagó (RF-40, CU-23 pasos 2 y 3). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Qué enviar: exactamente una de tres opciones** (ninguna o más de una responde \`400\`; cualquier otro campo, también)
- \`transactionId\`: un egreso ordinario que el usuario ya registró (\`EXPENSE\` de flujo \`REGULAR\`). No cambia.
- \`purchaseId\`: una compra con tarjeta ya registrada en \`POST /cards/:cardId/purchases\` (de tipo \`PURCHASE\`). No cambia. Un pago con tarjeta se registra primero como compra y luego se asocia aquí.
- \`expense\`: \`{ amount, date, paymentMethod, description? }\` de un pago en dinero que se registra ahora. Crea una transacción \`EXPENSE\` \`REGULAR\` con la categoría de la obligación; sin \`description\` (o vacía), lleva la de la obligación. \`paymentMethod\` es \`CASH\`, \`DEBIT\` o \`TRANSFER\` (no \`CREDIT_CARD\`), \`description\` hasta 200 caracteres y \`amount\` mayor que cero con máximo 999.999.999.999 y 2 decimales. Los otros dos casos no crean nada.

**Reglas a tener en cuenta**
- **El valor realmente pagado es el del egreso**, no \`budgetedAmount\`: pagar otro monto no cambia el esperado. La respuesta trae \`payment\` con \`{ amount, date, cardId }\`.
- **Qué egresos sirven (D16):** del usuario, sin exigir que sean del mismo mes, categoría ni monto. No sirven ingresos, pagos de tarjeta, abonos a deudas ni avances: responden \`400\`. Si no existen o son de otro usuario, \`404\` \`TRANSACTION_NOT_FOUND\` o \`PURCHASE_NOT_FOUND\`.
- **Orden de los errores:** cuerpo (\`400\`), obligación (\`404\` \`OBLIGATION_NOT_FOUND\`), ya pagada (\`409\` \`OBLIGATION_ALREADY_PAID\`: deshaz el pago antes de registrar otro) y, al final, los del egreso, incluido \`409\` \`OBLIGATION_EXPENSE_IN_USE\` si ya paga otra obligación (un egreso paga como máximo una).
- **Sin duplicados ni egresos sueltos:** dos pagos simultáneos dejan uno solo y el otro responde \`409\`; si falla el guardado, no queda un egreso creado sin su obligación (\`500\` y la misma clave se puede reintentar). Mientras se paga, si el egreso se elimina o pasa a ingreso, la obligación no queda pagada.
- Eliminar después el egreso (o pasarlo a ingreso) devuelve la obligación a pendiente; editarlo la deja pagada y \`payment\` muestra lo nuevo.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\` y no se crea otro egreso.
`.trim(),
  })
  @ApiCreatedResponse({
    type: ObligationResponseDto,
    description: 'La obligación pagada, con la referencia del egreso y su `payment`.',
  })
  @InvalidResponse(
    '`id` no es válido; no llegó exactamente una de `transactionId`, `purchaseId` o `expense`; un id es inválido; en `expense` falta `amount`, `date` o `paymentMethod`, el monto no es válido, la fecha no es real, el método es `CREDIT_CARD` o la descripción supera 200 caracteres; el egreso no sirve (un ingreso, un pago de tarjeta, un abono a deuda o un avance); o se envió un campo desconocido. `message` es un arreglo y no se cambia nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: ObligationNotFoundErrorDto,
    description:
      'La obligación no existe o es de otro usuario (`OBLIGATION_NOT_FOUND`), o el egreso o la compra enviados no existen o son de otro usuario (`TRANSACTION_NOT_FOUND`, `PURCHASE_NOT_FOUND`). No se cambia nada.',
  })
  @ApiConflictResponse({
    type: ObligationConflictErrorDto,
    description:
      'La obligación ya está pagada (`OBLIGATION_ALREADY_PAID`) o el egreso o la compra ya pagan otra obligación (`OBLIGATION_EXPENSE_IN_USE`).',
  })
  pay(
    @CurrentUser() userId: string,
    @Param() { id }: ObligationIdParamDto,
    @Body() dto: PayObligationDto,
  ): Promise<ObligationResponseDto> {
    return this.obligations.pay(userId, id, dto);
  }

  @Delete(':id/payment')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Deshacer el pago de una obligación',
    description: `
Devuelve la obligación a pendiente (RF-40). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- **Nunca elimina el egreso**, ni siquiera el que creó el propio \`POST …/payment\`: queda en las transacciones o compras y se puede usar para pagar otra obligación. Para quitarlo, se elimina el egreso, lo que también deja la obligación pendiente.
- Sobre una obligación que ya está pendiente responde \`204\` sin cambios; repetirlo es inofensivo.
- Si la obligación no existe o es de otro usuario responde \`404\` \`OBLIGATION_NOT_FOUND\`.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'La obligación quedó pendiente. Sin cuerpo.' })
  @InvalidResponse('`id` no es un id válido. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse(OBLIGATION_ONLY)
  undoPayment(@CurrentUser() userId: string, @Param() { id }: ObligationIdParamDto): Promise<void> {
    return this.obligations.undoPayment(userId, id);
  }
}
