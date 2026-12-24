# Acceptance criteria — 2.3 Categorization

Status: Draft

## Package 2.3.4 — Categorization tests (`GET`, `POST`, `PATCH` and `DELETE /categories`)

The category CRUD is already implemented and merged (packages 2.3.1 to 2.3.3) with its tests in `src/categories/` (`categories.integration.spec.ts`, `category.schema.spec.ts` and `category-seeder.spec.ts`), which carry no criterion ID. These criteria were written **after the fact** to provide traceability: each one names the **existing test** that covers it, and those with a **new test** come from gaps left by Stryker (`categories.service.ts` 86,96 %, `category-seeder.service.ts` 92,31 %). All are marked "Added in reinforcement" and need the developer's approval. The existing tests are not renamed or touched; the only change is that the harness's `aggregate` model is made more faithful (see CA-RF10-11).

This file is separate from `02-transactions.md` so as not to collide with the section of package 2.2.6 that is on another branch.

> Pending decision (1): **the category listing has no RF of its own.** RF-10 is create, RF-11 is edit and delete, RF-12 is reassign. I propose anchoring the listing to RF-10 (the category selector when registering a transaction) and the seeding of the general categories to RF-12 (the "Otros" fallback category).

> Pending decision (2): **traceability.** As in 2.2.6, I propose not renaming the existing tests and keeping the "existing test" table of these criteria.

### RF-10 — Create custom categories and list the available ones

#### CA-RF10-01 — Create a custom category

> Added in reinforcement · Existing test: «crea una categoría personalizada del usuario del JWT, con 0 movimientos (201)»

- **Given** a user with a session
- **When** they send `POST /categories` with `name` "Mascotas" and `type` `EXPENSE`
- **Then** it responds 201 with exactly `id`, `name`, `type`, `isDefault` `false`, `systemKey` `null`, `entries` `0` and `usageCount` `0` (issue #117, `11-usage-data.md`); the category is stored under the session's user and with `isFallback` `false`

#### CA-RF10-02 — Leading and trailing spaces are trimmed

> Added in reinforcement · Existing test: «recorta los espacios del nombre»

- **Given** a name `  Mascotas  `
- **When** it is created
- **Then** the name ends up as "Mascotas"

#### CA-RF10-03 — A name already used by a general category is 409

> Added in reinforcement · Existing test: «responde 409 si el nombre repite una general del mismo tipo» and «la misma general sin tilde y en mayúsculas»

- **Given** the general expense category "Alimentación"
- **When** the user creates an expense named "alimentación" or "ALIMENTACION"
- **Then** it responds 409 with `message` "Ya existe una categoría con ese nombre" and `error` "Conflict"; names are compared ignoring case and accents

#### CA-RF10-04 — A name already used by one of the user's own is 409

> Added in reinforcement · Existing test: «responde 409 si el nombre repite una categoría personalizada propia del mismo tipo»

- **Given** an own custom expense category "Mascotas"
- **When** they create another expense named "mascotas"
- **Then** it responds 409

#### CA-RF10-05 — The same name in another type, or another user's name, is allowed

> Added in reinforcement · Existing test: «permite el mismo nombre en otro tipo, y el de una personalizada de otro usuario»

- **Given** the general expense category "Alimentación" and a custom expense category "Gimnasio" belonging to another user
- **When** the user creates "Alimentación" as **income** and "Gimnasio" as an expense
- **Then** both respond 201

#### CA-RF10-06 — Invalid data

> Added in reinforcement · Existing test: it.each «responde 400 con un mensaje que empieza por el campo»

- **Given** a name that is empty, only spaces, longer than 40 characters or not text; no name; an unknown or missing type; or the fields `isDefault`, `systemKey` or `userId`, which the client does not decide
- **When** `POST /categories` is sent
- **Then** it responds 400 with a message that mentions the field and nothing is created

#### CA-RF10-07 — The name allows exactly 40 characters

> Added in reinforcement · Existing test: «nombre de más de 40 caracteres» (the rejection) · **New test:** the exact boundary

- **Given** a name of exactly 40 characters
- **When** it is created
- **Then** it responds 201 and returns it in full

#### CA-RF10-08 — The user sees the general categories and their own, never another user's

> Added in reinforcement · Existing test: «devuelve las generales y las del usuario, nunca las de otro, ordenadas…» and «cada item trae id, name, type, isDefault, systemKey y entries, y nada interno»

- **Given** general categories, own categories and categories of another user
- **When** they query `GET /categories`
- **Then** it responds 200 with `items` that include the general and own categories, none from another user; each item carries exactly `id`, `name`, `type`, `isDefault`, `systemKey` (stable system key, `null` on custom categories; ADR-0019), `entries` and `usageCount` (issue #117, `11-usage-data.md`)

#### CA-RF10-09 — Listing order

> Added in reinforcement · Existing test: «…ordenadas por tipo, generales primero y por nombre» (it does not detect the general-first criterion being inverted) · **New test:** with several general and own categories inserted out of order

- **Given** several general and custom categories, expense and income, inserted in any order
- **When** they query `GET /categories`
- **Then** they come sorted by type (`EXPENSE` before `INCOME`), within each type the general ones before the own ones, and within each group by name ascending

#### CA-RF10-10 — Filter by type

> Added in reinforcement · Existing test: «el filtro type devuelve solo las de ese tipo» and «responde 400 si type no es INCOME ni EXPENSE»

- **Given** categories of both types
- **When** they query with `type=EXPENSE` or `type=INCOME`
- **Then** only those of that type come back; with `type=OTRO` it responds 400 with the message `type debe ser INCOME o EXPENSE`

#### CA-RF10-11 — `entries` counts only the user's own transactions

> Added in reinforcement · Existing test: «movimientos cuenta solo las transacciones del propio usuario»

- **Given** own and another user's transactions in several categories
- **When** they query `GET /categories`
- **Then** each category counts only the transactions of the session's user that use it

> Harness note: today the in-memory transaction model of that test ignores the `$group` stage of the aggregation query, so the test does not detect a broken `$group`. For this test the harness will be made to interpret `$group` (group by `$categoryId` and sum 1) and to fail if the query is invalid, as MongoDB would. It does not change what the test expects.

#### CA-RF10-12 — Without a valid session

> Added in reinforcement · Existing test: «%s responde 401 y no cambia nada» (GET, POST, PATCH and DELETE)

- **Given** a request without a valid session to any of the four endpoints
- **When** it is sent
- **Then** it responds 401 with `message` "Sesión inválida o vencida" and changes nothing

#### CA-RF10-13 — The category schema

> Added in reinforcement · Existing test: `category.schema.spec.ts` (optional owner, ADR-002; type `INCOME` or `EXPENSE`; required name, trimmed, 1 to 40 characters; `isDefault` and `isFallback` default to `false`; `systemKey` defaults to `null`; index by user and type; collection `categories`)

- **Given** the Mongoose schema of `Category`
- **When** documents are validated
- **Then** those rules hold: the owner is optional and defaults to `null` (this is how general categories are represented), and a new category is custom

### RF-11 — Edit and delete one's own custom categories

#### CA-RF11-01 — Rename a custom category

> Added in reinforcement · Existing test: «renombra una categoría personalizada y devuelve su conteo de movimientos»

- **Given** an own custom category "Mascotas" with 1 transaction
- **When** they send `PATCH /categories/:id` with `name` `  Mascotas y veterinario `
- **Then** it responds 200 with the trimmed name, the same `type` and `entries` 1

#### CA-RF11-02 — Change only the case or accents of one's own name

> Added in reinforcement · Existing test: «permite cambiar solo mayúsculas o tildes del propio nombre»

- **Given** an own custom category "mascotas"
- **When** they rename it to "Mascotas"
- **Then** it responds 200 (it does not clash with itself)

#### CA-RF11-03 — Renaming to a name already used is 409

> Added in reinforcement · Existing test: «responde 409 si el nuevo nombre choca con otra categoría del mismo tipo»

- **Given** an own custom category and the general "Alimentación" of the same type
- **When** they rename it to "Alimentacion"
- **Then** it responds 409

#### CA-RF11-04 — General categories are neither modified nor deleted: 403

> Added in reinforcement · Existing test: «responde 403 si es una categoría general» (PATCH) and «responde 403 si es una general de egreso / la de respaldo / una general de ingreso» (DELETE)

- **Given** a general category, including the fallback one
- **When** the user tries to rename or delete it
- **Then** it responds 403 with `message` "Las categorías generales no se pueden modificar" (or "… eliminar") and `error` "Forbidden", and the category does not change

#### CA-RF11-05 — Nonexistent or another user's is 404

> Added in reinforcement · Existing test: «responde 404 con el mismo mensaje si la categoría no existe / es de otro usuario» (PATCH) and «responde 404 si la categoría no existe / es de otro usuario» (DELETE)

- **Given** an id of a category that does not exist or is a custom category of another user
- **When** the user tries to rename or delete it
- **Then** it responds 404 "Categoría no encontrada" (without telling the two cases apart, never 403) and changes nothing

#### CA-RF11-06 — Invalid data when renaming and deleting

> Added in reinforcement · Existing test: «responde 400: id inválido / nombre vacío / intento de cambiar el tipo» and «responde 400 si el id no es válido» (DELETE)

- **Given** an id that is not valid, an empty name, or a `type` in the `PATCH` body (the type is not changed)
- **When** it is sent
- **Then** it responds 400 with a message that mentions the field; for an invalid id on `DELETE`, the message is `["id debe ser un id de categoría válido"]`

### RF-12 — Reassign transactions to "Otros" when deleting a category

#### CA-RF12-01 — Deleting reassigns to "Otros egresos"

> Added in reinforcement · Existing test: «elimina la categoría y reasigna sus movimientos a "Otros egresos" del mismo tipo (204)»

- **Given** a custom expense category with 2 own transactions and another category with 1 transaction
- **When** `DELETE /categories/:id` is sent
- **Then** it responds 204 with no body, the category disappears, the 2 transactions move to "Otros egresos" and the other one does not change

#### CA-RF12-02 — An income category reassigns to "Otros ingresos"

> Added in reinforcement · Existing test: «una categoría de INCOME reasigna a "Otros ingresos", no a la de egresos»

- **Given** a custom income category with one transaction
- **When** it is deleted
- **Then** the transaction moves to "Otros ingresos"

#### CA-RF12-03 — Other users' transactions are not touched

> Added in reinforcement · Existing test: «no toca los movimientos de otros usuarios»

- **Given** a transaction of another user that uses a category (in the test data)
- **When** the user deletes that category from their list
- **Then** the other user's transaction keeps its `categoryId`

#### CA-RF12-04 — No transaction is left without a category

> Added in reinforcement · Existing test: «ninguna transacción queda sin categoría tras eliminar»

- **Given** a custom category with transactions
- **When** it is deleted
- **Then** all transactions point to a category that exists

#### CA-RF12-05 — If the reassignment fails, the category is not deleted

> Added in reinforcement · Existing test: «si falla la reasignación no se elimina la categoría, para poder reintentar»

- **Given** that the database fails when reassigning the transactions
- **When** `DELETE /categories/:id` is sent
- **Then** it responds 500 and the category still exists, so the request can be repeated

#### CA-RF12-06 — Without a fallback category nothing is deleted

> Added in reinforcement · **New test** (today this error branch is not covered)

- **Given** that the general fallback category of the type does not exist (a data error, not the client's) and a custom expense category with transactions
- **When** `DELETE /categories/:id` is sent
- **Then** it responds 500 with `message` "No existe la categoría general de respaldo de EXPENSE", the category is not deleted and the transactions are not touched

#### CA-RF12-07 — The initial general categories

> Added in reinforcement · Existing test: `category-seeder.spec.ts`, block «Categorías generales iniciales» (five expense categories, "Salario" and "Otros ingresos" as income, one fallback per type, no repeated names within a type, all valid according to the schema)

- **Given** the list of general categories with which an empty database starts
- **When** it is reviewed
- **Then** there is exactly one fallback per type ("Otros egresos" and "Otros ingresos"), no name is repeated within the same type ignoring case, all comply with the schema and each carries its `systemKey` (Alimentación `FOOD`, Transporte `TRANSPORT`, Hogar `HOME`, Salud `HEALTH`, Otros egresos `OTHER_EXPENSES`, Salario `SALARY`, Otros ingresos `OTHER_INCOME`); there are seven categories, and `systemKey` exists only on the general ones (custom ones carry `null`)

#### CA-RF12-08 — Seeding at startup

> Added in reinforcement · Existing test: «siembra las generales cuando la base no tiene ninguna», «las categorías sembradas son generales del sistema…» and «no siembra nada si ya existe alguna general…»

- **Given** a database without general categories (and, in another case, with some)
- **When** the application starts
- **Then** it seeds the general categories with no owner, as defaults and with their `systemKey`; if some general category already exists, it seeds nothing (repeating the startup neither duplicates nor overwrites the administrator's changes)

#### CA-RF12-09 — Seeding leaves a record

> Added in reinforcement · **New test**

- **Given** a database without general categories
- **When** it starts and seeds
- **Then** it leaves a record in the log with the message "Categorías generales sembradas: <número de categorías sembradas>"

### Equivalent mutants (not pursued)

- `categories.service.ts` line 19 (`.trim()` and `toLocaleLowerCase` → `toLocaleUpperCase` in `normalize`): the names already arrive trimmed (the DTO and the schema do it) and comparing in upper or lower case gives the same result.
- `categories.service.ts` line 56 (`{ sensitivity: 'base' }` → `{}`): it only changes the order between two names that differ only in case or accents, and the uniqueness by normalized name (CA-RF10-03 to CA-RF10-05) prevents them from coexisting.
- `categories.service.ts` line 108 (`findByIds` asks for all the categories instead of the indicated ones): it only changes how many the database returns, not the result, because the caller looks up by id.
