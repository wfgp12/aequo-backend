# Criterios de aceptación — 7. Presupuesto e indicadores

Estado: 7.1.1 Aprobado (2026-12-10)

## Paquete 7.1.1 — Modelar entidades Presupuesto y ObligacionFija (RF-39, RF-40)

### Alcance

Entran **solo las entidades** (esquemas Mongoose) `Budget` y `FixedObligation`, sus índices y validaciones, su registro en un `BudgetsModule` importado por la aplicación y, con ello, su borrado al eliminar la cuenta. Criterio de la EDT: «Los esquemas reflejan el diagrama de clases actualizado».

**No** entran: los endpoints y el CRUD, marcar como pagada ni crear el egreso (7.1.2), el pendiente por pagar y el presupuesto frente a real (7.1.3), las pantallas (frontend) ni ingresos recurrentes y aportes (7.2). Como no hay endpoints, los casos 400, 404 (datos de otro usuario) y 409 son de 7.1.2, igual que comprobar que la categoría y la transacción existan, sean del usuario y sean de egreso. Nada necesita una base de datos real, como en 6.1.1: los esquemas se prueban con `validate()` y `schema.indexes()` (pruebas unitarias); el registro del módulo se prueba compilándolo con modelos simulados, y el borrado de cuenta (CA-RF39-14 y CA-RF40-24) es de integración, con el guard de sesión real y colecciones en memoria.

### Fuentes

- RF-39: «definir un presupuesto mensual por categoría de egreso». CU-22: un monto por categoría de egreso y mes; alternativo 2a: «Ya existe presupuesto para esa categoría y mes: el sistema lo actualiza».
- RF-40: «registrar las obligaciones fijas del mes (por ejemplo, arriendo o servicios) con su valor presupuestado y marcarlas como pagadas». CU-23: obligación del mes con valor presupuestado y categoría; al pagarla se asocia al egreso que la pagó (creándolo si no existe); si el valor pagado difiere, el egreso guarda el valor real; pagada, deja de sumar al pendiente.
- Modelo lógico y diagrama de clases (Documento de Diseño Técnico), en inglés (ADR-0019): `budgets` = `userId`, `categoryId`, `period` (índice), `amount`; `fixedobligations` = `userId`, `categoryId`, `transactionId` (ObjectId o `null`), `period` (índice), `description`, `budgetedAmount`, `paid`. El diagrama de clases da una relación 0..1 a 0..1 entre la obligación y la transacción («se paga con»).
- ADR-001 (referencias por `ObjectId`), `CLAUDE.md` (campo `userId`, entidades anémicas), RNF-11 (precisión completa, montos en pesos colombianos).

### Contrato de nombres (aprobado, D1)

- `Budget` y `BudgetSchema` en `src/budgets/budget.schema.ts`; colección `budgets`; `timestamps: true`.
- `FixedObligation` y `FixedObligationSchema` en `src/budgets/fixed-obligation.schema.ts`; colección `fixedobligations`; `timestamps: true`.
- `BudgetsModule` en `src/budgets/budgets.module.ts`, que registra los modelos `Budget` y `FixedObligation`; `AppModule` lo importa.

`budgets`:

| Campo | Tipo | Obligatorio | Por defecto | Reglas |
|---|---|---|---|---|
| `userId` | ObjectId, ref `User` | sí | — | |
| `categoryId` | ObjectId, ref `Category` | sí | — | |
| `period` | Date | sí | — | día 1 del mes a las 00:00 UTC |
| `amount` | Number | sí | — | finito, mayor que 0, sin tope (D7) |

`fixedobligations`:

| Campo | Tipo | Obligatorio | Por defecto | Reglas |
|---|---|---|---|---|
| `userId` | ObjectId, ref `User` | sí | — | |
| `categoryId` | ObjectId, ref `Category` | sí | — | |
| `period` | Date | sí | — | día 1 del mes a las 00:00 UTC |
| `description` | String | sí | — | recorta espacios, de 1 a 100 (D8) |
| `budgetedAmount` | Number | sí | — | finito, mayor que 0, sin tope (D7) |
| `paid` | Boolean | sí | `false` | (D5, D6) |
| `transactionId` | ObjectId o `null`, ref `Transaction` | no | `null` | egreso en dinero; va con `paid` (D5) |
| `purchaseId` | ObjectId o `null`, ref `CreditPurchase` | no | `null` | compra con tarjeta; va con `paid` (D12) |

### Decisiones aprobadas por el desarrollador (2026-12-10)

El desarrollador aprobó la opción (a), la recomendada, en D1 a D12; los criterios de abajo la reflejan. D11 se implementa en 7.1.2.

> Decisión aprobada: **D1 — Nombres, archivos y módulo.** (a) **Recomendada:** los del contrato de arriba, un módulo propio `budgets`. (b) `src/budget/` en singular. (c) Dos módulos separados.

> Decisión aprobada: **D2 — Campos.** (a) **Recomendada:** exactamente los del modelo lógico. Sin fecha de vencimiento, fecha de pago, valor pagado (está en el egreso) ni repetición automática cada mes: cada obligación es de un solo `period`. (b) Agregar fecha de vencimiento o repetición: ningún RF las pide.

> Decisión aprobada: **D3 — Un presupuesto por categoría y mes.** (a) **Recomendada:** índice único `{ userId, period, categoryId }` (CU-22 2a); el mismo índice sirve para listar el mes. (b) Solo revisarlo en el servicio: dos peticiones simultáneas dejarían dos presupuestos.

> Decisión aprobada: **D4 — Obligaciones repetidas.** (a) **Recomendada:** sin unicidad: dos «Servicios» del mismo mes y categoría son legítimos (como los cargos fijos de tarjeta); el doble toque ya lo cubre `Idempotency-Key`. (b) Única por usuario, mes y descripción, sin distinguir mayúsculas.

> Decisión aprobada: **D5 — Relación entre `paid` y `transactionId`.** (a) **Recomendada:** el esquema exige que vayan juntos: `paid: true` si y solo si hay un egreso asociado (CU-23 paso 3; qué referencias cuentan, en D12). El incumplimiento se reporta en `paid`. Lo que exige a 7.1.2 está al final. (b) Solo exigir que un egreso asociado implique `paid: true`, y permitir «pagada» sin egreso (contradice CU-23 y el criterio de 7.1.2). (c) Sin regla en el esquema; la mantiene el servicio. (d) No guardar `paid` y derivarlo de la referencia (contradice el modelo lógico).

> Decisión aprobada: **D6 — Nombre del estado.** (a) **Recomendada:** `paid`, booleano, como `settled` y `active`. En el glosario `paid` es un número en deudas y en la proyección, pero en otros objetos. (b) `isPaid`: evita la ambigüedad, sobre todo si 7.1.3 devuelve junto a la obligación una suma pagada.

> Decisión aprobada: **D7 — Límites de `amount` y `budgetedAmount`.** (a) **Recomendada:** en el esquema, número finito mayor que 0, con decimales y sin tope (como metas, cargos y compras); en 7.1.2 el DTO aplica los de transacciones (máximo 999.999.999.999 y 2 decimales), porque la obligación termina en un egreso. (b) Admitir 0 en el presupuesto («este mes no quiero gastar en esta categoría»). (c) Poner el tope también en el esquema.

> Decisión aprobada: **D8 — `description`.** (a) **Recomendada:** obligatoria, con recorte, máximo 100 (el de los cargos fijos); cabe en los 200 del egreso. (b) Máximo 200, como transacciones y compras. (c) Opcional, con texto vacío por defecto (la pantalla mostraría la categoría).

> Decisión aprobada: **D9 — Un egreso paga como máximo una obligación** (diagrama de clases, 0..1). (a) **Recomendada:** índice único parcial `{ transactionId: 1 }` que solo cubre los valores `ObjectId`, y otro igual para `purchaseId` (D12). (b) Permitir que un egreso pague varias (una sola transferencia por arriendo y administración): contradice el diagrama.

> Decisión aprobada: **D10 — Índices.** (a) **Recomendada:** `{ userId, period }` en obligaciones (no único) y el de D3 en presupuestos, que ya empieza por `{ userId, period }`; sin índices sueltos de `userId` o `period`. (b) Índices sueltos, como los marca el modelo lógico.

> Decisión aprobada: **D11 — Eliminar una categoría usada por un presupuesto u obligación** (RF-12). No cambia estos esquemas; hoy `CategoriesService.remove()` solo reasigna transacciones y compras. (a) **Recomendada**, en 7.1.2: las obligaciones pasan a la categoría de respaldo y los presupuestos de la categoría **se eliminan**. Ambas operaciones se pueden repetir si algo falla a mitad, que es como está pensado `remove()`. Costo: se pierde ese monto presupuestado y «Otros egresos» puede verse excedido. (b) Mover los presupuestos al respaldo sumando montos: al reintentar se sumaría dos veces, y reasignarlos en bloque choca con el índice de D3. (c) Rechazar la eliminación con 409 (rompe RF-12). Cualquiera debe entrar en 7.1.2, antes de que haya datos que apunten a una categoría borrada.

> Decisión aprobada: **D12 — Obligación pagada con tarjeta de crédito.** Una compra con tarjeta no es una transacción sino un documento de `creditpurchases`. Si solo existe `transactionId`, un servicio pagado con tarjeta no puede quedar pagado y en 7.1.3 se sumaría dos veces al pendiente (la obligación y el pago estimado de la tarjeta, RF-41). (a) **Recomendada:** agregar `purchaseId`; `paid: true` si y solo si hay **exactamente una** de las dos referencias. Se aparta del modelo lógico, que habría que actualizar. (b) Mantener el diseño y declarar que no se soporta pagar una obligación con tarjeta.

---

## RF-39 — Presupuesto mensual por categoría de egreso

### CA-RF39-01 — Un presupuesto válido se acepta y conserva sus valores

- **Dado** un `userId` y un `categoryId` válidos
- **Cuando** se crea un presupuesto con `period` `2026-12` y `amount` 600000
- **Entonces** la validación no reporta errores y el documento tiene ese usuario y categoría, `period` `2026-12-01T00:00:00.000Z` y `amount` 600000

### CA-RF39-02 — El documento guarda solo los campos del modelo

- **Dado** el esquema del presupuesto
- **Cuando** se listan sus campos y se crea un presupuesto enviando además `spent`, `actualAmount`, `remaining`, `description` y `paid`
- **Entonces** los campos son exactamente `amount`, `categoryId`, `period` y `userId` (más `_id`, `__v`, `createdAt` y `updatedAt`) y los datos de más no quedan en el documento

> Decisión aprobada: D2.

### CA-RF39-03 — Colección y fechas de creación y modificación

- **Dado** el esquema del presupuesto
- **Cuando** se leen sus opciones
- **Entonces** la colección es `budgets` y `timestamps` está activo

### CA-RF39-04 — Usuario y categoría son referencias

- **Dado** el esquema del presupuesto
- **Cuando** se inspeccionan `userId` y `categoryId`
- **Entonces** son `ObjectId` con referencia a `User` y a `Category` (ADR-001, RF-04)

### CA-RF39-05 — Sin usuario no hay presupuesto

- **Dado** un presupuesto con lo demás válido
- **Cuando** `userId` falta, es `null` o es `no-es-un-id`
- **Entonces** la validación falla solo en `userId`

### CA-RF39-06 — Sin categoría no hay presupuesto

- **Dado** un presupuesto con lo demás válido
- **Cuando** `categoryId` falta, es `null` o es `no-es-un-id`
- **Entonces** la validación falla solo en `categoryId`

### CA-RF39-07 — El mes es obligatorio y debe ser una fecha

- **Dado** un presupuesto con lo demás válido
- **Cuando** `period` falta, es `null` o es el texto `no-es-fecha`
- **Entonces** la validación falla solo en `period`

### CA-RF39-08 — El mes se normaliza al día 1 a las 00:00 UTC

- **Dado** un presupuesto con lo demás válido
- **Cuando** `period` es `2026-12-31`, `2026-12-31T23:59:59.999Z`, `2027-02-28` o `2028-02-29`, y después a uno ya creado se le asigna `2027-01-31`
- **Entonces** quedan, en orden, `2026-12-01`, `2026-12-01`, `2027-02-01`, `2028-02-01` y `2027-01-01`, todos a las 00:00 UTC

### CA-RF39-09 — El monto es obligatorio y numérico

- **Dado** un presupuesto con lo demás válido
- **Cuando** `amount` falta, es `null` o es el texto `abc`
- **Entonces** la validación falla solo en `amount`

### CA-RF39-10 — Un monto en cero, negativo o infinito se rechaza

- **Dado** un presupuesto con lo demás válido
- **Cuando** `amount` es 0, −0,01, −600000 o `Infinity`
- **Entonces** la validación falla solo en `amount`

> Decisión aprobada: D7.

### CA-RF39-11 — Un monto positivo se acepta sin redondear y sin tope

- **Dado** un presupuesto con lo demás válido
- **Cuando** `amount` es 0,01, 119802,13 o 1000000000000
- **Entonces** la validación no reporta errores y el valor queda exactamente igual (RNF-11)

> Decisión aprobada: D7.

### CA-RF39-12 — Un solo presupuesto por usuario, mes y categoría (CU-22 2a)

- **Dado** el esquema del presupuesto
- **Cuando** se leen sus índices
- **Entonces** hay un índice único `{ userId: 1, period: 1, categoryId: 1 }` y es el único índice único: otro mes, otra categoría u otro usuario no chocan
- **Y** no hay índices sueltos de `userId` ni de `period`

> Decisión aprobada: D3 y D10.

### CA-RF39-13 — El módulo registra el modelo y la aplicación lo carga

- **Dado** `BudgetsModule`
- **Cuando** se compila el módulo y se revisan las importaciones de `AppModule`
- **Entonces** `BudgetsModule` registra el modelo `Budget` y `AppModule` importa `BudgetsModule`

> Decisión aprobada: D1.

### CA-RF39-14 — Eliminar la cuenta borra los presupuestos del usuario (RF-04)

- **Dado** presupuestos de dos meses del usuario y uno de otro usuario
- **Cuando** el usuario llama `DELETE /users/me`
- **Entonces** responde 204, se borran los suyos y el del otro usuario queda intacto

---

## RF-40 — Obligaciones fijas del mes

### CA-RF40-01 — Una obligación válida nace pendiente

- **Dado** un `userId` y un `categoryId` válidos
- **Cuando** se crea una obligación con `period` `2026-12`, `description` «Arriendo» y `budgetedAmount` 1200000, sin indicar estado ni transacción
- **Entonces** la validación no reporta errores y el documento conserva esos valores, con `period` `2026-12-01T00:00:00.000Z`, `paid` `false`, `transactionId` `null` y `purchaseId` `null`

### CA-RF40-02 — El documento guarda solo los campos del modelo

- **Dado** el esquema de la obligación
- **Cuando** se listan sus campos y se crea una enviando además `paidAmount`, `paidDate`, `dueDate`, `amount` y `recurring`
- **Entonces** los campos son exactamente `budgetedAmount`, `categoryId`, `description`, `paid`, `period`, `purchaseId`, `transactionId` y `userId` (más `_id`, `__v`, `createdAt` y `updatedAt`) y los datos de más no quedan en el documento: el valor real es del egreso (CU-23 2a)

> Decisión aprobada: D2.

### CA-RF40-03 — Colección y fechas de creación y modificación

- **Dado** el esquema de la obligación
- **Cuando** se leen sus opciones
- **Entonces** la colección es `fixedobligations` y `timestamps` está activo

### CA-RF40-04 — Usuario, categoría y egreso son referencias

- **Dado** el esquema de la obligación
- **Cuando** se inspeccionan `userId`, `categoryId`, `transactionId` y `purchaseId`
- **Entonces** son `ObjectId` con referencia a `User`, `Category`, `Transaction` y `CreditPurchase` (ADR-001, RF-04)

> Decisión aprobada: D12.

### CA-RF40-05 — Sin usuario no hay obligación

- **Dado** una obligación con lo demás válido
- **Cuando** `userId` falta, es `null` o es `no-es-un-id`
- **Entonces** la validación falla solo en `userId`

### CA-RF40-06 — La categoría es obligatoria (CU-23 paso 1)

- **Dado** una obligación con lo demás válido
- **Cuando** `categoryId` falta, es `null` o es `no-es-un-id`
- **Entonces** la validación falla solo en `categoryId`

### CA-RF40-07 — El mes es obligatorio y debe ser una fecha

- **Dado** una obligación con lo demás válido
- **Cuando** `period` falta, es `null` o es el texto `no-es-fecha`
- **Entonces** la validación falla solo en `period`

### CA-RF40-08 — El mes se normaliza al día 1 a las 00:00 UTC

- **Dado** una obligación con lo demás válido
- **Cuando** `period` es `2026-12-31`, `2026-12-31T23:59:59.999Z`, `2027-02-28` o `2028-02-29`, y después a una ya creada se le asigna `2027-01-31`
- **Entonces** quedan, en orden, `2026-12-01`, `2026-12-01`, `2027-02-01`, `2028-02-01` y `2027-01-01`, todos a las 00:00 UTC

### CA-RF40-09 — La descripción es obligatoria y se recorta

- **Dado** una obligación con lo demás válido
- **Cuando** `description` falta, es `null`, vacía o solo espacios
- **Entonces** la validación falla solo en `description`; y con «  Arriendo  » se acepta y queda «Arriendo»

> Decisión aprobada: D8.

### CA-RF40-10 — Largo máximo de la descripción

- **Dado** una obligación con lo demás válido
- **Cuando** `description` tiene 100 caracteres, 100 rodeados de espacios, o 101
- **Entonces** los dos primeros se aceptan y el de 101 falla solo en `description`

> Decisión aprobada: D8.

### CA-RF40-11 — El valor presupuestado es obligatorio y numérico

- **Dado** una obligación con lo demás válido
- **Cuando** `budgetedAmount` falta, es `null` o es el texto `abc`
- **Entonces** la validación falla solo en `budgetedAmount`

### CA-RF40-12 — Un valor en cero, negativo o infinito se rechaza

- **Dado** una obligación con lo demás válido
- **Cuando** `budgetedAmount` es 0, −0,01, −1200000 o `Infinity`
- **Entonces** la validación falla solo en `budgetedAmount`

> Decisión aprobada: D7.

### CA-RF40-13 — Un valor positivo se acepta sin redondear y sin tope

- **Dado** una obligación con lo demás válido
- **Cuando** `budgetedAmount` es 0,01, 119802,13 o 1000000000000
- **Entonces** la validación no reporta errores y el valor queda exactamente igual (RNF-11)

> Decisión aprobada: D7.

### CA-RF40-14 — `paid` solo admite valores lógicos

- **Dado** una obligación con lo demás válido y sin transacción
- **Cuando** `paid` es `null` o el texto `quizás`
- **Entonces** la validación falla solo en `paid`

> Decisión aprobada: D6.

### CA-RF40-15 — Las referencias al egreso son un id o `null`

- **Dado** una obligación pendiente con lo demás válido
- **Cuando** `transactionId` o `purchaseId` es `null` o es `no-es-un-id`
- **Entonces** `null` se acepta y `no-es-un-id` falla solo en el campo que lo tiene

> Decisión aprobada: D12.

### CA-RF40-16 — Una obligación pagada lleva el egreso que la pagó, en dinero o con tarjeta

- **Dado** una obligación con lo demás válido
- **Cuando** `paid` es `true` y tiene un id válido solo en `transactionId`, o solo en `purchaseId`
- **Entonces** en los dos casos la validación no reporta errores

> Decisión aprobada: D5 y D12.

### CA-RF40-17 — Pagada sin egreso se rechaza

- **Dado** una obligación con lo demás válido
- **Cuando** `paid` es `true` y `transactionId` y `purchaseId` faltan, son `null` o llegan los dos como `undefined`
- **Entonces** la validación falla solo en `paid`
- **Y** pendiente, con los dos como `undefined`, se acepta

> Decisión aprobada: D5.

### CA-RF40-18 — Pendiente con egreso se rechaza

- **Dado** una obligación con lo demás válido
- **Cuando** `paid` es `false` o no se indica y tiene un id válido en `transactionId` o en `purchaseId`
- **Entonces** la validación falla solo en `paid`

> Decisión aprobada: D5.

### CA-RF40-19 — La regla se mantiene al modificar una obligación guardada

- **Dado** una obligación guardada pendiente y otra guardada pagada con `transactionId`
- **Cuando** se cambia solo `paid` a `true` en la primera; solo `paid` a `false` en la segunda; solo `transactionId` a `null` en la segunda; y solo se le agrega un `purchaseId` a la segunda (cada cambio por separado)
- **Entonces** en los cuatro casos la validación falla en `paid`; y cambiar los campos a la vez (pagar, deshacer el pago o pasar de `transactionId` a `purchaseId`) se acepta

> Decisión aprobada: D5 y D12.

### CA-RF40-20 — Índice para consultar las obligaciones del mes

- **Dado** el esquema de la obligación
- **Cuando** se leen sus índices
- **Entonces** hay un índice no único `{ userId: 1, period: 1 }`
- **Y** no hay índices sueltos de `userId` ni de `period`

> Decisión aprobada: D10.

### CA-RF40-21 — Dos obligaciones iguales en el mismo mes son legítimas

- **Dado** el esquema de la obligación
- **Cuando** se leen sus índices
- **Entonces** ningún índice único incluye `userId`, `period`, `categoryId` o `description`

> Decisión aprobada: D4.

### CA-RF40-22 — Un egreso paga como máximo una obligación

- **Dado** el esquema de la obligación
- **Cuando** se leen sus índices
- **Entonces** hay un índice único `{ transactionId: 1 }` con filtro parcial `{ transactionId: { $type: 'objectId' } }` y otro único `{ purchaseId: 1 }` con filtro parcial `{ purchaseId: { $type: 'objectId' } }`: las pendientes (`null`) no chocan entre sí
- **Y** esos dos son los únicos índices únicos de la obligación

> Decisión aprobada: D9 y D12.

### CA-RF40-23 — El módulo registra el modelo y la aplicación lo carga

- **Dado** `BudgetsModule`
- **Cuando** se compila el módulo y se revisan las importaciones de `AppModule`
- **Entonces** `BudgetsModule` registra el modelo `FixedObligation` y `AppModule` importa `BudgetsModule`

> Decisión aprobada: D1.

### CA-RF40-24 — Eliminar la cuenta borra las obligaciones del usuario (RF-04)

- **Dado** una obligación pendiente y una pagada del usuario, y una de otro usuario
- **Cuando** el usuario llama `DELETE /users/me`
- **Entonces** responde 204, se borran las dos suyas y la del otro usuario queda intacta

### CA-RF40-25 — Pagada con las dos referencias a la vez se rechaza

- **Dado** una obligación con lo demás válido
- **Cuando** `paid` es `true` y tiene un id válido en `transactionId` y otro en `purchaseId`
- **Entonces** la validación falla solo en `paid`

> Decisión aprobada: D12.

---

## Requisitos que hereda el paquete 7.1.2

No son criterios de este paquete; deben quedar cubiertos al redactar los de 7.1.2.

- **No dejar una obligación «pagada» sin egreso válido.** Hoy `TransactionsService.remove()` borra cualquier transacción ordinaria y `update()` permite pasar un egreso a ingreso. Con D12 (a), pasa lo mismo al eliminar la compra (`PurchasesService.remove()`). En cada caso la obligación vuelve a pendiente o la operación se rechaza.
- **El esquema no protege las actualizaciones por consulta** (`updateOne`, `updateMany`, `findOneAndUpdate`): ahí la regla de D5 la mantiene el servicio.
- **Marcar como pagada es condicional a que siga pendiente**, para que dos peticiones simultáneas no creen dos egresos.
- **Sin egresos sueltos:** si el egreso se crea y falla la escritura de la obligación, se deshace el egreso.
- **El valor real es del egreso** (CU-23 2a): pagar por un valor distinto no cambia `budgetedAmount`.
- Qué egresos existentes sirven para pagar (del usuario y de egreso; si valen avances, pagos de tarjeta o abonos) y D11.
