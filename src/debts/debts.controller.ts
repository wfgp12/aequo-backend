import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post } from '@nestjs/common';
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
import { InvalidResponse, CommonResponses } from '../cards/api-responses.js';
import {
  ConflictErrorDto,
  DebtNotFoundErrorDto,
  DebtPaymentNotFoundErrorDto,
  LoanNotFoundErrorDto,
} from '../common/dto/error-response.dto.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { DebtsService } from './debts.service.js';
import { DebtListResponseDto, LoanRegisteredResponseDto } from './dto/debt-response.dto.js';
import { DebtIdParamDto, LoanIdParamDto, PaymentIdParamDto } from './dto/params.dto.js';
import { PaymentListResponseDto, PaymentRegisteredResponseDto } from './dto/payment-response.dto.js';
import { RegisterLoanDto } from './dto/register-loan.dto.js';
import { RegisterPaymentDto } from './dto/register-payment.dto.js';

@ApiTags('debts')
@ApiBearerAuth()
@Controller('debts')
export class DebtsController {
  constructor(@Inject(DebtsService) private readonly debts: DebtsService) {}

  @Post('loans')
  // Swagger une esta descripción con la del 409 de @Idempotent().
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description:
      'La deuda activa con esa persona tiene otro interés (`Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo`) o, como último recurso, el préstamo no pudo ubicarse tras varios reintentos porque otras peticiones simultáneas crearon, saldaron o eliminaron la deuda una y otra vez (`Ya se está registrando un préstamo de esa persona: vuelve a intentarlo`). Dos préstamos simultáneos del mismo acreedor no dan `DEBT_CONCURRENT_REGISTRATION`: se suman a la misma deuda (con el 409 de interés distinto si no coincide).',
  })
  @Idempotent()
  @ApiOperation({
    summary: 'Registrar un préstamo recibido',
    description: `
Registra dinero que le prestaron al usuario (RF-34, RF-35, RF-36, CU-19). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**A qué deuda va**
- Si el usuario tiene una deuda **activa** con ese \`creditor\` (sin distinguir mayúsculas; las tildes sí cuentan) el monto se **suma** a ella y \`debtCreated\` es \`false\`; la deuda conserva el nombre como se escribió la primera vez.
- Si no, se **crea** la deuda y \`debtCreated\` es \`true\`. Una deuda saldada no recibe montos: se crea otra y la saldada queda como historial.
- **Préstamos simultáneos:** si dos peticiones del mismo acreedor intentan crear la deuda a la vez, solo una la crea (\`debtCreated\` \`true\`); la otra vuelve a buscarla y se **suma** a ella con las mismas reglas (incluido el \`409\` de interés distinto), respondiendo \`201\` con \`debtCreated\` \`false\`. Solo si tras varios reintentos no logra ubicarse responde \`409\` \`DEBT_CONCURRENT_REGISTRATION\` (último recurso) y no se guarda nada.

**Interés (uno por deuda)**
- \`NO_INTEREST\` (por defecto): \`interestValue\` 0 u omitido.
- \`RATE\`: tasa **mensual simple** como fracción (\`0.02\` = 2 % al mes).
- \`FIXED_AMOUNT\`: el interés **total** de la deuda en pesos, no por mes.
- Al sumar: sin \`interestType\` ni \`interestValue\` se conserva el de la deuda. Enviar cualquiera de los dos cuenta como indicar el interés (tipo omitido = \`NO_INTEREST\`, valor omitido = 0); si no coincide responde \`409\` \`DEBT_INTEREST_MISMATCH\` y no se guarda nada.
- El \`amount\` del préstamo nunca incluye intereses.

**Qué se guarda y qué efectos tiene**
- El préstamo es una transacción \`INCOME\`, \`flowType\` \`BORROWED_MONEY\`, \`paymentMethod\` el enviado (\`CASH\` si se omite), sin categoría y con el \`debtId\`. \`loan.id\` es el id de esa transacción.
- Aumenta \`borrowedMoney\` y \`availableMoney\` en \`GET /reports/period\` del mes de su \`date\`, **sin** contar como ingreso propio, balance, gasto por categoría ni ahorro.
- Se ve en \`GET /transactions\`, pero allí no se edita ni se elimina (\`409\`).

**Otras reglas**
- Los campos que fija el servidor (\`type\`, \`flowType\`, \`categoryId\`, \`debtId\`, \`userId\`, \`settled\`) o cualquier otro desconocido responden \`400\`.
- **No se duplica por error:** envía \`Idempotency-Key\`; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\`.
- Si falla el guardado responde \`500\` y no queda una deuda a medias.
`.trim(),
  })
  @ApiCreatedResponse({
    type: LoanRegisteredResponseDto,
    description: 'Préstamo registrado, con la deuda creada o la que recibió el monto.',
  })
  @InvalidResponse(
    '`creditor`, `amount`, `date`, `description`, `interestType` o `interestValue` inválidos (cada mensaje empieza por el nombre del campo), o un campo desconocido. `message` es un arreglo y no se guarda nada.',
  )
  @CommonResponses()
  register(@CurrentUser() userId: string, @Body() dto: RegisterLoanDto): Promise<LoanRegisteredResponseDto> {
    return this.debts.registerLoan(userId, dto);
  }

  @Get()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Listar las deudas con sus préstamos, intereses y saldo',
    description: `
Devuelve todas las deudas del usuario, activas y saldadas, cada una con sus préstamos y sus cifras, y el total adeudado (RF-34, RF-36, RF-38, CU-19, CU-21). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Sirve para saber cuánto se debe, para elegir a qué deuda sumar (enviando su \`creditor\`) y para conocer los ids que se pueden eliminar.

**Cifras de cada deuda** (se calculan al consultar, no se guardan, y llegan sin redondear)
- \`borrowed\`: suma de sus préstamos. \`paid\`: suma de sus abonos. \`balance\` = \`borrowed + interest − paid\`.
- \`interest\` en \`NO_INTEREST\`: 0. En \`FIXED_AMOUNT\`: el monto pactado, una sola vez y completo desde que existe la deuda.
- \`interest\` en \`RATE\`: tasa mensual simple por **meses cumplidos** hasta hoy sobre el **capital pendiente**, desde la fecha de cada préstamo. El mes se cumple el mismo día del mes siguiente o, si no existe, el último día de ese mes. Los intereses sin pagar no generan más intereses.
- Cada abono paga primero los intereses acumulados y luego el capital del préstamo más antiguo. Si cae el día en que se cumple un mes, ese interés se suma antes.
- Si se abonó de más, \`balance\` es **negativo** (a favor del usuario), no genera interés y reduce un préstamo posterior de la misma deuda.
- Cuentan todos los movimientos registrados, aunque su fecha sea futura; solo el interés se detiene en hoy. \`settled\` no cambia el cálculo.
- \`totalOwed\`: suma de los saldos **positivos**; un saldo a favor no resta.
- **Hoy** es el día en la zona del header opcional \`X-Time-Zone\` (nombre IANA; sin él, UTC; un nombre inválido responde \`400\`).

**Reglas a tener en cuenta**
- Orden de las deudas: por \`creditor\` sin distinguir mayúsculas y, a igual nombre, la creada más recientemente primero. Los préstamos, del más reciente al más antiguo.
- \`loans\` solo trae los préstamos de esa deuda: ni abonos ni avances en efectivo.
- \`interestValue\`: en \`RATE\` es la tasa mensual simple (\`0.02\` = 2 % al mes); en \`FIXED_AMOUNT\`, el interés total de la deuda.
- Sin paginación. Sin deudas responde \`{ "totalOwed": 0, "items": [] }\`. Es una lectura sin efectos.
`.trim(),
  })
  @ApiOkResponse({
    type: DebtListResponseDto,
    description: 'El total adeudado y las deudas en `items`, ordenadas por acreedor.',
  })
  @InvalidResponse('`X-Time-Zone` no es un nombre de zona IANA válido. `message` es un arreglo.')
  @CommonResponses()
  list(@CurrentUser() userId: string, @TimeZone() timeZone: string): Promise<DebtListResponseDto> {
    return this.debts.list(userId, timeZone);
  }

  @Delete(':debtId/loans/:loanId')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar un préstamo mal registrado',
    description: `
Elimina un préstamo propio de una deuda propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente: así se corrige un préstamo mal digitado (se elimina y se registra de nuevo; no hay edición).

**Reglas a tener en cuenta**
- Se borra la transacción del préstamo: \`borrowedMoney\` y \`availableMoney\` del mes bajan.
- Si era el **único** préstamo de la deuda, se elimina también la deuda (así se corrigen el nombre y el interés).
- Si la deuda tiene **abonos**, no se elimina ninguno de sus préstamos: responde \`409\` (\`DEBT_HAS_PAYMENTS\`) y no se borra nada. Primero se eliminan los abonos (\`DELETE /debts/:debtId/payments/:paymentId\`).
- Deuda ajena o inexistente: \`404\` \`Deuda no encontrada\`. Lo que no es un préstamo de esa deuda (ajeno, de otra deuda, un abono, un egreso, ya eliminado): \`404\` \`Préstamo no encontrado\`.
- Los préstamos no se pueden eliminar desde \`/transactions\` (\`409\`).
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Préstamo eliminado. Sin cuerpo.' })
  @InvalidResponse('`debtId` o `loanId` no son ids válidos. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse({
    type: LoanNotFoundErrorDto,
    description:
      'La deuda no existe o es de otro usuario (`Deuda no encontrada`), o el id no es un préstamo de esa deuda (`Préstamo no encontrado`).',
  })
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description:
      'La deuda tiene abonos (`No puedes eliminar un préstamo de una deuda con abonos`): se eliminan primero los abonos.',
  })
  deleteLoan(@CurrentUser() userId: string, @Param() { debtId, loanId }: LoanIdParamDto): Promise<void> {
    return this.debts.deleteLoan(userId, debtId, loanId);
  }

  @Post(':debtId/payments')
  // Swagger une esta descripción con la del 409 de @Idempotent().
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description:
      'La deuda ya está saldada (`La deuda ya está saldada`, `DEBT_SETTLED`), la fecha es anterior a la del préstamo más antiguo (`La fecha del abono es anterior a la del préstamo más antiguo de la deuda`, `DEBT_PAYMENT_BEFORE_LOAN`) o el abono dejaría el saldo por debajo de −0,5 (`El abono supera el saldo de la deuda`, `DEBT_PAYMENT_EXCEEDS_BALANCE`). No se guarda nada.',
  })
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Registrar un abono a una deuda',
    description: `
Registra un pago a una deuda propia (RF-37, CU-20). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El abono es de la **deuda**, no de un préstamo en particular.

**Qué se guarda y qué efectos tiene**
- El abono es una transacción \`EXPENSE\`, \`flowType\` \`DEBT_PAYMENT\`, \`paymentMethod\` el enviado (\`CASH\` si se omite), sin categoría y con el \`debtId\`. \`payment.id\` es el id de esa transacción.
- **Resta del balance** del mes de su \`date\` (\`debtPayments\` en \`GET /reports/period\`) y de \`availableMoney\`, pero **no** cuenta como egreso propio ni como gasto por categoría (ADR-014).
- Se ve en \`GET /transactions\`, pero allí no se edita ni se elimina (\`409\`).
- La deuda no guarda lo abonado: el saldo se calcula al consultar.

**Cómo se calcula el saldo** (el mismo de \`GET /debts\`, sin redondear)
- \`balance = borrowed + interest − paid\`, con el abono nuevo incluido. Cada abono paga primero los intereses acumulados y luego el capital del préstamo más antiguo.
- **Hoy** es el día en la zona del header opcional \`X-Time-Zone\` (sin él, UTC; un nombre inválido responde \`400\`) y decide hasta qué día corre el interés. Un abono con fecha futura cuenta de inmediato.

**Cuándo queda saldada: tolerancia de medio peso (0,5)**
- Sea \`s\` el saldo que deja el abono. Si \`−0,5 ≤ s < 0,5\` la deuda queda \`settled\` (el \`balance\` de la respuesta no se redondea ni se ajusta el abono). Es lo que la pantalla muestra como $0 al redondear al peso; con el −0,5 incluido, una deuda con saldo \`x,5\` se cierra con pesos enteros. Estas comparaciones usan \`s\` redondeado a millonésimas de peso (absorbe el ruido de la coma flotante); lo devuelto no se redondea.
- Si \`s ≥ 0,5\` la deuda sigue activa.
- Si \`s < −0,5\` el abono se rechaza (\`409\` \`DEBT_PAYMENT_EXCEEDS_BALANCE\`): no se guarda nada.
- Abonar a una deuda \`settled\`, o cuyo saldo actual ya es menor que 0,5, responde \`409\` \`DEBT_SETTLED\`. El orden de las comprobaciones es: cuerpo (\`400\`), deuda (\`404\`), saldada (\`409\`), fecha (\`409\`), exceso (\`409\`).

**Fecha del abono**
- No puede ser anterior a la \`date\` del préstamo más antiguo de la deuda (por fecha, no por orden de registro): responde \`409\` \`DEBT_PAYMENT_BEFORE_LOAN\` y no se guarda nada. El mismo día se permite.
- Los abonos anteriores ya guardados no cambian: se listan, cuentan y se pueden eliminar.

**Otras reglas**
- **No hay edición de abonos:** uno mal registrado se elimina (\`DELETE /debts/:debtId/payments/:paymentId\`) y se registra de nuevo.
- Los campos que fija el servidor (\`type\`, \`flowType\`, \`categoryId\`, \`debtId\`, \`userId\`, \`settled\`) o cualquier otro desconocido responden \`400\`.
- Deuda de otro usuario o inexistente: \`404\`, nunca \`403\`.
- **No se duplica por error:** envía \`Idempotency-Key\`; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\`.
- Dos abonos simultáneos a la misma deuda se atienden uno tras otro, así que no pasan juntos del saldo. Si falla el guardado responde \`500\` y no queda un abono a medias.
`.trim(),
  })
  @ApiCreatedResponse({
    type: PaymentRegisteredResponseDto,
    description: 'Abono registrado, con la deuda y sus cifras ya actualizadas (`paid`, `balance`, `settled`).',
  })
  @InvalidResponse(
    '`amount`, `date` o `description` inválidos (cada mensaje empieza por el nombre del campo), `debtId` no es un id válido, `X-Time-Zone` no es una zona IANA válida, o un campo desconocido. `message` es un arreglo y no se guarda nada.',
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: DebtNotFoundErrorDto,
    description: 'La deuda no existe o es de otro usuario (`Deuda no encontrada`).',
  })
  pay(
    @CurrentUser() userId: string,
    @Param() { debtId }: DebtIdParamDto,
    @Body() dto: RegisterPaymentDto,
    @TimeZone() timeZone: string,
  ): Promise<PaymentRegisteredResponseDto> {
    return this.debts.registerPayment(userId, debtId, dto, timeZone);
  }

  @Get(':debtId/payments')
  @ApiOperation({
    summary: 'Listar los abonos de una deuda',
    description: `
Devuelve el historial de abonos de una deuda propia (RF-37, RF-38, CU-20). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Sirve para la pantalla «Historial de abonos» y para conocer los ids que se pueden eliminar.

**Reglas a tener en cuenta**
- Orden: por \`date\`, del más reciente al más antiguo y, a igual fecha, el registrado último primero.
- Solo trae los abonos de esa deuda: ni préstamos, ni abonos de otras deudas, ni egresos ordinarios. \`GET /debts\` no los lista; solo suma su valor en \`paid\`.
- Cada abono trae \`id\`, \`amount\`, \`date\` (\`YYYY-MM-DD\`), \`description\` y \`createdAt\`.
- Sin paginación. Una deuda sin abonos responde \`{ "items": [] }\`. Es una lectura sin efectos y no usa \`X-Time-Zone\`.
- Deuda de otro usuario o inexistente: \`404\` \`Deuda no encontrada\`, nunca \`403\`.
`.trim(),
  })
  @ApiOkResponse({
    type: PaymentListResponseDto,
    description: 'Los abonos de la deuda en `items`, del más reciente al más antiguo.',
  })
  @InvalidResponse('`debtId` no es un id válido. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse({
    type: DebtNotFoundErrorDto,
    description: 'La deuda no existe o es de otro usuario (`Deuda no encontrada`).',
  })
  listPayments(@CurrentUser() userId: string, @Param() { debtId }: DebtIdParamDto): Promise<PaymentListResponseDto> {
    return this.debts.listPayments(userId, debtId);
  }

  @Delete(':debtId/payments/:paymentId')
  @HttpCode(204)
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Eliminar un abono mal registrado',
    description: `
Elimina un abono propio de una deuda propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente: así se corrige un abono con monto, fecha o deuda equivocados (se elimina y se registra de nuevo; no hay edición).

**Reglas a tener en cuenta**
- Se borra la transacción del abono: \`paid\` baja, el \`balance\` sube y \`debtPayments\`, \`balance\` y \`availableMoney\` del mes de su \`date\` vuelven a su valor anterior.
- **Reabre la deuda:** si estaba \`settled\` y, sin ese abono, el saldo es de 0,5 o más (medio peso), pasa a \`settled: false\`. Si el saldo sigue por debajo de 0,5, sigue saldada. \`X-Time-Zone\` decide el «hoy» con el que se calcula ese saldo.
- Si ya existe otra deuda **activa** con esa persona (se creó después de saldar esta) no se puede reabrir: responde \`409\` \`DEBT_ALREADY_ACTIVE\` y no se borra nada.
- Deuda ajena o inexistente: \`404\` \`Deuda no encontrada\`. Lo que no es un abono de esa deuda (ajeno, de otra deuda, un préstamo, un egreso, ya eliminado): \`404\` \`Abono no encontrado\`.
- Si falla el guardado responde \`500\` y el abono y la deuda quedan como estaban.
- Los abonos no se pueden eliminar desde \`/transactions\` (\`409\`).
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Abono eliminado. Sin cuerpo.' })
  @InvalidResponse(
    '`debtId` o `paymentId` no son ids válidos, o `X-Time-Zone` no es una zona IANA válida. `message` es un arreglo.',
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: DebtPaymentNotFoundErrorDto,
    description:
      'La deuda no existe o es de otro usuario (`Deuda no encontrada`), o el id no es un abono de esa deuda (`Abono no encontrado`).',
  })
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description:
      'Reabrir la deuda no es posible porque ya hay otra deuda activa con esa persona (`Ya tienes otra deuda activa con esa persona: no se puede reabrir esta`). No se borra nada.',
  })
  deletePayment(
    @CurrentUser() userId: string,
    @Param() { debtId, paymentId }: PaymentIdParamDto,
    @TimeZone() timeZone: string,
  ): Promise<void> {
    return this.debts.deletePayment(userId, debtId, paymentId, timeZone);
  }
}
