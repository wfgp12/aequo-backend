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
import { ConflictErrorDto, CardNotFoundErrorDto } from '../common/dto/error-response.dto.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { UpdateCardDto } from './dto/update-card.dto.js';
import { CreateCardDto } from './dto/create-card.dto.js';
import { ListCardsQueryDto } from './dto/list-cards-query.dto.js';
import { IdCardParamDto, CardIdParamDto } from './dto/params.dto.js';
import { ProjectionQueryDto } from './dto/projection-query.dto.js';
import { ProjectionResponseDto } from './dto/projection-response.dto.js';
import { CardResponseDto } from './dto/card-response.dto.js';
import { InvalidResponse, ListResponse, CommonResponses } from './api-responses.js';
import { CardsService } from './cards.service.js';

const NOT_FOUND = { type: CardNotFoundErrorDto, description: 'La tarjeta no existe o es de otro usuario.' };
const DUPLICATE_NAME = {
  type: ConflictErrorDto,
  description:
    'Ya existe otra tarjeta del usuario con ese nombre (sin distinguir mayúsculas). También responde `409` si otra petición con la misma `Idempotency-Key` sigue en proceso.',
};

@ApiTags('cards')
@ApiBearerAuth()
@Controller('cards')
export class CardsController {
  constructor(@Inject(CardsService) private readonly cards: CardsService) {}

  @Get()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Listar las tarjetas de crédito con su deuda, cupo disponible y próximo pago',
    description: `
Devuelve las tarjetas de crédito del usuario dueño de la sesión, ordenadas por nombre sin distinguir mayúsculas. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo se ven las tarjetas propias.

**Qué trae cada tarjeta:** los datos guardados (\`name\`, \`effectiveAnnualRate\`, \`interestFreeSingleInstallment\`, \`creditLimit\`, \`cutoffDay\`, \`paymentDay\`) y tres cifras que se calculan al consultar y no se guardan (\`totalDebt\`, \`availableCredit\` y \`nextPayment\`). Todas las rutas que devuelven una tarjeta (\`POST /cards\`, \`GET /cards/:id\`, \`PATCH /cards/:id\` y esta) traen las mismas doce propiedades.

**Reglas a tener en cuenta**
- No hay paginación ni filtros: un usuario tiene unas pocas tarjetas. Cualquier parámetro de query responde \`400\`.
- Sin tarjetas la respuesta es \`{ "items": [] }\`, no \`404\`.
- **Hoy y la zona horaria:** \`totalDebt\` y \`nextPayment\` dependen del día de hoy, que sale del header opcional \`X-Time-Zone\` (UTC sin él; una zona inválida o vacía responde \`400\`). No hay parámetro \`month\`: para otro mes se usa \`GET /cards/:cardId/projection\`.
- **\`totalDebt\` (deuda pendiente):** \`O + max(0, I − max(0, P − F))\` con las cifras del mes de hoy, donde \`O\` es la suma de las cuotas con sus intereses de los meses posteriores, \`I\` las cuotas del mes, \`F\` los cargos fijos activos y \`P\` los pagos de la tarjeta fechados en el mes. Los cargos fijos no son deuda (una tarjeta con solo una suscripción debe 0). Los pagos del mes cubren primero los cargos fijos y luego las cuotas del mes, y un pago de más no baja las cuotas futuras. Las cuotas de meses anteriores no se cuentan: un pago atrasado de un mes anterior deja de verse al cambiar de mes.
- **\`availableCredit\`:** \`creditLimit − totalDebt\`, puede ser negativo y es \`null\` si la tarjeta no tiene cupo. Es un estimado: NO es el cupo real del banco, porque \`totalDebt\` cuenta los intereses de las cuotas futuras.
- **\`nextPayment\`:** \`null\` si la tarjeta no tiene \`paymentDay\`. Su \`date\` es la próxima fecha con ese día que sea hoy o posterior (en un mes más corto cae el último día del mes) y su \`amount\` es lo estimado del mes de esa fecha (cuotas más cargos fijos activos) menos los pagos de ese mes, con mínimo 0.
- \`cutoffDay\` es solo informativo: no cambia en qué mes cae una compra ni las cuotas.
- Los montos llegan sin redondear (RNF-11): el cliente redondea al mostrarlos. Las lecturas se hacen una sola vez para todas las tarjetas, así que el costo no crece con su número.
- Es una lectura sin efectos: no guarda nada y no lleva \`Idempotency-Key\`.
`.trim(),
  })
  @ListResponse(CardResponseDto, 'Objeto con la lista de tarjetas en `items`, ordenadas por nombre.')
  @InvalidResponse(
    'Se envió un parámetro de query (esta ruta no admite ninguno) o `X-Time-Zone` no es un nombre de zona IANA válido. `message` es un arreglo.',
  )
  @CommonResponses()
  async list(
    @CurrentUser() userId: string,
    @Query() _query: ListCardsQueryDto,
    @TimeZone() zone: string,
  ): Promise<{ items: CardResponseDto[] }> {
    return { items: await this.cards.list(userId, zone) };
  }

  @Get(':id')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Consultar una tarjeta de crédito',
    description: `
Devuelve una tarjeta propia por su id, con las mismas doce propiedades y los mismos cálculos que cada elemento de \`GET /cards\` (deuda pendiente, cupo disponible y próximo pago, que dependen de hoy según \`X-Time-Zone\`; las reglas están en la descripción de esa ruta). Para una sola tarjeta se leen solo sus compras, cargos y pagos. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje, para no revelar qué ids existen.
`.trim(),
  })
  @ApiOkResponse({ type: CardResponseDto, description: 'La tarjeta pedida, con sus cifras calculadas.' })
  @InvalidResponse('El id no es un id válido o `X-Time-Zone` no es una zona IANA válida. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  get(
    @CurrentUser() userId: string,
    @Param() { id }: IdCardParamDto,
    @TimeZone() zone: string,
  ): Promise<CardResponseDto> {
    return this.cards.get(userId, id, zone);
  }

  @Get(':cardId/projection')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Total del mes, saldo pendiente y proyección de pagos de una tarjeta',
    description: `
Calcula lo que el usuario debe pagar por una tarjeta propia (RF-30, RF-31, CU-17): el **total estimado del mes de referencia**, el **saldo pendiente** después de pagarlo y la **proyección** de los meses siguientes. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Qué trae la respuesta**
- El nivel superior es el **mes de referencia** (\`month\`, \`installments\`, \`fixedCharges\`, \`total\`, \`outstandingBalance\`) con el \`cardId\` y, desde RF-32, \`paid\` y \`difference\`. \`projection\` trae los meses **siguientes**, cada uno con las mismas cinco cifras. Los montos llegan **sin redondear** (RNF-11): el cliente redondea al mostrarlos.
- \`total\` = \`installments\` + \`fixedCharges\`. \`installments\` es la suma de las cuotas vigentes de todas las compras y avances de la tarjeta; \`fixedCharges\`, la suma de sus cargos fijos activos.

**Reglas a tener en cuenta**
- **Vigencia:** una compra o avance aporta su cuota al mes \`M\` si \`firstPayment ≤ M ≤ lastPaymentMonth\`, ambos extremos incluidos y comparando meses, no días. La \`date\` de la compra no influye (solo decide el gasto por categoría).
- **Cuota:** cada compra usa **su propia** \`appliedEffectiveAnnualRate\` y \`interestFreeSingleInstallment\`, copiadas al registrarla, así que cambiar la tasa de la tarjeta no recalcula las anteriores. \`i = (1 + EA)^(1/12) − 1\` y \`installment = V·i / (1 − (1 + i)^(−n))\`; es \`V / n\` si la tasa es 0 o si es una sola cuota en una tarjeta con \`interestFreeSingleInstallment\`.
- **\`outstandingBalance\`:** suma de las cuotas, **con sus intereses**, de todos los meses **posteriores** al de cada fila. No es el capital adeudado, no incluye cargos fijos (no son una deuda: no tienen fin), no descuenta pagos y cuenta completas las compras cuyo primer pago todavía no llega. La última fila termina en \`0\`.
- **Cargos fijos:** los activos se repiten igual en **cada** mes proyectado, pero no alargan la proyección. El cargo no guarda fechas ni historial: un cargo activo hoy se aplica también a meses pasados.
- **\`projection\`:** empieza en el mes siguiente al de referencia, es **contigua** (un mes sin cuotas aparece con solo los cargos fijos) y termina en el \`lastPaymentMonth\` más lejano. Es \`[]\` si no queda ninguna cuota posterior. No hay tope ni paginación.
- **\`details\`:** solo en el nivel superior (las filas de \`projection\` no lo traen). Desglosa \`installments\` del mes de referencia en una fila por cada compra o avance vigente: \`purchaseId\`, \`description\`, \`type\`, \`installmentNumber\` (la cuota que se paga ese mes, de 1 a \`totalInstallments\`) y \`installment\` (con la tasa de esa compra, sin redondear). Va de la compra más reciente a la más antigua (fecha, luego creación) y la suma de sus \`installment\` es \`installments\`. Los **cargos fijos** no aparecen en el detalle: solo cuentan en \`fixedCharges\`. Es \`[]\` si ninguna compra está vigente.
- **Tarjeta vacía:** sin compras ni cargos activos todo vale 0 y \`projection\` es \`[]\`; no es un error.
- **Lo pagado (RF-32):** \`paid\` y \`difference\` se agregan **solo en el nivel superior** (las filas de \`projection\` no los traen). \`paid\` es la suma de los pagos de la tarjeta (\`POST /cards/:cardId/payments\`) cuya fecha cae en el mes de referencia (0 si no hay) y \`difference = paid − total\`: negativa falta por pagar, positiva se pagó de más. Son la misma comparación que devuelve el registro del pago. \`installments\`, \`fixedCharges\`, \`total\` y \`outstandingBalance\` siguen saliendo solo de compras, avances y cargos: los pagos no los cambian.
- **Query:** \`month\` es opcional, \`YYYY-MM\` y de cualquier año o mes; sin él se usa el mes actual según el header \`X-Time-Zone\` (UTC si no se envía). \`month\` repetido o cualquier otro parámetro responde \`400\`.
- Es una lectura sin efectos: no guarda nada, no usa caché y no lleva \`Idempotency-Key\`.
- **Orden de las comprobaciones:** sesión (\`401\`), formato de \`cardId\`, de \`month\` y de \`X-Time-Zone\` (\`400\`) y, por último, la tarjeta (\`404\`, igual para una ajena o inexistente, nunca \`403\`).
`.trim(),
  })
  @ApiOkResponse({
    type: ProjectionResponseDto,
    description: 'El total del mes de referencia, su saldo pendiente y la proyección de los meses siguientes.',
  })
  @InvalidResponse(
    '`cardId` no es válido, `month` no es `YYYY-MM` o está repetido, `X-Time-Zone` no es una zona IANA válida o se envió un parámetro desconocido. `message` es un arreglo con un texto por problema.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  project(
    @CurrentUser() userId: string,
    @Param() { cardId }: CardIdParamDto,
    @Query() query: ProjectionQueryDto,
    @TimeZone() zone: string,
  ): Promise<ProjectionResponseDto> {
    return this.cards.projectPayments(userId, cardId, query, zone);
  }

  @Post()
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Registrar una tarjeta de crédito',
    description: `
Crea una tarjeta de crédito para el usuario dueño de la sesión. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- La tarjeta queda a nombre del usuario del JWT. El body no lleva ningún id de usuario y debe contener solo los campos documentados; uno de más responde \`400\`.
- \`effectiveAnnualRate\` es la tasa efectiva anual como **fracción** de 0 a 1: 29,21 % se envía como \`0.2921\`; \`29.21\` responde \`400\`. 0 es válido (sin interés). Se guarda sin redondear. Es la tasa vigente: cada compra copiará la suya al registrarse.
- \`interestFreeSingleInstallment\` es opcional (vale \`false\`): si es \`true\`, una compra a una sola cuota no paga interés.
- **Datos opcionales de la tarjeta:** \`creditLimit\` (cupo en pesos, de 0 a 999.999.999.999 y máximo 2 decimales; el 0 es un cupo válido), \`cutoffDay\` (día de corte, entero de 1 a 31, solo informativo) y \`paymentDay\` (día de pago, entero de 1 a 31). Sin ellos la tarjeta funciona igual y esos datos valen \`null\`; enviarlos como \`null\` es lo mismo que no enviarlos. Un valor fuera de rango, no entero o que no sea número responde \`400\`. No se validan entre sí.
- **Lo calculado no se envía:** \`totalDebt\`, \`availableCredit\` y \`nextPayment\` salen en la respuesta (una tarjeta nueva debe 0) y enviarlos en el body responde \`400\`. El header opcional \`X-Time-Zone\` decide qué día es hoy para esas cifras; una zona inválida responde \`400\`.
- **Nombre único por usuario**, sin distinguir mayúsculas ni espacios de los extremos: "Visa", "visa" y " VISA " son la misma tarjeta y responden \`409\`, incluso con dos peticiones simultáneas. Las tildes cuentan como letras distintas. No hay tope de tarjetas por usuario.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario; si la petición se repite con la misma clave se devuelve la misma respuesta de la primera vez con \`Idempotent-Replayed: true\`.
`.trim(),
  })
  @ApiCreatedResponse({
    type: CardResponseDto,
    description: 'Tarjeta creada, tal como quedó guardada, con sus cifras calculadas.',
  })
  @InvalidResponse(
    'Falta un campo obligatorio, `name` está vacío o pasa de 50 caracteres, `effectiveAnnualRate` no es un número entre 0 y 1, `interestFreeSingleInstallment` no es lógico, `creditLimit` no es un número de 0 a 999.999.999.999 con máximo 2 decimales, `cutoffDay` o `paymentDay` no son un entero de 1 a 31, `X-Time-Zone` no es una zona IANA válida o se envió un campo desconocido (también `totalDebt`, `availableCredit` o `nextPayment`). `message` es un arreglo con un texto por problema y no se guarda nada.',
  )
  @CommonResponses()
  @ApiConflictResponse(DUPLICATE_NAME)
  create(
    @CurrentUser() userId: string,
    @Body() dto: CreateCardDto,
    @TimeZone() zone: string,
  ): Promise<CardResponseDto> {
    return this.cards.create(userId, dto, zone);
  }

  @Patch(':id')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Editar una tarjeta de crédito (incluida su tasa, cupo y días de corte y pago)',
    description: `
Modifica una tarjeta propia: renombrarla, **actualizar su tasa efectiva anual (RF-25)**, cambiar \`interestFreeSingleInstallment\` o registrar su cupo y sus días de corte y de pago. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. No hay una ruta aparte para la tasa.

**Reglas a tener en cuenta**
- Campos opcionales \`name\`, \`effectiveAnnualRate\`, \`interestFreeSingleInstallment\`, \`creditLimit\`, \`cutoffDay\` y \`paymentDay\`, con las mismas reglas que al crear; **al menos uno** y uno desconocido (\`userId\`, \`id\`, fechas, \`totalDebt\`, \`availableCredit\`, \`nextPayment\`…) responde \`400\`. Solo cambia lo que se envía, y todo o nada.
- **\`null\` borra el dato:** solo en \`creditLimit\`, \`cutoffDay\` y \`paymentDay\`, enviar \`null\` quita el valor guardado (sin cupo \`availableCredit\` vuelve a ser \`null\`; sin día de pago, \`nextPayment\` también). En \`name\`, \`effectiveAnnualRate\` e \`interestFreeSingleInstallment\`, \`null\` responde \`400\`.
- La respuesta trae las cifras recalculadas (\`totalDebt\`, \`availableCredit\`, \`nextPayment\`) al día de hoy según el header opcional \`X-Time-Zone\`; una zona inválida responde \`400\` y no cambia nada. \`cutoffDay\` es solo informativo: no cambia ninguna cuota.
- **La nueva tasa aplica solo a compras posteriores:** cada compra copia la tasa que tenía la tarjeta al registrarse, así que cambiarla no recalcula las compras anteriores ni toca cargos, pagos ni otras tarjetas. Lo mismo vale para \`interestFreeSingleInstallment\`.
- Renombrar a un nombre que ya usa otra tarjeta del usuario responde \`409\` y no cambia nada (ni la tasa que viniera junto). Cambiar solo las mayúsculas del propio nombre no es conflicto.
- Si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje.
- Repetir la misma edición es inofensivo.
`.trim(),
  })
  @ApiOkResponse({
    type: CardResponseDto,
    description: 'La tarjeta completa, ya actualizada y con sus cifras calculadas.',
  })
  @InvalidResponse(
    'El id no es válido, no se envió ningún campo, algún campo es inválido o es null (salvo `creditLimit`, `cutoffDay` y `paymentDay`), `effectiveAnnualRate` no es una fracción entre 0 y 1, `creditLimit` no es un número de 0 a 999.999.999.999 con máximo 2 decimales, `cutoffDay` o `paymentDay` no son un entero de 1 a 31, `X-Time-Zone` no es una zona IANA válida o se envió un campo desconocido. `message` es un arreglo y no se cambia nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({ type: ConflictErrorDto, description: 'Ya existe otra tarjeta del usuario con ese nombre.' })
  update(
    @CurrentUser() userId: string,
    @Param() { id }: IdCardParamDto,
    @Body() dto: UpdateCardDto,
    @TimeZone() zone: string,
  ): Promise<CardResponseDto> {
    return this.cards.update(userId, id, dto, zone);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar una tarjeta de crédito',
    description: `
Elimina una tarjeta propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. La confirmación al usuario es responsabilidad del cliente: el borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- **Borrado en cascada:** sus cargos fijos (activos e inactivos) se eliminan con ella; los de otras tarjetas no se tocan.
- Una tarjeta con **compras o avances** no se elimina: responde \`409\` con \`No se puede eliminar una tarjeta que ya tiene compras registradas\` y no se borra nada (ni los cargos). Primero hay que eliminar sus compras y avances. Esta comprobación va antes que la de pagos, porque un avance tiene una transacción con el \`cardId\` de la tarjeta.
- Una tarjeta con **pagos registrados** (transacciones con su \`cardId\`) tampoco se elimina: responde \`409\` y no se borra nada, ni los cargos. Para eliminarla primero hay que eliminar esos pagos, uno por uno, con \`DELETE /cards/:cardId/payments/:id\`.
- Si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje (nunca \`409\`). Repetir la petición cuando ya se eliminó responde \`404\`.
- Tras eliminarla, el usuario puede volver a usar su nombre.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Tarjeta y cargos eliminados. Sin cuerpo.' })
  @InvalidResponse('El id no es un id válido. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse(NOT_FOUND)
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description: 'La tarjeta tiene compras, avances o pagos registrados: no se puede eliminar y no se borra nada.',
  })
  remove(@CurrentUser() userId: string, @Param() { id }: IdCardParamDto): Promise<void> {
    return this.cards.remove(userId, id);
  }
}
