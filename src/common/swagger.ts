import { DocumentBuilder } from '@nestjs/swagger';

const DESCRIPTION = `
API REST de **Aequo**, una aplicación de gestión financiera personal. Todos los cálculos financieros viven en este backend; el cliente (React Native + Expo) solo envía datos y muestra resultados.

## Cómo autenticarse

1. El cliente inicia sesión con Google usando el SDK de Firebase y obtiene un **ID Token** (\`user.getIdToken()\`).
2. Lo envía a \`POST /auth/login\`. El backend lo verifica **una sola vez** y responde con un **JWT propio** (\`accessToken\`) válido 24 horas.
3. En el resto de endpoints se envía el header \`Authorization: Bearer <accessToken>\`.
4. Cuando el JWT expira, el cliente repite el login. El ID Token de Firebase **no** se usa como sesión (expira cada hora).

En esta página: pulsa **Authorize**, pega el \`accessToken\` (sin la palabra Bearer) y las pruebas de "Try it out" irán autenticadas. En desarrollo puedes obtener uno con \`POST /auth/dev-login\`.

## Errores

Toda respuesta de error es \`{ statusCode, error, message, code, action? }\` y no tiene más propiedades:

- \`statusCode\` y \`error\`: el estado HTTP y su nombre.
- \`message\`: el motivo. En los \`400\` de validación (\`VALIDATION_ERROR\`) es un arreglo con un texto por problema; en el resto es un texto.
- \`code\`: identificador estable, siempre presente. **El cliente decide por \`code\`, nunca por el texto** de \`message\` ni de \`action\`, que pueden cambiar sin aviso. Ante un código desconocido, decide por el estado HTTP.
- \`action\`: qué puede hacer el usuario, en español. Si el código no tiene una, la propiedad no aparece.

Ningún \`5xx\` trae detalles del fallo (quedan en el log del servidor): \`error\` es el nombre del estado y \`message\` siempre es \`Internal server error\`.

Catálogo de códigos:

- Generales: \`VALIDATION_ERROR\` (400, datos o parámetros inválidos), \`INVALID_SESSION\` (401, sin sesión válida), \`INVALID_GOOGLE_TOKEN\` (401, login con un ID Token inválido o sin correo), \`ROUTE_NOT_FOUND\` (404, ruta o método que no existe), \`HTTP_ERROR\` (otros 4xx: JSON mal formado, cuerpo de más de 100 KB, juego de caracteres no admitido), \`INTERNAL_ERROR\` (5xx).
- No encontrado (404, el dato no existe o es de otro usuario): \`CATEGORY_NOT_FOUND\`, \`TRANSACTION_NOT_FOUND\`, \`GOAL_NOT_FOUND\`, \`CARD_NOT_FOUND\`, \`CHARGE_NOT_FOUND\`, \`PURCHASE_NOT_FOUND\`, \`CARD_PAYMENT_NOT_FOUND\`, \`DEBT_NOT_FOUND\`, \`LOAN_NOT_FOUND\`, \`DEBT_PAYMENT_NOT_FOUND\`, \`BUDGET_NOT_FOUND\`, \`OBLIGATION_NOT_FOUND\`, \`RECURRING_INCOME_NOT_FOUND\`.
- No permitido (403): \`CATEGORY_IS_DEFAULT\`.
- Conflicto (409): \`CATEGORY_ALREADY_EXISTS\`, \`GOAL_ALREADY_EXISTS\`, \`GOAL_HAS_SAVINGS\`, \`CARD_ALREADY_EXISTS\`, \`CARD_HAS_PURCHASES\`, \`CARD_HAS_PAYMENTS\`, \`TRANSACTION_OWNED_BY_OTHER_MODULE\`, \`DEBT_INTEREST_MISMATCH\`, \`DEBT_CONCURRENT_REGISTRATION\`, \`DEBT_HAS_PAYMENTS\`, \`DEBT_PAYMENT_EXCEEDS_BALANCE\`, \`DEBT_SETTLED\`, \`DEBT_ALREADY_ACTIVE\`, \`OBLIGATION_ALREADY_PAID\`, \`OBLIGATION_EXPENSE_IN_USE\`, \`IDEMPOTENCY_IN_PROGRESS\`.
- No procesable (422): \`IDEMPOTENCY_KEY_REUSED\`.

## Convenciones

- Cuerpos y respuestas en JSON.
- **Todas las rutas exigen sesión (JWT) por defecto.** Solo son públicas \`POST /auth/login\` y, en desarrollo, \`POST /auth/dev-login\`. En las rutas protegidas que existen, sin un token válido (ausente, vencido o manipulado) la respuesta es siempre \`401\` con el mensaje \`Sesión inválida o vencida\`: el cliente debe cerrar la sesión local y volver al login. Una ruta o método que no existe responde \`404\` \`ROUTE_NOT_FOUND\`.
- **Contrato estricto:** un campo que el endpoint no declara en el body se rechaza con \`400\`; no se ignora.
- El usuario se identifica por el **UID de Firebase**, nunca por el correo.
- Los montos están en pesos colombianos.
- **Compras con tarjeta y flujo de caja (ADR-014):** el gasto por categoría incluye las compras con tarjeta, por su valor completo (no la cuota) y en el mes de la compra; los avances, los pagos de tarjeta y los abonos a deudas no cuentan. El balance, en cambio, no cuenta la compra el día que se hace: lo afecta el pago de la tarjeta.
- **Zona horaria:** el header opcional \`X-Time-Zone\`, con un nombre de zona IANA (ejemplo: \`America/Bogota\`), decide qué día es "hoy" para el cliente. Lo aceptan: \`GET /reports/period\`, \`GET /reports/categories\`, \`GET /savings/progress\`, \`GET /savings/recommendations\` y \`GET /cards/:cardId/projection\` (decide el mes actual cuando no se indica periodo); \`POST /cards/:cardId/purchases\`, \`POST /cards/:cardId/cash-advances\` y \`POST /cards/:cardId/payments\` (decide la \`date\` por defecto); \`GET /debts\`, \`POST /debts/:debtId/payments\` y \`DELETE /debts/:debtId/payments/:paymentId\` (hasta qué día corre el interés, que decide el saldo y si la deuda queda saldada); y \`POST /recurring-incomes\`, \`PATCH /recurring-incomes/:id\` y \`POST /recurring-incomes/generation\` (el mes de inicio de un ingreso recurrente y los meses que ya vencieron, según el día de hoy). Sin el header se usa UTC y un nombre inválido responde \`400\`, aunque la petición traiga el periodo o la \`date\`.
- **Rangos por meses:** \`GET /reports/trend\` recibe \`from\` y \`to\` en \`YYYY-MM\`, opcionales e independientes: sin \`from\` empieza en el primer mes con movimientos del usuario y sin \`to\` termina en el último. El rango no puede abarcar más de 120 meses (también con extremos abiertos), no agrega el mes actual y no usa \`X-Time-Zone\`. Un rango sin movimientos responde \`200\` con \`points\` vacío. \`GET /reports/comparison\` usa los mismos \`from\` y \`to\` con las mismas reglas, pero solo lista los meses que tienen movimientos (los meses vacíos no aparecen; con \`type=category\`, una compra con tarjeta también es un movimiento) y exige \`type\` (\`balance\`, \`income-expenses\` o \`category\`).
`.trim();

export const buildSwaggerConfig = () =>
  new DocumentBuilder()
    .setTitle('Aequo API')
    .setDescription(DESCRIPTION)
    .setVersion('0.0.1')
    .addBearerAuth({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
      description:
        'JWT propio de la app, obtenido en `POST /auth/login`. Pegar solo el token, sin el prefijo "Bearer".',
    })
    .addTag('auth', 'Inicio de sesión con Google (Firebase) y emisión del JWT de sesión propio de la app.')
    .addTag('users', 'Perfil y cuenta del usuario autenticado. Requieren sesión (JWT).')
    .addTag(
      'categories',
      'Categorías con las que se clasifican los movimientos: generales del sistema (las define el administrador; no se editan ni eliminan) y personalizadas del usuario. Al eliminar una personalizada, sus movimientos pasan a la general de respaldo. Requieren sesión (JWT).',
    )
    .addTag(
      'transactions',
      'Registro y consulta de los ingresos y egresos del usuario autenticado. Un solo endpoint para ingresos y egresos: el cliente fija el campo `type`. Requieren sesión (JWT).',
    )
    .addTag(
      'reports',
      'Resúmenes calculados al consultar a partir de los movimientos del usuario autenticado: totales del periodo (mes actual por defecto, otro mes o un rango de fechas). Los totales siguen la regla de flujo de caja: el dinero recibido (préstamos y avances) no es ingreso propio y las compras con tarjeta afectan el balance cuando se paga la tarjeta. El resumen del periodo trae además `availableMoney` = `balance + borrowedMoney`. La distribución del gasto por categoría usa el mismo periodo e incluye las compras con tarjeta (por su valor completo, en el mes de la compra) además de los egresos ordinarios, con porcentajes sin redondear: los avances, los pagos de tarjeta y los abonos no cuentan, así que su `total` ya no es igual a `expenses` del resumen. `GET /reports/comparison` con `type=category` también incluye las compras, y un mes que solo tiene compras cuenta como mes con movimientos; con `balance` e `income-expenses` no. Requieren sesión (JWT).',
    )
    .addTag(
      'savings',
      'Metas de ahorro mensuales del usuario autenticado: una meta por usuario y mes, como porcentaje del ingreso propio (0 a 100) o monto fijo en pesos. `period` se envía como `YYYY-MM` (o una fecha real `YYYY-MM-DD`, de la que se toma el mes) y siempre se devuelve como `YYYY-MM`. `actualSavings` es el ahorro efectivo del mes (puede ser negativo); una meta con `actualSavings` distinto de 0 no se elimina (`409`). `GET /savings/progress` calcula el mes: `monthSavings` = ingreso propio − egresos (egresos ordinarios + pagos de tarjeta + abonos), `available` = ingreso propio − egresos − monto de la meta y `progressPercentage` = ahorro del mes / monto de la meta × 100, sin tope y sin redondear (`null` sin meta o con monto 0). `GET /savings/cumulative` suma el `actualSavings` guardado en cada meta (no lo recalcula desde las transacciones). `GET /savings/recommendations?month=YYYY-MM` devuelve `{ period, recommendations }`: avisos calculados al consultar con las cifras de `/savings/progress` y el gasto por categoría de `/reports/categories` (que incluye las compras con tarjeta) frente al mes anterior (sin meta, gastos superan ingreso, meta en riesgo, categoría con un aumento de 30 % o más y meta cubierta, en ese orden); `[]` es una respuesta válida y no lleva `Idempotency-Key`. Requieren sesión (JWT).',
    )
    .addTag(
      'cards',
      'Tarjetas de crédito del usuario autenticado, sus cargos fijos mensuales (suscripciones, seguros) en `/cards/:cardId/charges` y sus compras a cuotas y avances en efectivo en `/cards/:cardId/purchases` (los avances se registran en `POST /cards/:cardId/cash-advances`). `effectiveAnnualRate` es la tasa efectiva anual como FRACCIÓN de 0 a 1 (29,21 % = `0.2921`; `29.21` da `400`) y se cambia con `PATCH /cards/:id`: la nueva tasa aplica solo a compras posteriores, porque cada compra copia la tasa y la bandera `interestFreeSingleInstallment` de la tarjeta al registrarse (`appliedEffectiveAnnualRate`) y editar la tarjeta no las recalcula. `installment` y `lastPaymentMonth` se calculan al responder y no se guardan; la cuota llega sin redondear. `GET /cards/:cardId/installment-preview?value&installments&firstPayment` es la vista previa de la cuota y del mes del último pago de una compra o avance que aún no se guarda: usa la tasa y la bandera actuales de la tarjeta (las que copiará al guardar), no guarda nada y no lleva `Idempotency-Key` ni `X-Time-Zone`. Una compra con tarjeta NO es una transacción: no cambia el balance el día de la compra, lo afecta el pago de la tarjeta. Un avance sí genera una transacción de dinero recibido (`BORROWED_MONEY`, `INCOME` en `CASH`) que no es ingreso propio y que solo se edita o elimina desde la tarjeta (en `/transactions` responde `409`); su categoría es siempre la de respaldo de egresos. `date` y `firstPayment` se envían como `YYYY-MM-DD` y `YYYY-MM` (o una fecha real de la que se toma el mes); sin `date`, es hoy en la zona de `X-Time-Zone`. El nombre de la tarjeta es único por usuario sin distinguir mayúsculas (`409` si se repite, al crear o renombrar). Activar o desactivar un cargo es un `PATCH` de `active`. Eliminar una tarjeta borra en cascada sus cargos, pero responde `409` sin borrar nada si tiene compras o avances (primero) o pagos registrados (se eliminan antes con `DELETE /cards/:cardId/payments/:id`). Un recurso ajeno o inexistente responde `404`. `GET /cards/:cardId/projection?month=YYYY-MM` calcula el total estimado a pagar en el mes (cuotas vigentes de compras y avances, cada una con su propia tasa, más los cargos fijos activos), el saldo pendiente después de pagarlo (suma de las cuotas, con intereses, de los meses posteriores; sin cargos fijos, incluye compras con primer pago futuro y no es el capital) y la proyección de los meses siguientes hasta la última cuota, uno por mes y sin saltos. Una compra aporta su cuota al mes M si `firstPayment ≤ M ≤ lastPaymentMonth`; los cargos activos se repiten en cada mes pero no alargan la proyección. `month` es opcional (sin él, el mes actual según `X-Time-Zone`; UTC si no se envía), no guarda nada, no lleva `Idempotency-Key` y los montos llegan sin redondear. En el nivel superior agrega `paid` (suma de los pagos de la tarjeta con fecha en el mes de referencia) y `difference = paid − total` (negativa falta por pagar, positiva se pagó de más); `installments`, `fixedCharges`, `total` y `outstandingBalance` no consideran los pagos. También en el nivel superior agrega `details`, el desglose de `installments` del mes de referencia por compra o avance vigente (`purchaseId`, `description`, `type`, `installmentNumber` de 1 a `totalInstallments`, `totalInstallments` y `installment` sin redondear), de la más reciente a la más antigua; los cargos fijos no aparecen ahí (solo en `fixedCharges`) y las filas de `projection` no lo traen. El pago de una tarjeta (RF-32, `POST /cards/:cardId/payments`, con `Idempotency-Key` y `X-Time-Zone`) es un egreso guardado como transacción `CARD_PAYMENT` sin categoría: afecta el balance del mes de su `date` y no el gasto por categoría (ADR-014); la respuesta trae `comparison` (`month`, `estimated` = total estimado de ese mes, `paid` = suma de los pagos de la tarjeta en el mes, `difference = paid − estimated`), o `comparison: null` si el pago se guardó pero no se pudo calcular (no se registra de nuevo); `value` admite hasta 2 decimales y `paymentMethod` es `CASH`, `DEBIT` o `TRANSFER` (por defecto `TRANSFER`). `GET /cards/:cardId/payments?month=YYYY-MM` los lista y `DELETE /cards/:cardId/payments/:id` elimina uno; no se editan (se eliminan y se registran de nuevo) y en `/transactions` un pago responde `409`. Un pago ajeno o que no es de esa tarjeta responde `404 Pago no encontrado`. Requieren sesión (JWT).',
    )
    .addTag(
      'debts',
      'Deudas con personas y los préstamos recibidos de cada una. `POST /debts/loans` (con `Idempotency-Key`) registra un préstamo: si hay una deuda activa con ese `creditor` (sin distinguir mayúsculas, sí tildes) le suma el monto; si no, la crea (`debtCreated` avisa cuál de las dos pasó). Un préstamo es una transacción `INCOME` `BORROWED_MONEY` en `CASH`: aumenta `availableMoney` en `GET /reports/period` sin contar como ingreso propio, balance ni ahorro, y en `/transactions` no se edita ni se elimina (`409`). `interestType` es `NO_INTEREST` (por defecto), `RATE` o `FIXED_AMOUNT`: la tasa es MENSUAL SIMPLE y va como fracción (`0.02` = 2 % al mes) y el monto fijo es el interés TOTAL de la deuda en pesos, no por mes. Una deuda tiene un solo interés: al sumar un préstamo se omite o se envía el mismo (`409` si difiere). Una deuda saldada no recibe montos: se crea otra. `GET /debts` las lista con sus préstamos y calcula al consultar (no se guarda; sin redondear) `borrowed`, `interest`, `paid` y `balance = borrowed + interest − paid` de cada una. El interés `RATE` es la tasa mensual simple por meses cumplidos sobre el capital pendiente, desde la fecha de cada préstamo; el `FIXED_AMOUNT` se debe completo desde que existe la deuda. Cada abono paga primero los intereses y luego el préstamo más antiguo (los abonos se listan en `GET /debts/:debtId/payments`, no aquí). Un `balance` negativo es dinero a favor del usuario y `totalOwed` suma solo los saldos positivos. «Hoy» es el día en la zona del header opcional `X-Time-Zone` (UTC sin él; inválida, `400`). Lo registrado con fecha futura cuenta y `settled` no cambia el cálculo. `DELETE /debts/:debtId/loans/:loanId` deshace un préstamo mal registrado (si era el único, se borra la deuda; si la deuda tiene abonos, ninguno de sus préstamos se elimina: `409` `DEBT_HAS_PAYMENTS`, primero se eliminan los abonos); no hay edición. Un abono (RF-37) es una transacción `EXPENSE` `DEBT_PAYMENT` en `CASH` con el `debtId` de la deuda, no de un préstamo suelto: `POST /debts/:debtId/payments` (con `Idempotency-Key` y `X-Time-Zone`) lo registra con `amount`, `date` y `description` opcional, y responde `{ payment, debt }` con las cifras ya actualizadas; `GET /debts/:debtId/payments` los lista del más reciente al más antiguo (`{ items }`). Resta del balance del mes de su `date` (`debtPayments` en `GET /reports/period`) sin ser gasto por categoría. La deuda queda `settled` cuando el saldo que deja el abono es mayor o igual que −0,5 y menor que medio peso (0,5): no se redondea ni se ajusta el abono. Un abono que dejaría el saldo por debajo de −0,5 responde `409` `DEBT_PAYMENT_EXCEEDS_BALANCE` (la comparación usa el saldo redondeado a millonésimas de peso; lo devuelto no se redondea) y abonar a una deuda saldada, `409` `DEBT_SETTLED`. No hay edición de abonos: `DELETE /debts/:debtId/payments/:paymentId` (204) deshace uno y, si la deuda estaba saldada y el saldo vuelve a ser de 0,5 o más, la reabre (`409` `DEBT_ALREADY_ACTIVE` si ya hay otra deuda activa con esa persona). Un recurso ajeno o inexistente responde `404`. Requieren sesión (JWT).',
    )
    .addTag(
      'budgets',
      'Presupuesto mensual por categoría de egresos del usuario autenticado. `PUT /budgets` define el monto de una categoría en un mes: lo crea o lo reemplaza (un solo presupuesto por usuario, mes y categoría; siempre `200`, repetirlo es inofensivo). `period` se envía como `YYYY-MM` (o una fecha real `YYYY-MM-DD`, de la que se toma el mes) y se devuelve como `YYYY-MM`; en `GET /budgets?period=` es `YYYY-MM` y obligatorio. Los montos son mayores que cero, de máximo 999.999.999.999 y con 2 decimales como mucho. Solo se guarda el monto presupuestado. `GET /budgets/summary?period=YYYY-MM` calcula al consultar (sin redondear y sin guardar nada) el pendiente por pagar del mes (obligaciones sin pagar más lo que falta del estimado de cada tarjeta; menos de medio peso es pagado; un pago cuenta en el mes de su fecha) y, por categoría, lo presupuestado, lo real (igual que `GET /reports/categories`), la diferencia y lo proyectado. Al eliminar una categoría personalizada se eliminan sus presupuestos. Requieren sesión (JWT).',
    )
    .addTag(
      'fixed-obligations',
      'Obligaciones fijas del mes (arriendo, servicios…) del usuario autenticado y su pago. Una obligación nace pendiente y se paga asociándole exactamente un egreso (`POST /fixed-obligations/:id/payment`, con `Idempotency-Key`): una transacción ordinaria existente (`transactionId`), una compra con tarjeta de tipo `PURCHASE` (`purchaseId`) o un egreso en dinero que se crea ahora (`expense`). El valor realmente pagado es el del egreso, no `budgetedAmount`; `payment` ({ `amount`, `date`, `cardId` }) lo resume al responder. Eliminar el egreso o pasarlo a ingreso devuelve la obligación a pendiente; deshacer el pago (`DELETE …/payment`) nunca elimina el egreso. Editar o eliminar una obligación pagada se permite y no toca el egreso. Las cuotas de préstamos con personas (deudas) no se registran como obligación. Al eliminar una categoría personalizada, sus obligaciones pasan a la de respaldo. Requieren sesión (JWT).',
    )
    .addTag(
      'recurring-incomes',
      'Ingresos recurrentes del usuario autenticado (un salario fijo, un arriendo recibido): se registran una vez con monto, categoría de ingresos y día del mes, y el cliente llama a `POST /recurring-incomes/generation` al abrir la app para que se creen como transacciones `INCOME` `REGULAR` normales, una por mes, en la fecha que les toca y nunca en una futura. No hay programador de tareas: sin esa llamada no se genera nada, y los meses pendientes se generan todos de una vez. Antes de editar, desactivar o eliminar un ingreso recurrente conviene generar, porque `PATCH` y `DELETE` no crean lo pendiente. Una transacción generada se edita y elimina en `/transactions` y no se vuelve a generar. Al eliminar la categoría de un ingreso recurrente, pasa a «Otros ingresos». Requieren sesión (JWT).',
    )
    .addTag(
      'development',
      'Rutas que SOLO existen con NODE_ENV=development y DEV_SESSION_ENABLED=true. Nunca disponibles en producción.',
    )
    .build();
