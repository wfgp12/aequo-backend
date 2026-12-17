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
import { CommonResponses, InvalidResponse, ListResponse } from '../cards/api-responses.js';
import {
  RecurringIncomeNotFoundErrorDto,
  RecurringIncomeOrCategoryNotFoundErrorDto,
  ResourceNotFoundErrorDto,
} from '../common/dto/error-response.dto.js';
import { ApiTimeZone, TimeZone } from '../common/time-zone.js';
import { Idempotent } from '../idempotency/idempotent.decorator.js';
import { CreateRecurringIncomeDto } from './dto/create-recurring-income.dto.js';
import { GenerationResponseDto, RecurringIncomeResponseDto } from './dto/recurring-income-response.dto.js';
import { ListRecurringIncomesQueryDto, RecurringIncomeIdParamDto } from './dto/recurring-income-id-param.dto.js';
import { UpdateRecurringIncomeDto } from './dto/update-recurring-income.dto.js';
import { IncomesService } from './incomes.service.js';

const FIELDS =
  '`description` vacía, solo de espacios o de más de 100 caracteres, `amount` que no es un número mayor que cero con máximo 999.999.999.999 y 2 decimales, `dayOfMonth` que no es un entero de 1 a 31, `paymentMethod` que no es `CASH`, `DEBIT` o `TRANSFER`, `categoryId` que no es un id válido o es una categoría de egresos';

@ApiTags('recurring-incomes')
@ApiBearerAuth()
@Controller('recurring-incomes')
export class RecurringIncomesController {
  constructor(@Inject(IncomesService) private readonly incomes: IncomesService) {}

  @Post()
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Registrar un ingreso recurrente',
    description: `
Registra un ingreso que se repite cada mes, como un salario fijo (RF-44, CU-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Body: \`categoryId\`, \`description\`, \`amount\` y \`dayOfMonth\`, obligatorios, y \`paymentMethod\` opcional (\`CASH\`, \`DEBIT\` o \`TRANSFER\`; sin enviarlo es \`TRANSFER\`). \`active\` o cualquier campo desconocido responde \`400\`: nace activo.
- \`description\` es de 1 a 100 caracteres, sin los espacios de los extremos. \`amount\` está en pesos colombianos: mayor que cero, máximo 999.999.999.999 y con 2 decimales como mucho. \`dayOfMonth\` es un entero de 1 a 31: en un mes más corto cae en el último día.
- **Categoría:** debe ser general o del usuario (si no existe o es de otro usuario, \`404\` \`CATEGORY_NOT_FOUND\`) y de ingresos (una de egresos responde \`400\`).
- **Registrar no genera nada.** Fija el primer mes: el mes en curso si su día efectivo todavía no pasó (hoy incluido) y, si ya pasó, el mes siguiente. «Hoy» es el día en la zona horaria del header \`X-Time-Zone\` (UTC sin él). Las transacciones las crea \`POST /recurring-incomes/generation\`.
- **Aviso al usuario:** si el día efectivo del mes en curso es hoy, ese mes se generará, y si el usuario ya lo registró a mano como un ingreso, aparecería dos veces. El cliente debe avisarlo antes de registrar.
- Dos ingresos recurrentes iguales son legítimos: no hay \`409\` por duplicado. Lo que evita el doble toque es el header \`Idempotency-Key\` (UUID por acción del usuario): con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\` y no se crea otro.
`.trim(),
  })
  @ApiCreatedResponse({ type: RecurringIncomeResponseDto, description: 'El ingreso recurrente registrado, activo.' })
  @InvalidResponse(
    `Falta un campo obligatorio, ${FIELDS}, algún campo es null, se envió un campo desconocido (como \`active\`) o \`X-Time-Zone\` no es una zona IANA válida. \`message\` es un arreglo y no se guarda nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: ResourceNotFoundErrorDto,
    description: 'La categoría no existe o es de otro usuario (`CATEGORY_NOT_FOUND`). No se guarda nada.',
  })
  create(
    @CurrentUser() userId: string,
    @Body() dto: CreateRecurringIncomeDto,
    @TimeZone() zone: string,
  ): Promise<RecurringIncomeResponseDto> {
    return this.incomes.create(userId, dto, zone);
  }

  @Get()
  @ApiOperation({
    summary: 'Listar los ingresos recurrentes',
    description: `
Devuelve los ingresos recurrentes del usuario, activos e inactivos, del más antiguo al más reciente (RF-44, CU-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Solo salen los propios, sin paginar. Sin ninguno responde \`{ "items": [] }\`.
- No admite parámetros de consulta: cualquiera responde \`400\`.
- Es una lectura sin efectos: no genera nada. Las transacciones generadas están en \`GET /transactions\`.
`.trim(),
  })
  @ListResponse(RecurringIncomeResponseDto, 'Objeto con los ingresos recurrentes en `items`, el más antiguo primero.')
  @InvalidResponse('Se envió un parámetro de consulta. `message` es un arreglo.')
  @CommonResponses()
  list(
    @CurrentUser() userId: string,
    @Query() _query: ListRecurringIncomesQueryDto,
  ): Promise<{ items: RecurringIncomeResponseDto[] }> {
    return this.incomes.list(userId);
  }

  @Patch(':id')
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Editar, desactivar o reactivar un ingreso recurrente',
    description: `
Modifica un ingreso recurrente propio (RF-44). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`.

**Reglas a tener en cuenta**
- Campos opcionales \`categoryId\`, \`description\`, \`amount\`, \`dayOfMonth\`, \`paymentMethod\` y \`active\`, con las mismas reglas que al registrar; **al menos uno**, ninguno puede ser \`null\` y uno desconocido responde \`400\`. Solo cambia lo que llega.
- **No crea ni modifica ninguna transacción.** Los meses ya generados no cambian; los meses pendientes que todavía no se generaron usan los valores nuevos, también el día. Cambiar el día no mueve el primer mes. Por eso el cliente llama a \`POST /recurring-incomes/generation\` antes de editar, desactivar o eliminar: lo pendiente que no se genere antes se pierde o sale con los valores nuevos.
- **Desactivar** (\`active\` \`false\`) detiene la generación y conserva el ingreso en la lista. Repetirlo es inofensivo.
- **Reactivar** (\`active\` \`true\` sobre uno inactivo) no rellena los meses que estuvo inactivo: el primer mes se calcula de nuevo con la fecha de hoy en la zona de \`X-Time-Zone\` (como al registrar), nunca queda antes del que ya tenía y un mes ya generado no se repite. Enviar \`active\` \`true\` sobre uno activo no cambia nada.
- **Orden de los errores:** cuerpo (\`400\`), ingreso (\`404\` \`RECURRING_INCOME_NOT_FOUND\`, también si es de otro usuario) y, al final, la categoría (\`404\` \`CATEGORY_NOT_FOUND\` si no existe o es de otro usuario, \`400\` si es de egresos).
`.trim(),
  })
  @ApiOkResponse({ type: RecurringIncomeResponseDto, description: 'El ingreso recurrente completo, ya actualizado.' })
  @InvalidResponse(
    `\`id\` no es válido, no se envió ningún campo, algún campo es inválido o es null (${FIELDS}), \`active\` no es verdadero o falso, se envió un campo desconocido o \`X-Time-Zone\` no es una zona IANA válida. \`message\` es un arreglo y no se cambia nada.`,
  )
  @CommonResponses()
  @ApiNotFoundResponse({
    type: RecurringIncomeOrCategoryNotFoundErrorDto,
    description:
      'El ingreso recurrente no existe o es de otro usuario (`RECURRING_INCOME_NOT_FOUND`), o la categoría enviada no existe o es de otro usuario (`CATEGORY_NOT_FOUND`). No se cambia nada.',
  })
  update(
    @CurrentUser() userId: string,
    @Param() { id }: RecurringIncomeIdParamDto,
    @Body() dto: UpdateRecurringIncomeDto,
    @TimeZone() zone: string,
  ): Promise<RecurringIncomeResponseDto> {
    return this.incomes.update(userId, id, dto, zone);
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    summary: 'Eliminar un ingreso recurrente',
    description: `
Elimina un ingreso recurrente propio (RF-44). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. El borrado es inmediato y permanente.

**Reglas a tener en cuenta**
- **Las transacciones ya generadas se conservan:** ese dinero sí entró. Dejan de generarse nuevas y lo que estaba pendiente se descarta, por eso el cliente llama a \`POST /recurring-incomes/generation\` antes de eliminar.
- Si no existe o es de otro usuario responde \`404\` \`RECURRING_INCOME_NOT_FOUND\`; por eso repetir la petición cuando ya se eliminó también responde \`404\`.
`.trim(),
  })
  @ApiNoContentResponse({ description: 'Ingreso recurrente eliminado. Sin cuerpo.' })
  @InvalidResponse('`id` no es un id válido. `message` es un arreglo.')
  @CommonResponses()
  @ApiNotFoundResponse({
    type: RecurringIncomeNotFoundErrorDto,
    description: 'El ingreso recurrente no existe o es de otro usuario (`RECURRING_INCOME_NOT_FOUND`).',
  })
  remove(@CurrentUser() userId: string, @Param() { id }: RecurringIncomeIdParamDto): Promise<void> {
    return this.incomes.remove(userId, id);
  }

  @Post('generation')
  @Idempotent()
  @ApiTimeZone()
  @ApiOperation({
    summary: 'Generar los ingresos recurrentes que ya vencieron',
    description: `
Crea las transacciones de los ingresos recurrentes activos del usuario cuyo mes ya llegó (RF-44, CU-26). **Requiere sesión:** header \`Authorization: Bearer <accessToken>\`. No lleva body.

**Cuándo llamarla**
- No hay un programador de tareas y el servidor gratuito puede estar dormido: el cliente llama a esta generación cada vez que abre la app, para que lo pendiente aparezca antes de mostrar cifras.
- También se llama antes de editar, desactivar o eliminar un ingreso recurrente, porque \`PATCH\` y \`DELETE\` no crean lo pendiente y esos meses se perderían o saldrían con los valores nuevos.

**Qué genera**
- Una transacción real \`INCOME\` \`REGULAR\`, igual a una manual: cuenta en el balance, los reportes y el ahorro, y se edita y elimina en \`/transactions\`. Lleva la categoría, el monto, la descripción y el método de pago que el ingreso tiene al generar.
- Un mes se genera cuando llega su día efectivo, con esa fecha y nunca con una futura. En un mes más corto que el día, como 31 en febrero, cae en el último día del mes.
- **Primer mes:** al registrar el ingreso se fija como el mes en curso si su día no pasó (hoy incluido) o, si ya pasó, el mes siguiente. Registrar no genera nada.
- **Meses sin abrir la app:** se generan todos los meses vencidos de una vez, uno por mes, cada uno con su fecha y sin tope. La respuesta trae solo lo que esta llamada creó, de la fecha más antigua a la más reciente, y es \`{ "items": [] }\` si no había nada pendiente.
- **Hoy** es el día en la zona horaria del header \`X-Time-Zone\` (UTC sin él); un nombre de zona inválido responde \`400\`.

**Garantías**
- Cada ingreso y mes se genera una sola vez, también con llamadas simultáneas, con claves distintas o sin clave. Repetirla es inofensivo: no crea nada que ya exista.
- Una transacción generada que el usuario elimina o edita (monto, fecha, categoría, incluso a egreso) no se vuelve a generar: ese mes ya cuenta como generado.
- Un ingreso desactivado deja de generar y reactivarlo no rellena los meses inactivos. Uno eliminado no genera nada.
- Si una escritura falla, responde \`500\` y se puede repetir, con la misma clave o con otra: se completa lo que falte sin duplicar ni perder meses.
- **No se duplica por error:** envía un header \`Idempotency-Key\` (UUID) con una clave nueva cada vez que se abre la app; con la misma clave se devuelve la respuesta de la primera vez con \`Idempotent-Replayed: true\`. La ruta también es segura sin clave.
`.trim(),
  })
  @ApiCreatedResponse({
    type: GenerationResponseDto,
    description: 'Las transacciones que creó esta llamada, de la fecha más antigua a la más reciente; `items` vacío si no había nada pendiente.',
  })
  @InvalidResponse('`X-Time-Zone` no es una zona IANA válida. `message` es un arreglo y no se crea nada.')
  @CommonResponses()
  generate(@CurrentUser() userId: string, @TimeZone() zone: string): Promise<GenerationResponseDto> {
    return this.incomes.generate(userId, zone);
  }
}
