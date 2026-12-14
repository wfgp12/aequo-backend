# Acceptance criteria — 4. Savings

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, fields, enumerations, codes, the `X-Time-Zone` header and class and method names. The validation `message` values remain in Spanish and start with the field name in English (`from no puede ser posterior a to`); the recommendation texts and the system category names do too. The values of the comparison `type` parameter keep the lowercase style (`balance`, `income-expenses`, `category`).

Status: Approved (2026-11-04)

## Package 4.1.1 — Model the Savings goal entity (RF-21)

### Scope

Only the **entity** (Mongoose schema) of the savings goal is included. The CRUD, the endpoints, the adjustment of an existing goal (CU-10, flow 2a), the calculation of the available amount (RF-22) and that of the accumulated savings (RF-23) belong to the following packages and are **not** covered here. The criteria describe what the model accepts, what it rejects with a validation error and the uniqueness constraints it declares, so that they can be tested without endpoints (`validateSync()` on a model created with the schema and reading `schema.indexes()`, like `src/transactions/transaccion.schema.spec.ts` and `src/usuarios/usuario.schema.spec.ts`; the repo has no in-memory database with real indexes, so uniqueness is verified through the declared index).

### Sources

- RF-21 (Requirements Specification): «define a monthly savings goal, either as a percentage of their income or as a fixed amount».
- CU-10 and the logical model of `savinggoals` (Technical Design Document v2.0): fields `userId` (FK, index), `goalType: GoalType`, `targetValue: Number`, `period: Date` (index), `actualSavings: Number`; enumeration `GoalType` = `PERCENTAGE`, `FIXED_AMOUNT`. CU-10 says the percentage is «of own income» and that if a goal for the period already exists it is adjusted «instead of duplicating it».
- `CLAUDE.md` section 5: `savinggoals` is a **monthly** instance (one document per period with its `actualSavings`); the accumulated amount is calculated, not stored; the user field is named exactly `userId`; `GoalType` is a closed enumeration validated in the schema; relations by reference (ADR-001). Own income excludes `BORROWED_MONEY` (ADR-014), but that base is used by the calculation of the available amount (RF-22), not by the schema.

### Naming contract (approved)

- Enumeration `GoalType` with exactly the values `PERCENTAGE` and `FIXED_AMOUNT`, in `src/savings/goal-ahorro.enums.ts`.
- Schema `SavingGoalSchema` and entity `SavingGoal`, in `src/savings/goal-ahorro.schema.ts`; collection `savinggoals`.

### Discrepancy detected with the Notion board

The Notion board summarizes this package as «goal with target amount and deadline». That does **not** match RF-21 or the v2.0 design: the goal is **monthly** (the deadline is the month itself, the `period`, not a due date) and is defined as a **percentage of own income or a fixed amount**, not as a single amount to reach. The name `targetValue` in the logical model probably gave rise to the «target amount» reading. These criteria follow RF-21 and the design; the board text should be corrected.

### Decisions approved by the developer (2026-11-04)

1. Paths of the schema and the enumeration: those of the naming contract.
2. The schema carries `createdAt` and `updatedAt` (`timestamps`).
3. `targetValue` = 0 is rejected for both types.
4. Percentage: a number from 0 to 100 (20 = 20 %), greater than 0 and up to 100 inclusive.
5. A fixed amount greater than the month's own income is accepted by the model; it is handled by the calculation of the available amount (RF-22).
6. `period` is normalized to the first day of the month at 00:00 UTC; future and old periods are accepted.
7. `actualSavings` is optional and defaults to 0.
8. A negative `actualSavings` is accepted.

---

## RF-21 — Monthly savings goal (percentage or fixed amount)

### Shape of the document

#### CA-RF21-01 — A valid percentage goal is accepted

- **Given** a valid `userId`
- **When** a goal is created with `goalType` `PERCENTAGE`, `targetValue` 20, `period` `2026-11-01` (UTC) and no `actualSavings`
- **Then** the validation reports no errors and the document keeps those values

#### CA-RF21-02 — A valid fixed-amount goal is accepted

- **Given** a valid `userId`
- **When** a goal is created with `goalType` `FIXED_AMOUNT`, `targetValue` 300000, `period` `2026-11-01` (UTC)
- **Then** the validation reports no errors and the document keeps those values

#### CA-RF21-03 — The document stores only the model's fields

- **Given** the savings goal schema
- **When** its fields are listed
- **Then** they are exactly `userId`, `goalType`, `targetValue`, `period` and `actualSavings` (plus `_id`, `__v`, `createdAt` and `updatedAt`); there is **no** accumulated field nor any deadline or due-date field, because the accumulated amount is calculated by adding up the `actualSavings` of each period (CLAUDE.md section 5) and the goal is monthly

#### CA-RF21-04 — The collection is named `savinggoals` and records creation and modification dates

- **Given** the savings goal schema
- **When** its options are read
- **Then** the collection is `savinggoals` and `timestamps` is enabled

### Owner user

#### CA-RF21-05 — `userId` is a reference to a user (ObjectId), named exactly that

- **Given** the savings goal schema
- **When** the `userId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `User` (ADR-001: no embedded documents) and is named exactly `userId`, so that `AuthService.eliminarCuenta()` finds and deletes this collection on its own (RF-04)

#### CA-RF21-06 — Without `userId` the goal is rejected

- **Given** a goal with all other fields valid
- **When** it has no `userId` (absent or `null`)
- **Then** the validation fails with an error on `userId` (unlike `Category`, there are no system goals here: it always belongs to a user)

#### CA-RF21-07 — A `userId` that is not an id is rejected

- **Given** a goal with the other fields valid
- **When** `userId` is the text `no-es-un-id`
- **Then** the validation fails with an error only on `userId`

### Goal type (closed enumeration)

#### CA-RF21-08 — Both `GoalType` values are accepted

- **Given** a goal with the other fields valid
- **When** `goalType` is `PERCENTAGE` and, in another goal, `FIXED_AMOUNT` (with a `targetValue` compatible with each type)
- **Then** both pass validation, and the `GoalType` enumeration has exactly those two values

#### CA-RF21-09 — A type outside the enumeration is rejected

- **Given** a goal with the other fields valid
- **When** `goalType` is `OBJETIVO`, or `percentage` in lowercase, or an empty text
- **Then** the validation fails with an error only on `goalType` (the enumeration is closed and case-sensitive)

#### CA-RF21-10 — Without a goal type it is rejected

- **Given** a goal with the other fields valid
- **When** it has no `goalType`
- **Then** the validation fails with an error on `goalType`

### Goal value

#### CA-RF21-11 — Without a target value it is rejected

- **Given** a goal with the other fields valid
- **When** it has no `targetValue` (absent or `null`)
- **Then** the validation fails with an error on `targetValue`

#### CA-RF21-12 — A value that is not a number is rejected

- **Given** a goal with the other fields valid
- **When** `targetValue` is the text `veinte`
- **Then** the validation fails with an error on `targetValue`

#### CA-RF21-13 — A negative value is rejected, whatever the type

- **Given** a goal with the other fields valid
- **When** `targetValue` is −1 with `goalType` `PERCENTAGE`, and −50000 with `goalType` `FIXED_AMOUNT`
- **Then** both fail with an error on `targetValue`

#### CA-RF21-14 — A zero value is rejected, whatever the type

- **Given** a goal with the other fields valid
- **When** `targetValue` is 0 with `goalType` `PERCENTAGE`, and 0 with `goalType` `FIXED_AMOUNT`
- **Then** both fail with an error on `targetValue` (a goal of 0 % or $0 is the same as having no goal; like `Transaction.amount`, it must be greater than zero)

#### CA-RF21-15 — A percentage within (0, 100] is accepted; one outside the range is rejected

- **Given** a `PERCENTAGE` goal with the other fields valid
- **When** `targetValue` is 0,5, 12,5, 20 or 100, and in other goals 100,01 or 150
- **Then** the first ones pass validation and the latter fail with an error on `targetValue` (the percentage is stored as a number from 0 to 100: 20 means 20 %, not 0.20; it admits decimals; you cannot save more than 100 % of own income)

#### CA-RF21-16 — A positive fixed amount is accepted, with no upper limit in the model

- **Given** a `FIXED_AMOUNT` goal with the other fields valid
- **When** `targetValue` is 1, 300000, 1500000,50 or 999999999
- **Then** all pass validation (the value is in Colombian pesos and admits decimals; the schema does not know the income, so it does not compare the amount with it: that is handled by the calculation of the available amount, RF-22)

### Monthly period

#### CA-RF21-17 — Without a period it is rejected

- **Given** a goal with the other fields valid
- **When** it has no `period` (absent or `null`)
- **Then** the validation fails with an error on `period`

#### CA-RF21-18 — A period that is not a date is rejected

- **Given** a goal with the other fields valid
- **When** `period` is the text `noviembre` or `2026-13-45`
- **Then** the validation fails with an error only on `period`

#### CA-RF21-19 — The first day of the month at 00:00 UTC is kept as is

- **Given** a goal with the other fields valid
- **When** `period` is `2026-11-01T00:00:00Z`, and in another goal `2026-02-01T00:00:00Z`
- **Then** both pass validation and `period` keeps exactly that date

#### CA-RF21-20 — A mid-month date is normalized to the first day of the month at 00:00 UTC

- **Given** a goal with the other fields valid
- **When** `period` is `2026-11-15T18:30:00Z`, or the last instant of the month `2026-11-30T23:59:59Z`, or the last instant of the year `2026-12-31T23:59:59Z`
- **Then** the document stores `2026-11-01T00:00:00Z`, `2026-11-01T00:00:00Z` and `2026-12-01T00:00:00Z` respectively (the month is calculated in UTC and the year does not change), so that two goals of the same month always collide on the unique index of CA-RF21-22

#### CA-RF21-21 — Future and old periods are accepted

- **Given** a goal with the other fields valid
- **When** `period` is `2035-06-01T00:00:00Z` or `2015-01-01T00:00:00Z`
- **Then** both pass validation (the model does not limit the date range)

### Uniqueness: one goal per user and period (CU-10, flow 2a)

#### CA-RF21-22 — The schema prevents two goals of the same user in the same period

- **Given** the savings goal schema
- **When** its indexes are read (`schema.indexes()`)
- **Then** there is a **unique** index on the combination `userId` + `period` (in that order), so that a second document with the same user and the same period would be rejected by the database with a duplicate-key error; the CU-10 2a flow («adjust it instead of duplicating it») is resolved by the 4.1.2 service on top of that constraint

#### CA-RF21-23 — Uniqueness is per user and per period, not global

- **Given** the unique index of CA-RF21-22
- **When** the unique indexes of the schema are inspected
- **Then** the only unique index is the one on `userId` + `period`: there is none on `userId` alone (a user can have one goal for each month) nor on `period` alone (different users can have a goal in the same month), and it does not include `goalType` (so a user cannot have both a percentage goal and a fixed-amount goal in the same month)

### Actual savings of the period

#### CA-RF21-24 — `actualSavings` is numeric and does not accept text

- **Given** a goal with the other fields valid
- **When** `actualSavings` is 150000 (accepted) and, in another goal, the text `mucho` (rejected)
- **Then** the first passes validation and keeps the value, and the second fails with an error only on `actualSavings`

#### CA-RF21-25 — `actualSavings` is optional and is 0 when the goal is created

- **Given** a goal created without specifying `actualSavings`
- **When** the document is read
- **Then** `actualSavings` is 0 and the validation reports no errors (the goal is defined at the start of the month, when there are no actual savings yet; the RF-23 calculation updates it later)

#### CA-RF21-26 — A negative `actualSavings` is accepted

- **Given** a goal with the other fields valid
- **When** `actualSavings` is −25000
- **Then** it passes validation and keeps the value (RF-23 defines it as the difference between what was budgeted and what was spent, which is negative when more than budgeted is spent; the accumulated amount must be able to subtract it)

### Invalid period (added in reinforcement)

#### CA-RF21-27 — The error for an invalid period shows the value that was sent

> Added in reinforcement

- **Given** a goal with the other fields valid
- **When** `period` is the text `noviembre` or `2026-13-45`
- **Then** the `period` error (CA-RF21-18) mentions the text as it was sent, not an already-transformed invalid date, so that the error message the client sees tells them which value could not be interpreted

---

## Package 4.1.2 — Implement goals CRUD (backend) (RF-21)

Status: Approved (2026-11-05)

### Scope

The endpoints to **create, list, retrieve, edit and delete** the user's monthly savings goals are included (EDT criterion: «the user can create, view, edit and delete their goals»). The available amount (RF-22), the accumulated savings and the recommendations are **not** included: the API of this package calculates nothing, it only stores and returns the goal. `actualSavings` is accepted by the API (D4); when RF-23 calculates it this contract will need to be reviewed. The shape of the document (types, ranges, period normalization, unique index) is already covered by CA-RF21-01..27; here we verify how the API exposes it.

### Sources

- RF-21 and CU-10 (main flow: «defines the month's goal as a percentage of own income or as a fixed amount… saves the goal associated with the period»; flow 2a: «a goal already exists for the period: the system allows adjusting it instead of duplicating it»). Neither RF-21 nor CU-10 define routes, filters, editing of specific fields or what happens on deletion; what was not defined was resolved with the developer in decisions D1 to D9 below.
- Repo conventions (`src/transactions`, `src/categories`, `src/reports`): `userId` always comes from the JWT; a nonexistent resource or one belonging to another user responds `404` with the same message (never `403`); a malformed id responds `400` (`IsMongoId`); strict `ValidationPipe` (undeclared field → `400`; `message` is an array with one text per problem that starts with the field name); the error body uses the schemas of `src/common/dto/error-respuesta.dto.ts`; the `POST` that creates data carries `@Idempotente()`; the month is written `YYYY-MM` (the reports `month` parameter).
- `CLAUDE.md`: `savinggoals` is a monthly instance; the user field is named `userId`.

### Proposed contract (the frontend will consume it in 4.1.3)

All routes require `Authorization: Bearer <accessToken>`. Base: `/savings/goals` (D1).

| Operation | Route | Body / query | Success |
|---|---|---|---|
| Create | `POST /savings/goals` | `{ goalType, targetValue, period, actualSavings? }` | `201` + goal |
| List | `GET /savings/goals?from=YYYY-MM&to=YYYY-MM` | optional filters | `200` + `{ items: [goal…] }` |
| Retrieve | `GET /savings/goals/:id` | — | `200` + goal |
| Edit | `PATCH /savings/goals/:id` | `{ goalType?, targetValue?, period?, actualSavings? }`, at least one; if `goalType` is sent, `targetValue` is sent (D6) | `200` + goal |
| Delete | `DELETE /savings/goals/:id` | — | `204` with no body (`409` if the goal has an `actualSavings` other than 0) |

The **goal** returned by all operations has exactly these fields (it carries no `userId`, `_id` or `__v`):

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

`period` is always returned as `YYYY-MM` (the UTC day 1 of the document); `targetValue` and `actualSavings` are numbers; `createdAt` and `updatedAt` are ISO 8601 in UTC (from `createdAt` and `updatedAt`).

### Decisions (D1 to D9 approved by the developer, 2026-11-05)

- **D1 — Route.** Approved: `/savings/goals` (`POST`, `GET`, `GET /:id`, `PATCH /:id`, `DELETE /:id`).
- **D2 — Format of `period` in the API.** Approved: the input accepts `YYYY-MM` or a real calendar date `YYYY-MM-DD` (any day of the month, normalized to the month); the output is always `YYYY-MM`.
- **D3 — List filters.** Approved: optional `from` and `to` in `YYYY-MM`, both inclusive, combinable or separate; no pagination (there is at most one goal per month).
- **D4 — `actualSavings` through the API.** Approved: `actualSavings` **is** accepted by the API, optional, on create (`POST`) and on edit (`PATCH`). It is a number with the schema's rules (it is 0 if not sent, negatives allowed); a non-numeric value responds `400`. It is always returned in the response. Note: RF-23 says actual savings are calculated; when that calculation is implemented this contract will need to be reviewed (the developer accepts this decision).
- **D5 — Editable fields.** Approved: with `PATCH`, `goalType`, `targetValue`, `period` and `actualSavings` are edited. `period` accepts the same formats as on create (D2) and is normalized to the month; if the new month already has another goal of the same user it responds `409` with the duplicate message of D9; moving a goal to its own current month is not a conflict. Follows D6 (if `goalType` is sent, `targetValue` is sent).
- **D6 — Changing the type on edit.** Approved: when editing with `PATCH`, if the body carries `goalType`, `targetValue` is **mandatory in the same body** (percentage and amount are not comparable, just as `PATCH /transactions/:id` requires `categoryId` when changing the type); if it is missing, `400` with a text that starts with `targetValue` and says it must be sent together with `goalType`. Sending only `targetValue` remains valid and is revalidated against the stored `goalType` (cap of 100 if it is `PERCENTAGE`).
- **D7 — Past months.** Approved: goals of any month, past or future, can be created, edited and deleted (consistent with CA-RF21-21).
- **D8 — Deleting a goal with recorded savings.** Approved: `DELETE` of a goal with an `actualSavings` other than 0 responds `409` and does not delete it; with `actualSavings` 0 it responds `204`.
- **D9 — Error messages.** Approved: `404` with `Meta de ahorro no encontrada`; `409` for a duplicate month (on create or on moving with `PATCH`) with `Ya existe una meta de ahorro para ese mes`; `409` when deleting with savings with `No se puede eliminar una meta que ya tiene ahorro registrado` (`error` and `statusCode` according to the standard format).

### Create (`POST /savings/goals`)

#### CA-RF21-28 — Create a percentage goal

- **Given** a user with a session and no goals
- **When** they send `POST /savings/goals` with `{ "goalType": "PERCENTAGE", "targetValue": 20, "period": "2026-11" }`
- **Then** it responds `201` with the goal in the contract's shape: `goalType` `PERCENTAGE`, `targetValue` 20, `period` `"2026-11"`, `actualSavings` 0, an `id` and the dates `createdAt` and `updatedAt`, without `userId`; and the database holds a single document with the user's `userId` and `period` `2026-11-01T00:00:00Z`

#### CA-RF21-29 — Create a fixed-amount goal

- **Given** a user with a session and no goals
- **When** they send `{ "goalType": "FIXED_AMOUNT", "targetValue": 1500000.5, "period": "2026-12" }`
- **Then** it responds `201` with `targetValue` 1500000,5 (not rounded: RNF-11) and `period` `"2026-12"`

#### CA-RF21-30 — The period can be written as a full date and is normalized to the month

- **Given** a user with a session
- **When** they create a goal with `period` `2026-11-15`, another with `2026-12-31` and another with `2028-02-29` (leap year)
- **Then** all three respond `201` and return `period` `"2026-11"`, `"2026-12"` and `"2028-02"`, and in the database they are stored with day 1 at 00:00 UTC

> Decision D2 approved.

#### CA-RF21-31 — A badly written period is rejected

- **Given** a user with a session
- **When** they send `period` `noviembre`, `2026-13`, `2026-00`, `2026-1`, `202611`, `2026-02-30`, `2027-02-29` (2027 is not a leap year) or a date with a time such as `2026-11-15T10:00:00Z`
- **Then** it responds `400` with `message` (array) whose text starts with `period`, and nothing is saved

#### CA-RF21-32 — Required fields missing

- **Given** a user with a session
- **When** they send the body without `goalType`, or without `targetValue`, or without `period`, or `{}`, or with any of them as `null`
- **Then** it responds `400` with one text per missing field that starts with the field name, and nothing is saved

#### CA-RF21-33 — Goal type outside the enumeration

- **Given** a user with a session
- **When** they send `goalType` `OBJETIVO`, `percentage` or an empty text
- **Then** it responds `400` with a text that starts with `goalType`, and nothing is saved

#### CA-RF21-34 — Target value that is not a positive number

- **Given** a user with a session
- **When** they send `targetValue` 0, −5, `"veinte"` or the numeric text `"20"` (with `goalType` `PERCENTAGE` and `FIXED_AMOUNT`)
- **Then** it responds `400` with a text that starts with `targetValue`, and nothing is saved (the JSON must send a number, not a text)

#### CA-RF21-35 — Percentage limits and fixed amount with no cap

- **Given** a user with a session
- **When** they create `PERCENTAGE` goals with `targetValue` 0,5 and 100 (in different months), and others with 100,01 and 150
- **Then** the first two respond `201` and the other two `400` with a text that starts with `targetValue` saying that a percentage cannot exceed 100; a `FIXED_AMOUNT` goal of 999999999 responds `201`

#### CA-RF21-36 — Undeclared fields are rejected

- **Given** a user with a session
- **When** the body also includes `userId`, `id`, `createdAt`, `updatedAt` or any other field
- **Then** it responds `400` with one text for the extra field and nothing is saved (the goal always belongs to the JWT's user)

#### CA-RF21-37 — A goal already exists for that month: 409

- **Given** a user with a `PERCENTAGE` goal of 20 for `2026-11`
- **When** they send another goal for `2026-11` (of the same type, of another type, or with `period` `2026-11-20`)
- **Then** it responds `409` with the message of D9 and the original goal remains intact (same `targetValue`, same `goalType`); the database still has a single document for that month (CU-10 2a: the client adjusts it with `PATCH` instead of duplicating it)

#### CA-RF21-38 — Uniqueness is per user and per month

- **Given** user A with a goal for `2026-11`
- **When** user B creates a goal for `2026-11`, and A creates another for `2026-12`
- **Then** both respond `201`

#### CA-RF21-39 — Two simultaneous requests for the same month: one wins, the other 409

- **Given** a user with no goal for `2026-11`
- **When** they send two `POST` requests at the same time with different idempotency keys for that month
- **Then** one responds `201` and the other `409` (never `500`), and a single document remains

#### CA-RF21-40 — A repetition with the same idempotency key does not create another goal

- **Given** a user who sends `POST /savings/goals` with an `Idempotency-Key` header and gets `201`
- **When** they repeat the same request with the same key
- **Then** they receive the same `201` response (same `id`) with the header `Idempotent-Replayed: true` and there is no second document nor a `409`

#### CA-RF21-41 — The same key with a different request is rejected

- **Given** an idempotency key already used with `{ PERCENTAGE, 20, 2026-11 }`
- **When** `{ PERCENTAGE, 30, 2026-11 }` is sent with the same key
- **Then** it responds `422` and the goal does not change

#### CA-RF21-66 — Create with optional `actualSavings`

- **Given** a user with a session
- **When** they create goals in different months with `actualSavings` 150000, −25000, 0 and without the field
- **Then** all four respond `201` and return `actualSavings` 150000, −25000, 0 and 0 respectively (the value stored in the database equals the one returned)

> Decision D4 approved.

#### CA-RF21-67 — An `actualSavings` that is not a number is rejected on create

- **Given** a user with a session
- **When** they create a goal (otherwise valid) with `actualSavings` `"mucho"`, the numeric text `"150000"`, `null` or `true`
- **Then** it responds `400` with a text that starts with `actualSavings` and nothing is saved

### List (`GET /savings/goals`)

#### CA-RF21-42 — Lists only the user's goals, from most recent to oldest

- **Given** user A with goals for `2026-09`, `2026-11` and `2026-10` (created in that order) and user B with a goal for `2026-11`
- **When** A queries `GET /savings/goals`
- **Then** it responds `200` with `{ "items": [...] }` of exactly three goals in the contract's shape, ordered by `period` descending (`2026-11`, `2026-10`, `2026-09`), without B's; no pagination or cursor

> Decision D3 approved (no pagination).

#### CA-RF21-43 — With no goals, the list is empty

- **Given** a user with no goals
- **When** they query `GET /savings/goals`
- **Then** it responds `200` with `{ "items": [] }` (not `404`)

#### CA-RF21-44 — Filter by month range, endpoints included

- **Given** a user with goals from `2026-08` to `2026-12`, one per month
- **When** they query with `from=2026-09&to=2026-11`, then only `from=2026-11`, then only `to=2026-09`
- **Then** it returns respectively months 11, 10, 09; 12, 11; and 09, 08 (descending, endpoints included)

> Decision D3 approved.

#### CA-RF21-45 — Invalid filters

- **Given** a user with a session
- **When** they send `from=2026-13`, `to=noviembre`, `from=2026-11-01` (with a day), `from=2026-12&to=2026-11` (from later than to) or an unknown parameter such as `type=PERCENTAGE`
- **Then** it responds `400` with `message` (array)

> Decision D3 approved.

### Retrieve a goal (`GET /savings/goals/:id`)

#### CA-RF21-46 — Retrieve one's own goal

- **Given** a goal of the user
- **When** they query `GET /savings/goals/<id>`
- **Then** it responds `200` with exactly the goal in the contract's shape

#### CA-RF21-47 — Nonexistent goal or one of another user: 404, not 403

- **Given** a valid id that does not exist, and another id of a goal of user B
- **When** user A queries each one
- **Then** both respond `404` with the same message (D9), so that it is not revealed which ids exist

#### CA-RF21-48 — Malformed id: 400

- **Given** a user with a session
- **When** they query `GET /savings/goals/abc` (or edit or delete with that id)
- **Then** it responds `400` with `message` (array) that starts with `id` (convention of `/transactions/:id` and `/categories/:id`)

### Edit (`PATCH /savings/goals/:id`)

#### CA-RF21-49 — Adjust the value of the month's goal

- **Given** a `PERCENTAGE` goal of 20 of the user for `2026-11`
- **When** they send `PATCH` with `{ "targetValue": 25 }`
- **Then** it responds `200` with the full goal: `targetValue` 25 and the rest the same (`id`, `goalType`, `period`, `actualSavings`, `createdAt`); `updatedAt` is not earlier than before; the database reflects the change and there is no second document (CU-10 2a)

#### CA-RF21-50 — Change the type and the value at the same time

- **Given** a `PERCENTAGE` goal of 20
- **When** they send `{ "goalType": "FIXED_AMOUNT", "targetValue": 300000 }`
- **Then** it responds `200` with `FIXED_AMOUNT` and 300000; and the other way round, from `FIXED_AMOUNT` 300000 to `{ "goalType": "PERCENTAGE", "targetValue": 15 }` it responds `200`

#### CA-RF21-51 — Only the value is revalidated against the stored type

- **Given** a `PERCENTAGE` goal of 20, and another `FIXED_AMOUNT` of 300000
- **When** `{ "targetValue": 150 }` is sent to the first, and `{ "targetValue": 150 }` to the second
- **Then** the first responds `400` (text that starts with `targetValue`, a percentage cannot exceed 100) and does not change; the second responds `200` with 150 (a fixed amount has no cap); `{ "targetValue": 100 }` is also accepted on the first

#### CA-RF21-52 — Changing the type requires sending the value too

- **Given** a `FIXED_AMOUNT` goal of 300000, and another `PERCENTAGE` of 20
- **When** `{ "goalType": "PERCENTAGE" }` is sent to the first, and `{ "goalType": "FIXED_AMOUNT" }` to the second (without `targetValue`)
- **Then** both respond `400` with a text that starts with `targetValue` and says it must be sent together with `goalType`, and neither changes (D6)

#### CA-RF21-65 — When changing the type, the value sent is validated against the new type

- **Given** a `FIXED_AMOUNT` goal of 300000
- **When** `{ "goalType": "PERCENTAGE", "targetValue": 300000 }` is sent, and on another `PERCENTAGE` goal of 20 `{ "goalType": "FIXED_AMOUNT", "targetValue": 150 }` is sent
- **Then** the first responds `400` (text that starts with `targetValue`, a percentage cannot exceed 100) and the goal does not change; the second responds `200` with `FIXED_AMOUNT` and 150

#### CA-RF21-53 — Invalid values on edit

- **Given** a goal of the user
- **When** they send `{ "targetValue": 0 }`, `{ "targetValue": -3 }`, `{ "targetValue": "20" }`, `{ "goalType": "OBJETIVO", "targetValue": 20 }` or `{ "targetValue": null }`
- **Then** it responds `400` with a text that starts with the invalid field and the goal does not change

#### CA-RF21-54 — Empty body

- **Given** a goal of the user
- **When** they send `PATCH` with `{}`
- **Then** it responds `400` and the goal does not change (same as in `PATCH /transactions/:id`: at least one field)

#### CA-RF21-55 — Non-editable fields are rejected

- **Given** a goal of the user
- **When** the body includes `userId`, `id`, `createdAt` or `updatedAt`, alone or alongside a valid field
- **Then** it responds `400` with one text for the extra field and the goal does not change (not even the valid field that came along)

#### CA-RF21-56 — Repeating the same adjustment is harmless

- **Given** a goal already adjusted to `{ "targetValue": 25 }`
- **When** the same `PATCH` is sent again
- **Then** it responds `200` with the same goal (`PATCH` tolerates being repeated, which is why it carries no `Idempotency-Key`)

#### CA-RF21-57 — Edit the goal of another user or a nonexistent one: 404

- **Given** a goal of user B and a valid id that does not exist
- **When** user A sends them a `PATCH` with a valid body (for example, a change of `targetValue` or of `period`)
- **Then** both respond `404` with the same message and B's goal does not change

#### CA-RF21-68 — Edit the `actualSavings`

- **Given** a goal of the user with `actualSavings` 0
- **When** they send `{ "actualSavings": 150000 }`, then `{ "actualSavings": -25000 }` and then `{ "actualSavings": 0 }`
- **Then** each request responds `200` with that `actualSavings` and the rest of the goal the same; it does not require `targetValue` (only `goalType` requires it, D6)

> Decision D4 approved.

#### CA-RF21-69 — An `actualSavings` that is not a number is rejected on edit

- **Given** a goal of the user
- **When** they send `{ "actualSavings": "mucho" }`, `{ "actualSavings": "150000" }` or `{ "actualSavings": null }`
- **Then** it responds `400` with a text that starts with `actualSavings` and the goal does not change

#### CA-RF21-70 — Move the goal to a free month

- **Given** a goal of the user for `2026-11`, with no other for `2027-01`
- **When** they send `{ "period": "2027-01" }` (and, on another goal, `{ "period": "2027-03-20" }`)
- **Then** it responds `200` with `period` `"2027-01"` (and `"2027-03"` on the other, normalized to the month); the rest of the goal does not change; it does not require `targetValue`; the database still has a single document (the same `id`) and the month `2026-11` is left free, so that the user can create another goal for it (`201`)

> Decisions D2 and D5 approved.

#### CA-RF21-71 — Move the goal to a month that already has another: 409

- **Given** a user with goals for `2026-11` and `2026-12`
- **When** they send to the `2026-11` one `{ "period": "2026-12" }` (or `"2026-12-15"`), alone or alongside other valid fields such as `{ "period": "2026-12", "targetValue": 40 }`
- **Then** it responds `409` with the duplicate message of D9 and neither goal changes (not even the valid field that came along)

#### CA-RF21-72 — Moving a goal to its own month is not a conflict

- **Given** a goal of the user for `2026-11`
- **When** they send `{ "period": "2026-11" }` and then `{ "period": "2026-11-25" }`
- **Then** both respond `200` with `period` `"2026-11"` and the goal intact

#### CA-RF21-73 — A month occupied by another user does not get in the way

- **Given** user A with a goal for `2026-11` and user B with a goal for `2027-01`
- **When** A sends `{ "period": "2027-01" }` to their goal
- **Then** it responds `200` with `period` `"2027-01"` and B's goal does not change

#### CA-RF21-74 — Invalid period on edit

- **Given** a goal of the user
- **When** they send `period` `noviembre`, `2026-13`, `2026-1`, `2027-02-29`, `2026-11-15T10:00:00Z` or `null`
- **Then** it responds `400` with a text that starts with `period` and the goal does not change

#### CA-RF21-75 — Two simultaneous moves to the same month: one wins, the other 409

- **Given** a user with goals for `2026-11` and `2026-12`, and no goal for `2027-01`
- **When** they send two `PATCH` requests at the same time, one to each goal, with `{ "period": "2027-01" }`
- **Then** one responds `200` and the other `409` (never `500`), and a single goal remains in `2027-01`; the same if a move `PATCH` competes against a create `POST` for that month (the unique index `{userId, period}` is the barrier)

### Delete (`DELETE /savings/goals/:id`)

#### CA-RF21-58 — Delete one's own goal with no recorded savings

- **Given** a goal of the user with `actualSavings` 0
- **When** they send `DELETE /savings/goals/<id>`
- **Then** it responds `204` with no body, the document no longer exists in the database and stops appearing in the list and in `GET /savings/goals/<id>` (`404`)

#### CA-RF21-59 — Deleting again responds 404

- **Given** a goal already deleted
- **When** the `DELETE` is repeated
- **Then** it responds `404`

#### CA-RF21-60 — After deleting, the goal for that month can be defined again

- **Given** a deleted goal of the month `2026-11`
- **When** the user creates another goal for `2026-11`
- **Then** it responds `201` (the unique index no longer collides)

#### CA-RF21-61 — Delete the goal of another user or a nonexistent one: 404

- **Given** a goal of user B (even with an `actualSavings` other than 0) and a valid id that does not exist
- **When** user A sends `DELETE` to each one
- **Then** both respond `404` with the same message (never `409`, which would reveal that the goal exists) and B's goal still exists

#### CA-RF21-62 — Goals of past months can be edited and deleted

- **Given** a goal of the user with `actualSavings` 0 for a month earlier than the current one (`2026-01`)
- **When** they send `PATCH` with `{ "targetValue": 30 }` and then `DELETE`
- **Then** the `PATCH` responds `200` and the `DELETE` responds `204` (the past month restricts nothing; recorded savings do, CA-RF21-76)

> Decision D7 approved.

#### CA-RF21-76 — A goal that already has recorded savings is not deleted

- **Given** a goal of the user with `actualSavings` 150000, and another with `actualSavings` −25000
- **When** they send `DELETE` to each one
- **Then** both respond `409` with the recorded-savings message of D9, still exist and `GET` returns them intact; if the user edits one with `{ "actualSavings": 0 }`, a new `DELETE` responds `204`

> Decision D8 approved.

### Session and user data

#### CA-RF21-63 — Without a valid session, no operation is executed

- **Given** an existing goal
- **When** each of the five routes is called without the `Authorization` header, with an invalid token, or with an expired one
- **Then** all respond `401` and nothing is created, changed or deleted

#### CA-RF21-64 — When the account is deleted, its goals are deleted

- **Given** a user with goals (some with an `actualSavings` other than 0) and another user with goals
- **When** the first deletes their account (RF-04)
- **Then** no goal with their `userId` remains, including those that had recorded savings (the `409` of D8 does not apply to account deletion), and the other user's goals remain intact

### Swagger documentation

`src/common/swagger.spec.ts` discovers all the controllers and will fail if any of the five routes or the DTOs (input and output) of the package lacks a tag, summary, detailed description, error responses (400, 401, 404, 409, 500 as applicable) and `description` + `example` on each property; in addition, the `POST` that responds `201` must document the `Idempotency-Key` header. It is not a test of this package, but meeting it is part of considering the package done. Criteria CA-RF21-28..76 fix the error codes that must be documented.

---

## Package 4.3.1 — Implement goal progress calculation (TDD) (RF-22, RF-23)

Status: Approved (2026-11-11)

### Scope

Included is the **calculation** of the month's available amount (RF-22), of the percentage of progress toward the month's goal (EDT deliverable: «progress percentage calculation») and of the actual savings accumulated month by month (RF-23), with the data that **already exists** (transactions and monthly goals). Not included: the visual component (4.3.2 and 4.3.3, frontend), the savings recommendations (4.2.x), the budget by category (module 7) nor card purchases (module 5: the `creditpurchases` collection does not exist yet). The goal (RF-21) is already covered by CA-RF21-01..76; here it is only read.

Note on numbering: in Specification v2.0, RF-24 is «register credit cards» (module 5), not recommendations. The recommendations (4.2.1 and 4.2.2, `generateRecommendations`) have no numbered RF in the document; this package does not touch them.

### Sources

- RF-22: «view the available amount, deducting from their income the recorded expenses and the defined savings goal». CU-11: «the system deducts from the **own income** the expenses and the savings goal»; flow 1a: if there is no goal in the period, «the system calculates the available amount without a goal and indicates it»; postcondition: the user knows how much they can spend without affecting their goal.
- RF-23: «view the actual savings accumulated month by month, calculated based on the difference between what was budgeted and what was actually spent». CU-12: «the system adds up the actual savings of each previous period»; flow 1a: with no previous periods the accumulated amount is zero.
- EDT 4.3.1: «unit tests of the progress percentage calculation»; criterion: «the calculation correctly reflects the progress according to the associated transactions». EDT 4.3.2: «the component reflects the progress percentage calculated by the backend».
- ADR-014 and `CLAUDE.md` section 5: the balance counts the money that actually comes in or goes out (regular transactions, card payments and debt payments); own income excludes `BORROWED_MONEY`; a card purchase does not affect the balance on the day of the purchase, the payment does; the historical accumulated amount is **calculated** by adding up the monthly `actualSavings` (it is not stored separately).
- Existing code that is reused: `ReportsService.getByPeriod` (`src/reports/`) already calculates `income` (own income), `expenses`, `cardPayments`, `debtPayments`, `borrowedMoney` and `balance` with those rules, and `resolvePeriod` + `@ZonaHoraria()` already resolve the month (`YYYY-MM`) and the «current month» according to `X-Time-Zone`. The criteria require that the figures **match** those of `GET /reports/period` so as not to duplicate or contradict rules.

### Decisions approved by the developer (2026-11-11)

> Decision P1 approved — **scope of RF-23 with respect to the budget.** RF-23 defines actual savings as «what was budgeted minus what was spent», and the budget (RF-39 to RF-42) belongs to module 7, which does not exist. **Adopted:** in this package the actual savings of the accumulated amount is the `actualSavings` **stored** in each monthly goal (today sent by the client through `/savings/goals`, D4 of 4.1.2), and the accumulated amount adds them without recalculating them from transactions. The «month's savings» that is calculated here is `own income − the month's expenses` (without a budget, it is what actually remained). When the budget exists, module 7 will define how `actualSavings` is calculated and D4 (the client stops sending it) and this criterion will need to be reviewed; until then, querying the progress writes nothing to the goal.

> Decision P2 approved — **public shape.** The EDT only has 4.3.1 (calculation) and 4.3.2/4.3.3 (frontend): no later backend package exposes the calculation, and 4.3.2 needs «the progress percentage calculated by the backend». **Adopted:** expose it in this package with two `GET` requests (read-only, without `@Idempotente()`): `GET /savings/progress` (available amount and progress of a month) and `GET /savings/cumulative` (accumulated amount month by month). The tests are written against the API (the repo's integration pattern, with the real session guard) so as not to depend on the internal signature of the service.

> Decision P3 approved — **which «expenses» the available amount deducts.** RF-22 says «recorded expenses». **Adopted:** cash flow (ADR-014), the same as the month's balance: regular expenses + card payments + debt payments, by the date the money goes out; a card purchase does not deduct on the day of the purchase, but when it is paid. Discarded alternative: consumption basis (regular expenses + card purchases by their purchase month, without card payments or debt payments). Nor is money reserved for future card payments or pending charges: that is the «pending to pay» of RF-41 (module 7).

> Decision P4 approved — **progress with no cap and with a sign.** No RF defines it. **Adopted:** `progressPercentage = ahorro del month ÷ amount de la goal × 100`, not rounded (RNF-11) and **with no cap**: it exceeds 100 if the goal is exceeded and is negative if the month's savings is negative; the client decides how to draw the bar. It is `null` if there is no goal or if the goal's amount is 0 (division by zero; same as CU-25 2a, «not available»). The goal's amount is `targetValue` if it is `FIXED_AMOUNT`, or `own income × targetValue ÷ 100` if it is `PERCENTAGE` (CU-10: the percentage is of own income).

> Decision P5 approved — **which months the accumulated amount adds.** CU-12 says «each previous period». **Adopted:** it adds the goals of **all** the user's months, with an optional parameter `to=YYYY-MM` (inclusive) to cut off; the current month counts if it has a goal. A month without a goal contributes nothing (there is no document) and does not appear in the series. With no goals, the accumulated amount is 0.

> Decision P6 approved — **field and route names** of the contract below (defined by analogy with `/savings/goals` and `/reports/period`); the frontend consumes them in 4.3.2.

### Approved contract (the frontend will consume it in 4.3.2)

Both routes require `Authorization: Bearer <accessToken>` and only see the data of the JWT's user.

**`GET /savings/progress`** — optional query `month=YYYY-MM`; without `month`, the current month according to the optional header `X-Time-Zone` (same rule as `GET /reports/period`). It does not accept `from`/`to` or other parameters. It responds `200`:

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

- `ownIncome`: regular income of the month (does not include `BORROWED_MONEY`); equal to the `income` field of `GET /reports/period`.
- `expenses`: regular expenses + card payments + debt payments of the month (P3).
- `monthSavings = ownIncome − expenses`: equal to the `balance` of `GET /reports/period`; may be negative.
- `goal`: the month's goal (`id`, `goalType`, `targetValue` and `goalAmount` in pesos, P4) or `null` if the month has no goal.
- `available = monthSavings − goalAmount` (without a goal, `= monthSavings`): what remains to spend without affecting the goal; negative if more has already been spent than the goal allows.
- `progressPercentage`: see P4; `null` without a goal or with `goalAmount` 0.
- All amounts are numbers with full precision (RNF-11), not rounded.

**`GET /savings/cumulative`** — optional query `to=YYYY-MM` (P5). It responds `200`:

```json
{
  "total": 170000,
  "months": [
    { "period": "2026-08", "actualSavings": 250000, "cumulative": 250000 },
    { "period": "2026-09", "actualSavings": -80000, "cumulative": 170000 }
  ]
}
```

`months` goes from the oldest to the most recent, with one entry for each goal of the user; `cumulative` is the running sum up to that month (inclusive) and `total` is the `cumulative` of the last month (0 if there are no goals).

### Base month of the examples

Unless a criterion says otherwise, «the base month» is `2026-11` of user A with these transactions (dates within the month):

| Movement | Type | `flowType` | Amount |
|---|---|---|---|
| Salary | `INCOME` | `REGULAR` | 2.800.000 |
| Extra work | `INCOME` | `REGULAR` | 200.000 |
| Loan received | `INCOME` | `BORROWED_MONEY` | 500.000 |
| Rent | `EXPENSE` | `REGULAR` | 1.200.000 |
| Groceries | `EXPENSE` | `REGULAR` | 600.000 |
| Card payment | `EXPENSE` | `CARD_PAYMENT` | 700.000 |
| Loan payment | `EXPENSE` | `DEBT_PAYMENT` | 200.000 |

Result without a goal: `ownIncome` 3.000.000 (the loan does not count), `expenses` 2.700.000 (1.200.000 + 600.000 + 700.000 + 200.000), `monthSavings` 300.000.

## RF-22 — Available amount and progress toward the month's goal

### Calculation with a goal

#### CA-RF22-01 — Percentage goal: available amount and progress

- **Given** the base month and a `PERCENTAGE` goal of 20 for `2026-11`
- **When** the user queries `GET /savings/progress?month=2026-11`
- **Then** it responds `200` with `period` `"2026-11"`, `ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000, `goal.goalAmount` 600.000 (20 % of 3.000.000), `available` −300.000 (300.000 − 600.000) and `progressPercentage` 50 (300.000 ÷ 600.000 × 100); `goal` also carries `id`, `goalType` `PERCENTAGE` and `targetValue` 20

#### CA-RF22-02 — Fixed-amount goal exceeded

- **Given** the base month and a `FIXED_AMOUNT` goal of 200.000 for `2026-11`
- **When** they query the progress of `2026-11`
- **Then** `goal.goalAmount` is 200.000, `available` 100.000 (300.000 − 200.000) and `progressPercentage` 150 (300.000 ÷ 200.000 × 100: the goal was exceeded and the progress goes above 100, P4)

#### CA-RF22-03 — Goal met exactly

- **Given** the base month and a `FIXED_AMOUNT` goal of 300.000
- **When** they query the progress of `2026-11`
- **Then** `available` is 0 and `progressPercentage` is 100

#### CA-RF22-04 — Percentage goal exceeded

- **Given** the same income as the base month but with expenses of only 2.000.000 (rent 1.200.000 and groceries 800.000, with no card payment or debt payment) and a `PERCENTAGE` goal of 20
- **When** they query the progress of `2026-11`
- **Then** `monthSavings` is 1.000.000, `goalAmount` 600.000, `available` 400.000 and `progressPercentage` 166,6667 (1.000.000 ÷ 600.000 × 100, not rounded)

### Without a goal, without income and extreme values

#### CA-RF22-05 — Month without a goal: the available amount is calculated without a goal and indicated

- **Given** the base month and no goal for `2026-11`
- **When** they query the progress of `2026-11`
- **Then** it responds `200` (not 404) with `goal` `null`, `progressPercentage` `null`, `ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000 and `available` 300.000 (CU-11, flow 1a)

#### CA-RF22-06 — The goal of another month is not used

- **Given** the base month and a goal only for `2026-12`
- **When** they query the progress of `2026-11`
- **Then** `goal` is `null` and `available` is 300.000; when querying `2026-12` the goal appears (with `goalAmount` calculated on December's own income)

#### CA-RF22-07 — Month without movements, percentage goal: division by zero

- **Given** a `PERCENTAGE` goal of 20 for `2026-11` and no transaction that month
- **When** they query the progress of `2026-11`
- **Then** `ownIncome`, `expenses` and `monthSavings` are 0, `goalAmount` 0, `available` 0 and `progressPercentage` `null` (not `NaN`, not `Infinity`, not an error)

#### CA-RF22-08 — Month without movements, fixed-amount goal

- **Given** a `FIXED_AMOUNT` goal of 300.000 for `2026-11` and no transaction that month
- **When** they query the progress of `2026-11`
- **Then** `monthSavings` is 0, `available` −300.000 and `progressPercentage` 0

#### CA-RF22-09 — Month without movements and without a goal (also a future month)

- **Given** that the user has no transactions or goal for `2026-11` or for `2031-05`
- **When** they query the progress of each
- **Then** both respond `200` with `ownIncome`, `expenses`, `monthSavings` and `available` at 0, `goal` `null` and `progressPercentage` `null`

#### CA-RF22-10 — Expenses without own income and a percentage goal

- **Given** a `PERCENTAGE` goal of 20 for `2026-11` and, that month, only a regular expense of 100.000
- **When** they query the progress of `2026-11`
- **Then** `ownIncome` is 0, `goalAmount` 0, `monthSavings` −100.000, `available` −100.000 and `progressPercentage` `null`

#### CA-RF22-11 — Negative month's savings

- **Given** a regular income of 1.000.000, regular expenses of 1.250.000 and a `PERCENTAGE` goal of 20 for `2026-11`
- **When** they query the progress of `2026-11`
- **Then** `monthSavings` is −250.000, `goalAmount` 200.000, `available` −450.000 and `progressPercentage` −125 (negative, no cap: P4)

#### CA-RF22-12 — Fixed amount greater than own income

- **Given** a regular income of 1.000.000, with no expenses, and a `FIXED_AMOUNT` goal of 1.500.000 (the model accepts it: decision 5 of 4.1.1)
- **When** they query the progress of `2026-11`
- **Then** `available` is −500.000 and `progressPercentage` 66,6667 (1.000.000 ÷ 1.500.000 × 100); it responds `200`, not an error

#### CA-RF22-13 — No rounding: full precision reaches the client (RNF-11)

- **Given** a regular income of 1.254.700, a card payment of 119.802,13 (the reference installment: $1.254.700 in 12 installments at 29,21 % E.A.) and a `PERCENTAGE` goal of 12,5
- **When** they query the progress of `2026-11`
- **Then** `expenses` is 119.802,13, `monthSavings` 1.134.897,87, `goalAmount` 156.837,5, `available` 978.060,37 and `progressPercentage` 723,6138 (with `toBeCloseTo`; the backend does not round to the peso)

### Cash flow rules (ADR-014)

#### CA-RF22-14 — Money received is not own income

- **Given** the base month (includes a received loan of 500.000 as `BORROWED_MONEY`) and a `PERCENTAGE` goal of 20
- **When** they query the progress of `2026-11`
- **Then** `ownIncome` is 3.000.000 (not 3.500.000) and `goalAmount` 600.000 (20 % of own income, not of the money received); in a month whose only transaction is a received loan of 500.000, `ownIncome` is 0 and `monthSavings` 0

#### CA-RF22-15 — Card payments and debt payments are money going out of the month

- **Given** a regular income of 1.000.000 and, the same month, a `CARD_PAYMENT` of 119.802,13 and a `DEBT_PAYMENT` of 80.000
- **When** they query the progress without a goal
- **Then** `expenses` is 199.802,13, `monthSavings` 800.197,87 and `available` 800.197,87 (they count on the day they are paid, ADR-014)

> Note: the other half of the rule (a card **purchase** does not deduct on the day of the purchase, only its payment) cannot be tested yet because card purchases (`creditpurchases`) belong to module 5; in this package it holds because only transactions are read. A criterion will be added when that collection exists (see P3).

#### CA-RF22-16 — The figures match `GET /reports/period`

- **Given** the base month
- **When** the user queries `GET /savings/progress?month=2026-11` and `GET /reports/period?month=2026-11`
- **Then** `ownIncome` equals `income`, `monthSavings` equals `balance` and `expenses` equals `expenses + cardPayments + debtPayments` of the report (a single cash flow rule, not duplicated)

### Queried period

#### CA-RF22-17 — Only the transactions of the requested month count

- **Given** a regular income of 1.000.000 on October 31, one of 2.000.000 on November 1, a regular expense of 300.000 on November 30 and another of 900.000 on December 1, 2026
- **When** they query the progress of `2026-11`
- **Then** `ownIncome` is 2.000.000, `expenses` 300.000 and `monthSavings` 1.700.000 (the month's endpoints, 1 and 30, included; the neighboring days out)

#### CA-RF22-18 — Leap-year February

- **Given** a regular income of 500.000 on February 29, 2028 and another of 700.000 on March 1, 2028
- **When** they query the progress of `2028-02`
- **Then** `period` is `"2028-02"` and `ownIncome` 500.000

#### CA-RF22-19 — Without `month`, the current month according to the user's time zone

- **Given** that in UTC it is December 1, 2026 at 03:00 (in Bogotá it is still November 30, 10:00 p.m.), a `FIXED_AMOUNT` goal of 300.000 for `2026-11` and another of 100.000 for `2026-12`
- **When** they query `GET /savings/progress` with `X-Time-Zone: America/Bogota`, and then without the header
- **Then** with the header `period` is `"2026-11"` and `goal.goalAmount` 300.000; without the header (UTC) `period` is `"2026-12"` and `goal.goalAmount` 100.000; with an explicit `month=2026-12` and the Bogotá header, `period` is `"2026-12"` (the zone only decides the current month)

#### CA-RF22-20 — Invalid parameters

- **Given** a user with a session
- **When** they query `GET /savings/progress` with `month=2026-13`, `month=noviembre`, `month=2026-1`, with `from=2026-11-01&to=2026-11-30`, with an unknown parameter, or with `X-Time-Zone: No/Existe`
- **Then** it responds `400` with `message` (array) and calculates nothing

### Other users' data and consistency

#### CA-RF22-21 — Another user's data never counts

- **Given** the base month of user A with a `PERCENTAGE` goal of 20, and user B with, in the same month, a regular income of 9.000.000, an expense of 4.000.000 and a `FIXED_AMOUNT` goal of 1.000.000
- **When** A queries the progress of `2026-11`
- **Then** the result is that of CA-RF22-01 (nothing from B) and `goal.id` is that of A's goal; a user C with no data gets everything at 0 and `goal` `null`

#### CA-RF22-22 — The calculation immediately reflects changes

- **Given** the base month with a `PERCENTAGE` goal of 20 (available amount −300.000)
- **When** the user adjusts the goal to 25 with `PATCH /savings/goals/:id`, and then records a regular income of 500.000
- **Then** the progress changes to `goalAmount` 750.000 (25 % of 3.000.000), and then to `ownIncome` 3.500.000, `monthSavings` 800.000, `goalAmount` 875.000, `available` −75.000 and `progressPercentage` 91,4286 (it is calculated on query; there are no stored values that could become outdated)

#### CA-RF22-23 — Querying the progress modifies nothing

- **Given** the base month with a goal whose `actualSavings` is 150.000
- **When** they query the progress of `2026-11` several times
- **Then** the stored goal keeps `actualSavings` 150.000 and its `updatedAt` does not change, and no document is created (P1: the progress is a read)

### Session and contract

#### CA-RF22-24 — Without a valid session it responds 401

- **Given** a user without a session, with an invalid token or with an expired one
- **When** they query `GET /savings/progress`
- **Then** it responds `401` with no data

#### CA-RF22-25 — The response has exactly the contract's fields

- **Given** a successful query with a goal, and another without a goal
- **When** the body is inspected
- **Then** it has exactly `period`, `ownIncome`, `expenses`, `monthSavings`, `goal`, `available` and `progressPercentage` (with a goal: `goal` has exactly `id`, `goalType`, `targetValue` and `goalAmount`; without a goal it is `null`); all amounts are numbers (not texts) and `userId`, `_id` and `__v` do not appear

## RF-23 — Actual savings accumulated month by month

> Scope according to P1: the accumulated amount adds the `actualSavings` stored in each monthly goal. When the budget (module 7) exists and the system calculates that value as «budgeted − spent», these criteria will be reviewed.

#### CA-RF23-01 — Accumulated amount over several months, month by month

- **Given** goals of the user with `actualSavings` 250.000 in `2026-08`, −80.000 in `2026-09`, not specified (0) in `2026-10` and 150.000 in `2026-11`
- **When** they query `GET /savings/cumulative`
- **Then** it responds `200` with `total` 320.000 and `months` of exactly four entries, from the oldest to the most recent: `{ 2026-08, actualSavings 250.000, cumulative 250.000 }`, `{ 2026-09, −80.000, 170.000 }`, `{ 2026-10, 0, 170.000 }`, `{ 2026-11, 150.000, 320.000 }`

#### CA-RF23-02 — Without goals, the accumulated amount is zero

- **Given** a user with no goals
- **When** they query `GET /savings/cumulative`
- **Then** it responds `200` with `total` 0 and `months` `[]` (not 404; CU-12, flow 1a)

#### CA-RF23-03 — Cut off with `to`, endpoint included

- **Given** the goals of CA-RF23-01
- **When** they query with `to=2026-09`, then with `to=2026-11`, and then with `to=2026-07`
- **Then** it responds `total` 170.000 with two months (`2026-08` and `2026-09`); `total` 320.000 with the four; and `total` 0 with `months` `[]`

#### CA-RF23-04 — Negative savings subtract

- **Given** goals with `actualSavings` −80.000 in `2026-09` and −20.000 in `2026-10`, and nothing else
- **When** they query the accumulated amount
- **Then** `total` is −100.000, with `cumulative` −80.000 and −100.000 in each month

#### CA-RF23-05 — Months without a goal do not appear and contribute nothing

- **Given** goals with `actualSavings` 100.000 in `2026-08` and 50.000 in `2026-10`, with no goal in `2026-09`
- **When** they query the accumulated amount
- **Then** `months` has only `2026-08` and `2026-10`, with `cumulative` 100.000 and 150.000

#### CA-RF23-06 — The order does not depend on when the goals were created

- **Given** goals created in the order `2026-11`, `2026-08`, `2026-10`
- **When** they query the accumulated amount
- **Then** `months` always goes from `2026-08` to `2026-11` (ascending) and each `cumulative` adds only the months up to that point

#### CA-RF23-07 — No rounding (RNF-11)

- **Given** goals with `actualSavings` 100.000,5 in `2026-09` and 50.000,25 in `2026-10`
- **When** they query the accumulated amount
- **Then** `total` is 150.000,75 and the `cumulative` values are 100.000,5 and 150.000,75

#### CA-RF23-08 — Only the user's goals count

- **Given** user A with the goals of CA-RF23-01 and user B with a goal of `actualSavings` 9.000.000 in `2026-10`
- **When** A queries the accumulated amount
- **Then** `total` is 320.000 and `2026-10` is worth 0; B sees only their goal with `total` 9.000.000

#### CA-RF23-09 — The accumulated amount reflects edits to the goals

- **Given** the goals of CA-RF23-01
- **When** the user edits `2026-09` with `{ "actualSavings": 20000 }`, and then deletes the `2026-10` goal (with `actualSavings` 0, D8)
- **Then** the accumulated amount changes to `total` 420.000 with three months (`2026-08` 250.000, `2026-09` 270.000, `2026-11` 420.000)

#### CA-RF23-10 — The accumulated amount is not recalculated from the transactions

- **Given** the base month in `2026-11` (with `monthSavings` 300.000) and a `2026-11` goal with `actualSavings` 0
- **When** they query the accumulated amount
- **Then** `total` is 0 and the goal keeps `actualSavings` 0 (P1: until the budget exists, `actualSavings` is the one stored; the calculated month's savings is seen in `GET /savings/progress`)

#### CA-RF23-11 — Invalid parameters

- **Given** a user with a session
- **When** they query `GET /savings/cumulative` with `to=2026-13`, `to=noviembre`, `to=2026-11-30`, or an unknown parameter such as `from=2026-01`
- **Then** it responds `400` with `message` (array)

#### CA-RF23-12 — Without a valid session it responds 401

- **Given** a user without a session, with an invalid token or with an expired one
- **When** they query `GET /savings/cumulative`
- **Then** it responds `401` with no data

#### CA-RF23-13 — The response has exactly the contract's fields

- **Given** a successful query with goals
- **When** the body is inspected
- **Then** it has exactly `total` and `months`; each element of `months` has exactly `period` (`YYYY-MM`), `actualSavings` and `cumulative`, and the amounts are numbers

### Swagger documentation

`src/common/swagger.spec.ts` will fail if either of the two new routes or their response DTOs lacks a tag, summary, detailed description, error responses (400, 401, 500) and `description` + `example` on each property; `GET /savings/progress` must also document the `X-Time-Zone` header. It is not a test of this package, but meeting it is part of considering the package done.
