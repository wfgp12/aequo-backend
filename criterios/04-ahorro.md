# Criterios de aceptación — 4. Ahorro

> Identificadores en inglés desde el 2026-12-08 (ADR-0019, `coordinacion/contratos/glosario-ingles.md`): rutas, campos, enumeraciones, códigos, el header `X-Time-Zone` y los nombres de clases y métodos. Los `message` de validación siguen en español y empiezan por el nombre del campo en inglés (`from no puede ser posterior a to`); los textos de las recomendaciones y los nombres de las categorías del sistema también. Los valores del parámetro `type` de la comparación conservan el estilo en minúsculas (`balance`, `income-expenses`, `category`).

Estado: Aprobado (2026-11-04)

## Paquete 4.1.1 — Modelar entidad Meta de ahorro (RF-21)

### Alcance

Entra **solo la entidad** (esquema Mongoose) de la meta de ahorro. El CRUD, los endpoints, el ajuste de una meta existente (CU-10, flujo 2a), el cálculo del monto disponible (RF-22) y el del ahorro acumulado (RF-23) son de los paquetes siguientes y **no** se cubren aquí. Los criterios describen lo que el modelo acepta, lo que rechaza con error de validación y las restricciones de unicidad que declara, de modo que se puedan probar sin endpoints (`validateSync()` sobre un modelo creado con el esquema y lectura de `schema.indexes()`, igual que `src/transactions/transaccion.schema.spec.ts` y `src/usuarios/usuario.schema.spec.ts`; el repo no tiene una base en memoria con índices reales, así que la unicidad se verifica por el índice declarado).

### Fuentes

- RF-21 (Especificación de Requisitos): «definir una meta de ahorro mensual, ya sea como porcentaje de sus ingresos o como monto fijo».
- CU-10 y modelo lógico de `savinggoals` (Documento de Diseño Técnico v2.0): campos `userId` (FK, index), `goalType: GoalType`, `targetValue: Number`, `period: Date` (index), `actualSavings: Number`; enumeración `GoalType` = `PERCENTAGE`, `FIXED_AMOUNT`. CU-10 dice que el porcentaje es «del ingreso propio» y que si ya existe una meta del periodo se ajusta «en vez de duplicarla».
- `CLAUDE.md` sección 5: `savinggoals` es una instancia **mensual** (un documento por periodo con su `actualSavings`); el acumulado se calcula, no se almacena; el campo del usuario se llama exactamente `userId`; `GoalType` es una enumeración cerrada validada en el esquema; relaciones por referencia (ADR-001). El ingreso propio excluye `BORROWED_MONEY` (ADR-014), pero esa base la usa el cálculo del disponible (RF-22), no el esquema.

### Contrato de nombres (aprobado)

- Enumeración `GoalType` con exactamente los valores `PERCENTAGE` y `FIXED_AMOUNT`, en `src/savings/goal-ahorro.enums.ts`.
- Esquema `SavingGoalSchema` y entidad `SavingGoal`, en `src/savings/goal-ahorro.schema.ts`; colección `savinggoals`.

### Discrepancia detectada con el tablero de Notion

El tablero de Notion resume este paquete como «meta con monto objetivo y plazo». Eso **no** coincide con RF-21 ni con el diseño v2.0: la meta es **mensual** (el plazo es el propio mes, el `period`, no una fecha límite) y se define como **porcentaje del ingreso propio o monto fijo**, no como un único monto a alcanzar. El nombre `targetValue` del modelo lógico probablemente originó la lectura de «monto objetivo». Estos criterios siguen RF-21 y el diseño; conviene corregir el texto del tablero.

### Decisiones aprobadas por el desarrollador (2026-11-04)

1. Rutas del esquema y de la enumeración: las del contrato de nombres.
2. El esquema lleva `createdAt` y `updatedAt` (`timestamps`).
3. `targetValue` = 0 se rechaza para ambos tipos.
4. Porcentaje: número de 0 a 100 (20 = 20 %), mayor que 0 y hasta 100 inclusive.
5. Un monto fijo mayor que el ingreso propio del mes lo acepta el modelo; lo trata el cálculo del disponible (RF-22).
6. `period` se normaliza al primer día del mes a las 00:00 UTC; se aceptan periodos futuros y antiguos.
7. `actualSavings` es opcional y vale 0 por defecto.
8. `actualSavings` negativo se acepta.

---

## RF-21 — Meta de ahorro mensual (porcentaje o monto fijo)

### Forma del documento

#### CA-RF21-01 — Una meta de porcentaje válida se acepta

- **Dado** un `userId` válido
- **Cuando** se crea una meta con `goalType` `PERCENTAGE`, `targetValue` 20, `period` `2026-11-01` (UTC) y sin `actualSavings`
- **Entonces** la validación no reporta errores y el documento conserva esos valores

#### CA-RF21-02 — Una meta de monto fijo válida se acepta

- **Dado** un `userId` válido
- **Cuando** se crea una meta con `goalType` `FIXED_AMOUNT`, `targetValue` 300000, `period` `2026-11-01` (UTC)
- **Entonces** la validación no reporta errores y el documento conserva esos valores

#### CA-RF21-03 — El documento guarda solo los campos del modelo

- **Dado** el esquema de la meta de ahorro
- **Cuando** se listan sus campos
- **Entonces** son exactamente `userId`, `goalType`, `targetValue`, `period` y `actualSavings` (más `_id`, `__v`, `createdAt` y `updatedAt`); **no** existe ningún campo de acumulado ni de plazo o fecha límite, porque el acumulado se calcula sumando el `actualSavings` de cada periodo (CLAUDE.md sección 5) y la meta es mensual

#### CA-RF21-04 — La colección se llama `savinggoals` y registra fechas de creación y modificación

- **Dado** el esquema de la meta de ahorro
- **Cuando** se leen sus opciones
- **Entonces** la colección es `savinggoals` y `timestamps` está activo

### Usuario dueño

#### CA-RF21-05 — `userId` es una referencia a usuario (ObjectId), llamada exactamente así

- **Dado** el esquema de la meta de ahorro
- **Cuando** se inspecciona el campo `userId`
- **Entonces** es de tipo `ObjectId` con referencia a `User` (ADR-001: sin documentos embebidos) y se llama exactamente `userId`, de modo que `AuthService.eliminarCuenta()` encuentre y borre sola esta colección (RF-04)

#### CA-RF21-06 — Sin `userId` la meta se rechaza

- **Dado** una meta con todos los demás campos válidos
- **Cuando** no trae `userId` (ausente o `null`)
- **Entonces** la validación falla con error en `userId` (a diferencia de `Category`, aquí no hay metas del sistema: siempre pertenece a un usuario)

#### CA-RF21-07 — Un `userId` que no es un id se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** `userId` es el texto `no-es-un-id`
- **Entonces** la validación falla con error solo en `userId`

### Tipo de meta (enumeración cerrada)

#### CA-RF21-08 — Se aceptan los dos valores de `GoalType`

- **Dado** una meta con los demás campos válidos
- **Cuando** `goalType` es `PERCENTAGE` y, en otra meta, `FIXED_AMOUNT` (con un `targetValue` compatible con cada tipo)
- **Entonces** ambas pasan la validación, y la enumeración `GoalType` tiene exactamente esos dos valores

#### CA-RF21-09 — Un tipo fuera de la enumeración se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** `goalType` es `OBJETIVO`, o `percentage` en minúsculas, o un texto vacío
- **Entonces** la validación falla con error solo en `goalType` (la enumeración es cerrada y distingue mayúsculas)

#### CA-RF21-10 — Sin tipo de meta se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** no trae `goalType`
- **Entonces** la validación falla con error en `goalType`

### Valor de la meta

#### CA-RF21-11 — Sin valor objetivo se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** no trae `targetValue` (ausente o `null`)
- **Entonces** la validación falla con error en `targetValue`

#### CA-RF21-12 — Un valor que no es número se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** `targetValue` es el texto `veinte`
- **Entonces** la validación falla con error en `targetValue`

#### CA-RF21-13 — Un valor negativo se rechaza, sea cual sea el tipo

- **Dado** una meta con los demás campos válidos
- **Cuando** `targetValue` es −1 con `goalType` `PERCENTAGE`, y −50000 con `goalType` `FIXED_AMOUNT`
- **Entonces** ambas fallan con error en `targetValue`

#### CA-RF21-14 — Un valor en cero se rechaza, sea cual sea el tipo

- **Dado** una meta con los demás campos válidos
- **Cuando** `targetValue` es 0 con `goalType` `PERCENTAGE`, y 0 con `goalType` `FIXED_AMOUNT`
- **Entonces** ambas fallan con error en `targetValue` (una meta de 0 % o de $0 equivale a no tener meta; igual que `Transaction.amount`, debe ser mayor que cero)

#### CA-RF21-15 — Un porcentaje dentro de (0, 100] se acepta; uno fuera del rango se rechaza

- **Dado** una meta `PERCENTAGE` con los demás campos válidos
- **Cuando** `targetValue` es 0,5, 12,5, 20 o 100, y en otras metas 100,01 o 150
- **Entonces** los primeros pasan la validación y los segundos fallan con error en `targetValue` (el porcentaje se guarda como número de 0 a 100: 20 significa 20 %, no 0,20; admite decimales; no se puede ahorrar más del 100 % del ingreso propio)

#### CA-RF21-16 — Un monto fijo positivo se acepta, sin tope superior en el modelo

- **Dado** una meta `FIXED_AMOUNT` con los demás campos válidos
- **Cuando** `targetValue` es 1, 300000, 1500000,50 o 999999999
- **Entonces** todas pasan la validación (el valor es en pesos colombianos y admite decimales; el esquema no conoce los ingresos, así que no compara el monto con ellos: eso lo trata el cálculo del disponible, RF-22)

### Periodo mensual

#### CA-RF21-17 — Sin periodo se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** no trae `period` (ausente o `null`)
- **Entonces** la validación falla con error en `period`

#### CA-RF21-18 — Un periodo que no es una fecha se rechaza

- **Dado** una meta con los demás campos válidos
- **Cuando** `period` es el texto `noviembre` o `2026-13-45`
- **Entonces** la validación falla con error solo en `period`

#### CA-RF21-19 — El primer día del mes a las 00:00 UTC se conserva tal cual

- **Dado** una meta con los demás campos válidos
- **Cuando** `period` es `2026-11-01T00:00:00Z`, y en otra meta `2026-02-01T00:00:00Z`
- **Entonces** ambas pasan la validación y `period` conserva exactamente esa fecha

#### CA-RF21-20 — Una fecha a mitad de mes se normaliza al primer día del mes a las 00:00 UTC

- **Dado** una meta con los demás campos válidos
- **Cuando** `period` es `2026-11-15T18:30:00Z`, o el último instante del mes `2026-11-30T23:59:59Z`, o el último instante del año `2026-12-31T23:59:59Z`
- **Entonces** el documento guarda `2026-11-01T00:00:00Z`, `2026-11-01T00:00:00Z` y `2026-12-01T00:00:00Z` respectivamente (el mes se calcula en UTC y el año no cambia), de modo que dos metas del mismo mes siempre chocan en el índice único de CA-RF21-22

#### CA-RF21-21 — Se aceptan periodos futuros y antiguos

- **Dado** una meta con los demás campos válidos
- **Cuando** `period` es `2035-06-01T00:00:00Z` o `2015-01-01T00:00:00Z`
- **Entonces** ambas pasan la validación (el modelo no limita el rango de fechas)

### Unicidad: una meta por usuario y periodo (CU-10, flujo 2a)

#### CA-RF21-22 — El esquema impide dos metas del mismo usuario en el mismo periodo

- **Dado** el esquema de la meta de ahorro
- **Cuando** se leen sus índices (`schema.indexes()`)
- **Entonces** existe un índice **único** sobre la combinación `userId` + `period` (en ese orden), de modo que un segundo documento con el mismo usuario y el mismo periodo sería rechazado por la base con error de clave duplicada; el flujo de CU-10 2a («ajustarla en vez de duplicarla») lo resuelve el servicio de 4.1.2 sobre esa restricción

#### CA-RF21-23 — La unicidad es por usuario y por periodo, no global

- **Dado** el índice único de CA-RF21-22
- **Cuando** se inspeccionan los índices únicos del esquema
- **Entonces** el único índice único es el de `userId` + `period`: no hay uno solo en `userId` (un usuario puede tener una meta por cada mes) ni solo en `period` (usuarios distintos pueden tener meta el mismo mes), y no incluye `goalType` (así un usuario no puede tener a la vez una meta de porcentaje y otra de monto fijo en el mismo mes)

### Ahorro real del periodo

#### CA-RF21-24 — `actualSavings` es numérico y no acepta texto

- **Dado** una meta con los demás campos válidos
- **Cuando** `actualSavings` es 150000 (aceptado) y, en otra meta, el texto `mucho` (rechazado)
- **Entonces** la primera pasa la validación y conserva el valor, y la segunda falla con error solo en `actualSavings`

#### CA-RF21-25 — `actualSavings` es opcional y vale 0 al crear la meta

- **Dado** una meta creada sin indicar `actualSavings`
- **Cuando** se lee el documento
- **Entonces** `actualSavings` vale 0 y la validación no reporta errores (la meta se define al inicio del mes, cuando todavía no hay ahorro real; el cálculo de RF-23 lo actualiza después)

#### CA-RF21-26 — `actualSavings` negativo se acepta

- **Dado** una meta con los demás campos válidos
- **Cuando** `actualSavings` es −25000
- **Entonces** pasa la validación y conserva el valor (RF-23 lo define como la diferencia entre lo presupuestado y lo gastado, que da negativo cuando se gasta más de lo presupuestado; el acumulado debe poder restarlo)

### Periodo inválido (agregado en refuerzo)

#### CA-RF21-27 — El error de un periodo inválido muestra el valor que se envió

> Agregado en refuerzo

- **Dado** una meta con los demás campos válidos
- **Cuando** `period` es el texto `noviembre` o `2026-13-45`
- **Entonces** el error de `period` (CA-RF21-18) menciona el texto tal como se envió, no una fecha inválida ya transformada, para que el mensaje de error que ve el cliente le diga qué valor fue el que no se pudo interpretar

---

## Paquete 4.1.2 — Implementar CRUD de metas (backend) (RF-21)

Estado: Aprobado (2026-11-05)

### Alcance

Entran los endpoints para **crear, listar, consultar, editar y eliminar** las metas de ahorro mensuales del usuario (criterio de la EDT: «el usuario puede crear, consultar, editar y eliminar sus metas»). **No** entran el monto disponible (RF-22), el ahorro acumulado ni las recomendaciones: la API de este paquete no calcula nada, solo guarda y devuelve la meta. `actualSavings` se acepta por la API (D4); cuando RF-23 lo calcule habrá que revisar este contrato. La forma del documento (tipos, rangos, normalización del periodo, índice único) ya está cubierta por CA-RF21-01..27; aquí se verifica cómo la expone la API.

### Fuentes

- RF-21 y CU-10 (flujo principal: «define la meta del mes como porcentaje del ingreso propio o como monto fijo… guarda la meta asociada al periodo»; flujo 2a: «ya existe una meta para el periodo: el sistema permite ajustarla en vez de duplicarla»). Ni RF-21 ni CU-10 definen rutas, filtros, edición de campos concretos ni qué pasa al eliminar; lo que no estaba definido se resolvió con el desarrollador en las decisiones D1 a D9 de abajo.
- Convenciones del repo (`src/transactions`, `src/categories`, `src/reports`): `userId` siempre sale del JWT; un recurso inexistente o de otro usuario responde `404` con el mismo mensaje (nunca `403`); un id mal formado responde `400` (`IsMongoId`); `ValidationPipe` estricto (campo no declarado → `400`; `message` es un arreglo con un texto por problema que empieza por el nombre del campo); el cuerpo de error usa los esquemas de `src/common/dto/error-respuesta.dto.ts`; el `POST` que crea datos lleva `@Idempotente()`; el mes se escribe `YYYY-MM` (parámetro `month` de reportes).
- `CLAUDE.md`: `savinggoals` es una instancia mensual; el campo del usuario se llama `userId`.

### Contrato propuesto (lo consumirá el frontend en 4.1.3)

Todas las rutas requieren `Authorization: Bearer <accessToken>`. Base: `/savings/goals` (D1).

| Operación | Ruta | Cuerpo / query | Éxito |
|---|---|---|---|
| Crear | `POST /savings/goals` | `{ goalType, targetValue, period, actualSavings? }` | `201` + meta |
| Listar | `GET /savings/goals?from=YYYY-MM&to=YYYY-MM` | filtros opcionales | `200` + `{ items: [goal…] }` |
| Consultar | `GET /savings/goals/:id` | — | `200` + meta |
| Editar | `PATCH /savings/goals/:id` | `{ goalType?, targetValue?, period?, actualSavings? }`, al menos uno; si va `goalType`, va `targetValue` (D6) | `200` + meta |
| Eliminar | `DELETE /savings/goals/:id` | — | `204` sin cuerpo (`409` si la meta tiene `actualSavings` distinto de 0) |

La **meta** que devuelven todas las operaciones tiene exactamente estos campos (no trae `userId`, `_id` ni `__v`):

```json
{
  "id": "66a0b3c4d5e6f70012ab34cd",
  "goalType": "PERCENTAGE",
  "targetValue": 20,
  "period": "2026-11",
  "actualSavings": 0,
  "createdAt": "2026-11-01T15:30:00.000Z",
  "updatedAt": "2026-11-01T15:30:00.000Z"
}
```

`period` se devuelve siempre como `YYYY-MM` (el día 1 UTC del documento); `targetValue` y `actualSavings` son números; `createdAt` y `updatedAt` son ISO 8601 en UTC (de `createdAt` y `updatedAt`).

### Decisiones (D1 a D9 aprobadas por el desarrollador, 2026-11-05)

- **D1 — Ruta.** Aprobada: `/savings/goals` (`POST`, `GET`, `GET /:id`, `PATCH /:id`, `DELETE /:id`).
- **D2 — Formato de `period` en la API.** Aprobada: la entrada acepta `YYYY-MM` o una fecha de calendario real `YYYY-MM-DD` (cualquier día del mes, se normaliza al mes); la salida es siempre `YYYY-MM`.
- **D3 — Filtros del listado.** Aprobada: `from` y `to` opcionales en `YYYY-MM`, ambos incluidos, combinables o por separado; sin paginación (hay a lo sumo una meta por mes).
- **D4 — `actualSavings` por API.** Aprobada: `actualSavings` **sí** se acepta por la API, opcional, al crear (`POST`) y al editar (`PATCH`). Es un número con las reglas del esquema (vale 0 si no se envía, negativos permitidos); un valor no numérico responde `400`. Se devuelve siempre en la respuesta. Nota: RF-23 dice que el ahorro real se calcula; cuando se implemente ese cálculo habrá que revisar este contrato (el desarrollador asume esta decisión).
- **D5 — Campos editables.** Aprobada: con `PATCH` se editan `goalType`, `targetValue`, `period` y `actualSavings`. `period` acepta los mismos formatos que al crear (D2) y se normaliza al mes; si el nuevo mes ya tiene otra meta del mismo usuario responde `409` con el mensaje de duplicado de D9; mover una meta a su propio mes actual no es conflicto. Sigue D6 (si va `goalType`, va `targetValue`).
- **D6 — Cambiar el tipo en la edición.** Aprobada: al editar con `PATCH`, si el cuerpo trae `goalType`, `targetValue` es **obligatorio en el mismo cuerpo** (porcentaje y monto no son comparables, igual que `PATCH /transactions/:id` exige `categoryId` al cambiar el tipo); si falta, `400` con un texto que empieza por `targetValue` y dice que debe enviarse junto con `goalType`. Enviar solo `targetValue` sigue siendo válido y se revalida contra el `goalType` guardado (tope de 100 si es `PERCENTAGE`).
- **D7 — Meses pasados.** Aprobada: se pueden crear, editar y eliminar metas de cualquier mes, pasado o futuro (coherente con CA-RF21-21).
- **D8 — Eliminar una meta con ahorro registrado.** Aprobada: `DELETE` de una meta con `actualSavings` distinto de 0 responde `409` y no la elimina; con `actualSavings` 0 responde `204`.
- **D9 — Mensajes de error.** Aprobada: `404` con `Meta de ahorro no encontrada`; `409` por mes duplicado (al crear o al mover con `PATCH`) con `Ya existe una meta de ahorro para ese mes`; `409` al eliminar con ahorro con `No se puede eliminar una meta que ya tiene ahorro registrado` (`error` y `statusCode` según el formato estándar).

### Crear (`POST /savings/goals`)

#### CA-RF21-28 — Crear una meta de porcentaje

- **Dado** un usuario con sesión y sin metas
- **Cuando** envía `POST /savings/goals` con `{ "goalType": "PERCENTAGE", "targetValue": 20, "period": "2026-11" }`
- **Entonces** responde `201` con la meta en la forma del contrato: `goalType` `PERCENTAGE`, `targetValue` 20, `period` `"2026-11"`, `actualSavings` 0, un `id` y las fechas `createdAt` y `updatedAt`, sin `userId`; y existe en la base un único documento con `userId` del usuario y `period` `2026-11-01T00:00:00Z`

#### CA-RF21-29 — Crear una meta de monto fijo

- **Dado** un usuario con sesión y sin metas
- **Cuando** envía `{ "goalType": "FIXED_AMOUNT", "targetValue": 1500000.5, "period": "2026-12" }`
- **Entonces** responde `201` con `targetValue` 1500000,5 (sin redondear: RNF-11) y `period` `"2026-12"`

#### CA-RF21-30 — El periodo puede escribirse como fecha completa y se normaliza al mes

- **Dado** un usuario con sesión
- **Cuando** crea una meta con `period` `2026-11-15`, otra con `2026-12-31` y otra con `2028-02-29` (bisiesto)
- **Entonces** las tres responden `201` y devuelven `period` `"2026-11"`, `"2026-12"` y `"2028-02"`, y en la base quedan con el día 1 a las 00:00 UTC

> Decisión D2 aprobada.

#### CA-RF21-31 — Un periodo mal escrito se rechaza

- **Dado** un usuario con sesión
- **Cuando** envía `period` `noviembre`, `2026-13`, `2026-00`, `2026-1`, `202611`, `2026-02-30`, `2027-02-29` (2027 no es bisiesto) o una fecha con hora como `2026-11-15T10:00:00Z`
- **Entonces** responde `400` con `message` (arreglo) cuyo texto empieza por `period`, y no se guarda nada

#### CA-RF21-32 — Faltan campos obligatorios

- **Dado** un usuario con sesión
- **Cuando** envía el cuerpo sin `goalType`, o sin `targetValue`, o sin `period`, o `{}`, o con alguno en `null`
- **Entonces** responde `400` con un texto por cada campo faltante que empieza por el nombre del campo, y no se guarda nada

#### CA-RF21-33 — Tipo de meta fuera de la enumeración

- **Dado** un usuario con sesión
- **Cuando** envía `goalType` `OBJETIVO`, `percentage` o un texto vacío
- **Entonces** responde `400` con un texto que empieza por `goalType`, y no se guarda nada

#### CA-RF21-34 — Valor objetivo que no es un número positivo

- **Dado** un usuario con sesión
- **Cuando** envía `targetValue` 0, −5, `"veinte"` o el texto numérico `"20"` (con `goalType` `PERCENTAGE` y `FIXED_AMOUNT`)
- **Entonces** responde `400` con un texto que empieza por `targetValue`, y no se guarda nada (el JSON debe enviar un número, no un texto)

#### CA-RF21-35 — Límites del porcentaje y monto fijo sin tope

- **Dado** un usuario con sesión
- **Cuando** crea metas `PERCENTAGE` con `targetValue` 0,5 y 100 (en meses distintos), y otras con 100,01 y 150
- **Entonces** las dos primeras responden `201` y las otras dos `400` con un texto que empieza por `targetValue` que dice que un porcentaje no pasa de 100; una meta `FIXED_AMOUNT` de 999999999 responde `201`

#### CA-RF21-36 — Campos no declarados se rechazan

- **Dado** un usuario con sesión
- **Cuando** el cuerpo incluye además `userId`, `id`, `createdAt`, `updatedAt` o cualquier otro campo
- **Entonces** responde `400` con un texto por el campo sobrante y no se guarda nada (la meta siempre es del usuario del JWT)

#### CA-RF21-37 — Ya existe una meta para ese mes: 409

- **Dado** un usuario con una meta `PERCENTAGE` de 20 para `2026-11`
- **Cuando** envía otra meta para `2026-11` (del mismo tipo, de otro tipo, o con `period` `2026-11-20`)
- **Entonces** responde `409` con el mensaje de D9 y la meta original queda intacta (mismo `targetValue`, mismo `goalType`); la base sigue teniendo un solo documento de ese mes (CU-10 2a: el cliente la ajusta con `PATCH` en vez de duplicarla)

#### CA-RF21-38 — La unicidad es por usuario y por mes

- **Dado** el usuario A con meta para `2026-11`
- **Cuando** el usuario B crea una meta para `2026-11`, y A crea otra para `2026-12`
- **Entonces** ambas responden `201`

#### CA-RF21-39 — Dos peticiones simultáneas para el mismo mes: una gana, la otra 409

- **Dado** un usuario sin meta para `2026-11`
- **Cuando** envía a la vez dos `POST` con claves de idempotencia distintas para ese mes
- **Entonces** una responde `201` y la otra `409` (nunca `500`), y queda un solo documento

#### CA-RF21-40 — Una repetición con la misma clave de idempotencia no crea otra meta

- **Dado** un usuario que envía `POST /savings/goals` con header `Idempotency-Key` y obtiene `201`
- **Cuando** repite la misma petición con la misma clave
- **Entonces** recibe la misma respuesta `201` (mismo `id`) con el header `Idempotent-Replayed: true` y no hay un segundo documento ni un `409`

#### CA-RF21-41 — La misma clave con una petición distinta se rechaza

- **Dado** una clave de idempotencia ya usada con `{ PERCENTAGE, 20, 2026-11 }`
- **Cuando** se envía con la misma clave `{ PERCENTAGE, 30, 2026-11 }`
- **Entonces** responde `422` y la meta no cambia

#### CA-RF21-66 — Crear con `actualSavings` opcional

- **Dado** un usuario con sesión
- **Cuando** crea metas en meses distintos con `actualSavings` 150000, −25000, 0 y sin el campo
- **Entonces** las cuatro responden `201` y devuelven `actualSavings` 150000, −25000, 0 y 0 respectivamente (el valor guardado en la base es igual al devuelto)

> Decisión D4 aprobada.

#### CA-RF21-67 — Un `actualSavings` que no es número se rechaza al crear

- **Dado** un usuario con sesión
- **Cuando** crea una meta (por lo demás válida) con `actualSavings` `"mucho"`, el texto numérico `"150000"`, `null` o `true`
- **Entonces** responde `400` con un texto que empieza por `actualSavings` y no se guarda nada

### Listar (`GET /savings/goals`)

#### CA-RF21-42 — Lista solo las metas del usuario, de la más reciente a la más antigua

- **Dado** el usuario A con metas de `2026-09`, `2026-11` y `2026-10` (creadas en ese orden) y el usuario B con una meta de `2026-11`
- **Cuando** A consulta `GET /savings/goals`
- **Entonces** responde `200` con `{ "items": [...] }` de exactamente tres metas en la forma del contrato, ordenadas por `period` descendente (`2026-11`, `2026-10`, `2026-09`), sin la de B; sin paginación ni cursor

> Decisión D3 aprobada (sin paginación).

#### CA-RF21-43 — Sin metas, la lista es vacía

- **Dado** un usuario sin metas
- **Cuando** consulta `GET /savings/goals`
- **Entonces** responde `200` con `{ "items": [] }` (no `404`)

#### CA-RF21-44 — Filtrar por rango de meses, extremos incluidos

- **Dado** un usuario con metas de `2026-08` a `2026-12`, una por mes
- **Cuando** consulta con `from=2026-09&to=2026-11`, y luego solo `from=2026-11`, y luego solo `to=2026-09`
- **Entonces** devuelve respectivamente los meses 11, 10, 09; 12, 11; y 09, 08 (descendente, extremos incluidos)

> Decisión D3 aprobada.

#### CA-RF21-45 — Filtros inválidos

- **Dado** un usuario con sesión
- **Cuando** envía `from=2026-13`, `to=noviembre`, `from=2026-11-01` (con día), `from=2026-12&to=2026-11` (desde posterior a hasta) o un parámetro desconocido como `type=PERCENTAGE`
- **Entonces** responde `400` con `message` (arreglo)

> Decisión D3 aprobada.

### Consultar una meta (`GET /savings/goals/:id`)

#### CA-RF21-46 — Consultar una meta propia

- **Dado** una meta del usuario
- **Cuando** consulta `GET /savings/goals/<id>`
- **Entonces** responde `200` con exactamente la meta en la forma del contrato

#### CA-RF21-47 — Meta inexistente o de otro usuario: 404, no 403

- **Dado** un id válido que no existe, y otro id de una meta del usuario B
- **Cuando** el usuario A consulta cada uno
- **Entonces** ambos responden `404` con el mismo mensaje (D9), de modo que no se revela qué ids existen

#### CA-RF21-48 — Id mal formado: 400

- **Dado** un usuario con sesión
- **Cuando** consulta `GET /savings/goals/abc` (o edita o elimina con ese id)
- **Entonces** responde `400` con `message` (arreglo) que empieza por `id` (convención de `/transactions/:id` y `/categories/:id`)

### Editar (`PATCH /savings/goals/:id`)

#### CA-RF21-49 — Ajustar el valor de la meta del mes

- **Dado** una meta `PERCENTAGE` de 20 del usuario para `2026-11`
- **Cuando** envía `PATCH` con `{ "targetValue": 25 }`
- **Entonces** responde `200` con la meta completa: `targetValue` 25 y el resto igual (`id`, `goalType`, `period`, `actualSavings`, `createdAt`); `updatedAt` no es anterior a la de antes; la base refleja el cambio y no hay un segundo documento (CU-10 2a)

#### CA-RF21-50 — Cambiar el tipo y el valor a la vez

- **Dado** una meta `PERCENTAGE` de 20
- **Cuando** envía `{ "goalType": "FIXED_AMOUNT", "targetValue": 300000 }`
- **Entonces** responde `200` con `FIXED_AMOUNT` y 300000; y al revés, de `FIXED_AMOUNT` 300000 a `{ "goalType": "PERCENTAGE", "targetValue": 15 }` responde `200`

#### CA-RF21-51 — Solo el valor se revalida contra el tipo guardado

- **Dado** una meta `PERCENTAGE` de 20, y otra `FIXED_AMOUNT` de 300000
- **Cuando** se envía `{ "targetValue": 150 }` a la primera, y `{ "targetValue": 150 }` a la segunda
- **Entonces** la primera responde `400` (texto que empieza por `targetValue`, un porcentaje no pasa de 100) y no cambia; la segunda responde `200` con 150 (un monto fijo no tiene tope); también se acepta `{ "targetValue": 100 }` en la primera

#### CA-RF21-52 — Cambiar el tipo exige enviar también el valor

- **Dado** una meta `FIXED_AMOUNT` de 300000, y otra `PERCENTAGE` de 20
- **Cuando** se envía `{ "goalType": "PERCENTAGE" }` a la primera, y `{ "goalType": "FIXED_AMOUNT" }` a la segunda (sin `targetValue`)
- **Entonces** ambas responden `400` con un texto que empieza por `targetValue` y dice que debe enviarse junto con `goalType`, y ninguna cambia (D6)

#### CA-RF21-65 — Al cambiar el tipo, el valor enviado se valida contra el tipo nuevo

- **Dado** una meta `FIXED_AMOUNT` de 300000
- **Cuando** se envía `{ "goalType": "PERCENTAGE", "targetValue": 300000 }`, y en otra meta `PERCENTAGE` de 20 se envía `{ "goalType": "FIXED_AMOUNT", "targetValue": 150 }`
- **Entonces** el primero responde `400` (texto que empieza por `targetValue`, un porcentaje no pasa de 100) y la meta no cambia; el segundo responde `200` con `FIXED_AMOUNT` y 150

#### CA-RF21-53 — Valores inválidos en la edición

- **Dado** una meta del usuario
- **Cuando** envía `{ "targetValue": 0 }`, `{ "targetValue": -3 }`, `{ "targetValue": "20" }`, `{ "goalType": "OBJETIVO", "targetValue": 20 }` o `{ "targetValue": null }`
- **Entonces** responde `400` con un texto que empieza por el campo inválido y la meta no cambia

#### CA-RF21-54 — Cuerpo vacío

- **Dado** una meta del usuario
- **Cuando** envía `PATCH` con `{}`
- **Entonces** responde `400` y la meta no cambia (igual que en `PATCH /transactions/:id`: al menos un campo)

#### CA-RF21-55 — Campos no editables se rechazan

- **Dado** una meta del usuario
- **Cuando** el cuerpo incluye `userId`, `id`, `createdAt` o `updatedAt`, solos o junto a un campo válido
- **Entonces** responde `400` con un texto por el campo sobrante y la meta no cambia (ni siquiera el campo válido que viniera junto)

#### CA-RF21-56 — Repetir el mismo ajuste es inofensivo

- **Dado** una meta ya ajustada a `{ "targetValue": 25 }`
- **Cuando** se envía otra vez el mismo `PATCH`
- **Entonces** responde `200` con la misma meta (`PATCH` tolera repetirse, por eso no lleva `Idempotency-Key`)

#### CA-RF21-57 — Editar la meta de otro usuario o inexistente: 404

- **Dado** una meta del usuario B y un id válido que no existe
- **Cuando** el usuario A les envía un `PATCH` con un cuerpo válido (por ejemplo, un cambio de `targetValue` o de `period`)
- **Entonces** ambos responden `404` con el mismo mensaje y la meta de B no cambia

#### CA-RF21-68 — Editar el `actualSavings`

- **Dado** una meta del usuario con `actualSavings` 0
- **Cuando** envía `{ "actualSavings": 150000 }`, luego `{ "actualSavings": -25000 }` y luego `{ "actualSavings": 0 }`
- **Entonces** cada petición responde `200` con ese `actualSavings` y el resto de la meta igual; no exige `targetValue` (solo `goalType` lo exige, D6)

> Decisión D4 aprobada.

#### CA-RF21-69 — Un `actualSavings` que no es número se rechaza al editar

- **Dado** una meta del usuario
- **Cuando** envía `{ "actualSavings": "mucho" }`, `{ "actualSavings": "150000" }` o `{ "actualSavings": null }`
- **Entonces** responde `400` con un texto que empieza por `actualSavings` y la meta no cambia

#### CA-RF21-70 — Mover la meta a un mes libre

- **Dado** una meta del usuario para `2026-11`, sin otra para `2027-01`
- **Cuando** envía `{ "period": "2027-01" }` (y, en otra meta, `{ "period": "2027-03-20" }`)
- **Entonces** responde `200` con `period` `"2027-01"` (y `"2027-03"` en la otra, normalizado al mes); el resto de la meta no cambia; no exige `targetValue`; en la base sigue habiendo un solo documento (el mismo `id`) y el mes `2026-11` queda libre, de modo que el usuario puede crear otra meta para él (`201`)

> Decisiones D2 y D5 aprobadas.

#### CA-RF21-71 — Mover la meta a un mes que ya tiene otra: 409

- **Dado** un usuario con metas para `2026-11` y `2026-12`
- **Cuando** envía a la de `2026-11` `{ "period": "2026-12" }` (o `"2026-12-15"`), solo o junto a otros campos válidos como `{ "period": "2026-12", "targetValue": 40 }`
- **Entonces** responde `409` con el mensaje de duplicado de D9 y ninguna de las dos metas cambia (ni siquiera el campo válido que viniera junto)

#### CA-RF21-72 — Mover una meta a su propio mes no es conflicto

- **Dado** una meta del usuario para `2026-11`
- **Cuando** envía `{ "period": "2026-11" }` y luego `{ "period": "2026-11-25" }`
- **Entonces** ambas responden `200` con `period` `"2026-11"` y la meta intacta

#### CA-RF21-73 — El mes ocupado por otro usuario no estorba

- **Dado** el usuario A con meta para `2026-11` y el usuario B con meta para `2027-01`
- **Cuando** A envía `{ "period": "2027-01" }` a su meta
- **Entonces** responde `200` con `period` `"2027-01"` y la meta de B no cambia

#### CA-RF21-74 — Periodo inválido al editar

- **Dado** una meta del usuario
- **Cuando** envía `period` `noviembre`, `2026-13`, `2026-1`, `2027-02-29`, `2026-11-15T10:00:00Z` o `null`
- **Entonces** responde `400` con un texto que empieza por `period` y la meta no cambia

#### CA-RF21-75 — Dos movimientos simultáneos al mismo mes: uno gana, el otro 409

- **Dado** un usuario con metas para `2026-11` y `2026-12`, y sin meta para `2027-01`
- **Cuando** envía a la vez dos `PATCH`, uno a cada meta, con `{ "period": "2027-01" }`
- **Entonces** uno responde `200` y el otro `409` (nunca `500`), y queda una sola meta en `2027-01`; lo mismo si compite un `PATCH` de mover contra un `POST` de crear para ese mes (el índice único `{userId, period}` es la barrera)

### Eliminar (`DELETE /savings/goals/:id`)

#### CA-RF21-58 — Eliminar una meta propia sin ahorro registrado

- **Dado** una meta del usuario con `actualSavings` 0
- **Cuando** envía `DELETE /savings/goals/<id>`
- **Entonces** responde `204` sin cuerpo, el documento ya no existe en la base y deja de aparecer en la lista y en `GET /savings/goals/<id>` (`404`)

#### CA-RF21-59 — Eliminar de nuevo responde 404

- **Dado** una meta ya eliminada
- **Cuando** se repite el `DELETE`
- **Entonces** responde `404`

#### CA-RF21-60 — Tras eliminar se puede volver a definir la meta de ese mes

- **Dado** una meta eliminada del mes `2026-11`
- **Cuando** el usuario crea otra meta para `2026-11`
- **Entonces** responde `201` (el índice único ya no choca)

#### CA-RF21-61 — Eliminar la meta de otro usuario o inexistente: 404

- **Dado** una meta del usuario B (incluso con `actualSavings` distinto de 0) y un id válido que no existe
- **Cuando** el usuario A envía `DELETE` a cada una
- **Entonces** ambas responden `404` con el mismo mensaje (nunca `409`, que revelaría que la meta existe) y la meta de B sigue existiendo

#### CA-RF21-62 — Las metas de meses pasados se pueden editar y eliminar

- **Dado** una meta del usuario con `actualSavings` 0 para un mes anterior al actual (`2026-01`)
- **Cuando** envía `PATCH` con `{ "targetValue": 30 }` y luego `DELETE`
- **Entonces** el `PATCH` responde `200` y el `DELETE` responde `204` (el mes pasado no restringe nada; sí lo hace el ahorro registrado, CA-RF21-76)

> Decisión D7 aprobada.

#### CA-RF21-76 — No se elimina una meta que ya tiene ahorro registrado

- **Dado** una meta del usuario con `actualSavings` 150000, y otra con `actualSavings` −25000
- **Cuando** envía `DELETE` a cada una
- **Entonces** ambas responden `409` con el mensaje de ahorro registrado de D9, siguen existiendo y `GET` las devuelve intactas; si el usuario edita una con `{ "actualSavings": 0 }`, un nuevo `DELETE` responde `204`

> Decisión D8 aprobada.

### Sesión y datos del usuario

#### CA-RF21-63 — Sin sesión válida, ninguna operación se ejecuta

- **Dado** una meta existente
- **Cuando** se llama a cada una de las cinco rutas sin el header `Authorization`, con un token inválido, o con uno vencido
- **Entonces** todas responden `401` y no se crea, cambia ni elimina nada

#### CA-RF21-64 — Al eliminar la cuenta se borran sus metas

- **Dado** un usuario con metas (alguna con `actualSavings` distinto de 0) y otro usuario con metas
- **Cuando** el primero elimina su cuenta (RF-04)
- **Entonces** no queda ninguna meta con su `userId`, también las que tenían ahorro registrado (el `409` de D8 no aplica a la eliminación de la cuenta), y las del otro usuario siguen intactas

### Documentación Swagger

`src/common/swagger.spec.ts` descubre todos los controladores y fallará si alguna de las cinco rutas o de los DTO (de entrada y de salida) del paquete no tiene etiqueta, resumen, descripción detallada, respuestas de error (400, 401, 404, 409, 500 según apliquen) y `description` + `example` en cada propiedad; además, el `POST` que responde `201` debe documentar el header `Idempotency-Key`. No es una prueba de este paquete, pero su cumplimiento forma parte de darlo por terminado. Los criterios CA-RF21-28..76 fijan los códigos de error que deben documentarse.

---

## Paquete 4.3.1 — Implementar cálculo de progreso hacia meta (TDD) (RF-22, RF-23)

Estado: Aprobado (2026-11-11)

### Alcance

Entra el **cálculo** del monto disponible del mes (RF-22), del porcentaje de avance hacia la meta del mes (entregable de la EDT: «cálculo de porcentaje de avance») y del ahorro real acumulado mes a mes (RF-23), con los datos que **ya existen** (transacciones y metas mensuales). No entran: el componente visual (4.3.2 y 4.3.3, frontend), las recomendaciones de ahorro (4.2.x), el presupuesto por categoría (módulo 7) ni las compras con tarjeta (módulo 5: la colección `creditpurchases` aún no existe). La meta (RF-21) ya está cubierta por CA-RF21-01..76; aquí solo se lee.

Nota sobre numeración: en la Especificación v2.0, RF-24 es «registrar tarjetas de crédito» (módulo 5), no recomendaciones. Las recomendaciones (4.2.1 y 4.2.2, `generateRecommendations`) no tienen un RF numerado en el documento; este paquete no las toca.

### Fuentes

- RF-22: «visualizar el monto disponible, descontando de sus ingresos los egresos registrados y la meta de ahorro definida». CU-11: «el sistema descuenta del **ingreso propio** los egresos y la meta de ahorro»; flujo 1a: si no hay meta en el periodo, «el sistema calcula el disponible sin meta y lo indica»; postcondición: el usuario sabe cuánto puede gastar sin afectar su meta.
- RF-23: «visualizar el ahorro real acumulado mes a mes, calculado con base en la diferencia entre lo presupuestado y lo efectivamente gastado». CU-12: «el sistema suma el ahorro real de cada periodo anterior»; flujo 1a: sin periodos anteriores el acumulado es cero.
- EDT 4.3.1: «pruebas unitarias del cálculo de porcentaje de avance»; criterio: «el cálculo refleja correctamente el avance según las transacciones asociadas». EDT 4.3.2: «el componente refleja el porcentaje de avance calculado por el backend».
- ADR-014 y `CLAUDE.md` sección 5: el balance cuenta el dinero que entra o sale de verdad (ordinarios, pagos de tarjeta y abonos a deudas); el ingreso propio excluye `BORROWED_MONEY`; una compra con tarjeta no afecta el balance el día de la compra, lo afecta el pago; el acumulado histórico se **calcula** sumando `actualSavings` mensual (no se guarda aparte).
- Código existente que se reutiliza: `ReportsService.getByPeriod` (`src/reports/`) ya calcula `income` (ingreso propio), `expenses`, `cardPayments`, `debtPayments`, `borrowedMoney` y `balance` con esas reglas, y `resolvePeriod` + `@ZonaHoraria()` ya resuelven el mes (`YYYY-MM`) y el «mes actual» según `X-Time-Zone`. Los criterios exigen que las cifras **coincidan** con las de `GET /reports/period` para no duplicar ni contradecir reglas.

### Decisiones aprobadas por el desarrollador (2026-11-11)

> Decisión P1 aprobada — **alcance de RF-23 frente al presupuesto.** RF-23 define el ahorro real como «lo presupuestado menos lo gastado», y el presupuesto (RF-39 a RF-42) es del módulo 7, que no existe. **Se adopta:** en este paquete el ahorro real del acumulado es el `actualSavings` **guardado** en cada meta mensual (hoy lo envía el cliente por `/savings/goals`, D4 de 4.1.2), y el acumulado los suma sin recalcularlos desde transacciones. El «ahorro del mes» que sí se calcula aquí es `ingreso propio − egresos del mes` (sin presupuesto, es lo que realmente quedó). Cuando exista el presupuesto, el módulo 7 definirá cómo se calcula `actualSavings` y habrá que revisar D4 (que el cliente deje de enviarlo) y este criterio; hasta entonces, consultar el progreso no escribe nada en la meta.

> Decisión P2 aprobada — **forma pública.** La EDT solo tiene 4.3.1 (cálculo) y 4.3.2/4.3.3 (frontend): ningún paquete posterior del backend expone el cálculo, y 4.3.2 necesita «el porcentaje de avance calculado por el backend». **Se adopta:** exponerlo en este paquete con dos `GET` (solo lectura, sin `@Idempotente()`): `GET /savings/progress` (disponible y avance de un mes) y `GET /savings/cumulative` (acumulado mes a mes). Las pruebas se escriben contra la API (patrón de integración del repo, con el guard de sesión real) para no depender de la firma interna del servicio.

> Decisión P3 aprobada — **qué «egresos» descuenta el disponible.** RF-22 dice «egresos registrados». **Se adopta:** flujo de caja (ADR-014), igual que el balance del mes: egresos ordinarios + pagos de tarjeta + abonos a deudas, por la fecha en que el dinero sale; una compra con tarjeta no descuenta el día de la compra, sino cuando se paga. Alternativa descartada: base de consumo (egresos ordinarios + compras con tarjeta por su mes de compra, sin pagos de tarjeta ni abonos). Tampoco se reserva dinero para pagos de tarjeta futuros ni cargos pendientes: eso es el «pendiente por pagar» de RF-41 (módulo 7).

> Decisión P4 aprobada — **avance sin tope y con signo.** Sin RF que lo defina. **Se adopta:** `progressPercentage = ahorro del month ÷ amount de la goal × 100`, sin redondear (RNF-11) y **sin tope**: pasa de 100 si la meta se excede y es negativo si el ahorro del mes es negativo; el cliente decide cómo dibujar la barra. Es `null` si no hay meta o si el monto de la meta es 0 (división por cero; igual que CU-25 2a, «no disponible»). El monto de la meta es `targetValue` si es `FIXED_AMOUNT`, o `ingreso propio × targetValue ÷ 100` si es `PERCENTAGE` (CU-10: el porcentaje es del ingreso propio).

> Decisión P5 aprobada — **qué meses suma el acumulado.** CU-12 dice «cada periodo anterior». **Se adopta:** suma las metas de **todos** los meses del usuario, con un parámetro opcional `to=YYYY-MM` (incluido) para cortar; el mes actual cuenta si tiene meta. Un mes sin meta no aporta (no hay documento) y no aparece en la serie. Sin metas, el acumulado es 0.

> Decisión P6 aprobada — **nombres de campos y rutas** del contrato de abajo (definidos por analogía con `/savings/goals` y `/reports/period`); el frontend los consume en 4.3.2.

### Contrato aprobado (lo consumirá el frontend en 4.3.2)

Ambas rutas requieren `Authorization: Bearer <accessToken>` y solo ven los datos del usuario del JWT.

**`GET /savings/progress`** — query opcional `month=YYYY-MM`; sin `month`, el mes actual según el header opcional `X-Time-Zone` (misma regla que `GET /reports/period`). No acepta `from`/`to` ni otros parámetros. Responde `200`:

```json
{
  "period": "2026-11",
  "ownIncome": 3000000,
  "expenses": 2700000,
  "monthSavings": 300000,
  "goal": { "id": "66a0b3c4d5e6f70012ab34cd", "goalType": "PERCENTAGE", "targetValue": 20, "goalAmount": 600000 },
  "available": -300000,
  "progressPercentage": 50
}
```

- `ownIncome`: ingresos ordinarios del mes (no incluye `BORROWED_MONEY`); igual al campo `income` de `GET /reports/period`.
- `expenses`: egresos ordinarios + pagos de tarjeta + abonos a deudas del mes (P3).
- `monthSavings = ownIncome − expenses`: igual al `balance` de `GET /reports/period`; puede ser negativo.
- `goal`: la meta del mes (`id`, `goalType`, `targetValue` y `goalAmount` en pesos, P4) o `null` si el mes no tiene meta.
- `available = monthSavings − goalAmount` (sin meta, `= monthSavings`): lo que queda para gastar sin afectar la meta; negativo si ya se gastó más de lo que permite la meta.
- `progressPercentage`: ver P4; `null` sin meta o con `goalAmount` 0.
- Todos los montos son números con la precisión completa (RNF-11), sin redondear.

**`GET /savings/cumulative`** — query opcional `to=YYYY-MM` (P5). Responde `200`:

```json
{
  "total": 170000,
  "months": [
    { "period": "2026-08", "actualSavings": 250000, "cumulative": 250000 },
    { "period": "2026-09", "actualSavings": -80000, "cumulative": 170000 }
  ]
}
```

`months` va del más antiguo al más reciente, con una entrada por cada meta del usuario; `cumulative` es la suma corrida hasta ese mes (inclusive) y `total` es el `cumulative` del último mes (0 si no hay metas).

### Mes base de los ejemplos

Salvo que un criterio diga otra cosa, «el mes base» es `2026-11` del usuario A con estas transacciones (fechas dentro del mes):

| Movimiento | Tipo | `flowType` | Monto |
|---|---|---|---|
| Salario | `INCOME` | `REGULAR` | 2.800.000 |
| Trabajo extra | `INCOME` | `REGULAR` | 200.000 |
| Préstamo recibido | `INCOME` | `BORROWED_MONEY` | 500.000 |
| Arriendo | `EXPENSE` | `REGULAR` | 1.200.000 |
| Mercado | `EXPENSE` | `REGULAR` | 600.000 |
| Pago de la tarjeta | `EXPENSE` | `CARD_PAYMENT` | 700.000 |
| Abono al préstamo | `EXPENSE` | `DEBT_PAYMENT` | 200.000 |

Resultado sin meta: `ownIncome` 3.000.000 (el préstamo no cuenta), `expenses` 2.700.000 (1.200.000 + 600.000 + 700.000 + 200.000), `monthSavings` 300.000.

## RF-22 — Monto disponible y avance hacia la meta del mes

### Cálculo con meta

#### CA-RF22-01 — Meta de porcentaje: disponible y avance

- **Dado** el mes base y una meta `PERCENTAGE` de 20 para `2026-11`
- **Cuando** el usuario consulta `GET /savings/progress?month=2026-11`
- **Entonces** responde `200` con `period` `"2026-11"`, `ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000, `goal.goalAmount` 600.000 (20 % de 3.000.000), `available` −300.000 (300.000 − 600.000) y `progressPercentage` 50 (300.000 ÷ 600.000 × 100); `goal` trae además `id`, `goalType` `PERCENTAGE` y `targetValue` 20

#### CA-RF22-02 — Meta de monto fijo excedida

- **Dado** el mes base y una meta `FIXED_AMOUNT` de 200.000 para `2026-11`
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `goal.goalAmount` es 200.000, `available` 100.000 (300.000 − 200.000) y `progressPercentage` 150 (300.000 ÷ 200.000 × 100: la meta se excedió y el avance pasa de 100, P4)

#### CA-RF22-03 — Meta cumplida exactamente

- **Dado** el mes base y una meta `FIXED_AMOUNT` de 300.000
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `available` es 0 y `progressPercentage` es 100

#### CA-RF22-04 — Meta de porcentaje excedida

- **Dado** los mismos ingresos del mes base pero con egresos solo de 2.000.000 (arriendo 1.200.000 y mercado 800.000, sin pago de tarjeta ni abono) y una meta `PERCENTAGE` de 20
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `monthSavings` es 1.000.000, `goalAmount` 600.000, `available` 400.000 y `progressPercentage` 166,6667 (1.000.000 ÷ 600.000 × 100, sin redondear)

### Sin meta, sin ingreso y valores extremos

#### CA-RF22-05 — Mes sin meta: se calcula el disponible sin meta y se indica

- **Dado** el mes base y ninguna meta para `2026-11`
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** responde `200` (no 404) con `goal` `null`, `progressPercentage` `null`, `ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000 y `available` 300.000 (CU-11, flujo 1a)

#### CA-RF22-06 — La meta de otro mes no se usa

- **Dado** el mes base y una meta solo para `2026-12`
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `goal` es `null` y `available` es 300.000; al consultar `2026-12` la meta aparece (con `goalAmount` calculado sobre el ingreso propio de diciembre)

#### CA-RF22-07 — Mes sin movimientos, meta de porcentaje: división por cero

- **Dado** una meta `PERCENTAGE` de 20 para `2026-11` y ninguna transacción ese mes
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `ownIncome`, `expenses` y `monthSavings` son 0, `goalAmount` 0, `available` 0 y `progressPercentage` `null` (no `NaN`, no `Infinity`, no error)

#### CA-RF22-08 — Mes sin movimientos, meta de monto fijo

- **Dado** una meta `FIXED_AMOUNT` de 300.000 para `2026-11` y ninguna transacción ese mes
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `monthSavings` es 0, `available` −300.000 y `progressPercentage` 0

#### CA-RF22-09 — Mes sin movimientos y sin meta (también un mes futuro)

- **Dado** que el usuario no tiene transacciones ni meta para `2026-11` ni para `2031-05`
- **Cuando** consulta el progreso de cada uno
- **Entonces** ambos responden `200` con `ownIncome`, `expenses`, `monthSavings` y `available` en 0, `goal` `null` y `progressPercentage` `null`

#### CA-RF22-10 — Gastos sin ingreso propio y meta de porcentaje

- **Dado** una meta `PERCENTAGE` de 20 para `2026-11` y, ese mes, solo un egreso ordinario de 100.000
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `ownIncome` es 0, `goalAmount` 0, `monthSavings` −100.000, `available` −100.000 y `progressPercentage` `null`

#### CA-RF22-11 — Ahorro del mes negativo

- **Dado** un ingreso ordinario de 1.000.000, egresos ordinarios de 1.250.000 y una meta `PERCENTAGE` de 20 para `2026-11`
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `monthSavings` es −250.000, `goalAmount` 200.000, `available` −450.000 y `progressPercentage` −125 (negativo, sin tope: P4)

#### CA-RF22-12 — Monto fijo mayor que el ingreso propio

- **Dado** un ingreso ordinario de 1.000.000, sin egresos, y una meta `FIXED_AMOUNT` de 1.500.000 (el modelo la acepta: decisión 5 de 4.1.1)
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `available` es −500.000 y `progressPercentage` 66,6667 (1.000.000 ÷ 1.500.000 × 100); responde `200`, no un error

#### CA-RF22-13 — Sin redondeo: la precisión completa llega al cliente (RNF-11)

- **Dado** un ingreso ordinario de 1.254.700, un pago de tarjeta de 119.802,13 (la cuota de referencia: $1.254.700 a 12 cuotas con E.A. 29,21 %) y una meta `PERCENTAGE` de 12,5
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `expenses` es 119.802,13, `monthSavings` 1.134.897,87, `goalAmount` 156.837,5, `available` 978.060,37 y `progressPercentage` 723,6138 (con `toBeCloseTo`; el backend no redondea al peso)

### Reglas de flujo de caja (ADR-014)

#### CA-RF22-14 — El dinero recibido no es ingreso propio

- **Dado** el mes base (incluye un préstamo recibido de 500.000 como `BORROWED_MONEY`) y una meta `PERCENTAGE` de 20
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `ownIncome` es 3.000.000 (no 3.500.000) y `goalAmount` 600.000 (20 % del ingreso propio, no del dinero recibido); en un mes cuya única transacción es un préstamo recibido de 500.000, `ownIncome` es 0 y `monthSavings` 0

#### CA-RF22-15 — Los pagos de tarjeta y los abonos a deudas son salidas de dinero del mes

- **Dado** un ingreso ordinario de 1.000.000 y, el mismo mes, un `CARD_PAYMENT` de 119.802,13 y un `DEBT_PAYMENT` de 80.000
- **Cuando** consulta el progreso sin meta
- **Entonces** `expenses` es 199.802,13, `monthSavings` 800.197,87 y `available` 800.197,87 (cuentan el día en que se pagan, ADR-014)

> Nota: la otra mitad de la regla (una **compra** con tarjeta no descuenta el día de la compra, solo su pago) no se puede probar todavía porque las compras con tarjeta (`creditpurchases`) son del módulo 5; en este paquete se cumple porque solo se leen transacciones. Se agregará un criterio cuando exista esa colección (ver P3).

#### CA-RF22-16 — Las cifras coinciden con `GET /reports/period`

- **Dado** el mes base
- **Cuando** el usuario consulta `GET /savings/progress?month=2026-11` y `GET /reports/period?month=2026-11`
- **Entonces** `ownIncome` es igual a `income`, `monthSavings` es igual a `balance` y `expenses` es igual a `expenses + cardPayments + debtPayments` del reporte (una sola regla de flujo de caja, sin duplicarla)

### Periodo consultado

#### CA-RF22-17 — Solo cuentan las transacciones del mes pedido

- **Dado** un ingreso ordinario de 1.000.000 el 31 de octubre, uno de 2.000.000 el 1 de noviembre, un egreso ordinario de 300.000 el 30 de noviembre y otro de 900.000 el 1 de diciembre de 2026
- **Cuando** consulta el progreso de `2026-11`
- **Entonces** `ownIncome` es 2.000.000, `expenses` 300.000 y `monthSavings` 1.700.000 (los extremos del mes, 1 y 30, incluidos; los días vecinos fuera)

#### CA-RF22-18 — Febrero bisiesto

- **Dado** un ingreso ordinario de 500.000 el 29 de febrero de 2028 y otro de 700.000 el 1 de marzo de 2028
- **Cuando** consulta el progreso de `2028-02`
- **Entonces** `period` es `"2028-02"` e `ownIncome` 500.000

#### CA-RF22-19 — Sin `month`, el mes actual según la zona horaria del usuario

- **Dado** que en UTC es el 1 de diciembre de 2026 a las 03:00 (en Bogotá todavía es el 30 de noviembre, 10:00 p. m.), una meta `FIXED_AMOUNT` de 300.000 para `2026-11` y otra de 100.000 para `2026-12`
- **Cuando** consulta `GET /savings/progress` con `X-Time-Zone: America/Bogota`, y luego sin el header
- **Entonces** con el header `period` es `"2026-11"` y `goal.goalAmount` 300.000; sin el header (UTC) `period` es `"2026-12"` y `goal.goalAmount` 100.000; con `month=2026-12` explícito y el header de Bogotá, `period` es `"2026-12"` (la zona solo decide el mes actual)

#### CA-RF22-20 — Parámetros inválidos

- **Dado** un usuario con sesión
- **Cuando** consulta `GET /savings/progress` con `month=2026-13`, `month=noviembre`, `month=2026-1`, con `from=2026-11-01&to=2026-11-30`, con un parámetro desconocido, o con `X-Time-Zone: No/Existe`
- **Entonces** responde `400` con `message` (arreglo) y no calcula nada

### Datos de otros usuarios y consistencia

#### CA-RF22-21 — Los datos de otro usuario nunca cuentan

- **Dado** el mes base del usuario A con una meta `PERCENTAGE` de 20, y el usuario B con, en el mismo mes, un ingreso ordinario de 9.000.000, un egreso de 4.000.000 y una meta `FIXED_AMOUNT` de 1.000.000
- **Cuando** A consulta el progreso de `2026-11`
- **Entonces** el resultado es el de CA-RF22-01 (nada de B) y `goal.id` es el de la meta de A; un usuario C sin datos obtiene todo en 0 y `goal` `null`

#### CA-RF22-22 — El cálculo refleja de inmediato los cambios

- **Dado** el mes base con una meta `PERCENTAGE` de 20 (disponible −300.000)
- **Cuando** el usuario ajusta la meta a 25 con `PATCH /savings/goals/:id`, y luego registra un ingreso ordinario de 500.000
- **Entonces** el progreso pasa a `goalAmount` 750.000 (25 % de 3.000.000), y luego a `ownIncome` 3.500.000, `monthSavings` 800.000, `goalAmount` 875.000, `available` −75.000 y `progressPercentage` 91,4286 (se calcula al consultar; no hay valores guardados que se queden desactualizados)

#### CA-RF22-23 — Consultar el progreso no modifica nada

- **Dado** el mes base con una meta cuyo `actualSavings` es 150.000
- **Cuando** consulta el progreso de `2026-11` varias veces
- **Entonces** la meta guardada conserva `actualSavings` 150.000 y su `updatedAt` no cambia, y no se crea ningún documento (P1: el progreso es una lectura)

### Sesión y contrato

#### CA-RF22-24 — Sin sesión válida responde 401

- **Dado** un usuario sin sesión, con un token inválido o con uno vencido
- **Cuando** consulta `GET /savings/progress`
- **Entonces** responde `401` sin datos

#### CA-RF22-25 — La respuesta tiene exactamente los campos del contrato

- **Dado** una consulta exitosa con meta, y otra sin meta
- **Cuando** se inspecciona el cuerpo
- **Entonces** tiene exactamente `period`, `ownIncome`, `expenses`, `monthSavings`, `goal`, `available` y `progressPercentage` (con meta: `goal` tiene exactamente `id`, `goalType`, `targetValue` y `goalAmount`; sin meta es `null`); todos los montos son números (no textos) y no aparecen `userId`, `_id` ni `__v`

## RF-23 — Ahorro real acumulado mes a mes

> Alcance según P1: el acumulado suma el `actualSavings` guardado en cada meta mensual. Cuando exista el presupuesto (módulo 7) y el sistema calcule ese valor como «presupuestado − gastado», estos criterios se revisan.

#### CA-RF23-01 — Acumulado de varios meses, mes a mes

- **Dado** metas del usuario con `actualSavings` 250.000 en `2026-08`, −80.000 en `2026-09`, sin indicarlo (0) en `2026-10` y 150.000 en `2026-11`
- **Cuando** consulta `GET /savings/cumulative`
- **Entonces** responde `200` con `total` 320.000 y `months` de exactamente cuatro entradas, del más antiguo al más reciente: `{ 2026-08, actualSavings 250.000, cumulative 250.000 }`, `{ 2026-09, −80.000, 170.000 }`, `{ 2026-10, 0, 170.000 }`, `{ 2026-11, 150.000, 320.000 }`

#### CA-RF23-02 — Sin metas, el acumulado es cero

- **Dado** un usuario sin metas
- **Cuando** consulta `GET /savings/cumulative`
- **Entonces** responde `200` con `total` 0 y `months` `[]` (no 404; CU-12, flujo 1a)

#### CA-RF23-03 — Cortar con `to`, extremo incluido

- **Dado** las metas de CA-RF23-01
- **Cuando** consulta con `to=2026-09`, luego con `to=2026-11`, y luego con `to=2026-07`
- **Entonces** responde `total` 170.000 con dos meses (`2026-08` y `2026-09`); `total` 320.000 con los cuatro; y `total` 0 con `months` `[]`

#### CA-RF23-04 — El ahorro negativo resta

- **Dado** metas con `actualSavings` −80.000 en `2026-09` y −20.000 en `2026-10`, y nada más
- **Cuando** consulta el acumulado
- **Entonces** `total` es −100.000, con `cumulative` −80.000 y −100.000 en cada mes

#### CA-RF23-05 — Los meses sin meta no aparecen y no aportan

- **Dado** metas con `actualSavings` 100.000 en `2026-08` y 50.000 en `2026-10`, sin meta en `2026-09`
- **Cuando** consulta el acumulado
- **Entonces** `months` tiene solo `2026-08` y `2026-10`, con `cumulative` 100.000 y 150.000

#### CA-RF23-06 — El orden no depende de cuándo se crearon las metas

- **Dado** metas creadas en el orden `2026-11`, `2026-08`, `2026-10`
- **Cuando** consulta el acumulado
- **Entonces** `months` va siempre de `2026-08` a `2026-11` (ascendente) y cada `cumulative` suma solo los meses hasta ese punto

#### CA-RF23-07 — Sin redondeo (RNF-11)

- **Dado** metas con `actualSavings` 100.000,5 en `2026-09` y 50.000,25 en `2026-10`
- **Cuando** consulta el acumulado
- **Entonces** `total` es 150.000,75 y los `cumulative` son 100.000,5 y 150.000,75

#### CA-RF23-08 — Solo cuentan las metas del usuario

- **Dado** el usuario A con las metas de CA-RF23-01 y el usuario B con una meta de `actualSavings` 9.000.000 en `2026-10`
- **Cuando** A consulta el acumulado
- **Entonces** `total` es 320.000 y `2026-10` vale 0; B ve solo su meta con `total` 9.000.000

#### CA-RF23-09 — El acumulado refleja las ediciones de las metas

- **Dado** las metas de CA-RF23-01
- **Cuando** el usuario edita `2026-09` con `{ "actualSavings": 20000 }`, y luego elimina la meta de `2026-10` (con `actualSavings` 0, D8)
- **Entonces** el acumulado pasa a `total` 420.000 con tres meses (`2026-08` 250.000, `2026-09` 270.000, `2026-11` 420.000)

#### CA-RF23-10 — El acumulado no se recalcula desde las transacciones

- **Dado** el mes base en `2026-11` (con `monthSavings` 300.000) y una meta de `2026-11` con `actualSavings` 0
- **Cuando** consulta el acumulado
- **Entonces** `total` es 0 y la meta conserva `actualSavings` 0 (P1: hasta que el presupuesto exista, el `actualSavings` es el que hay guardado; el ahorro del mes calculado se ve en `GET /savings/progress`)

#### CA-RF23-11 — Parámetros inválidos

- **Dado** un usuario con sesión
- **Cuando** consulta `GET /savings/cumulative` con `to=2026-13`, `to=noviembre`, `to=2026-11-30`, o un parámetro desconocido como `from=2026-01`
- **Entonces** responde `400` con `message` (arreglo)

#### CA-RF23-12 — Sin sesión válida responde 401

- **Dado** un usuario sin sesión, con un token inválido o con uno vencido
- **Cuando** consulta `GET /savings/cumulative`
- **Entonces** responde `401` sin datos

#### CA-RF23-13 — La respuesta tiene exactamente los campos del contrato

- **Dado** una consulta exitosa con metas
- **Cuando** se inspecciona el cuerpo
- **Entonces** tiene exactamente `total` y `months`; cada elemento de `months` tiene exactamente `period` (`YYYY-MM`), `actualSavings` y `cumulative`, y los montos son números

### Documentación Swagger

`src/common/swagger.spec.ts` fallará si alguna de las dos rutas nuevas o de sus DTO de respuesta no tiene etiqueta, resumen, descripción detallada, respuestas de error (400, 401, 500) y `description` + `example` en cada propiedad; `GET /savings/progress` debe documentar además el header `X-Time-Zone`. No es una prueba de este paquete, pero su cumplimiento forma parte de darlo por terminado.
