import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/decorators.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import {
  ConflictErrorDto,
  InternalErrorDto,
  InvalidSessionErrorDto,
  TransactionNotFoundErrorDto,
  ValidationErrorDto,
} from '../common/dto/error-response.dto.js';
import { CreateTransactionDto } from './dto/create-transaction.dto.js';
import { LastPaymentMethodQueryDto } from './dto/last-payment-method-query.dto.js';
import { LastPaymentMethodResponseDto } from './dto/last-payment-method-response.dto.js';
import { ListTransactionsQueryDto } from './dto/list-transactions-query.dto.js';
import { TransactionIdParamDto } from './dto/transaction-id-param.dto.js';
import { TransactionResponseDto } from './dto/transaction-response.dto.js';
import { TransactionsPageResponseDto } from './dto/transactions-page-response.dto.js';
import { UpdateTransactionDto } from './dto/update-transaction.dto.js';
import { TransactionsService } from './transactions.service.js';

@ApiTags('transactions')
@ApiBearerAuth()
@Controller('transactions')
export class TransactionsController {
  constructor(@Inject(TransactionsService) private readonly transactions: TransactionsService) {}

  @Get()
  @ApiOperation({
    summary: 'Listar y filtrar las transacciones',
    description: `
Devuelve las transacciones del usuario dueño de la sesión, de la más reciente a la más antigua, en páginas. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Solo se ven las transacciones propias.

**Filtros (todos opcionales y combinables)**
- \`from\` y \`to\` (\`YYYY-MM-DD\`, ambos **incluidos**): el filtro Desde/Hasta de la lista de movimientos. \`from\` no puede ser posterior a \`to\`.
- \`type\` (\`INCOME\` o \`EXPENSE\`), \`categoryId\` y \`paymentMethod\`.

**Orden y carga progresiva**
- Orden fijo: por fecha descendente y, a igual fecha, la registrada más recientemente primero.
- Se devuelven \`limit\` transacciones por página (1 a 100, por defecto 20) y un \`nextCursor\`. Para la página siguiente se repite la **misma consulta** enviando \`cursor=<nextCursor>\`; cuando \`nextCursor\` es \`null\` ya no hay más.
- El cursor es **opaco**: no se interpreta ni se arma. Es estable: si el usuario registra movimientos nuevos mientras hace scroll, no se repiten ni se saltan transacciones.
- Cada item trae la categoría completa en \`category\` (para mostrar su nombre sin otra petición, con su \`systemKey\` si es general). Una categoría eliminada ya no aparece porque sus movimientos pasaron a la general de respaldo.
- No hay conteo total de resultados.
`.trim(),
  })
  @ApiOkResponse({
    type: TransactionsPageResponseDto,
    description: 'Una página de transacciones y el cursor de la siguiente.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'Algún parámetro es inválido: fecha que no es YYYY-MM-DD o no existe, `from` posterior a `to`, `limit` fuera de 1 a 100, `cursor` que no es uno devuelto por este endpoint, un filtro con un valor no permitido o un parámetro desconocido. `message` es un arreglo con un texto por problema.',
  })
  @ApiUnauthorizedResponse({
    type: InvalidSessionErrorDto,
    description: 'Falta el token, es inválido, está vencido o manipulado.',
  })
  @ApiInternalServerErrorResponse({
    type: InternalErrorDto,
    description: 'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
  })
  list(
    @CurrentUser() userId: string,
    @Query() query: ListTransactionsQueryDto,
  ): Promise<TransactionsPageResponseDto> {
    return this.transactions.list(userId, query);
  }

  @Get('last-payment-method')
  @ApiOperation({
    summary: 'Último método de pago usado',
    description: `
Dice con qué pagó (o recibió) el usuario la última vez, para destacarlo al registrar un movimiento. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- \`type\` es obligatorio (\`INCOME\` o \`EXPENSE\`) y cada uno se calcula por separado.
- "Última vez" es el registro **creado** más recientemente, no el de fecha más reciente. Editarlo no lo vuelve más reciente; al eliminarlo manda el anterior.
- Cuentan los movimientos ordinarios (\`flowType: REGULAR\`) y, en \`EXPENSE\`, las compras con tarjeta, que responden \`CREDIT_CARD\` con su \`cardId\`.
- No cuentan préstamos, abonos, pagos de tarjeta, avances ni lo que genera un ingreso recurrente.
- Sin registros responde \`200\` con los dos campos en \`null\`. No se guarda nada: se calcula al consultar.
`.trim(),
  })
  @ApiOkResponse({ type: LastPaymentMethodResponseDto, description: 'El método y, si fue con tarjeta, cuál.' })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description: 'Falta `type`, no es `INCOME` ni `EXPENSE`, o se envió un parámetro desconocido. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse({
    type: InvalidSessionErrorDto,
    description: 'Falta el token, es inválido, está vencido o manipulado.',
  })
  @ApiInternalServerErrorResponse({
    type: InternalErrorDto,
    description: 'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar más tarde.',
  })
  lastPaymentMethod(
    @CurrentUser() userId: string,
    @Query() { type }: LastPaymentMethodQueryDto,
  ): Promise<LastPaymentMethodResponseDto> {
    return this.transactions.lastPaymentMethod(userId, type);
  }

  @Post()
  @Idempotent()
  @ApiOperation({
    summary: 'Registrar un ingreso o un egreso',
    description: `
Registra una transacción **ordinaria** del usuario dueño de la sesión. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Un solo endpoint para ingresos y egresos.** La interfaz tiene dos botones ("Registrar ingreso" y "Registrar egreso"), pero ambos llaman a esta misma ruta: el cliente fija el campo \`type\` (\`INCOME\` o \`EXPENSE\`) según el botón. No existen rutas separadas.

**Reglas a tener en cuenta**
- La transacción siempre queda a nombre del usuario del JWT. El body no lleva ningún id de usuario.
- El body debe contener solo los campos documentados; uno de más (por ejemplo \`flowType\`, \`cardId\` o \`debtId\`) responde \`400\`. Este endpoint crea solo transacciones ordinarias: los pagos de tarjeta, abonos a deudas y préstamos o avances los generan los módulos de tarjetas y deudas.
- **Tarjeta de crédito:** \`paymentMethod\` no admite \`CREDIT_CARD\`. Una compra con tarjeta no es una transacción: se registra en el módulo de tarjetas (\`creditpurchases\`) y afecta el balance cuando se paga la tarjeta (regla de flujo de caja, ADR-014).
- \`date\` es un día del calendario (\`YYYY-MM-DD\`), pasada o futura, sin hora ni zona horaria.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) por acción del usuario. Si la petición se repite con la misma clave (doble toque, reintento de red), no se crea una segunda transacción: se devuelve la misma respuesta de la primera vez con \`Idempotent-Replayed: true\`.
- El balance del periodo no se guarda: se calcula al consultarlo, así que crear la transacción ya lo refleja.
- **Categoría:** \`categoryId\` debe existir, ser una categoría general o del propio usuario y ser del mismo tipo que el movimiento; si no, responde \`400\` con un mensaje que empieza por \`categoryId\`. La respuesta incluye la categoría completa en \`category\`, para mostrar su nombre sin otra petición.
`.trim(),
  })
  @ApiCreatedResponse({
    type: TransactionResponseDto,
    description: 'Transacción registrada. Devuelve la transacción tal como quedó guardada.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'Datos inválidos: falta un campo obligatorio, el monto no es positivo, la fecha no es YYYY-MM-DD, el método de pago no está permitido, la descripción es muy larga o se envió un campo desconocido. `message` es un arreglo con un texto por cada problema y no se guarda nada.',
  })
  @ApiUnauthorizedResponse({
    type: InvalidSessionErrorDto,
    description: 'Falta el token, es inválido, está vencido o manipulado. No se guarda nada.',
  })
  @ApiInternalServerErrorResponse({
    type: InternalErrorDto,
    description: 'Fallo inesperado, por ejemplo MongoDB no disponible. No se guardó la transacción: reintentar.',
  })
  create(@CurrentUser() userId: string, @Body() dto: CreateTransactionDto): Promise<TransactionResponseDto> {
    return this.transactions.create(userId, dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Editar una transacción',
    description: `
Modifica una transacción propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. Se puede editar **cualquier campo, incluido el tipo** (RF-08): un ingreso puede pasar a egreso y al revés.

**Reglas a tener en cuenta**
- Los campos son los mismos que al crear (\`type\`, \`amount\`, \`date\`, \`categoryId\`, \`paymentMethod\`, \`description\`), con las mismas reglas, y **todos opcionales pero al menos uno**: solo cambia lo que se envía. Un cuerpo vacío o un campo desconocido responde \`400\`.
- El movimiento debe quedar coherente: la categoría final tiene que existir, ser general o del usuario y ser del **mismo tipo** que el movimiento. Por eso, **al cambiar el tipo hay que enviar también \`categoryId\`** con una categoría del nuevo tipo; si no, \`400\` con un mensaje que empieza por \`categoryId\`.
- Solo se puede editar una transacción **propia**: si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje, para no revelar qué ids existen.
- Las transacciones que generan los módulos de tarjetas y deudas (pagos de tarjeta, abonos, préstamos y avances) no se editan aquí: \`409\`.
- El balance y los reportes se calculan al consultarlos, así que reflejan el cambio sin más pasos.
- Si la transacción paga una obligación fija (\`POST /fixed-obligations/:id/payment\`), pasarla a ingreso devuelve la obligación a pendiente; cambiar otro campo la deja pagada y el \`payment\` de la obligación muestra lo nuevo.
`.trim(),
  })
  @ApiOkResponse({
    type: TransactionResponseDto,
    description: 'La transacción completa, ya actualizada, con su categoría.',
  })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description:
      'El id no es válido, no se envió ningún campo, algún campo es inválido (monto no positivo, fecha que no es YYYY-MM-DD, método de pago no permitido…), la categoría no corresponde o se envió un campo desconocido. `message` es un arreglo con un texto por problema y no se cambia nada.',
  })
  @ApiUnauthorizedResponse({
    type: InvalidSessionErrorDto,
    description: 'Falta el token, es inválido, está vencido o manipulado. No se cambia nada.',
  })
  @ApiNotFoundResponse({
    type: TransactionNotFoundErrorDto,
    description: 'La transacción no existe o es de otro usuario.',
  })
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description: 'Es una transacción que genera otro módulo (tarjetas o deudas): no se puede modificar desde aquí.',
  })
  @ApiInternalServerErrorResponse({
    type: InternalErrorDto,
    description: 'Fallo inesperado, por ejemplo MongoDB no disponible. No se cambió nada: reintentar.',
  })
  update(
    @CurrentUser() userId: string,
    @Param() { id }: TransactionIdParamDto,
    @Body() dto: UpdateTransactionDto,
  ): Promise<TransactionResponseDto> {
    return this.transactions.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar una transacción',
    description: `
Elimina una transacción propia. **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. La confirmación al usuario ("¿eliminar este movimiento?") es responsabilidad del cliente: el borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- Solo se puede eliminar una transacción **propia**: si el id no existe o es de otro usuario responde \`404\` con el mismo mensaje. Por eso, repetir la petición cuando ya se eliminó responde \`404\`.
- Las transacciones que generan los módulos de tarjetas y deudas no se eliminan aquí: \`409\`.
- El balance y los reportes se calculan al consultarlos, así que ya no la cuentan.
- Si pagaba una obligación fija (\`POST /fixed-obligations/:id/payment\`), la obligación vuelve a pendiente.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Transacción eliminada. Sin cuerpo.' })
  @ApiBadRequestResponse({
    type: ValidationErrorDto,
    description: 'El id no es un id válido. `message` es un arreglo.',
  })
  @ApiUnauthorizedResponse({
    type: InvalidSessionErrorDto,
    description: 'Falta el token, es inválido, está vencido o manipulado. No se elimina nada.',
  })
  @ApiNotFoundResponse({
    type: TransactionNotFoundErrorDto,
    description: 'La transacción no existe o es de otro usuario.',
  })
  @ApiConflictResponse({
    type: ConflictErrorDto,
    description: 'Es una transacción que genera otro módulo (tarjetas o deudas): no se puede eliminar desde aquí.',
  })
  @ApiInternalServerErrorResponse({
    type: InternalErrorDto,
    description: 'Fallo inesperado, por ejemplo MongoDB no disponible. Reintentar.',
  })
  remove(@CurrentUser() userId: string, @Param() { id }: TransactionIdParamDto): Promise<void> {
    return this.transactions.remove(userId, id);
  }
}
