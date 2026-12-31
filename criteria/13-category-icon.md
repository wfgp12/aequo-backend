# Criterios de aceptación — 13. Icono por categoría (issue #125)

Estado: Aprobado (2026-12-30), con las decisiones D1 a D7 tal como se recomendaron.

Fuentes: `coordination/contracts/categorias-icono.md` (acordado el 2026-12-30), `CLAUDE.md` §5, ADR-002, ADR-019.

No hay cálculos financieros. Salvo que se diga otra cosa, «A» es el usuario con sesión y «B» es otro usuario.

**La lista** de claves válidas de `icon` es: `TAG`, `FOOD`, `TRANSPORT`, `HOME`, `HEALTH`, `SALARY`, `OTHER_EXPENSES`, `OTHER_INCOME`, `PET`, `GIFT`, `EDUCATION`, `TRAVEL`, `CLOTHING`, `PHONE`, `LEISURE`.

## Decisiones aprobadas

- **D1 — Número de requisito.** La Especificación no menciona iconos. Decisión: RF-52 (propuesto); la sesión de documentación lo registra.

- **D2 — Icono de cada general.** El contrato dice «según `systemKey`» sin dar la tabla. Decisión: la clave del mismo nombre (`FOOD` → `FOOD`, …, `OTHER_INCOME` → `OTHER_INCOME`).

- **D3 — `null` explícito.** `"icon": null` (y `"name": null` en la edición). Decisión: 400, porque `null` no está en la lista; solo **omitir** el campo equivale a `TAG` (alta) o a no cambiarlo (edición).

- **D4 — Editar solo el icono con un nombre ya repetido** (datos anteriores a la regla de nombre único). Decisión: 200; el nombre solo se valida cuando llega `name`.

- **D5 — Renombrar una categoría propia con un icono guardado inválido.** Decisión: 200 (no 500), responde `TAG` y el valor guardado no se corrige.

- **D6 — Qué completa el arranque.** Decisión: solo las generales **sin el campo** y con un `systemKey` de los siete conocidos. Un `null`, `""` o valor desconocido puesto a mano no se toca, y a una general sin `systemKey` no se le escribe nada; todas responden `TAG` si su valor no es válido.

- **D7 — Error de la edición vacía.** Decisión: el 400 de validación de siempre, con `message` en arreglo que nombra `name` e `icon`; sin código de error nuevo.

## RF-52 (propuesto) — Icono de las categorías

### Alta

#### CA-RF52-01 — Sin `icon` queda `TAG`

- **Dado** A con sesión
- **Cuando** envía `POST /categories` con `name` «Mascotas» y `type` `EXPENSE`, sin `icon`
- **Entonces** responde 201 con `icon` `TAG` y la categoría queda guardada con `TAG`

#### CA-RF52-02 — Con `icon` de la lista

- **Dado** A con sesión
- **Cuando** crea una categoría con cada una de las quince claves de la lista, en `EXPENSE` o en `INCOME`
- **Entonces** responde 201 y esa misma clave queda guardada y vuelve en la respuesta y en `GET /categories` (la clave no depende del tipo)

#### CA-RF52-03 — Clave fuera de la lista en el alta

- **Dado** A con sesión
- **Cuando** envía `POST /categories` con `icon` `"UNICORN"`, `"food"`, `" FOOD "`, `""`, `5`, `["FOOD"]` o `null` (D3)
- **Entonces** responde 400 con un mensaje que nombra `icon` y no se crea nada

### Edición (`PATCH /categories/:id`)

#### CA-RF52-04 — Cambiar solo el icono

- **Dado** la categoría propia «Mascotas» con `icon` `TAG` y un movimiento
- **Cuando** A envía `{ "icon": "PET" }`
- **Entonces** responde 200 con `icon` `PET`, el mismo `name` y `type`, `entries` 1 y `usageCount` 1; queda guardado

#### CA-RF52-05 — Cambiar solo el nombre conserva el icono

- **Dado** la categoría propia «Mascotas» con `icon` `PET`
- **Cuando** A envía `{ "name": "Veterinario" }`
- **Entonces** responde 200 con `name` «Veterinario» e `icon` `PET`

#### CA-RF52-06 — Cambiar nombre e icono a la vez

- **Dado** la categoría propia «Mascotas» con `icon` `TAG`
- **Cuando** A envía `{ "name": "Viajes", "icon": "TRAVEL" }`
- **Entonces** responde 200 con los dos valores nuevos, y quedan guardados

#### CA-RF52-07 — Sin nombre ni icono

- **Dado** una categoría propia
- **Cuando** A envía `{}`
- **Entonces** responde 400 con un mensaje que nombra `name` e `icon` (D7) y no cambia nada

#### CA-RF52-08 — Datos inválidos en la edición no cambian nada

- **Dado** la categoría propia «Mascotas» con `icon` `PET`
- **Cuando** A envía `icon` fuera de la lista, `icon` `null`, `name` `null` o vacío, o un campo desconocido como `type`; solo o junto a otro campo válido
- **Entonces** responde 400 con un mensaje que nombra el campo erróneo, y `name` e `icon` siguen iguales

#### CA-RF52-09 — Nombre repetido no cambia el icono

- **Dado** la categoría propia «Mascotas» con `icon` `PET`
- **Cuando** A envía `{ "name": "Alimentacion", "icon": "FOOD" }`
- **Entonces** responde 409 «Ya existe una categoría con ese nombre» y `name` e `icon` siguen iguales

#### CA-RF52-10 — Solo el icono no revalida el nombre

- **Dado** una categoría propia «Alimentación», igual a la general (datos sembrados directamente)
- **Cuando** A envía `{ "icon": "FOOD" }`
- **Entonces** responde 200 con `icon` `FOOD` (D4)

#### CA-RF52-11 — Las generales siguen sin poderse editar

- **Dado** la general «Alimentación»
- **Cuando** A envía `{ "icon": "PET" }`
- **Entonces** responde 403 «Las categorías generales no se pueden modificar» y su icono no cambia

#### CA-RF52-12 — Categoría ajena o inexistente

- **Dado** una categoría de B, y un id que no existe
- **Cuando** A envía `{ "icon": "PET" }` a cualquiera de los dos
- **Entonces** responde 404 «Categoría no encontrada» (nunca 403) y no cambia nada

### Respuestas

#### CA-RF52-13 — `GET /categories` siempre trae `icon`

- **Dado** generales y propias de A con iconos distintos
- **Cuando** consulta `GET /categories`
- **Entonces** cada item trae exactamente `entries`, `icon`, `id`, `isDefault`, `name`, `systemKey`, `type` y `usageCount`, con el `icon` guardado de cada una

#### CA-RF52-14 — Valor guardado ausente o inválido

- **Dado** categorías generales y propias sin el campo, o con `null`, `""`, `"UNICORN"` o `"food"` guardados
- **Cuando** A consulta `GET /categories`
- **Entonces** responde 200 con `icon` `TAG` en todas (nunca `null` ni omitido) y la consulta no escribe nada en la base

#### CA-RF52-15 — Renombrar con un icono guardado inválido

- **Dado** una categoría propia con `icon` guardado `"UNICORN"`
- **Cuando** A envía `{ "name": "Veterinario" }`
- **Entonces** responde 200 con `icon` `TAG`; el valor guardado sigue siendo `"UNICORN"` (D5)

#### CA-RF52-16 — La categoría dentro de los movimientos trae `icon`

- **Dado** movimientos en una categoría con `icon` `FOOD`, otra con `"UNICORN"` guardado y otra sin el campo
- **Cuando** A usa `POST /transactions`, `PATCH /transactions/:id`, `GET /transactions` (listado e inicio) y `POST /recurring-incomes/generation`
- **Entonces** `category` trae exactamente `icon`, `id`, `isDefault`, `name`, `systemKey` y `type`, con `FOOD`, `TAG` y `TAG` respectivamente; un movimiento sin categoría sigue con `category` `null`

#### CA-RF52-17 — Reportes, presupuesto y recomendaciones no cambian

- **Dado** gastos en categorías con icono
- **Cuando** A consulta los reportes por categoría y la comparación, el resumen de presupuesto y las recomendaciones
- **Entonces** ninguna entrada trae `icon`; el cliente lo cruza por `categoryId` (las pruebas de forma exacta que ya existen lo cubren)

### Datos que ya existen y sembrado

#### CA-RF52-18 — Una base nueva se siembra con icono

- **Dado** una base sin categorías generales
- **Cuando** la aplicación arranca
- **Entonces** las siete generales quedan con el icono de la tabla de D2

#### CA-RF52-19 — El arranque completa las generales sin icono

- **Dado** las siete generales ya existentes sin el campo `icon`, una de ellas renombrada por el administrador
- **Cuando** la aplicación arranca
- **Entonces** cada una queda con el icono de su `systemKey` (no de su nombre); no se crea ninguna ni cambia ningún otro campo

#### CA-RF52-20 — El arranque no pisa lo que ya tiene el campo

- **Dado** una general `FOOD` con `icon` `PET` puesto por el administrador, otra con `null` y otra con `"UNICORN"`, junto a otras sin el campo
- **Cuando** la aplicación arranca
- **Entonces** esas tres conservan su valor y las que no tenían el campo quedan completadas (D6)

#### CA-RF52-21 — El arranque no escribe en lo demás

- **Dado** categorías propias sin icono (de A y de B) y una general sin `systemKey` o con uno desconocido, sin icono
- **Cuando** la aplicación arranca
- **Entonces** ninguna de ellas cambia

#### CA-RF52-22 — Repetir el arranque no cambia nada

- **Dado** una base ya completada, en la que luego el administrador cambió el icono de una general
- **Cuando** la aplicación arranca otra vez
- **Entonces** no cambia ningún documento ni se crea ninguno

### Esquema y documentación

#### CA-RF52-23 — El esquema valida la lista

- **Dado** el esquema de `Category`
- **Cuando** se valida un documento nuevo
- **Entonces** sin `icon` queda `TAG`, cada clave de la lista es válida y una fuera de la lista se rechaza

#### CA-RF52-24 — Swagger

- **Dado** el documento generado de la API
- **Cuando** se revisan las categorías y los movimientos
- **Entonces** `icon` aparece con descripción, ejemplo y las quince claves: opcional en el cuerpo del alta y de la edición (donde `name` también es opcional), obligatorio y no nulo en las respuestas de categorías y en la categoría dentro de un movimiento

## Criterios anteriores que este cambio enmienda

Aprobar este archivo aprueba estas enmiendas; el resto de cada criterio queda igual.

| Criterio | Qué cambia |
|---|---|
| CA-RF10-01, CA-RF10-08, CA-RF50-01 | la categoría trae además `icon` |
| CA-RF10-06 | en el alta, `icon` pasa a ser un campo admitido |
| CA-RF50-11 y las pruebas de movimientos e ingresos recurrentes que comparan `category` completa | la categoría dentro de un movimiento trae además `icon` |
| CA-RF10-13 | el esquema gana `icon` (lista cerrada, por defecto `TAG`) |
| CA-RF11-01 a CA-RF11-06 | `PATCH` deja de ser solo «renombrar»: admite `name`, `icon` o ambos |
| CA-RF12-08 | si ya hay generales no se siembra ninguna, pero sí se completa el `icon` de las que no tengan el campo |
