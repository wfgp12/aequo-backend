# Acceptance criteria — 7. Recurring incomes

Status: 7.2.1 Approved (2026-12-16) · 7.2.4 additions approved (2026-12-18)

## Package 7.2.1 — Recurring incomes, backend (RF-44)

### Scope

In: the `RecurringIncome` entity, its CRUD, activating and deactivating, the monthly generation of the income, what deleting a category or the account does to it, and the Swagger documentation. WBS criterion: «An active recurring income appears exactly once in each month, without duplicates».

**Not** in: social security contributions (RF-45, 7.2.2); screens (7.2.3, frontend); showing recurring incomes of future months in reports or projections; recurring expenses (fixed obligations are not repeated by this package).

### Sources

- RF-44: «register recurring incomes, such as a fixed salary, that are added automatically every month until the user deactivates them».
- CU-26: the user registers a recurring income with amount, category and day of the month; the system generates it every month.
- Logical model and class diagram: `recurringincomes` = `userId`, `categoryId`, `description`, `amount`, `dayOfMonth`, `active`.
- ADR-014 (cash flow), ADR-019 (contract in English, user-facing texts in Spanish), `CLAUDE.md` (`userId` field, idempotency, `X-Time-Zone`).

### Contract (depends on D42, D43 and D54)

All routes require a session.

| Route | Input | Success | Own errors |
|---|---|---|---|
| `POST /recurring-incomes` (`Idempotency-Key`, `X-Time-Zone`) | `categoryId`, `description`, `amount`, `dayOfMonth`, `paymentMethod?` | 201, `RecurringIncome` | 400, 404 `CATEGORY_NOT_FOUND` |
| `GET /recurring-incomes` | — | 200, `{ items: RecurringIncome[] }` | 400 |
| `PATCH /recurring-incomes/:id` (`X-Time-Zone`) | the five fields of the `POST` and `active`, all optional, at least one | 200, `RecurringIncome` | 400, 404 `RECURRING_INCOME_NOT_FOUND`, `CATEGORY_NOT_FOUND` |
| `DELETE /recurring-incomes/:id` | — | 204 | 400, 404 `RECURRING_INCOME_NOT_FOUND` |
| `POST /recurring-incomes/generation` (`Idempotency-Key`, `X-Time-Zone`) | no body | 201, `{ items: Transaction[] }`: the ones created by this call, oldest date first | 400 |

- `RecurringIncome`: `{ id, categoryId, description, amount, dayOfMonth, paymentMethod, active, createdAt, updatedAt }`.
- `Transaction`: the same shape as in `POST /transactions`.
- In addition, on all of them: 401 `INVALID_SESSION` and 500 `INTERNAL_ERROR`. `POST` routes also have the 409 and 422 of idempotency.

### What the client must do (depends on D42, D45 and D49)

- Call the generation when the app is opened, and again before editing, deactivating or deleting a recurring income: `PATCH` and `DELETE` do not create what is pending.
- When registering a recurring income whose effective day of the current month is today, warn the user that this month will be generated: if it was already registered by hand, it would appear twice.

### Terms used in the criteria

- **Today**: the date in the zone of `X-Time-Zone` (UTC without the header) at the moment of the request.
- **Effective day** of a month: `dayOfMonth`, or the last day of that month if it is shorter.
- **Start month**: the first month a recurring income can generate. It is fixed when creating (D45) and only a reactivation can move it, never backwards (D48).
- **Due month**: a month from the start month up to today whose effective day has arrived and that has not been generated yet.

### Base data

Unless a criterion says otherwise: user with the general category «Salario», today `2026-12-10`, and a recurring income «Salario», 3500000, `dayOfMonth` 15, created today (so its start month is `2026-12`).

---

## Decisions approved by the developer (2026-12-16)

The developer approved option (a), the recommended one, in D40 to D55; the criteria below reflect it.

> Approved decision: **D40 — What is generated.** (a) **Recommended:** a real transaction (`INCOME`, `REGULAR`), the same as a manual one: it counts in balance, reports and savings, and is edited and deleted in `/transactions`. The transaction response gets no new field. (b) As (a), but the transaction exposes `recurringIncomeId` so the screen can mark it as recurring (no RF asks for it). (c) Do not store it: add it in every report on the fly.

> Approved decision: **D41 — Payment method** (required on a transaction, absent from the logical model). (a) **Recommended:** add `paymentMethod` to the recurring income, optional, `CASH`, `DEBIT` or `TRANSFER`, default `TRANSFER` (as card payments do). The logical model would have to be updated. (b) Required. (c) No field: every generated income is `TRANSFER`.

> Approved decision: **D42 — What triggers the generation** (there is no scheduler and the free server sleeps). (a) **Recommended:** `POST /recurring-incomes/generation`, which the client calls when opening the app and before showing figures. Cost: if the client does not call it, nothing appears. (b) Generate inside the reads (`GET` of reports, transactions, savings): no client change, but a `GET` writes money, every current and future read has to remember to do it and needs `X-Time-Zone`. (c) A scheduled job (inside the server, which sleeps; or an external cron calling a protected route): does not depend on the app being opened, but adds infrastructure and a secret, and there is no user time zone stored.

> Approved decision: **D43 — Response and idempotency of the generation.** (a) **Recommended:** 201 with `{ items }` (empty if nothing was due) and `@Idempotent()`, as every `POST` that creates data (`CLAUDE.md` section 6). The route is also safe without the key; with `IDEMPOTENCY_REQUIRED=true` the header is mandatory, with a new UUID per app opening. (b) 200 and no `Idempotency-Key`, because it is idempotent by nature: an exception to the rule.

> Approved decision: **D44 — When each month is generated.** (a) **Recommended:** when its effective day arrives in the user's zone, dated that day (never a future date); a day longer than the month falls on the last one. (b) The whole month on day 1, with a future date: money not yet received would count in the balance. (c) Only admit days 1 to 28.

> Approved decision: **D45 — First month.** (a) **Recommended:** the current month if its effective day has not passed (today included); otherwise the next one, so a salary already registered by hand is not duplicated. Creating does not generate by itself. Cost: whoever did not register it has to do it by hand that month; whoever registered it early by hand gets it twice and deletes one. (b) Always the current month. (c) Always the next month. (d) The client chooses with an extra field (`includeCurrentMonth`).

> Approved decision: **D46 — Months without opening the app.** (a) **Recommended:** all the due months are generated, without a cap, each with its own date and with the values the recurring income has when generating. (b) Only the current month: the history is left incomplete. (c) At most 12.

> Approved decision: **D47 — Generated transaction deleted or edited** (amount, date, category, even turned into an expense). (a) **Recommended:** that month counts as generated: it is not created again. (b) Recreate the deleted ones: the user could not delete a month in which there was no salary.

> Approved decision: **D48 — Reactivating.** (a) **Recommended:** the inactive months are never filled in; the D45 rule applies again with the date of the reactivation, but it never leaves a start month earlier than the one it already had, and a month already generated is not repeated. (b) Always start the following month. (c) Fill in the inactive months (contradicts «until the user deactivates them»).

> Approved decision: **D49 — Months already due but not yet generated when editing, deactivating or deleting.** (a) **Recommended:** `PATCH` and `DELETE` never create money: the pending months take the new values, and deactivating or deleting discards them. That is why the client must generate on opening and before editing, deactivating or deleting (see the contract). (b) `PATCH` and `DELETE` first generate what is due with the previous values: more faithful to the history, but editing or deleting creates transactions.

> Approved decision: **D50 — Changing the day.** (a) **Recommended:** it does not move the start month. A month not yet generated uses the new day (if it has already passed, the next generation creates it with that date); a month already generated is not repeated. (b) Changing to a day already passed skips the current month.

> Approved decision: **D51 — Deleting the category of a recurring income** (RF-12; today `CategoriesService.remove()` does not know this collection, so it would keep generating with a deleted category). (a) **Recommended:** it moves to «Otros ingresos», as its transactions do, and stays active. (b) Move it and deactivate it. (c) Reject the deletion with 409 (breaks RF-12).

> Approved decision: **D52 — Deleting the recurring income.** (a) **Recommended:** it keeps the transactions already generated: that money did come in. (b) Also offer deleting them.

> Approved decision: **D53 — Validations.** (a) **Recommended:** `amount` as in transactions (greater than 0, maximum 999999999999, 2 decimals); `description` required, trimmed, 1 to 100 (as obligations); `dayOfMonth` integer from 1 to 31; an income category, general or the user's (another user's or nonexistent: 404 `CATEGORY_NOT_FOUND`, as in budgets; an expense one: 400); no uniqueness (two equal salaries are legitimate; the double tap is covered by `Idempotency-Key`), so there is no duplicate 409. Error order in `PATCH`: first the body (400), then the recurring income (404), then the category (404 or 400). (b) `description` optional. (c) Unique per user and description, 409.

> Approved decision: **D54 — Names** (the glossary only has the collection). (a) **Recommended:** `RecurringIncome` / `RecurringIncomeSchema` in `src/incomes/recurring-income.schema.ts`, `IncomesModule` in `src/incomes/incomes.module.ts` (7.2.2 goes there too), the routes of the contract and the code `RECURRING_INCOME_NOT_FOUND` (`action`: «Actualiza la lista: puede que ya se haya eliminado»). The glossary and the module list of `CLAUDE.md` would have to be updated. The model also needs data the logical model does not have (the start month and the months already handled); the criteria do not fix their names, and the logical model would have to be updated. The only extra names fixed by the tests are those of the pure calendar functions: `effectiveDate`, `firstMonth` and `dueMonths`, exported from `src/incomes/recurring-schedule.ts` (their unit tests live in `recurring-schedule.spec.ts`). (b) Inside the `budgets` module.

> Approved decision: **D55 — Guarantee when a write fails or the server dies halfway** (there are two collections and no MongoDB transaction). (a) **Recommended:** repeating the generation completes what is missing, and a month is neither duplicated nor lost, with one accepted window: if the server dies (or the write that notes the month fails) after creating the transaction and before noting the month, **and** the user deletes that transaction before the generation is repeated, it may be created again. (b) Require that it is never created again, also in that case: more design (for example, keeping a trace of the deleted ones). (c) Accept that a month may be lost (registered by hand): weakens the WBS criterion.

---

## RF-44 — Register, query, edit and delete

### CA-RF44-01 — Register a recurring income

- **Given** the user with the category «Salario»
- **When** it sends `POST /recurring-incomes` with that category, `description` «  Salario  », `amount` 3500000 and `dayOfMonth` 15
- **Then** it responds 201 with «Salario», 3500000, 15, `paymentMethod` `TRANSFER`, `active` `true`, without `userId`; a sent `CASH` or `DEBIT` is kept
- **And** no transaction is created

> Depends on D41 and D45.

### CA-RF44-02 — Double tap and equal recurring incomes

- **When** the `POST` is repeated with the same `Idempotency-Key`, and again with another key
- **Then** the repetition returns the first response (`Idempotent-Replayed: true`) without creating another; with another key a second one is created

> Depends on D53.

### CA-RF44-03 — Invalid data

- **When** on `POST` or `PATCH` there is: a missing `categoryId`, `description`, `amount` or `dayOfMonth` (only `POST`); `amount` 0, −1, 1000000000000, 10.123 or text; `dayOfMonth` 0, 32, −1, 1.5 or the text `"15"`; `description` empty, only spaces or of 101 characters; `paymentMethod` `CREDIT_CARD`; `categoryId` that is not an id or is an expense category; a field with `null`; an extra field (`userId`, `type`; `active` only on `POST`); or, on `PATCH`, an empty body
- **Then** it responds 400 `VALIDATION_ERROR` and nothing is saved or changed
- **And** `amount` 0.01 and 999999999999, `dayOfMonth` 1 and 31 and a `description` of 100 characters are accepted

> Depends on D53.

### CA-RF44-04 — Another user's or nonexistent category

- **When** `POST` or `PATCH` is sent with it
- **Then** it responds 404 `CATEGORY_NOT_FOUND` and nothing is saved or changed

> Depends on D53.

### CA-RF44-05 — Invalid time zone

- **When** `X-Time-Zone` is `Marte/Olimpo` on `POST /recurring-incomes`, `PATCH` or the generation
- **Then** it responds 400 `VALIDATION_ERROR` and nothing is created or changed

### CA-RF44-06 — List

- **Given** active and inactive recurring incomes of the user, and others of another user
- **When** it calls `GET /recurring-incomes`
- **Then** it receives only its own, active and inactive, in creation order (oldest first); without any, `{ items: [] }`
- **And** with any query parameter it responds 400

### CA-RF44-07 — Edit

- **When** it sends `PATCH` with `amount`, `description`, `categoryId`, `dayOfMonth`, `paymentMethod` or `active`
- **Then** it responds 200, only what was sent changes and no transaction is created or modified

> Depends on D49.

### CA-RF44-08 — Delete

- **Given** a recurring income with two months already generated
- **When** it calls `DELETE /recurring-incomes/:id`
- **Then** it responds 204, the two transactions stay unchanged and later generations create nothing from it; repeating the `DELETE` responds 404 `RECURRING_INCOME_NOT_FOUND`

> Depends on D52.

### CA-RF44-09 — Another user's recurring income

- **When** the user sends `PATCH` or `DELETE` on one that belongs to another user or does not exist
- **Then** it responds 404 `RECURRING_INCOME_NOT_FOUND` and nothing changes; a malformed id responds 400

### CA-RF44-39 — Error order in PATCH

- **When** a `PATCH` has an invalid body on a nonexistent recurring income; a valid body with a nonexistent or expense category on a nonexistent or another user's recurring income; or, on an own one, a nonexistent or another user's category, or an expense one
- **Then** it responds, respectively, 400 `VALIDATION_ERROR`; 404 `RECURRING_INCOME_NOT_FOUND`; and 404 `CATEGORY_NOT_FOUND` or 400 `VALIDATION_ERROR`; nothing changes

> Depends on D53.

---

## RF-44 — Monthly generation

### CA-RF44-10 — The income is generated on its day

- **Given** the base data and today `2026-12-15`
- **When** it sends `POST /recurring-incomes/generation`
- **Then** it responds 201 with one item: `type` `INCOME`, `flowType` `REGULAR`, `amount` 3500000, `date` `2026-12-15`, the recurring income's category, `paymentMethod` `TRANSFER` and `description` «Salario»; that transaction of the user is stored

> Depends on D40, D42 and D43.

### CA-RF44-11 — Not before its day, and dated its day

- **Given** the base data
- **When** it generates on `2026-12-14` and on `2026-12-18`
- **Then** the first responds 201 `{ items: [] }` and the second creates one dated `2026-12-15` (not the 18th)

> Depends on D44.

### CA-RF44-12 — It counts like any other income

- **Given** the base data with December generated
- **When** `GET /reports/period?month=2026-12`, `GET /savings/progress?month=2026-12` and `GET /transactions` are queried
- **Then** the 3500000 are in `income`, `balance`, `ownIncome` and the list; the transaction can be edited and deleted in `/transactions`

> Depends on D40.

### CA-RF44-13 — Exactly once per month

- **Given** December already generated
- **When** the generation is called again in December, with another key or without it
- **Then** it responds 201 `{ items: [] }` and there is still a single December transaction
- **And** repeating the first call with its same key returns the same response (`Idempotent-Replayed: true`) without creating anything

> Depends on D43.

### CA-RF44-14 — Simultaneous generations

- **Given** two recurring incomes with three due months each
- **When** two or more generations arrive at the same time, with different keys or without key
- **Then** all respond 201, there are exactly six transactions (one per recurring income and month) and the `items` of the responses add up to those six without repeating

### CA-RF44-15 — Months without opening the app

- **Given** the base data, without generating until `2027-03-15`
- **When** it generates
- **Then** it creates four, in this order: `2026-12-15`, `2027-01-15`, `2027-02-15` and `2027-03-15`; on `2027-03-14` it would have created only the first three

> Depends on D46.

### CA-RF44-16 — Short months

- **Given** today `2027-01-01` and a recurring income with `dayOfMonth` 31
- **When** it generates on `2027-04-30`
- **Then** the dates are `2027-01-31`, `2027-02-28`, `2027-03-31` and `2027-04-30` (the day does not stay at 28)
- **And** in February `2028` the days 29, 30 and 31 give `2028-02-29`

> Depends on D44.

### CA-RF44-17 — Year change

- **Given** December generated
- **When** it generates on `2027-01-15`
- **Then** it creates only the January one, dated `2027-01-15`

### CA-RF44-18 — «Today» is that of the user's zone

- **Given** a recurring income with `dayOfMonth` 1 and start month `2027-01`, and the instant `2027-01-01T03:00:00Z`
- **When** it generates with `X-Time-Zone` `America/Bogota` (still December 31) and then without the header
- **Then** the first creates nothing and the second creates one dated `2027-01-01`
- **And** calling again in `America/Bogota` or `Asia/Tokyo` does not create another nor remove that one

> Depends on D44.

### CA-RF44-19 — Each user generates only their own

- **Given** due recurring incomes of two users
- **When** one of them generates
- **Then** only theirs are created and returned; the other's stay pending and are created when that other user generates

### CA-RF44-20 — A generated month is not generated again

- **Given** December generated by a generation that responded 201
- **When** the user deletes that transaction, or changes its amount, its category, its date to another month or its type to `EXPENSE`, and generates again
- **Then** nothing is created; January is generated as usual

> Depends on D47. The only exception is the window of D55 (a generation that did not finish).

### CA-RF44-21 — Manual movements do not block the generation

- **Given** the base data and a manual income «Salario» of 3500000 on `2026-12-15` with the same category
- **When** it generates on the 15th
- **Then** it creates the recurring one too: there is no deduplication by content

### CA-RF44-22 — A failure neither duplicates nor loses months

- **Given** two recurring incomes of the same category with `dayOfMonth` 15, start month `2026-12`, and today `2027-02-20` (three due months each)
- **When** one of the writes of the generation on transactions or recurring incomes fails (any of them, also when all the following ones on those two collections fail too)
- **Then** it responds 500 `INTERNAL_ERROR`; repeating the generation (also with the same key) once the failure is gone leaves exactly one transaction per recurring income and month, six in total
- **And** the same happens if, between the failure and the repetition, `amount`, `description` and `dayOfMonth` (to 10) of both are changed: the months already created are not created again and keep their values, and the missing ones carry the new ones (they are not recognized by their content)

> Depends on D55. The writes of the idempotency key do not fail in this criterion (if the whole server dies, the same key may answer 409 for up to 2 minutes). The user does not delete any created transaction between the failure and the repetition: that is the window of D55.

### CA-RF44-38 — Generating while the recurring income is edited or deleted

- **Given** a recurring income with three due months
- **When** a generation arrives at the same time as a `PATCH` (`amount`, `dayOfMonth` or `active: false`) or a `DELETE` of it
- **Then** both respond successfully (201 and 200 or 204) and no change is lost: the recurring income ends up with the new values or deleted
- **And** no month has more than one transaction, also after generating again; a deleted or deactivated recurring income creates nothing in the generations that start afterwards, and a deleted one does not reappear

> Depends on D49. Which of the two goes first is not determined: the pending months may carry the previous values or the new ones, and, when deactivating or deleting, may be created or discarded.

---

## RF-44 — First month, changes, deactivating and reactivating

### CA-RF44-23 — Created before, on or after its day

- **Given** `dayOfMonth` 15
- **When** it is created on `2026-12-10`, on `2026-12-15` or on `2026-12-16`
- **Then** in the first two cases the December one is generated on the 15th (in the second, the same day of creation); in the third December is never generated, and generating on `2027-02-15` gives only January and February

> Depends on D45.

### CA-RF44-24 — First month with a short month

- **Given** `dayOfMonth` 31
- **When** it is created on `2027-02-28` or on `2027-04-30`
- **Then** that month counts (its effective day is today) and is generated with that date

> Depends on D44 and D45.

### CA-RF44-25 — The zone decides the first month

- **Given** `dayOfMonth` 15 and the instant `2026-12-16T03:00:00Z`
- **When** it is created with `X-Time-Zone` `America/Bogota` (the 15th) or without the header (the 16th)
- **Then** with `America/Bogota` December is generated, dated `2026-12-15`; without the header the first is January

> Depends on D45.

### CA-RF44-26 — Changes apply to what is not generated yet

- **Given** December generated
- **When** `amount`, `description`, `categoryId` and `paymentMethod` are changed and it generates on `2027-01-15`
- **Then** the January one carries the new values and the December one does not change

### CA-RF44-27 — Changing the day

- **Given** the base data
- **When** on `2026-12-10` the day is changed to 5 before generating December
- **Then** the next generation creates December dated `2026-12-05`
- **And** if December was already generated on the 15th and the day is changed to 20, there is no second December and January is dated `2027-01-20`
- **And** if it was created on `2026-12-20` (start month January) and the day is changed to 25, December is not generated

> Depends on D50.

### CA-RF44-28 — Edit, deactivate or delete with months still pending

- **Given** the base data without generating, and today `2027-02-20`
- **When** `amount` is changed to 4000000 and then it generates
- **Then** December, January and February are created with 4000000
- **And** if instead it is deactivated or deleted, nothing is created (also after reactivating)

> Depends on D49.

### CA-RF44-29 — Deactivating stops the generation

- **Given** two recurring incomes, December generated
- **When** one is deactivated (`active: false`, also repeated) and it generates on `2027-01-15`
- **Then** only the active one is created; the deactivated one stays in the list with `active` `false`

### CA-RF44-30 — Reactivating does not fill in the inactive months

- **Given** December generated and the recurring income deactivated
- **When** it is reactivated on `2027-03-10` and it generates on `2027-03-15`
- **Then** only March is created, not January or February
- **And** reactivated on `2027-03-16` the first one is April
- **And** one created on `2026-12-20` with day 15 (start month January), changed to day 25, deactivated and reactivated that same day, does not generate December on `2026-12-25`: the first one is `2027-01-25`

> Depends on D48.

### CA-RF44-31 — Deactivating and reactivating in the same month

- **When** it is deactivated and reactivated in December, before the 15th without having generated, or after having generated
- **Then** in the first case December is generated on the 15th; in the second there is no second December

> Depends on D48.

### CA-RF44-32 — Activating an already active one changes nothing

- **Given** the base data without generating, and today `2027-02-20`
- **When** `PATCH` with `active: true` is sent and then it generates
- **Then** December, January and February are created: the start month did not move

---

## RF-44 — Category, account, access, model and documentation

### CA-RF44-33 — Deleting its category (RF-12)

- **Given** an active and an inactive recurring income with a personal category
- **When** `DELETE /categories/:id` is called
- **Then** it responds 204, both move to «Otros ingresos» without changing anything else, and the next generation uses that category; another user's recurring incomes do not change
- **And** if it fails halfway, the category still exists and repeating the request completes the operation
- **And** if a generation with due months arrives at the same time as the deletion, both finish (201 and 204), no transaction or recurring income references the deleted category, and after generating again there is exactly one transaction per due month

> Depends on D51.

### CA-RF44-34 — Deleting the account (RF-04)

- **Given** recurring incomes and generated transactions of the user, and others of another user
- **When** the user calls `DELETE /users/me`
- **Then** it responds 204, all of theirs are deleted and the other user's stay intact

### CA-RF44-35 — Without a session there is no access

- **When** any of the five routes is called without a token or with an invalid one
- **Then** it responds 401 `INVALID_SESSION` and nothing is created or changed

### CA-RF44-36 — Model

- **Given** the recurring income schema
- **When** it is inspected
- **Then** the collection is `recurringincomes`, `timestamps` is active, `userId` and `categoryId` are `ObjectId` referencing `User` and `Category` (ADR-001), and `IncomesModule`, imported by `AppModule`, registers the model

> Depends on D54.

### CA-RF44-37 — Documented routes

- **When** the five routes are consulted in Swagger
- **Then** they have tag, summary, detailed description (that the client calls the generation on opening and before editing, deactivating or deleting, and warns when registering with today as effective day; first month, short months, months without opening, that deleting a generated transaction does not bring it back and what deactivating does), session, their headers, every field with description and example, and their success and error responses

---

## Package 7.2.4 — Tests of recurring incomes and contributions (additions)

WBS criterion: «The tests cover the month change and the deactivation». The audit of 2026-12-18 found both already covered inside this module; the only gap was how it combines with the contributions of RF-45 (the other combinations are CA-RF45-31 to 35, in `07-contributions.md`). No production behavior changes: these criteria are regression tests.

### Traceability — month change and deactivation (no new tests)

| Part of the WBS criterion | Criteria | Tests |
|---|---|---|
| Month change: generation on the due day, months not yet due, months without opening the app, year change, short months and leap year, «today» by time zone, first month | CA-RF44-10, 11, 15, 16, 17, 18, 23, 24, 25, 27 | `incomes-generation.integration.spec.ts`, `incomes-lifecycle.integration.spec.ts`, `recurring-schedule.spec.ts` |
| A month is generated once only (repeats, simultaneous calls, failures, edited or deleted transactions) | CA-RF44-13, 14, 20, 21, 22, 38 | `incomes-generation`, `incomes-concurrency.integration.spec.ts`, `incomes-watermark.integration.spec.ts` |
| Deactivation: it stops, the others continue, pending months are discarded, reactivating does not fill inactive months, never moves the start month back, deactivating while generating | CA-RF44-28, 29, 30, 31, 32, 38 | `incomes-lifecycle`, `incomes-watermark`, `incomes-concurrency` |

### CA-RF44-40 — The generation does not know about the contributions

- **Given** the base data (recurring income «Salario» 3500000 on day 15, created on `2026-12-10`) and the contributions configuration of the worked example (2000000; 4; 4; 0.522) saved and active **before** the first generation
- **When** December is generated on `2026-12-15` and January on `2027-01-15`, and then the configuration is deactivated, changed (health 5) and activated again
- **Then** both generated transactions have `amount` 3500000 (the gross amount, not 3329560), and the `income` and `balance` of `GET /reports/period` for `2026-12` and for `2027-01` are 3500000
- **And** the generation does not write in `contributionsettings` (its `updatedAt` is intact), and none of the `PUT`s of the configuration creates, edits or deletes a transaction or changes a recurring income (the stored transactions and recurring incomes are identical before and after the `PUT`s)

> Depends on D59 (the contributions are calculated on reading and deducted only in the summary).

