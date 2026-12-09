# Criterios de aceptación — 8. Despliegue y cierre: formato de errores

Estado: Aprobado (2026-11-27)

> Identificadores en inglés desde el 2026-12-08 (ADR-0019, `coordinacion/contratos/glosario-ingles.md`): rutas, campos, códigos, el header `X-Time-Zone` y los nombres de clases. `message` y `action` siguen en español; los `message` de validación empiezan por el nombre del campo en inglés (`amount debe ser mayor que cero`).

## Paquete 8.3.8 — Estandarizar las respuestas de error (backend)

Este paquete no tiene RF: los criterios usan el prefijo `CA-ERR-nn`.

### Fuentes

- Contrato acordado con el frontend: `coordinacion/contratos/errores.md` (opción A, aprobada por el desarrollador el 2026-11-27).
- Los errores que devuelve hoy la API (`develop`, b33278e) y la sección 7 de `CLAUDE.md` (Swagger).

### Forma

Toda respuesta de error es:

```json
{ "statusCode": 404, "error": "Not Found", "message": "Tarjeta no encontrada", "code": "CARD_NOT_FOUND", "action": "Actualiza la lista: puede que ya se haya eliminado" }
```

- El cambio es **aditivo**: `statusCode`, `error` y `message` conservan nombre, tipo y texto. `message` sigue siendo un arreglo en las validaciones y un texto en el resto.
- `code` está siempre. `action` solo en los códigos que la tienen; en los demás **la propiedad no aparece** (ni `null` ni vacía).
- No hay más propiedades que esas cinco.

No entra: cambiar mensajes, estados o reglas de negocio, ni nada del Adapter del front.

### Contrato de nombres (D6)

`ErrorsModule` en `src/common/errors.module.ts`: al importarlo, la aplicación responde sus errores con esta forma. `AppModule` lo importa y las pruebas de este paquete lo importan en su aplicación de prueba.

### Decisiones aprobadas por el desarrollador (2026-11-27)

Se aprobó la opción recomendada en D1 a D7; los criterios de abajo ya las reflejan.

> Decisión aprobada: **D1 — Mensajes de validación en inglés: no se traducen.** Solo hay dos casos en toda la API: los de `idToken` en `POST /auth/login` y «property X should not exist» (campo no declarado). Son errores de programación del cliente, que el usuario no provoca; `message` queda igual que hoy y el front muestra su texto de `VALIDATION_ERROR`. La regla 3 del contrato debe mencionar que «property X should not exist» no empieza por el nombre del campo. Descartado: traducirlos.

> Decisión aprobada: **D2 — Textos de `action`: los del contrato**, salvo `DEBT_HAS_PAYMENTS`, que queda sin `action` hasta 6.2 porque todavía no hay ningún endpoint de abonos.

> Decisión aprobada: **D3 — Un `500` lleva siempre `error` «Internal Server Error» y `message` «Internal server error»** (el texto de hoy). El texto en español para el usuario va en `action`.
>
> Precisión aprobada (D8, 2026-11-28): el `error` «Internal Server Error» es solo del `500`; los demás `5xx` llevan el nombre de su estado (CA-ERR-13).

> Decisión aprobada: **D4 — Los `413` y `415` ganan `error`** con el nombre del estado («Payload Too Large», «Unsupported Media Type»), con el `message` de hoy.

> Decisión aprobada: **D5 — El JSON mal formado es `HTTP_ERROR`**, sin `action`. `VALIDATION_ERROR` queda reservado para los `400` con `message` en arreglo.

> Decisión aprobada: **D6 — El enganche es `ErrorsModule`** (contrato de nombres), el mismo patrón del guard global (`APP_GUARD`). Descartado: registrarlo en `main.ts`.

> Decisión aprobada: **D7 — No se modifica ninguna prueba existente.** Unos 40 archivos de pruebas comparan el error con `toEqual({ statusCode, message, error })` (también las ayudas `error404` y `error409` de `test/`). Ninguna arma su aplicación con `AppModule` (solo `deuda.modulo.integration.spec.ts` lee sus importaciones) y ningún módulo de funcionalidad necesita importar `ErrorsModule`, así que corren sin el enganche. La forma nueva se verifica solo en las pruebas nuevas, que importan `ErrorsModule`. Condición: `code` y `action` los agrega **solo** `ErrorsModule`; sin él, el cuerpo de error es el de hoy. Consecuencia: las antiguas siguen comparando el cuerpo sin `code` ni `action`, que no es el que responde la aplicación real.

---

## Forma por familia de error

### CA-ERR-01 — Validación (400)

- **Dado** un usuario con sesión
- **Cuando** envía un dato inválido: en el cuerpo (`amount` 0), un campo no declarado, en la query, en un id de la ruta (`abc`), en una cabecera (`X-Time-Zone` o `Idempotency-Key` inválidas), una regla que valida el servicio (`PATCH` sin ningún campo; `from` posterior a `to`) o el login sin `idToken`
- **Entonces** cada uno responde `400` con exactamente `statusCode` 400, `error` «Bad Request», `message` (el mismo arreglo de hoy), `code` `VALIDATION_ERROR` y `action` «Revisa los datos marcados», y no se guarda nada

> Decisiones D1 y D2.

### CA-ERR-02 — Sesión inválida (401)

- **Dado** una ruta protegida
- **Cuando** se llama sin token, con uno vencido o manipulado, o `GET /users/me` con el token de un usuario que ya no existe
- **Entonces** responde `401` con `error` «Unauthorized», `message` «Sesión inválida o vencida», `code` `INVALID_SESSION` y `action` «Vuelve a iniciar sesión»

### CA-ERR-03 — Token de Google inválido (401)

- **Dado** `POST /auth/login`
- **Cuando** Firebase rechaza el ID Token, o el token no trae correo
- **Entonces** responde `401` con `error` «Unauthorized», `message` «ID Token inválido o vencido», `code` `INVALID_GOOGLE_TOKEN` y `action` «Intenta iniciar sesión de nuevo»

### CA-ERR-04 — Catálogo de no encontrados y reglas de negocio

- **Dado** cada situación de las tablas
- **Cuando** el usuario hace la petición
- **Entonces** responde el estado de la fila con exactamente `statusCode`, `error` (nombre del estado), `message` (el de hoy), `code` y `action` (o sin esa propiedad cuando dice «—»), y los datos no cambian

En los `404`, un dato de otro usuario responde exactamente lo mismo que uno inexistente. Los `message` «Tarjeta no encontrada» y «Categoría no encontrada» no cambian: el front los compara literalmente.

**No encontrados (404).** En todos, `action` es «Actualiza la lista: puede que ya se haya eliminado».

| `code` | Situación | `message` |
|---|---|---|
| `CATEGORY_NOT_FOUND` | `PATCH` o `DELETE /categories/:id`; compra con una `categoryId` inexistente | Categoría no encontrada |
| `TRANSACTION_NOT_FOUND` | `PATCH` o `DELETE /transactions/:id` | Transacción no encontrada |
| `GOAL_NOT_FOUND` | una meta de ahorro por id | Meta de ahorro no encontrada |
| `CARD_NOT_FOUND` | una tarjeta (o cualquier ruta bajo ella) | Tarjeta no encontrada |
| `CHARGE_NOT_FOUND` | un cargo fijo por id | Cargo fijo no encontrado |
| `PURCHASE_NOT_FOUND` | una compra o avance por id | Compra no encontrada |
| `CARD_PAYMENT_NOT_FOUND` | un pago por id | Pago no encontrado |
| `DEBT_NOT_FOUND` | eliminar un préstamo de una deuda inexistente | Deuda no encontrada |
| `LOAN_NOT_FOUND` | eliminar un préstamo que no es de la deuda | Préstamo no encontrado |

**Reglas de negocio.**

| `code` | Estado | Situación | `message` | `action` |
|---|---|---|---|---|
| `CATEGORY_IS_DEFAULT` | 403 | renombrar o eliminar una categoría general | Las categorías generales no se pueden modificar (o eliminar) | Crea una categoría propia si necesitas otra |
| `CATEGORY_ALREADY_EXISTS` | 409 | crear o renombrar con un nombre ya usado | Ya existe una categoría con ese nombre | Usa otro nombre o la categoría que ya existe |
| `GOAL_ALREADY_EXISTS` | 409 | segunda meta del mismo mes | Ya existe una meta de ahorro para ese mes | Edita la meta de ese mes |
| `GOAL_HAS_SAVINGS` | 409 | eliminar una meta con `actualSavings` distinto de 0 | No se puede eliminar una meta que ya tiene ahorro registrado | Deja el ahorro del mes en 0 antes de eliminarla |
| `CARD_ALREADY_EXISTS` | 409 | crear o renombrar con un nombre ya usado | Ya existe una tarjeta con ese nombre | Usa otro nombre |
| `CARD_HAS_PURCHASES` | 409 | eliminar una tarjeta con compras o avances | No se puede eliminar una tarjeta que ya tiene compras registradas | — |
| `CARD_HAS_PAYMENTS` | 409 | eliminar una tarjeta con pagos y sin compras | No se puede eliminar una tarjeta que ya tiene pagos registrados | Elimina primero sus pagos |
| `TRANSACTION_OWNED_BY_OTHER_MODULE` | 409 | `PATCH` o `DELETE /transactions/:id` de un préstamo, avance, abono o pago | Esta transacción la genera otro módulo (tarjetas o deudas) y no se puede modificar (o eliminar) desde aquí | Gestiónalo desde la tarjeta o la deuda |
| `DEBT_INTEREST_MISMATCH` | 409 | sumar un préstamo con otro interés | Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo | Deja el interés en blanco para conservar el que ya tiene la deuda |
| `DEBT_CONCURRENT_REGISTRATION` | 409 | la base responde clave duplicada al crear la deuda una y otra vez, sin que aparezca la deuda activa (último recurso; desde el 2026-12-07 un choque único se suma a la deuda creada, CA-RF35-05) | Ya se está registrando un préstamo de esa persona: vuelve a intentarlo | Vuelve a intentarlo |
| `DEBT_HAS_PAYMENTS` | 409 | eliminar el único préstamo de una deuda con abonos | No puedes eliminar el único préstamo de una deuda con abonos | — (D2; el contrato proponía «Elimina primero los abonos de esa deuda») |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | misma `Idempotency-Key` con la primera petición sin terminar | La petición ya se está procesando: espera su resultado antes de reintentar | Espera un momento antes de reintentar |
| `IDEMPOTENCY_KEY_REUSED` | 422 | misma `Idempotency-Key` con otra petición | La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva | — |

> Decisión D2.

### CA-ERR-05 — Ruta que no existe (404)

- **Dado** la aplicación, con o sin sesión
- **Cuando** se llama una ruta no registrada (`GET /nada`) o un método no registrado en una ruta que sí existe
- **Entonces** responde `404` con `error` «Not Found», `message` «Cannot GET /nada» (como hoy), `code` `ROUTE_NOT_FOUND` y sin `action`

### CA-ERR-06 — Otros 4xx: cuerpo que no se puede leer

- **Dado** un `POST` de la API
- **Cuando** el cuerpo es JSON mal formado (`{"a":`), pasa de 100 KB o declara un juego de caracteres no admitido (`charset=latin9`)
- **Entonces** responde `400`, `413` y `415` respectivamente, con `statusCode`, `error` (el nombre del estado), el `message` de hoy, `code` `HTTP_ERROR` y sin `action`; no se guarda nada

> Decisiones D4 y D5.

### CA-ERR-07 — Un fallo inesperado no filtra detalles y queda en el log

- **Dado** que la base de datos (o Firebase, en el login, con un error que no es del token) falla con un error cuyo texto trae un dato interno, por ejemplo `fallo secreto mongodb://usuario:clave@host`
- **Cuando** el usuario hace una petición que pasa por ahí
- **Entonces** responde `500` con exactamente `statusCode` 500, `error` «Internal Server Error», `message` «Internal server error», `code` `INTERNAL_ERROR` y `action` «Inténtalo de nuevo en unos minutos»: ni el texto del error, ni la traza ni su tipo aparecen en la respuesta, y el error original queda registrado con el `Logger` de Nest en nivel `error`

> Decisiones D2 y D3.
>
> Cambio aprobado (D8, 2026-11-28): este criterio vale tal cual para el `500`; los otros `5xx` se rigen por CA-ERR-13.

### CA-ERR-08 — Un 500 lanzado por la aplicación tampoco filtra su mensaje

- **Dado** una base sin la categoría general de respaldo
- **Cuando** el usuario elimina una categoría propia (hoy responde `500` con «No existe la categoría general de respaldo de …» y no deja nada en el log)
- **Entonces** responde el mismo cuerpo genérico de CA-ERR-07, el mensaje interno queda en el log en nivel `error` y la categoría sigue existiendo

---

## Lo que no cambia

### CA-ERR-09 — Respuestas exitosas y repetición idempotente

- **Dado** la aplicación con `ErrorsModule`
- **Cuando** se hacen peticiones que terminan bien (`200`, `201`, `204`) y se repite un `POST` con la misma `Idempotency-Key`
- **Entonces** los cuerpos son los de hoy, sin `code` ni `action`; la repetición responde el mismo estado y cuerpo con `Idempotent-Replayed: true`; y una petición que falló sigue liberando su clave

### CA-ERR-10 — La aplicación real usa el formato

- **Dado** `AppModule`
- **Cuando** se revisan sus importaciones
- **Entonces** importa `ErrorsModule`

> Decisión D6.

---

## Documentación

### CA-ERR-11 — Cada respuesta de error documenta `code` y `action`

- **Dado** el documento Swagger de todos los controladores
- **Cuando** se revisa el esquema de cada respuesta que no es `2xx`
- **Entonces** tiene `statusCode`, `error`, `message`, `code` (obligatorio) y `action` (opcional), cada una con descripción y ejemplo, también en los `500`

### CA-ERR-12 — La descripción general explica el formato y el catálogo

- **Dado** la descripción general de Swagger (`src/common/swagger.ts`)
- **Cuando** se lee
- **Entonces** menciona `code`, `action` y cada código del catálogo (los de las tablas de CA-ERR-04 más `VALIDATION_ERROR`, `INVALID_SESSION`, `INVALID_GOOGLE_TOKEN`, `ROUTE_NOT_FOUND`, `HTTP_ERROR` y `INTERNAL_ERROR`), y que el cliente decide por `code`, no por el texto

---

## Índice de criterios del paquete 8.3.8

- **CA-ERR-01 a CA-ERR-12.** Total: 12 criterios (CA-ERR-04 se prueba con un caso por fila).

---

## Corrección del 8.3.8 — Etiqueta de los 5xx y descripción general

Estado: Aprobado por el desarrollador el 2026-11-28 (opción A en todas las decisiones)

### El fallo

Un `5xx` distinto de `500` responde, por ejemplo, `statusCode` 503 con `error` «Internal Server Error». Además, la descripción general de Swagger tiene tres imprecisiones.

### Decisiones aprobadas por el desarrollador (2026-11-28)

> Decisión aprobada: **D8 — `error` de los `5xx`.** (A) **Recomendada:** el nombre del estado que de verdad se envía; `message`, `code` y `action` son los genéricos de hoy para todo `5xx`. (B) Dejarlo como está y documentarlo: `statusCode` y `error` seguirían contradiciéndose. Con A hay que corregir la fila `INTERNAL_ERROR` de `coordinacion/contratos/errores.md`, que dice `error` «Internal Server Error» para todo `5xx`.

> Decisión aprobada: **D9 — cómo nombra la descripción los endpoints con zona horaria.** (A) **Recomendada:** listarlos todos y decir qué decide en cada grupo, y probarlo contra los que declaran el header en el documento (un endpoint nuevo que falte hace fallar la prueba). (B) Decir «los endpoints que documentan `X-Time-Zone`» sin nombrarlos.

### CA-ERR-13 — Un 5xx distinto de 500 lleva el nombre de su estado y tampoco filtra detalles

- **Dado** que una dependencia falla con una excepción HTTP `501`, `502`, `503` o `504` cuyo texto trae un dato interno (como el de CA-ERR-07)
- **Cuando** el usuario hace una petición que pasa por ahí
- **Entonces** responde ese estado con exactamente `statusCode`, `error` («Not Implemented», «Bad Gateway», «Service Unavailable» o «Gateway Timeout»), `message` «Internal server error», `code` `INTERNAL_ERROR` y `action` «Inténtalo de nuevo en unos minutos»; nada del texto interno sale en la respuesta y el error queda en el log en nivel `error`

> Decisión D8.

### CA-ERR-14 — La descripción general es exacta

- **Dado** la descripción general de Swagger
- **Cuando** se lee
- **Entonces**:
  - la garantía de «sin detalles del fallo» cubre todo `5xx`, no solo el `500`;
  - el `401` sin token válido se afirma de las **rutas protegidas que existen**, y dice que una ruta o método que no existe responde `404` `ROUTE_NOT_FOUND`;
  - la convención de zona horaria nombra todos los endpoints que aceptan `X-Time-Zone`: `GET /reports/period`, `GET /reports/categories`, `GET /savings/progress`, `GET /savings/recommendations` y `GET /cards/:cardId/projection` (decide el mes actual cuando no se indica periodo); `POST /cards/:cardId/purchases`, `…/cash-advances` y `…/payments` (decide la `date` por defecto); y `GET /debts` (hasta qué día corre el interés). Sin el header se usa UTC y un nombre inválido responde `400`

> Decisión D9.

### Índice de criterios de la corrección

- **CA-ERR-13 y CA-ERR-14.** Total: 2 criterios. Precisa D3 y CA-ERR-07 (solo el `500`).
