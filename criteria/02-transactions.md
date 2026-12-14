# Acceptance criteria — 2 Registration (transactions and categories)

Status: Draft

> This file contains the criteria of package 2.2.7 (request deduplication with `Idempotency-Key`, CA-RF06-01 to CA-RF06-29) and, further down, those of package 2.2.6 (transactions CRUD). Those of 2.2.7 were written **after the fact**, derived from the tests that already existed in `src/idempotency/` (CA-RF06-01 to CA-RF06-20) and from the surviving Stryker mutants (CA-RF06-21 to CA-RF06-29), because the package was implemented without written criteria. All are marked "Added in reinforcement" and need the developer's approval.
>
> Pending decision: package 2.2.7 does not appear in the WBS Dictionary (2.2 ends at 2.2.6) and the Requirements Specification has no RF for deduplication. It is anchored to RF-06 (registering a transaction) only so the criteria can be numbered; it must be decided whether to create an RF of its own and renumber. The criteria apply to every creation that carries `@Idempotent()` (today `POST /transactions` and `POST /categories`).

## RF-06 — Deduplication of creation requests (package 2.2.7)

### CA-RF06-01 — Repeating the same request does not create a second record

> Added in reinforcement

- **Given** a creation already completed successfully using an `Idempotency-Key` (UUID)
- **When** the same user sends the same request (same method, route and body) with the same key
- **Then** they receive the same code and the same body as the first response, with the header `Idempotent-Replayed: true`; no new record is created, and the first response does not carry that header

### CA-RF06-02 — Successive repetitions always return the same thing

> Added in reinforcement

- **Given** a creation completed with a key
- **When** the request is repeated several times, even at the same time
- **Then** all return the same `id` as the first one and there is still a single record

### CA-RF06-03 — The order of the body fields does not matter

> Added in reinforcement

- **Given** a creation completed with a key
- **When** it is repeated with the same key and the same fields in another order
- **Then** it is treated as the same request: the stored response is resent with `Idempotent-Replayed: true` and nothing is created

### CA-RF06-04 — The header name is case-insensitive

> Added in reinforcement

- **Given** a creation made with the header written as `IDEMPOTENCY-KEY`
- **When** it is repeated with `Idempotency-Key` and the same key
- **Then** it is recognized as the same key: repeated response and a single record

### CA-RF06-05 — Different keys are different actions

> Added in reinforcement

- **Given** two requests with exactly the same content
- **When** each carries a different `Idempotency-Key`
- **Then** both respond 201 with different `id`s and two records are created

### CA-RF06-06 — Simultaneous double tap: the second one receives 409

> Added in reinforcement

- **Given** two equal requests with the same key that arrive at the same time, while the first is still running
- **When** the server processes them
- **Then** one responds 201 and the other 409 with `message` "La petición ya se está procesando: espera su resultado antes de reintentar" and `error` "Conflict"; only one record is created

### CA-RF06-07 — Once the first one finishes, the retry receives its response

> Added in reinforcement

- **Given** that the request that was in progress has already finished with 201
- **When** a retry arrives with the same key
- **Then** it receives 201 with the same body, with `Idempotent-Replayed: true`, and nothing is executed

### CA-RF06-08 — An abandoned "in progress" key can be reclaimed

> Added in reinforcement

- **Given** a key in state IN_PROGRESS more than 2 minutes old (the server went down midway)
- **When** an equal request arrives with that key
- **Then** it is reclaimed again, executed and responds 201; one record is created

### CA-RF06-09 — A recent "in progress" key still blocks

> Added in reinforcement

- **Given** a key in state IN_PROGRESS created moments ago
- **When** an equal request arrives with that key
- **Then** it responds 409 and no record is created

### CA-RF06-10 — The same key with another request responds 422

> Added in reinforcement

- **Given** a creation completed with a key
- **When** that key is used with another amount, with another field or on another route
- **Then** it responds 422 with `message` "La clave Idempotency-Key ya se usó con otra petición: genera una clave nueva para una acción nueva" and `error` "Unprocessable Entity"; nothing is created

### CA-RF06-11 — If the first one fails with 400, the key is released

> Added in reinforcement

- **Given** a request with a key that fails validation (for example, amount 0)
- **When** the corrected body is resent with the same key
- **Then** the first responds 400, the second 201 without `Idempotent-Replayed`, and there is a single record

### CA-RF06-12 — If the first one fails with 500, the key is released

> Added in reinforcement

- **Given** a request with a key that fails with an unexpected error (500)
- **When** it is retried with the same key, and then again
- **Then** the retry is executed and responds 201, the next repetition responds with `Idempotent-Replayed: true`, and there is a single record

### CA-RF06-13 — A failed request does not leave the key stored

> Added in reinforcement

- **Given** a request with a key that fails (400)
- **When** it finishes
- **Then** no idempotency document is left stored

### CA-RF06-14 — The key is per user

> Added in reinforcement

- **Given** a user who already completed a creation with a UUID
- **When** another user sends a request with the same UUID
- **Then** this one's request is executed normally (201, different `id`, without `Idempotent-Replayed`) and does not receive the other user's response

### CA-RF06-15 — Without the header, in optional mode, the request runs normally

> Added in reinforcement

- **Given** that `IDEMPOTENCY_REQUIRED` is not `true`
- **When** two equal requests are sent without `Idempotency-Key`
- **Then** both respond 201, two records are created and no key is stored

### CA-RF06-16 — Without the header, in required mode, it responds 400

> Added in reinforcement

- **Given** that `IDEMPOTENCY_REQUIRED` is `true`
- **When** a creation is sent without `Idempotency-Key`
- **Then** it responds 400 with `message` `["Idempotency-Key es obligatorio: envía un UUID distinto por cada acción del usuario"]` and nothing is created; with the header present, the same request responds 201

### CA-RF06-17 — A key that is not a UUID responds 400

> Added in reinforcement

- **Given** an `Idempotency-Key` that is not a UUID (for example `abc`, empty, or with one digit fewer)
- **When** a creation is sent
- **Then** it responds 400 with `message` `["Idempotency-Key debe ser un UUID (por ejemplo, el de crypto.randomUUID())"]` and nothing is created

### CA-RF06-18 — Requests that do not create data ignore the header

> Added in reinforcement

- **Given** a `GET /transactions` with any `Idempotency-Key`, even if it is not a UUID
- **When** it is sent
- **Then** it responds 200

### CA-RF06-19 — Without a valid session, 401 before looking at the key

> Added in reinforcement

- **Given** a creation with a valid `Idempotency-Key` and no session
- **When** it is sent
- **Then** it responds 401 and no key is stored

### CA-RF06-20 — The fingerprint identifies the request

> Added in reinforcement

- **Given** the fingerprint of a request (method, route and body)
- **When** it is calculated for equivalent or different requests
- **Then** it is a hexadecimal hash of 64 characters; it is equal if only the order of the fields changes (also nested ones), if there are `undefined` fields or if the method differs in case; an absent body is equivalent to `{}`; and it changes if the amount, a field, the route or the method changes, the order of the elements of a list, or the type of a value (`1` versus `"1"`)

### CA-RF06-21 — An unexpected failure when claiming the key is not disguised as "in progress"

> Added in reinforcement

- **Given** that the database fails when saving the key with an error that is not a duplicate key (no code, or with another code such as 121)
- **When** a creation arrives with a valid `Idempotency-Key`
- **Then** it responds 500, the creation is not executed and no record is created (it does not respond 409)

### CA-RF06-22 — If the key is released in between, it is claimed again

> Added in reinforcement

- **Given** that when claiming the key the database answers "already exists", but when it is queried it is no longer there (the request that held it released it)
- **When** the creation arrives
- **Then** it is claimed again (2 attempts in total), executed and responds 201 with a single record

### CA-RF06-23 — The claim retry is limited to one

> Added in reinforcement

- **Given** that the database answers "already exists" on every claim attempt, and the key does not appear when queried
- **When** the creation arrives
- **Then** after 2 attempts in total it responds 409 with `message` "La petición ya se está procesando: espera su resultado antes de reintentar", without executing anything and without getting stuck in an infinite loop

> Pending decision: the number of attempts (2) comes from the code, not from an RF. Confirm that "retry only once" is the desired rule.

### CA-RF06-24 — The abandonment limit is exactly 2 minutes

> Added in reinforcement

- **Given** an IN_PROGRESS key of the same request
- **When** its age is exactly 2 minutes (120.000 ms) and the request arrives
- **Then** it still blocks: it responds 409 and nothing is created
- **And when** its age is 2 minutes and 1 ms, it is considered abandoned: it is claimed again, executed and responds 201

### CA-RF06-25 — If the response cannot be saved, the creation is still answered

> Added in reinforcement

- **Given** that the creation ran fine but the database fails when saving the key's response
- **When** the request finishes
- **Then** the client still receives 201 with the created record, a note is left in the error log with the message "No se pudo guardar la respuesta de la clave <id de la clave>" and the original error, and the key stays IN_PROGRESS: an immediate retry with the same key responds 409 and does not create a second record

### CA-RF06-26 — If the key cannot be released, the original error is answered

> Added in reinforcement

- **Given** a request with a key that fails (for example, 400 because of amount 0) and the database fails when releasing the key
- **When** the request finishes
- **Then** the client receives the original error (400, not a 500), and a note is left with the message "No se pudo liberar la clave <id de la clave>" and the database error

### CA-RF06-27 — The fingerprint has a stable format

> Added in reinforcement

- **Given** that fingerprints are stored in the database and compared in later requests, even after a new deployment
- **When** the fingerprint of a request is calculated
- **Then** it is the hexadecimal SHA-256 of the text `METODO RUTA` (method in upper case), a line break and the body in canonical JSON without spaces; for example `POST /transactions\n{"amount":45000,"type":"EXPENSE"}`, and with an absent body `POST /transactions\n{}`

### CA-RF06-28 — The body fields are sorted by character code

> Added in reinforcement

- **Given** a body with several fields, in any order of arrival
- **When** the fingerprint is calculated
- **Then** the keys are sorted ascending by character code (upper case goes before lower case: `{"B":2,"a":1}`), with the same result for all permutations of the fields, and separated by a comma

### CA-RF06-29 — Nulls, primitives and lists in the body

> Added in reinforcement

- **Given** a body with `null` values, text, booleans, lists and objects inside lists
- **When** the fingerprint is calculated
- **Then** they are serialized as JSON (`null`, `"x"`, `true`), lists keep their order and separate their elements with a comma, objects inside lists are also sorted, and an `undefined` inside a list counts as `null`, as in JSON

---

## Package 2.2.6 — Transactions CRUD (`POST`, `GET`, `PATCH` and `DELETE /transactions`)

The CRUD is already implemented and merged (packages 2.2.1 to 2.2.3) with 167 tests in `src/transactions/` (including those of the schema and the cursor) that carry no criterion ID. These criteria were written **after the fact** to provide traceability: each one names the **existing test** that covers it, and those with a **new test** come from gaps left by Stryker (`transactions.service.ts` 88,51 %, `cursor.ts` 75 %). All are marked "Added in reinforcement" and need the developer's approval. The existing tests are not renamed or touched.

> Pending decision (1): **numbering.** The registration criteria (RF-06) continue from CA-RF06-30 because CA-RF06-01 to 29 already belong to deduplication (2.2.7, provisionally anchored to RF-06). If an RF of its own is created for deduplication and renumbered, these would start at CA-RF06-01.

> Pending decision (2): **listing and deletion have no RF of their own.** RF-08 talks about editing; there is no RF for listing or deleting transactions. I propose anchoring deletion to RF-08 (CA-RF08-16 onward) and listing to RF-09 (CA-RF09-02 onward, because of the query by date).

> Pending decision (3): **traceability of the existing tests.** I propose not renaming them and keeping the "existing test" table of these criteria. If you prefer that each `it(...)` starts with its ID (as the rule requires for new tests), the CRUD tests would have to be renamed in a separate commit.

### RF-05 — Register by choosing income or expense

#### CA-RF05-01 — A single endpoint registers income and expenses

> Added in reinforcement · Existing test: «registra un egreso…» and «el mismo endpoint registra ingresos…»

- **Given** a user with a session
- **When** they send `POST /transactions` with `type` `EXPENSE` and, in another request, with `type` `INCOME` (each with a category of its type)
- **Then** both respond 201 with the `type` sent; the type is set by the client in the body and there are no separate routes for income and expense

#### CA-RF05-02 — The type is required and only allows INCOME or EXPENSE

> Added in reinforcement · Existing test: «tipo desconocido» and «falta el campo obligatorio tipo»

- **Given** a record without `type` or with a `type` other than `INCOME` and `EXPENSE`
- **When** it is sent
- **Then** it responds 400 with a message that starts with `type` and nothing is saved

### RF-06 — Register a transaction with description, amount, date, category and method

#### CA-RF06-30 — Correct registration

> Added in reinforcement · Existing test: «registra un egreso y devuelve la transacción como quedó guardada…»

- **Given** a valid expense of $45.000, date 2026-10-20, general category "Alimentación", method CASH and description "Mercado de la semana"
- **When** `POST /transactions` is sent
- **Then** it responds 201 with exactly `id`, `type`, `amount`, `date` (`YYYY-MM-DD`), `categoryId`, `category` (id, name, type, isDefault, systemKey), `paymentMethod`, `description`, `flowType` `REGULAR` and `createdAt`

#### CA-RF06-31 — Own custom category

> Added in reinforcement · Existing test: «acepta una categoría personalizada del propio usuario»

- **Given** a custom category of the user, of the same type as the transaction
- **When** they register a transaction with it
- **Then** it responds 201 and `category.isDefault` is `false`

#### CA-RF06-32 — The transaction is stored under the session's user

> Added in reinforcement · Existing test: «la transacción queda a nombre del usuario del JWT…»

- **Given** a valid record
- **When** it is saved
- **Then** it is stored with the session's `userId`, `flowType` `REGULAR` and the date at midnight UTC of the indicated day

#### CA-RF06-33 — The description is optional

> Added in reinforcement · Existing test: «sin descripción queda con descripción vacía»

- **Given** a valid record without `description`
- **When** it is sent
- **Then** it responds 201 with `description` equal to `""`

#### CA-RF06-34 — Description limit

> Added in reinforcement · Existing test: «descripción de más de 200 caracteres» and «descripción que no es texto» (rejections) · **New test:** the exact boundary

- **Given** a description of exactly 200 characters
- **When** it is registered
- **Then** it responds 201 and returns it in full
- **And when** it has 201 characters or is not text, it responds 400 with a message that starts with `description`

#### CA-RF06-35 — Valid amounts

> Added in reinforcement · Existing test: «acepta un entero / un decimal de 2 cifras / el monto mínimo» · **New test:** the exact cap

- **Given** an amount of 45000, 1234,56, 0,01 or exactly 999.999.999.999 (the cap)
- **When** it is registered
- **Then** it responds 201 and returns the same amount

#### CA-RF06-36 — Invalid amounts

> Added in reinforcement · Existing test: «monto en cero / negativo / que no es número / con 3 decimales / sobre el tope»

- **Given** an amount of 0, negative, text, with 3 decimals or of 1.000.000.000.000
- **When** it is registered
- **Then** it responds 400 with a message that starts with `amount` and nothing is saved

#### CA-RF06-37 — Invalid dates

> Added in reinforcement · Existing test: «fecha con otro formato / que no existe en el calendario / con hora / vacía»

- **Given** a date `20-10-2026`, `2026-02-30`, `2026-10-20T10:00:00Z` or empty
- **When** it is registered
- **Then** it responds 400 with a message that starts with `date` and nothing is saved

#### CA-RF06-38 — Required fields

> Added in reinforcement · Existing test: «falta el campo obligatorio %s»

- **Given** a record missing `type`, `amount`, `date`, `categoryId` or `paymentMethod`
- **When** it is sent
- **Then** it responds 400 with a message that starts with the missing field and nothing is saved

#### CA-RF06-39 — Several problems at once

> Added in reinforcement · Existing test: «informa varios problemas a la vez, uno por campo»

- **Given** a record with `type`, `amount`, `date`, `categoryId` and `paymentMethod` all invalid at once
- **When** it is sent
- **Then** it responds 400 with one message per field

#### CA-RF06-40 — The client does not decide the server's fields

> Added in reinforcement · Existing test: «rechaza el campo %s: el cliente no lo decide…»

- **Given** a record that includes `userId`, `flowType`, `cardId`, `debtId`, `id`, `createdAt` or `category`
- **When** it is sent
- **Then** it responds 400 with a message that mentions the field (it is rejected, not ignored) and nothing is saved

#### CA-RF06-41 — The category must be available and of the same type

> Added in reinforcement · Existing test: «responde 400 … si la categoría no existe / es de otro usuario / es de otro tipo»

- **Given** a `categoryId` that does not exist, that is a custom category of another user, or whose type does not match the transaction's
- **When** it is registered
- **Then** it responds 400 with a message that starts with `categoryId` and nothing is saved

#### CA-RF06-42 — Without a valid session

> Added in reinforcement · Existing test: «responde 401 %s y no guarda nada»

- **Given** a request without a token or with a token that this backend did not issue
- **When** `POST /transactions` is sent
- **Then** it responds 401 with `message` "Sesión inválida o vencida" and nothing is saved

### RF-07 — Payment method

#### CA-RF07-01 — Accepted methods

> Added in reinforcement · **New test** (today only CASH and TRANSFER are exercised; DEBIT is not)

- **Given** a valid record with `paymentMethod` `CASH`, `DEBIT` or `TRANSFER`
- **When** it is sent
- **Then** it responds 201 with that method

#### CA-RF07-02 — The credit card is not a transaction method

> Added in reinforcement · Existing test: «método de pago CREDIT_CARD» and «el mensaje de CREDIT_CARD explica…»

- **Given** a record with `paymentMethod` `CREDIT_CARD`
- **When** it is sent
- **Then** it responds 400 with the message "paymentMethod debe ser CASH, DEBIT o TRANSFER; las compras con tarjeta de crédito se registran en el módulo de tarjetas" and nothing is saved

#### CA-RF07-03 — An unknown method

> Added in reinforcement · Existing test: «método de pago desconocido»

- **Given** a record with `paymentMethod` `CHEQUE`
- **When** it is sent
- **Then** it responds 400 with a message that starts with `paymentMethod`

### RF-08 — Edit a transaction (`PATCH /transactions/:id`)

#### CA-RF08-01 — Changes only what is sent

> Added in reinforcement · Existing test: «cambia solo lo que se envía y devuelve la transacción completa…»

- **Given** an ordinary own transaction
- **When** a `PATCH` is sent with only `amount`
- **Then** it responds 200 with the complete, updated transaction, with its category; the other fields do not change

#### CA-RF08-02 — All fields at once

> Added in reinforcement · Existing test: «edita todos los campos a la vez…»

- **Given** an own transaction
- **When** `type`, `amount`, `date`, `categoryId`, `paymentMethod` and `description` are sent
- **Then** it responds 200 and all are updated

#### CA-RF08-03 — Change from expense to income

> Added in reinforcement · Existing test: «permite cambiar un egreso a ingreso (RF-08)…»

- **Given** an own expense
- **When** `type` `INCOME` is sent together with an income category
- **Then** it responds 200 with the transaction converted into income

#### CA-RF08-04 — Change the type without sending a category

> Added in reinforcement · Existing test: «al cambiar el tipo sin enviar categoría responde 400…» (it only checks that it starts with `categoryId`) · **New test:** the exact text

- **Given** an own expense
- **When** only `type` `INCOME` is sent
- **Then** it responds 400 with the message "categoryId es obligatorio al cambiar el tipo: envía una categoría del nuevo tipo" and the transaction does not change

#### CA-RF08-05 — Category not available or of another type

> Added in reinforcement · Existing test: «responde 400 si la categoría es de otro tipo / de otro usuario / inexistente / de egreso al cambiar a ingreso» (it only checks that it starts with `categoryId`) · **New test:** the exact text

- **Given** an own transaction
- **When** a `categoryId` of another type, a custom one of another user or a nonexistent one is sent, with or without `type`; or `type` and a category that is not of the new type
- **Then** it responds 400 with the message "categoryId debe ser una categoría general o tuya del mismo tipo que el movimiento" (not the one from CA-RF08-04) and the transaction does not change

#### CA-RF08-06 — Change only the category

> Added in reinforcement · Existing test: «cambia solo la categoría a otra del mismo tipo»

- **Given** an own transaction
- **When** only a `categoryId` of the same type is sent
- **Then** it responds 200 with the new category

#### CA-RF08-07 — Leave the description empty

> Added in reinforcement · Existing test: «permite dejar la descripción vacía»

- **Given** a transaction with a description
- **When** `description` equal to `""` is sent
- **Then** it responds 200 and the description ends up empty

#### CA-RF08-08 — An empty body

> Added in reinforcement · Existing test: «un cuerpo vacío responde 400…»

- **Given** a `PATCH` with body `{}`
- **When** it is sent
- **Then** it responds 400 ("Debes enviar al menos un campo para modificar") and changes nothing

#### CA-RF08-09 — The same validations as registration

> Added in reinforcement · Existing test: «%s responde 400 con un mensaje que empieza por el campo y no cambia nada»

- **Given** a `PATCH` with amount 0, amount with 3 decimals, nonexistent date or one with another format, unknown type, method `CREDIT_CARD`, description of more than 200 characters or a category that is not an id
- **When** it is sent
- **Then** it responds 400 with a message that starts with the field and changes nothing

#### CA-RF08-10 — The client does not decide the server's fields

> Added in reinforcement · Existing test: «rechaza el campo %s…» (in editing)

- **Given** a `PATCH` that includes `userId`, `flowType`, `cardId`, `debtId`, `id`, `createdAt` or `category`
- **When** it is sent
- **Then** it responds 400 with a message that mentions the field

#### CA-RF08-11 — An id that is not valid

> Added in reinforcement · Existing test: «un id que no es válido responde 400» (editing)

- **Given** a route `PATCH /transactions/abc`
- **When** it is sent
- **Then** it responds 400

#### CA-RF08-12 — Owner only: another user's or nonexistent is 404

> Added in reinforcement · Existing test: «solo el propietario» (it.each) and «la transacción de otro usuario queda intacta»

- **Given** a transaction of another user, or an id that does not exist
- **When** the user tries to edit it
- **Then** it responds 404 "Transacción no encontrada" (without telling the two cases apart, never 403) and the other user's transaction is left intact

#### CA-RF08-13 — Those generated by another module are not edited here

> Added in reinforcement · Existing test: «DINERO_RECIBIDO / ABONO_DEUDA / PAGO_TARJETA» (editing)

- **Given** an own transaction with `flowType` `BORROWED_MONEY`, `DEBT_PAYMENT` or `CARD_PAYMENT`
- **When** an edit is attempted
- **Then** it responds 409 with the message "Esta transacción la genera otro módulo (tarjetas o deudas) y no se puede modificar desde aquí" and does not change

#### CA-RF08-14 — Without a valid session when editing

> Added in reinforcement · Existing test: «sin sesión válida responde 401 y no cambia nada» (editing)

- **Given** a `PATCH` without a valid session
- **When** it is sent
- **Then** it responds 401 and changes nothing

#### CA-RF08-15 — Editing one does not touch anyone else's

> Added in reinforcement · Existing test: «no toca las transacciones de nadie más»

- **Given** several transactions of different users
- **When** the user edits one of their own
- **Then** only that one changes

### RF-08 — Delete a transaction (`DELETE /transactions/:id`)

#### CA-RF08-16 — Delete an own transaction

> Added in reinforcement · Existing test: «elimina la transacción (204, sin cuerpo) y no toca las demás»

- **Given** an ordinary own transaction
- **When** `DELETE /transactions/:id` is sent
- **Then** it responds 204 with no body, the transaction disappears and the others are left intact

#### CA-RF08-17 — Repeating the deletion

> Added in reinforcement · Existing test: «repetir la petición con la transacción ya eliminada responde 404»

- **Given** a transaction already deleted
- **When** the `DELETE` is repeated
- **Then** it responds 404

#### CA-RF08-18 — Deleting another user's or a nonexistent one is 404

> Added in reinforcement · Existing test: «it.each» of DELETE (another user's, nonexistent)

- **Given** a transaction of another user, or an id that does not exist
- **When** the user tries to delete it
- **Then** it responds 404 and the other user's transaction is not deleted

#### CA-RF08-19 — An id that is not valid when deleting

> Added in reinforcement · Existing test: «un id que no es válido responde 400» (DELETE)

- **Given** a route `DELETE /transactions/abc`
- **When** it is sent
- **Then** it responds 400

#### CA-RF08-20 — Those generated by another module are not deleted here

> Added in reinforcement · Existing test: «responde 409 si la transacción la genera otro módulo…»

- **Given** an own transaction that is not ordinary
- **When** deletion is attempted
- **Then** it responds 409 with the message "… y no se puede eliminar desde aquí" and it is not deleted

#### CA-RF08-21 — Without a valid session when deleting

> Added in reinforcement · Existing test: «sin sesión válida responde 401 y no elimina nada»

- **Given** a `DELETE` without a valid session
- **When** it is sent
- **Then** it responds 401 and deletes nothing

### RF-09 — Past, present or future dates, and querying transactions (`GET /transactions`)

#### CA-RF09-01 — Any real date is accepted

> Added in reinforcement · Existing test: «acepta una fecha pasada / futura / bisiesta»

- **Given** a record with date `2020-01-31`, `2031-12-31` or `2028-02-29`
- **When** it is sent
- **Then** it responds 201 with that same date; each period's balance is calculated with the assigned date (verified in package 3.1.1, CA-RF14 and CA-RF20)

#### CA-RF09-02 — Shape of the listing response

> Added in reinforcement · Existing test: «devuelve la forma acordada: items y nextCursor…»

- **Given** an own transaction with a category
- **When** `GET /transactions` is queried
- **Then** it responds 200 with exactly `items` and `nextCursor`; each item carries the complete category

#### CA-RF09-03 — Listing order

> Added in reinforcement · Existing test: «ordena por fecha descendente y, a igual fecha, la registrada más recientemente primero»

- **Given** transactions with different dates and several on the same date
- **When** they are listed
- **Then** they come from the most recent date to the oldest and, on the same date, the most recently registered first

#### CA-RF09-04 — Only the user's own

> Added in reinforcement · Existing test: «solo devuelve las transacciones del propio usuario» and «un filtro no deja ver transacciones de otro usuario»

- **Given** transactions of another user
- **When** the user lists, with or without filters
- **Then** none of another user's appears

#### CA-RF09-05 — No category and empty list

> Added in reinforcement · Existing test: «una transacción sin categoría trae categoria null» and «sin transacciones devuelve la lista vacía y sin cursor»

- **Given** a transaction without a category, or a user without transactions
- **When** they list
- **Then** the item carries `category` `null`; without transactions, `items` is `[]` and `nextCursor` is `null`

#### CA-RF09-06 — From/To filter

> Added in reinforcement · Existing test: «desde y hasta incluyen los dos extremos», «solo desde», «solo hasta» and «desde igual a hasta trae un solo día»

- **Given** transactions on several dates
- **When** `from` and `to` are used (both inclusive), only one of the two, or both equal
- **Then** those in the range come back, without the missing limit, or those of a single day

#### CA-RF09-07 — Filters by type, category and method, combinable

> Added in reinforcement · Existing test: «filtra por tipo», «filtra por categoría», «filtra por método de pago» and «combina varios filtros»

- **Given** transactions of different types, categories and methods
- **When** filtering by one or several
- **Then** only those that meet all the filters come back

#### CA-RF09-08 — Progressive loading walks through everything exactly once

> Added in reinforcement · Existing test: «encadenar los cursores recorre todo una sola vez…» (uses `limit=2`) · **New test:** with a limit greater than 2

- **Given** 7 transactions and `limit=3`
- **When** the `nextCursor`s are chained from the first page
- **Then** all 7 are walked exactly once, in order, in 3 pages (3, 3 and 1) and the last one carries `nextCursor` `null` (the cursor is built from the last transaction delivered on the page, not from another one)

#### CA-RF09-09 — Total that is a multiple of the limit

> Added in reinforcement · Existing test: «si el total es múltiplo del límite, la última página ya viene con nextCursor null»

- **Given** 4 transactions and `limit=2`
- **When** the second page is requested
- **Then** it carries 2 items and `nextCursor` `null`

#### CA-RF09-10 — The cursor is stable

> Added in reinforcement · Existing test: «registrar movimientos mientras se hace scroll no repite ni salta transacciones», «los filtros se mantienen entre páginas» and «con el mismo día en varias transacciones…»

- **Given** a walk through the pages
- **When** new transactions are registered between pages, or there are several transactions on the same day
- **Then** no transactions are repeated or skipped, and the filters are kept between pages

#### CA-RF09-11 — Default limit

> Added in reinforcement · Existing test: «el límite por defecto es 20»

- **Given** more than 20 transactions
- **When** they are listed without `limit`
- **Then** 20 items and a `nextCursor` come back

#### CA-RF09-12 — Invalid parameters

> Added in reinforcement · Existing test: it.each «parámetros inválidos» (malformed from/to, `from` later than `to`, type, categoryId, paymentMethod CREDIT_CARD, limit 0, 101, text and decimal, another user's cursor, unknown parameter)

- **Given** any of those invalid parameters
- **When** it is queried
- **Then** it responds 400 with a message that mentions the field

#### CA-RF09-13 — A malformed cursor is rejected

> Added in reinforcement · Existing test: «cursor que no es de este endpoint» (`esto-no-es-un-cursor`) · **New test:** cursors that contain a valid one but with extra text

- **Given** the text of a valid cursor (`<milisegundos>_<id de 24 hex>`) with text added before or after, before encoding it
- **When** it is sent as `cursor`
- **Then** it responds 400 with the message "cursor no es válido: usa el nextCursor de la página anterior"; only an exact cursor is accepted

#### CA-RF09-14 — Without a valid session when listing

> Added in reinforcement · Existing test: «sin sesión válida responde 401»

- **Given** a `GET /transactions` without a valid session
- **When** it is sent
- **Then** it responds 401 with `message` "Sesión inválida o vencida"

### Equivalent mutants (not pursued)

- `transactions.service.ts` line 78 (`Object.values(dto).every(...)`): over HTTP only an empty body or one with defined values arrives, and in both cases the result is identical; it only differs with `undefined` keys, which JSON does not send.
