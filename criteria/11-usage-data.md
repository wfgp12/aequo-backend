# Criterios de aceptación — 11. Datos de uso para registrar movimientos (issue #117)

Estado: Aprobado (2026-12-24), con las decisiones D1 a D6 tal como se recomendaron.

Fuentes: `coordination/contracts/registro-movimientos.md` (aprobado el 2026-12-24), `CLAUDE.md` §5 (ADR-014), §6 y §7, ADR-019.

No hay cálculos financieros: no aplican valores de la hoja de cálculo. No se guarda nada nuevo (ni campos, ni contadores, ni migración): los dos datos se calculan al leer.

Salvo que se diga otra cosa, «A» es el usuario con sesión y «B» es otro usuario. «Creado después» se refiere a `createdAt`, no a la fecha del movimiento (`date`).

## RF-50 (propuesto) — Cuántas veces usa el usuario cada categoría: `usageCount`

Cada categoría de `GET /categories`, y la respuesta de `POST /categories` y de `PATCH /categories/:id`, gana `usageCount` (entero ≥ 0): movimientos de A en la categoría más sus compras con tarjeta, de cualquier fecha, sin avances en efectivo.

### CA-RF50-01 — Sin registros es cero

- **Dado** A sin movimientos ni compras
- **Cuando** consulta `GET /categories`
- **Entonces** responde 200 y cada item trae exactamente `entries`, `id`, `isDefault`, `name`, `systemKey`, `type` y `usageCount`, con `usageCount` igual al número `0`

### CA-RF50-02 — Suma movimientos y compras con tarjeta, y `entries` no cambia

- **Dado** A con 2 egresos y 3 compras con tarjeta en «Alimentación», 1 compra en «Mascotas» (sin movimientos) y 1 ingreso en «Salario»
- **Cuando** consulta `GET /categories`
- **Entonces** «Alimentación» trae `entries` 2 y `usageCount` 5; «Mascotas», `entries` 0 y `usageCount` 1; «Salario», `entries` 1 y `usageCount` 1

### CA-RF50-03 — Los avances en efectivo no suman

- **Dado** A con una compra con tarjeta de $80.000 en «Otros egresos»
- **Cuando** registra un avance de $500.000 a 6 cuotas (que el servidor guarda en «Otros egresos») y consulta `GET /categories`
- **Entonces** «Otros egresos» sigue con `usageCount` 1 y ninguna otra categoría cambia

### CA-RF50-04 — Cuenta todo el histórico

- **Dado** A con, en la misma categoría, un egreso de 2020-01-31, una compra de 2024-02-29, un egreso de fecha futura 2030-12-31 y, en «Salario», un ingreso generado por un ingreso recurrente
- **Cuando** consulta `GET /categories`
- **Entonces** la categoría trae `usageCount` 3 y «Salario», 1

> El ingreso generado depende de D5.

### CA-RF50-05 — Solo cuenta lo del propio usuario

- **Dado** A con 1 egreso en «Alimentación», y B con 4 egresos y 2 compras en la misma categoría general
- **Cuando** cada uno consulta `GET /categories`
- **Entonces** A ve `usageCount` 1 y B ve 6

### CA-RF50-06 — Editar o eliminar un registro se refleja

- **Dado** A con 1 egreso y 1 compra en «Alimentación» (`usageCount` 2)
- **Cuando** pasa el egreso a «Hogar», luego pasa la compra a «Hogar» y luego elimina ambos, consultando después de cada paso
- **Entonces** «Alimentación»/«Hogar» quedan en 1/1, luego 0/2 y al final 0/0

### CA-RF50-07 — Lo que referencia la categoría sin ser un registro no suma

- **Dado** A con un presupuesto, una obligación fija pendiente y un ingreso recurrente sin generar en sus categorías, y ningún movimiento ni compra
- **Cuando** consulta `GET /categories`
- **Entonces** todas traen `usageCount` 0

### CA-RF50-08 — Al eliminar una categoría, sus usos pasan a la de respaldo

- **Dado** la categoría «Mascotas» de A con 2 egresos y 1 compra, y «Otros egresos» con `usageCount` 0
- **Cuando** elimina «Mascotas» y consulta `GET /categories`
- **Entonces** «Otros egresos» trae `usageCount` 3

### CA-RF50-09 — El orden de la respuesta no depende de `usageCount`

- **Dado** A con la categoría que va al final del orden actual como la más usada (con compras)
- **Cuando** consulta `GET /categories`, con y sin `type=EXPENSE`
- **Entonces** el orden sigue siendo el de CA-RF10-09 (tipo, generales antes que propias, nombre) y el filtro por tipo trae los mismos `usageCount`

### CA-RF50-10 — Crear y renombrar lo devuelven

- **Dado** A con sesión
- **Cuando** crea una categoría de egresos, y luego renombra otra propia que tiene 1 movimiento, 2 compras suyas, 1 movimiento de B y 1 compra de B
- **Entonces** la creada responde `entries` 0 y `usageCount` 0; la renombrada, `entries` 1 y `usageCount` 3

### CA-RF50-11 — La categoría dentro de un movimiento no cambia

- **Cuando** A registra un movimiento (`POST /transactions`) o lista sus movimientos
- **Entonces** el objeto `category` sigue sin `entries` ni `usageCount`

La sesión ausente (401) y el 404 sobre categorías ajenas ya están en CA-RF10-12 y CA-RF11-05; no se repiten.

## RF-51 (propuesto) — Último método de pago: `GET /transactions/last-payment-method`

`?type=INCOME|EXPENSE` (obligatorio) responde 200 con exactamente `{ paymentMethod, cardId }`.

### CA-RF51-01 — Sin registros

- **Dado** A sin movimientos ni compras
- **Cuando** consulta con `type=INCOME` y con `type=EXPENSE`
- **Entonces** ambas responden 200 con `{ "paymentMethod": null, "cardId": null }`

### CA-RF51-02 — Manda el momento de creación, no la fecha

- **Dado** A con un egreso `CASH` de fecha 2030-12-31 y, creado después, un egreso `TRANSFER` de fecha 2020-01-31
- **Cuando** consulta con `type=EXPENSE`
- **Entonces** responde `{ "paymentMethod": "TRANSFER", "cardId": null }`

### CA-RF51-03 — Cada tipo por separado

- **Dado** A con un ingreso `TRANSFER` y, creado después, un egreso `CASH`
- **Cuando** consulta cada tipo
- **Entonces** `INCOME` responde `TRANSFER` y `EXPENSE` responde `CASH`, ambos con `cardId` `null`

### CA-RF51-04 — Una compra con tarjeta cuenta como egreso

- **Dado** A con un egreso `DEBIT` y, creada después, una compra en su tarjeta T
- **Cuando** consulta con `type=EXPENSE`
- **Entonces** responde `{ "paymentMethod": "CREDIT_CARD", "cardId": "<id de T>" }`
- **Y** si luego registra un egreso `CASH`, responde `{ "paymentMethod": "CASH", "cardId": null }`

### CA-RF51-05 — Una compra con tarjeta nunca es un ingreso

- **Dado** A con un ingreso `DEBIT` y, creada después, una compra con tarjeta
- **Cuando** consulta con `type=INCOME`
- **Entonces** responde `DEBIT` con `cardId` `null`
- **Y** un usuario que solo tiene compras recibe los dos `null` en `INCOME`

### CA-RF51-06 — Lo que no es `REGULAR` no cuenta

- **Dado** A con un ingreso `REGULAR` `TRANSFER` y un egreso `REGULAR` `DEBIT`
- **Cuando** después registra un préstamo recibido, un abono a deuda, un pago de tarjeta y un avance en efectivo, todos con otro método cuando el endpoint lo permite
- **Entonces** `INCOME` sigue respondiendo `TRANSFER` y `EXPENSE`, `DEBIT`, ambos con `cardId` `null`

### CA-RF51-07 — Lo generado por un ingreso recurrente no cuenta

- **Dado** A con un ingreso manual `CASH` y, creado después, uno `TRANSFER` generado por un ingreso recurrente
- **Cuando** consulta con `type=INCOME`
- **Entonces** responde `CASH`, también si después se edita el generado
- **Y** si el único ingreso es el generado, responde los dos `null`

### CA-RF51-08 — El egreso que registra el pago de una obligación fija cuenta

- **Dado** A con un egreso `CASH`
- **Cuando** paga una obligación fija con `expense` y `paymentMethod` `TRANSFER`
- **Entonces** `EXPENSE` responde `TRANSFER`
- **Y** si después asocia a otra obligación un egreso creado antes (`transactionId`), la respuesta no cambia

### CA-RF51-09 — Editar refleja los valores nuevos, sin cambiar cuál es el más reciente

- **Dado** A con un egreso X `CASH` y, creado después, un egreso Y `DEBIT`
- **Cuando** edita X a `TRANSFER`
- **Entonces** la respuesta sigue siendo `DEBIT`
- **Y cuando** edita Y a `TRANSFER`, responde `TRANSFER`
- **Y cuando** pasa Y a ingreso (con categoría de ingresos), `EXPENSE` responde el método de X e `INCOME`, el de Y

> Depende de D2.

### CA-RF51-10 — Un registro eliminado deja de contar

- **Dado** A con un egreso `CASH` y, creada después, una compra en la tarjeta T
- **Cuando** elimina la compra
- **Entonces** `EXPENSE` responde `CASH` con `cardId` `null`
- **Y cuando** elimina también el egreso, responde los dos `null`

> Depende de D3.

### CA-RF51-11 — No se sugiere una tarjeta que ya no existe

- **Dado** A cuyo registro más reciente es una compra en T, con un egreso `DEBIT` anterior
- **Cuando** intenta eliminar T (responde 409, como hoy), elimina la compra y entonces elimina T
- **Entonces** tras el 409 la respuesta sigue siendo `CREDIT_CARD` con T, y al final es `DEBIT` con `cardId` `null`

> Depende de D4.

### CA-RF51-12 — Solo se ven los registros propios

- **Dado** A con un egreso `CASH` y, creados después, un ingreso, un egreso `TRANSFER` y una compra de B
- **Cuando** A consulta los dos tipos
- **Entonces** `EXPENSE` responde `CASH` con `cardId` `null` e `INCOME` los dos `null`; nunca aparece la tarjeta de B

### CA-RF51-13 — `type` obligatorio y válido

- **Cuando** consulta sin `type`, con `type=` vacío, `OTRO`, `income` (en minúscula) o repetido (`type=INCOME&type=EXPENSE`), o con un parámetro desconocido (por ejemplo `userId` de B)
- **Entonces** cada una responde 400 (`message` es un arreglo que nombra el parámetro)

### CA-RF51-14 — Sin sesión válida

- **Cuando** consulta sin token, con un token que este backend no emitió o con uno vencido
- **Entonces** responde 401 (`INVALID_SESSION`, «Sesión inválida o vencida») sin `paymentMethod` ni `cardId`

## Documentación (CLAUDE.md §7)

### CA-RF50-12 — `usageCount` está en Swagger

- **Cuando** se consulta `/api/docs`
- **Entonces** `CategoryResponseDto` tiene `usageCount` obligatorio, numérico, con `description` (menciona las compras con tarjeta y los avances) y `example`; `src/common/swagger.spec.ts` sigue pasando

### CA-RF51-15 — El endpoint está en Swagger

- **Cuando** se consulta `/api/docs`
- **Entonces** `GET /transactions/last-payment-method` exige sesión, documenta `type` obligatorio con sus dos valores, las respuestas 200, 400, 401 y 500, y en el 200 `paymentMethod` (puede ser `null`, incluye `CREDIT_CARD`) y `cardId` (puede ser `null`), ambos con `description` y `example`

---

## Decisiones (aprobadas el 2026-12-24)

> **Decidida — D1:** números de requisito. RF-50 (frecuencia de uso de categorías) y RF-51 (último método de pago), y que el arquitecto los registre en la Especificación.

> **Decidida — D2:** efecto de editar. La respuesta se calcula con los valores actuales del registro creado más recientemente; editar no lo vuelve «más reciente» (`updatedAt` no cuenta) y cambiarle el tipo lo mueve de `INCOME` a `EXPENSE` con su momento de creación original.

> **Decidida — D3:** efecto de eliminar. Deja de contar de inmediato y manda el anterior; no se guarda ninguna «última elección».

> **Decidida — D4:** tarjeta eliminada. Ninguna regla nueva. Hoy una tarjeta con compras o pagos no se puede eliminar (409), así que hay que borrar antes las compras, que dejan de contar.

> **Decidida — D5:** ¿suman en `usageCount` los ingresos generados por un ingreso recurrente? Sí. El contrato dice «movimientos del usuario en la categoría», el usuario eligió la categoría y `entries` ya los cuenta. La exclusión del contrato es solo para el método de pago.

> **Decidida — D6:** pruebas aprobadas que cambian. `src/categories/categories.integration.spec.ts` fija las claves exactas en tres pruebas («cada item trae id, name, type…», «crea una categoría personalizada…» y «renombra una categoría personalizada…»). Autorizar que se les añada `usageCount`, sin otro cambio de expectativas. Actualiza también lo que dicen CA-RF10-01 y CA-RF10-08 (claves exactas) en `02-categories.md`.
