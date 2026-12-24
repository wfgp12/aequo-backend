# Acceptance criteria — 8. Deployment and closure: error format

Status: Approved (2026-11-27)

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, fields, codes, the `X-Time-Zone` header and class names. `message` and `action` remain in Spanish; the validation `message` values start with the field name in English (`amount debe ser mayor que cero`).

## Package 8.3.8 — Standardize error responses (backend)

This package has no RF: the criteria use the `CA-ERR-nn` prefix.

### Sources

- Contract agreed with the frontend: `coordination/contracts/errores.md` (option A, approved by the developer on 2026-11-27).
- The errors the API returns today (`develop`, b33278e) and section 7 of `CLAUDE.md` (Swagger).

### Shape

Every error response is:

```json
{ "statusCode": 404, "error": "Not Found", "message": "Tarjeta no encontrada", "code": "CARD_NOT_FOUND", "action": "Actualiza la lista: puede que ya se haya eliminado" }
```

- The change is **additive**: `statusCode`, `error` and `message` keep their name, type and text. `message` is still an array in validations and a text in the rest.
- `code` is always present. `action` only in the codes that have it; in the others **the property does not appear** (neither `null` nor empty).
- There are no properties other than those five.

Out of scope: changing messages, statuses or business rules, or anything in the front's Adapter.

### Naming contract (D6)

`ErrorsModule` in `src/common/errors.module.ts`: when imported, the application responds to its errors with this shape. `AppModule` imports it and the tests of this package import it in their test application.

### Decisions approved by the developer (2026-11-27)

The option recommended in D1 to D7 was approved; the criteria below already reflect them.

> Approved decision: **D1 — Validation messages in English: they are not translated.** There are only two cases in the whole API: those of `idToken` in `POST /auth/login` and «property X should not exist» (undeclared field). They are client programming errors, which the user does not cause; `message` stays as it is today and the front shows its `VALIDATION_ERROR` text. Rule 3 of the contract must mention that «property X should not exist» does not start with the field name. Discarded: translating them.

> Approved decision: **D2 — `action` texts: those of the contract**, except `DEBT_HAS_PAYMENTS`, which stays without `action` until 6.2 because there is still no payments endpoint.

> Approved decision: **D3 — A `500` always carries `error` «Internal Server Error» and `message` «Internal server error»** (today's text). The Spanish text for the user goes in `action`.
>
> Clarification approved (D8, 2026-11-28): the `error` «Internal Server Error» belongs only to the `500`; the other `5xx` carry the name of their status (CA-ERR-13).

> Approved decision: **D4 — The `413` and `415` gain `error`** with the status name («Payload Too Large», «Unsupported Media Type»), with today's `message`.

> Approved decision: **D5 — Malformed JSON is `HTTP_ERROR`**, without `action`. `VALIDATION_ERROR` stays reserved for the `400` with an array `message`.

> Approved decision: **D6 — The hook is `ErrorsModule`** (naming contract), the same pattern as the global guard (`APP_GUARD`). Discarded: registering it in `main.ts`.

> Approved decision: **D7 — No existing test is modified.** About 40 test files compare the error with `toEqual({ statusCode, message, error })` (also the `error404` and `error409` helpers in `test/`). None builds its application with `AppModule` (only `deuda.modulo.integration.spec.ts` reads its imports) and no feature module needs to import `ErrorsModule`, so they run without the hook. The new shape is verified only in the new tests, which import `ErrorsModule`. Condition: `code` and `action` are added **only** by `ErrorsModule`; without it, the error body is today's. Consequence: the old tests keep comparing the body without `code` or `action`, which is not the one the real application responds with.

---

## Shape by error family

### CA-ERR-01 — Validation (400)

- **Given** a user with a session
- **When** they send invalid data: in the body (`amount` 0), an undeclared field, in the query, in a route id (`abc`), in a header (invalid `X-Time-Zone` or `Idempotency-Key`), a rule validated by the service (`PATCH` without any field; `from` later than `to`) or the login without `idToken`
- **Then** each one responds `400` with exactly `statusCode` 400, `error` «Bad Request», `message` (the same array as today), `code` `VALIDATION_ERROR` and `action` «Revisa los datos marcados», and nothing is saved

> Decisions D1 and D2.

### CA-ERR-02 — Invalid session (401)

- **Given** a protected route
- **When** it is called without a token, with an expired or tampered one, or `GET /users/me` with the token of a user that no longer exists
- **Then** it responds `401` with `error` «Unauthorized», `message` «Sesión inválida o vencida», `code` `INVALID_SESSION` and `action` «Vuelve a iniciar sesión»

### CA-ERR-03 — Invalid Google token (401)

- **Given** `POST /auth/login`
- **When** Firebase rejects the ID Token, or the token carries no email
- **Then** it responds `401` with `error` «Unauthorized», `message` «ID Token inválido o vencido», `code` `INVALID_GOOGLE_TOKEN` and `action` «Intenta iniciar sesión de nuevo»

### CA-ERR-04 — Catalog of not-found cases and business rules

- **Given** each situation in the tables
- **When** the user makes the request
- **Then** it responds with the status of the row with exactly `statusCode`, `error` (the status name), `message` (today's), `code` and `action` (or without that property when it says «—»), and the data does not change

In the `404`, another user's data responds exactly the same as nonexistent data. The `message` values «Tarjeta no encontrada» and «Categoría no encontrada» do not change: the front compares them literally.

**Not found (404).** In all of them, `action` is «Actualiza la lista: puede que ya se haya eliminado».

| `code` | Situation | `message` |
|---|---|---|
| `CATEGORY_NOT_FOUND` | `PATCH` or `DELETE /categories/:id`; purchase with a nonexistent `categoryId` | Categoría no encontrada |
| `TRANSACTION_NOT_FOUND` | `PATCH` or `DELETE /transactions/:id` | Transacción no encontrada |
| `GOAL_NOT_FOUND` | a savings goal by id | Meta de ahorro no encontrada |
| `CARD_NOT_FOUND` | a card (or any route under it) | Tarjeta no encontrada |
| `CHARGE_NOT_FOUND` | a fixed charge by id | Cargo fijo no encontrado |
| `PURCHASE_NOT_FOUND` | a purchase or cash advance by id | Compra no encontrada |
| `CARD_PAYMENT_NOT_FOUND` | a payment by id | Pago no encontrado |
| `DEBT_NOT_FOUND` | delete a loan of a nonexistent debt | Deuda no encontrada |
| `LOAN_NOT_FOUND` | delete a loan that does not belong to the debt | Préstamo no encontrado |

**Business rules.**

| `code` | Status | Situation | `message` | `action` |
|---|---|---|---|---|
| `CATEGORY_IS_DEFAULT` | 403 | rename or delete a general category | Las categorías generales no se pueden modificar (o eliminar) | Crea una categoría propia si necesitas otra |
| `CATEGORY_ALREADY_EXISTS` | 409 | create or rename with a name already in use | Ya existe una categoría con ese nombre | Usa otro nombre o la categoría que ya existe |
| `GOAL_ALREADY_EXISTS` | 409 | second goal for the same month | Ya existe una meta de ahorro para ese mes | Edita la meta de ese mes |
| `GOAL_HAS_SAVINGS` | 409 | delete a goal with `actualSavings` other than 0 | No se puede eliminar una meta que ya tiene ahorro registrado | Deja el ahorro del mes en 0 antes de eliminarla |
| `CARD_ALREADY_EXISTS` | 409 | create or rename with a name already in use | Ya existe una tarjeta con ese nombre | Usa otro nombre |
| `CARD_HAS_PURCHASES` | 409 | delete a card with purchases or cash advances | No se puede eliminar una tarjeta que ya tiene compras registradas | — |
| `CARD_HAS_PAYMENTS` | 409 | delete a card with payments and no purchases | No se puede eliminar una tarjeta que ya tiene pagos registrados | Elimina primero sus pagos |
| `TRANSACTION_OWNED_BY_OTHER_MODULE` | 409 | `PATCH` or `DELETE /transactions/:id` of a loan, cash advance, debt payment or card payment | Esta transacción la genera otro módulo (tarjetas o deudas) y no se puede modificar (o eliminar) desde aquí | Gestiónalo desde la tarjeta o la deuda |
| `DEBT_INTEREST_MISMATCH` | 409 | add a loan with a different interest | Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo | Deja el interés en blanco para conservar el que ya tiene la deuda |
| `DEBT_CONCURRENT_REGISTRATION` | 409 | the database responds duplicate key when creating the debt over and over, without the active debt appearing (last resort; since 2026-12-07 a single collision is added to the created debt, CA-RF35-05) | Ya se está registrando un préstamo de esa persona: vuelve a intentarlo | Vuelve a intentarlo |
| `DEBT_HAS_PAYMENTS` | 409 | delete the only loan of a debt with payments | No puedes eliminar el único préstamo de una deuda con abonos | — (D2; the contract proposed «Elimina primero los abonos de esa deuda») |
| `DEBT_PAYMENT_BEFORE_LOAN` | 409 | payment dated before the oldest loan of the debt (#114, CA-RF37-43) | La fecha del abono es anterior a la del préstamo más antiguo de la deuda | Elige la fecha del préstamo más antiguo o una posterior |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | same `Idempotency-Key` with the first request unfinished | La petición ya se está procesando: espera su resultado antes de reintentar | Espera un momento antes de reintentar |
| `IDEMPOTENCY_KEY_REUSED` | 422 | same `Idempotency-Key` with a different request | La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva | — |

> Decision D2.

### CA-ERR-05 — Route that does not exist (404)

- **Given** the application, with or without a session
- **When** an unregistered route (`GET /nada`) or an unregistered method on a route that does exist is called
- **Then** it responds `404` with `error` «Not Found», `message` «Cannot GET /nada» (as today), `code` `ROUTE_NOT_FOUND` and without `action`

### CA-ERR-06 — Other 4xx: body that cannot be read

- **Given** a `POST` of the API
- **When** the body is malformed JSON (`{"a":`), exceeds 100 KB or declares an unsupported character set (`charset=latin9`)
- **Then** it responds `400`, `413` and `415` respectively, with `statusCode`, `error` (the status name), today's `message`, `code` `HTTP_ERROR` and without `action`; nothing is saved

> Decisions D4 and D5.

### CA-ERR-07 — An unexpected failure does not leak details and is left in the log

- **Given** that the database (or Firebase, in the login, with an error that is not about the token) fails with an error whose text carries an internal datum, for example `fallo secreto mongodb://usuario:clave@host`
- **When** the user makes a request that goes through there
- **Then** it responds `500` with exactly `statusCode` 500, `error` «Internal Server Error», `message` «Internal server error», `code` `INTERNAL_ERROR` and `action` «Inténtalo de nuevo en unos minutos»: neither the error text, nor the trace, nor its type appear in the response, and the original error is recorded with Nest's `Logger` at `error` level

> Decisions D2 and D3.
>
> Change approved (D8, 2026-11-28): this criterion holds as is for the `500`; the other `5xx` are governed by CA-ERR-13.

### CA-ERR-08 — A 500 thrown by the application does not leak its message either

- **Given** a database without the general fallback category
- **When** the user deletes a personal category (today it responds `500` with «No existe la categoría general de respaldo de …» and leaves nothing in the log)
- **Then** it responds with the same generic body as CA-ERR-07, the internal message is left in the log at `error` level and the category still exists

---

## What does not change

### CA-ERR-09 — Successful responses and idempotent replay

- **Given** the application with `ErrorsModule`
- **When** requests that end well (`200`, `201`, `204`) are made and a `POST` is repeated with the same `Idempotency-Key`
- **Then** the bodies are today's, without `code` or `action`; the replay responds with the same status and body with `Idempotent-Replayed: true`; and a request that failed still releases its key

### CA-ERR-10 — The real application uses the format

- **Given** `AppModule`
- **When** its imports are reviewed
- **Then** it imports `ErrorsModule`

> Decision D6.

---

## Documentation

### CA-ERR-11 — Every error response documents `code` and `action`

- **Given** the Swagger document of all the controllers
- **When** the schema of every non-`2xx` response is reviewed
- **Then** it has `statusCode`, `error`, `message`, `code` (required) and `action` (optional), each with a description and example, also in the `500`

### CA-ERR-12 — The general description explains the format and the catalog

- **Given** the general Swagger description (`src/common/swagger.ts`)
- **When** it is read
- **Then** it mentions `code`, `action` and every code of the catalog (those in the CA-ERR-04 tables plus `VALIDATION_ERROR`, `INVALID_SESSION`, `INVALID_GOOGLE_TOKEN`, `ROUTE_NOT_FOUND`, `HTTP_ERROR` and `INTERNAL_ERROR`), and that the client decides by `code`, not by the text

---

## Criteria index of package 8.3.8

- **CA-ERR-01 to CA-ERR-12.** Total: 12 criteria (CA-ERR-04 is tested with one case per row).

---

## Correction to 8.3.8 — Label of the 5xx and general description

Status: Approved by the developer on 2026-11-28 (option A in all decisions)

### The failure

A `5xx` other than `500` responds, for example, `statusCode` 503 with `error` «Internal Server Error». In addition, the general Swagger description has three inaccuracies.

### Decisions approved by the developer (2026-11-28)

> Approved decision: **D8 — `error` of the `5xx`.** (A) **Recommended:** the name of the status that is actually sent; `message`, `code` and `action` are today's generic ones for every `5xx`. (B) Leave it as it is and document it: `statusCode` and `error` would keep contradicting each other. With A, the `INTERNAL_ERROR` row of `coordination/contracts/errores.md` must be corrected, since it says `error` «Internal Server Error» for every `5xx`.

> Approved decision: **D9 — how the description names the endpoints with a time zone.** (A) **Recommended:** list them all and say what it decides in each group, and test it against those that declare the header in the document (a new endpoint that is missing makes the test fail). (B) Say «the endpoints that document `X-Time-Zone`» without naming them.

### CA-ERR-13 — A 5xx other than 500 carries its status name and does not leak details either

- **Given** that a dependency fails with an HTTP exception `501`, `502`, `503` or `504` whose text carries an internal datum (like that of CA-ERR-07)
- **When** the user makes a request that goes through there
- **Then** it responds with that status with exactly `statusCode`, `error` («Not Implemented», «Bad Gateway», «Service Unavailable» or «Gateway Timeout»), `message` «Internal server error», `code` `INTERNAL_ERROR` and `action` «Inténtalo de nuevo en unos minutos»; nothing of the internal text comes out in the response and the error is left in the log at `error` level

> Decision D8.

### CA-ERR-14 — The general description is accurate

- **Given** the general Swagger description
- **When** it is read
- **Then**:
  - the guarantee of «no failure details» covers every `5xx`, not just the `500`;
  - the `401` without a valid token is stated for the **protected routes that exist**, and it says that a route or method that does not exist responds `404` `ROUTE_NOT_FOUND`;
  - the time zone convention names all the endpoints that accept `X-Time-Zone`: `GET /reports/period`, `GET /reports/categories`, `GET /savings/progress`, `GET /savings/recommendations` and `GET /cards/:cardId/projection` (it decides the current month when no period is given); `POST /cards/:cardId/purchases`, `…/cash-advances` and `…/payments` (it decides the default `date`); and `GET /debts` (up to which day the interest runs). Without the header UTC is used and an invalid name responds `400`

> Decision D9.

### Criteria index of the correction

- **CA-ERR-13 and CA-ERR-14.** Total: 2 criteria. It refines D3 and CA-ERR-07 (only the `500`).
