# Acceptance criteria — 7. Budget and indicators

Status: 7.1.1 Approved (2026-12-10) · 7.1.2 Approved (2026-12-10) · 7.1.3 Approved (2026-12-16)

## Package 7.1.1 — Model the Budget and FixedObligation entities (RF-39, RF-40)

### Scope

**Only the entities** (Mongoose schemas) `Budget` and `FixedObligation` are in, with their indexes and validations, their registration in a `BudgetsModule` imported by the application and, with that, their deletion when the account is deleted. WBS criterion: «The schemas reflect the updated class diagram».

**Not** in: the endpoints and the CRUD, marking as paid or creating the expense (7.1.2), the amount pending payment and budget versus actual (7.1.3), the screens (frontend) and recurring incomes and contributions (7.2). Since there are no endpoints, the 400, 404 (another user's data) and 409 cases belong to 7.1.2, as does checking that the category and the transaction exist, belong to the user and are expenses. Nothing needs a real database, as in 6.1.1: the schemas are tested with `validate()` and `schema.indexes()` (unit tests); the module registration is tested by compiling it with mocked models, and the account deletion (CA-RF39-14 and CA-RF40-24) is an integration test, with the real session guard and in-memory collections.

### Sources

- RF-39: «define a monthly budget per expense category». CU-22: one amount per expense category and month; alternative 2a: «A budget already exists for that category and month: the system updates it».
- RF-40: «register the month's fixed obligations (for example, rent or utilities) with their budgeted amount and mark them as paid». CU-23: an obligation of the month with budgeted amount and category; when paid it is associated with the expense that paid it (creating it if it does not exist); if the paid amount differs, the expense keeps the actual amount; once paid, it stops adding to the pending amount.
- Logical model and class diagram (Technical Design Document), in English (ADR-0019): `budgets` = `userId`, `categoryId`, `period` (index), `amount`; `fixedobligations` = `userId`, `categoryId`, `transactionId` (ObjectId or `null`), `period` (index), `description`, `budgetedAmount`, `paid`. The class diagram gives a 0..1 to 0..1 relationship between the obligation and the transaction («is paid with»).
- ADR-001 (references by `ObjectId`), `CLAUDE.md` (`userId` field, anemic entities), RNF-11 (full precision, amounts in Colombian pesos).

### Naming contract (approved, D1)

- `Budget` and `BudgetSchema` in `src/budgets/budget.schema.ts`; collection `budgets`; `timestamps: true`.
- `FixedObligation` and `FixedObligationSchema` in `src/budgets/fixed-obligation.schema.ts`; collection `fixedobligations`; `timestamps: true`.
- `BudgetsModule` in `src/budgets/budgets.module.ts`, which registers the `Budget` and `FixedObligation` models; `AppModule` imports it.

`budgets`:

| Field | Type | Required | Default | Rules |
|---|---|---|---|---|
| `userId` | ObjectId, ref `User` | yes | — | |
| `categoryId` | ObjectId, ref `Category` | yes | — | |
| `period` | Date | yes | — | day 1 of the month at 00:00 UTC |
| `amount` | Number | yes | — | finite, greater than 0, no cap (D7) |

`fixedobligations`:

| Field | Type | Required | Default | Rules |
|---|---|---|---|---|
| `userId` | ObjectId, ref `User` | yes | — | |
| `categoryId` | ObjectId, ref `Category` | yes | — | |
| `period` | Date | yes | — | day 1 of the month at 00:00 UTC |
| `description` | String | yes | — | trims whitespace, 1 to 100 (D8) |
| `budgetedAmount` | Number | yes | — | finite, greater than 0, no cap (D7) |
| `paid` | Boolean | yes | `false` | (D5, D6) |
| `transactionId` | ObjectId or `null`, ref `Transaction` | no | `null` | cash expense; goes with `paid` (D5) |
| `purchaseId` | ObjectId or `null`, ref `CreditPurchase` | no | `null` | card purchase; goes with `paid` (D12) |

### Decisions approved by the developer (2026-12-10)

The developer approved option (a), the recommended one, in D1 to D12; the criteria below reflect it. D11 is implemented in 7.1.2.

> Approved decision: **D1 — Names, files and module.** (a) **Recommended:** those of the contract above, a dedicated `budgets` module. (b) `src/budget/` in singular. (c) Two separate modules.

> Approved decision: **D2 — Fields.** (a) **Recommended:** exactly those of the logical model. No due date, payment date, paid amount (it lives in the expense) or automatic monthly repetition: each obligation belongs to a single `period`. (b) Add a due date or repetition: no RF asks for them.

> Approved decision: **D3 — One budget per category and month.** (a) **Recommended:** unique index `{ userId, period, categoryId }` (CU-22 2a); the same index serves to list the month. (b) Only check it in the service: two simultaneous requests would leave two budgets.

> Approved decision: **D4 — Repeated obligations.** (a) **Recommended:** no uniqueness: two «Servicios» in the same month and category are legitimate (like the card's recurring charges); the double tap is already covered by `Idempotency-Key`. (b) Unique per user, month and description, case-insensitive.

> Approved decision: **D5 — Relationship between `paid` and `transactionId`.** (a) **Recommended:** the schema requires that they go together: `paid: true` if and only if there is an associated expense (CU-23 step 3; which references count, in D12). The violation is reported on `paid`. What this requires from 7.1.2 is at the end. (b) Only require that an associated expense implies `paid: true`, and allow «paid» without an expense (contradicts CU-23 and the 7.1.2 criterion). (c) No rule in the schema; the service maintains it. (d) Do not store `paid` and derive it from the reference (contradicts the logical model).

> Approved decision: **D6 — Name of the status.** (a) **Recommended:** `paid`, boolean, like `settled` and `active`. In the glossary `paid` is a number in debts and in the projection, but in other objects. (b) `isPaid`: avoids the ambiguity, especially if 7.1.3 returns a paid sum next to the obligation.

> Approved decision: **D7 — Limits of `amount` and `budgetedAmount`.** (a) **Recommended:** in the schema, a finite number greater than 0, with decimals and no cap (like goals, charges and purchases); in 7.1.2 the DTO applies those of transactions (maximum 999.999.999.999 and 2 decimals), because the obligation ends up as an expense. (b) Admit 0 in the budget («this month I do not want to spend on this category»). (c) Put the cap in the schema too.

> Approved decision: **D8 — `description`.** (a) **Recommended:** required, trimmed, maximum 100 (that of the recurring charges); it fits within the 200 of the expense. (b) Maximum 200, like transactions and purchases. (c) Optional, with empty text by default (the screen would show the category).

> Approved decision: **D9 — An expense pays at most one obligation** (class diagram, 0..1). (a) **Recommended:** partial unique index `{ transactionId: 1 }` that only covers `ObjectId` values, and another equal one for `purchaseId` (D12). (b) Allow one expense to pay several (a single transfer for rent and building administration): contradicts the diagram.

> Approved decision: **D10 — Indexes.** (a) **Recommended:** `{ userId, period }` on obligations (non-unique) and that of D3 on budgets, which already starts with `{ userId, period }`; no standalone `userId` or `period` indexes. (b) Standalone indexes, as the logical model marks them.

> Approved decision: **D11 — Deleting a category used by a budget or obligation** (RF-12). It does not change these schemas; today `CategoriesService.remove()` only reassigns transactions and purchases. (a) **Recommended**, in 7.1.2: the obligations move to the fallback category and the category's budgets **are deleted**. Both operations can be repeated if something fails halfway, which is how `remove()` is designed. Cost: that budgeted amount is lost and «Otros egresos» may look exceeded. (b) Move the budgets to the fallback by adding amounts: retrying would add twice, and reassigning them in bulk collides with the D3 index. (c) Reject the deletion with 409 (breaks RF-12). Either must go into 7.1.2, before there is data pointing to a deleted category.

> Approved decision: **D12 — Obligation paid with a credit card.** A card purchase is not a transaction but a `creditpurchases` document. If only `transactionId` exists, a service paid with a card cannot end up paid and in 7.1.3 it would be added twice to the pending amount (the obligation and the card's estimated payment, RF-41). (a) **Recommended:** add `purchaseId`; `paid: true` if and only if there is **exactly one** of the two references. It departs from the logical model, which would have to be updated. (b) Keep the design and declare that paying an obligation with a card is not supported.

---

## RF-39 — Monthly budget per expense category

### CA-RF39-01 — A valid budget is accepted and keeps its values

- **Given** a valid `userId` and `categoryId`
- **When** a budget is created with `period` `2026-12` and `amount` 600000
- **Then** the validation reports no errors and the document has that user and category, `period` `2026-12-01T00:00:00.000Z` and `amount` 600000

### CA-RF39-02 — The document stores only the model's fields

- **Given** the budget schema
- **When** its fields are listed and a budget is created also sending `spent`, `actualAmount`, `remaining`, `description` and `paid`
- **Then** the fields are exactly `amount`, `categoryId`, `period` and `userId` (plus `_id`, `__v`, `createdAt` and `updatedAt`) and the extra data does not end up in the document

> Approved decision: D2.

### CA-RF39-03 — Collection and creation and modification dates

- **Given** the budget schema
- **When** its options are read
- **Then** the collection is `budgets` and `timestamps` is active

### CA-RF39-04 — User and category are references

- **Given** the budget schema
- **When** `userId` and `categoryId` are inspected
- **Then** they are `ObjectId` with a reference to `User` and to `Category` (ADR-001, RF-04)

### CA-RF39-05 — Without a user there is no budget

- **Given** a budget with everything else valid
- **When** `userId` is missing, is `null` or is `no-es-un-id`
- **Then** the validation fails only on `userId`

### CA-RF39-06 — Without a category there is no budget

- **Given** a budget with everything else valid
- **When** `categoryId` is missing, is `null` or is `no-es-un-id`
- **Then** the validation fails only on `categoryId`

### CA-RF39-07 — The month is required and must be a date

- **Given** a budget with everything else valid
- **When** `period` is missing, is `null` or is the text `no-es-fecha`
- **Then** the validation fails only on `period`

### CA-RF39-08 — The month is normalized to day 1 at 00:00 UTC

- **Given** a budget with everything else valid
- **When** `period` is `2026-12-31`, `2026-12-31T23:59:59.999Z`, `2027-02-28` or `2028-02-29`, and afterwards `2027-01-31` is assigned to one already created
- **Then** they end up, in order, as `2026-12-01`, `2026-12-01`, `2027-02-01`, `2028-02-01` and `2027-01-01`, all at 00:00 UTC

### CA-RF39-09 — The amount is required and numeric

- **Given** a budget with everything else valid
- **When** `amount` is missing, is `null` or is the text `abc`
- **Then** the validation fails only on `amount`

### CA-RF39-10 — An amount of zero, negative or infinite is rejected

- **Given** a budget with everything else valid
- **When** `amount` is 0, −0,01, −600000 or `Infinity`
- **Then** the validation fails only on `amount`

> Approved decision: D7.

### CA-RF39-11 — A positive amount is accepted without rounding and without a cap

- **Given** a budget with everything else valid
- **When** `amount` is 0,01, 119802,13 or 1000000000000
- **Then** the validation reports no errors and the value stays exactly the same (RNF-11)

> Approved decision: D7.

### CA-RF39-12 — A single budget per user, month and category (CU-22 2a)

- **Given** the budget schema
- **When** its indexes are read
- **Then** there is a unique index `{ userId: 1, period: 1, categoryId: 1 }` and it is the only unique index: another month, another category or another user do not collide
- **And** there are no standalone indexes on `userId` or on `period`

> Approved decision: D3 and D10.

### CA-RF39-13 — The module registers the model and the application loads it

- **Given** `BudgetsModule`
- **When** the module is compiled and the imports of `AppModule` are reviewed
- **Then** `BudgetsModule` registers the `Budget` model and `AppModule` imports `BudgetsModule`

> Approved decision: D1.

### CA-RF39-14 — Deleting the account deletes the user's budgets (RF-04)

- **Given** budgets of two months of the user and one of another user
- **When** the user calls `DELETE /users/me`
- **Then** it responds 204, theirs are deleted and the other user's one stays intact

---

## RF-40 — Fixed obligations of the month

### CA-RF40-01 — A valid obligation is born pending

- **Given** a valid `userId` and `categoryId`
- **When** an obligation is created with `period` `2026-12`, `description` «Arriendo» and `budgetedAmount` 1200000, without indicating status or transaction
- **Then** the validation reports no errors and the document keeps those values, with `period` `2026-12-01T00:00:00.000Z`, `paid` `false`, `transactionId` `null` and `purchaseId` `null`

### CA-RF40-02 — The document stores only the model's fields

- **Given** the obligation schema
- **When** its fields are listed and one is created also sending `paidAmount`, `paidDate`, `dueDate`, `amount` and `recurring`
- **Then** the fields are exactly `budgetedAmount`, `categoryId`, `description`, `paid`, `period`, `purchaseId`, `transactionId` and `userId` (plus `_id`, `__v`, `createdAt` and `updatedAt`) and the extra data does not end up in the document: the actual amount belongs to the expense (CU-23 2a)

> Approved decision: D2.

### CA-RF40-03 — Collection and creation and modification dates

- **Given** the obligation schema
- **When** its options are read
- **Then** the collection is `fixedobligations` and `timestamps` is active

### CA-RF40-04 — User, category and expense are references

- **Given** the obligation schema
- **When** `userId`, `categoryId`, `transactionId` and `purchaseId` are inspected
- **Then** they are `ObjectId` with a reference to `User`, `Category`, `Transaction` and `CreditPurchase` (ADR-001, RF-04)

> Approved decision: D12.

### CA-RF40-05 — Without a user there is no obligation

- **Given** an obligation with everything else valid
- **When** `userId` is missing, is `null` or is `no-es-un-id`
- **Then** the validation fails only on `userId`

### CA-RF40-06 — The category is required (CU-23 step 1)

- **Given** an obligation with everything else valid
- **When** `categoryId` is missing, is `null` or is `no-es-un-id`
- **Then** the validation fails only on `categoryId`

### CA-RF40-07 — The month is required and must be a date

- **Given** an obligation with everything else valid
- **When** `period` is missing, is `null` or is the text `no-es-fecha`
- **Then** the validation fails only on `period`

### CA-RF40-08 — The month is normalized to day 1 at 00:00 UTC

- **Given** an obligation with everything else valid
- **When** `period` is `2026-12-31`, `2026-12-31T23:59:59.999Z`, `2027-02-28` or `2028-02-29`, and afterwards `2027-01-31` is assigned to one already created
- **Then** they end up, in order, as `2026-12-01`, `2026-12-01`, `2027-02-01`, `2028-02-01` and `2027-01-01`, all at 00:00 UTC

### CA-RF40-09 — The description is required and is trimmed

- **Given** an obligation with everything else valid
- **When** `description` is missing, is `null`, empty or only spaces
- **Then** the validation fails only on `description`; and with «  Arriendo  » it is accepted and ends up as «Arriendo»

> Approved decision: D8.

### CA-RF40-10 — Maximum length of the description

- **Given** an obligation with everything else valid
- **When** `description` has 100 characters, 100 surrounded by spaces, or 101
- **Then** the first two are accepted and the 101 one fails only on `description`

> Approved decision: D8.

### CA-RF40-11 — The budgeted amount is required and numeric

- **Given** an obligation with everything else valid
- **When** `budgetedAmount` is missing, is `null` or is the text `abc`
- **Then** the validation fails only on `budgetedAmount`

### CA-RF40-12 — An amount of zero, negative or infinite is rejected

- **Given** an obligation with everything else valid
- **When** `budgetedAmount` is 0, −0,01, −1200000 or `Infinity`
- **Then** the validation fails only on `budgetedAmount`

> Approved decision: D7.

### CA-RF40-13 — A positive amount is accepted without rounding and without a cap

- **Given** an obligation with everything else valid
- **When** `budgetedAmount` is 0,01, 119802,13 or 1000000000000
- **Then** the validation reports no errors and the value stays exactly the same (RNF-11)

> Approved decision: D7.

### CA-RF40-14 — `paid` only admits boolean values

- **Given** an obligation with everything else valid and without a transaction
- **When** `paid` is `null` or the text `quizás`
- **Then** the validation fails only on `paid`

> Approved decision: D6.

### CA-RF40-15 — The references to the expense are an id or `null`

- **Given** a pending obligation with everything else valid
- **When** `transactionId` or `purchaseId` is `null` or is `no-es-un-id`
- **Then** `null` is accepted and `no-es-un-id` fails only on the field that has it

> Approved decision: D12.

### CA-RF40-16 — A paid obligation carries the expense that paid it, in cash or with a card

- **Given** an obligation with everything else valid
- **When** `paid` is `true` and it has a valid id only in `transactionId`, or only in `purchaseId`
- **Then** in both cases the validation reports no errors

> Approved decision: D5 and D12.

### CA-RF40-17 — Paid without an expense is rejected

- **Given** an obligation with everything else valid
- **When** `paid` is `true` and `transactionId` and `purchaseId` are missing, are `null` or both arrive as `undefined`
- **Then** the validation fails only on `paid`
- **And** pending, with both as `undefined`, is accepted

> Approved decision: D5.

### CA-RF40-18 — Pending with an expense is rejected

- **Given** an obligation with everything else valid
- **When** `paid` is `false` or is not indicated and it has a valid id in `transactionId` or in `purchaseId`
- **Then** the validation fails only on `paid`

> Approved decision: D5.

### CA-RF40-19 — The rule is kept when modifying a saved obligation

- **Given** a saved pending obligation and another saved one paid with `transactionId`
- **When** only `paid` is changed to `true` on the first; only `paid` to `false` on the second; only `transactionId` to `null` on the second; and only a `purchaseId` is added to the second (each change separately)
- **Then** in the four cases the validation fails on `paid`; and changing the fields at the same time (paying, undoing the payment or switching from `transactionId` to `purchaseId`) is accepted

> Approved decision: D5 and D12.

### CA-RF40-20 — Index to query the month's obligations

- **Given** the obligation schema
- **When** its indexes are read
- **Then** there is a non-unique index `{ userId: 1, period: 1 }`
- **And** there are no standalone indexes on `userId` or on `period`

> Approved decision: D10.

### CA-RF40-21 — Two equal obligations in the same month are legitimate

- **Given** the obligation schema
- **When** its indexes are read
- **Then** no unique index includes `userId`, `period`, `categoryId` or `description`

> Approved decision: D4.

### CA-RF40-22 — An expense pays at most one obligation

- **Given** the obligation schema
- **When** its indexes are read
- **Then** there is a unique index `{ transactionId: 1 }` with partial filter `{ transactionId: { $type: 'objectId' } }` and another unique `{ purchaseId: 1 }` with partial filter `{ purchaseId: { $type: 'objectId' } }`: the pending ones (`null`) do not collide with each other
- **And** those two are the only unique indexes of the obligation

> Approved decision: D9 and D12.

### CA-RF40-23 — The module registers the model and the application loads it

- **Given** `BudgetsModule`
- **When** the module is compiled and the imports of `AppModule` are reviewed
- **Then** `BudgetsModule` registers the `FixedObligation` model and `AppModule` imports `BudgetsModule`

> Approved decision: D1.

### CA-RF40-24 — Deleting the account deletes the user's obligations (RF-04)

- **Given** a pending and a paid obligation of the user, and one of another user
- **When** the user calls `DELETE /users/me`
- **Then** it responds 204, the user's two are deleted and the other user's one stays intact

### CA-RF40-25 — Paid with both references at once is rejected

- **Given** an obligation with everything else valid
- **When** `paid` is `true` and it has a valid id in `transactionId` and another in `purchaseId`
- **Then** the validation fails only on `paid`

> Approved decision: D12.

---

## Requirements inherited by package 7.1.2

They are not criteria of this package; they must be covered when drafting those of 7.1.2.

- **Do not leave a «paid» obligation without a valid expense.** Today `TransactionsService.remove()` deletes any ordinary transaction and `update()` allows switching an expense to income. With D12 (a), the same happens when deleting the purchase (`PurchasesService.remove()`). In each case the obligation goes back to pending or the operation is rejected.
- **The schema does not protect query updates** (`updateOne`, `updateMany`, `findOneAndUpdate`): there the D5 rule is maintained by the service.
- **Marking as paid is conditional on it still being pending**, so that two simultaneous requests do not create two expenses.
- **No stray expenses:** if the expense is created and the write of the obligation fails, the expense is undone.
- **The actual amount belongs to the expense** (CU-23 2a): paying a different amount does not change `budgetedAmount`.
- Which existing expenses can be used to pay (the user's and expenses; whether cash advances, card payments or debt payments are valid) and D11.

---

## Package 7.1.2 — CRUD of budget and obligations (RF-39, RF-40)

Status: Approved (2026-12-10); contract agreed with the frontend (`coordination/contracts/presupuesto.md`)

### Scope

In: the budget and obligation endpoints, marking and unmarking as paid, the inherited requirements above (including D11) and their Swagger documentation. WBS criterion: «A fixed obligation marked as paid is associated with the expense that paid it» (CU-23).

**Not** in: the amount pending payment, budget versus actual or any calculated total or actual value (7.1.3); screens (7.1.4, frontend); copying the budget or the obligations from another month (no RF asks for it). The tests for these criteria are written in this package; 7.1.5 is left to complete the subpackage's coverage.

**Known limit:** paying, deleting the expense and switching it to income write to two collections without a MongoDB transaction; atomicity is by compensation, as in purchases and cash advances. If the process dies, or the compensation itself fails, between the two writes, a stray expense may remain (when paying with `expense`) or a pending obligation with its expense still existing (when deleting it). Never a paid obligation without a valid expense.

### Contract

All routes require a session. Amounts: greater than 0, maximum 999.999.999.999 and 2 decimals (D7). `period` is sent as `YYYY-MM` or `YYYY-MM-DD` (the month counts) and is returned as `YYYY-MM`; in queries it is `YYYY-MM` and required. Dates `YYYY-MM-DD`. It does not use `X-Time-Zone`: no operation depends on «today».

| Route | Input | Success | Own errors |
|---|---|---|---|
| `PUT /budgets` | `categoryId`, `period`, `amount` | 200, `Budget` | 400, 404 `CATEGORY_NOT_FOUND` |
| `GET /budgets` | query `period` | 200, `{ items: Budget[] }` | 400 |
| `DELETE /budgets/:id` | — | 204 | 400, 404 `BUDGET_NOT_FOUND` |
| `POST /fixed-obligations` (`Idempotency-Key`) | `categoryId`, `period`, `description`, `budgetedAmount` | 201, `FixedObligation` | 400, 404 `CATEGORY_NOT_FOUND` |
| `GET /fixed-obligations` | query `period` | 200, `{ items: FixedObligation[] }` | 400 |
| `PATCH /fixed-obligations/:id` | the four fields of the `POST`, optional, at least one | 200, `FixedObligation` | 400, 404 `OBLIGATION_NOT_FOUND`, `CATEGORY_NOT_FOUND` |
| `DELETE /fixed-obligations/:id` | — | 204 | 400, 404 `OBLIGATION_NOT_FOUND` |
| `POST /fixed-obligations/:id/payment` (`Idempotency-Key`) | **exactly one** of `transactionId`, `purchaseId` or `expense` { `amount`, `date`, `paymentMethod`, `description?` } | 201, `FixedObligation` | 400; 404 `OBLIGATION_NOT_FOUND`, `TRANSACTION_NOT_FOUND`, `PURCHASE_NOT_FOUND`; 409 `OBLIGATION_ALREADY_PAID`, `OBLIGATION_EXPENSE_IN_USE` |
| `DELETE /fixed-obligations/:id/payment` | — | 204 | 400, 404 `OBLIGATION_NOT_FOUND` |

- `Budget`: `{ id, categoryId, period, amount, createdAt, updatedAt }`.
- `FixedObligation`: `{ id, categoryId, period, description, budgetedAmount, paid, transactionId, purchaseId, payment, createdAt, updatedAt }`.
- `payment` (D23): `null` if pending; if paid, `{ amount, date, cardId }` of the associated expense, read when responding (not stored). With a transaction, `cardId` is `null`; with a purchase, `amount` is the total value of the purchase (not the installment) and `cardId` is its card.
- Installments of loans with people (debts module) are not registered as an obligation (D22): their payments cannot pay it.
- Order of the payment errors (D24): 400 of the body, 404 of the obligation, `OBLIGATION_ALREADY_PAID` and lastly those of the expense.
- The lists are not paginated, in creation order (the oldest first).
- New codes and their `action`: `BUDGET_NOT_FOUND` and `OBLIGATION_NOT_FOUND` («Actualiza la lista: puede que ya se haya eliminado»); `OBLIGATION_ALREADY_PAID` («Deshaz el pago antes de registrar otro»); `OBLIGATION_EXPENSE_IN_USE` («Elige otro egreso o registra uno nuevo»).
- In addition, on all of them: 401 `INVALID_SESSION` and 500 `INTERNAL_ERROR`.

### Decisions approved by the developer (2026-12-10)

> Approved decision: **D13 — Defining the budget** (CU-22 2a: if it exists, it is updated). (a) **Recommended:** a single `PUT /budgets` that creates or replaces per category and month, always 200; repeating it is harmless and needs neither `Idempotency-Key` nor a duplicate code. (b) `POST` + `PATCH`, with 409 on repeating: forces the client to know whether it already exists.

> Approved decision: **D14 — Marking as paid.** (a) **Recommended:** a single `POST …/payment` that associates an existing expense or creates it (`expense`), as CU-23 step 3 says. The created expense is an ordinary expense with the obligation's category and, without `description`, the obligation's. (b) The client creates the expense with `POST /transactions` and then only associates it: two requests and, if the second fails, the expense is left without a paid obligation.

> Approved decision: **D15 — Card payment not yet registered.** (a) **Recommended:** `expense` only creates cash expenses; the purchase is registered beforehand in `POST /cards/:cardId/purchases` and associated with `purchaseId`. (b) Have `…/payment` also create the purchase: repeats card, installments and first payment of the cards module.

> Approved decision: **D16 — Which expenses can be used to pay.** (a) **Recommended:** the user's, and either an `EXPENSE` transaction with `REGULAR` flow, or a purchase of type `PURCHASE`. It is not required that month, category or amount match (December's rent can be paid on November 30). Cash advances, card payments and debt payments are left out (consequence in D22). (b) Additionally require the expense to be of the same month and category as the obligation.

> Approved decision: **D17 — Deleting the associated expense** (or switching it to income). (a) **Recommended:** the operation is done and the obligation goes back to pending. (b) Reject it with 409 until the payment is undone.

> Approved decision: **D18 — Undoing the payment.** (a) **Recommended:** it never deletes the expense, not even the one created by `…/payment` itself (its origin is not stored); to remove it, the expense is deleted, which also leaves the obligation pending (D17). (b) Delete the expense if the system created it: asks for a new field in the schema.

> Approved decision: **D19 — Editing or deleting a paid obligation.** (a) **Recommended:** it is allowed; it does not touch the expense. `paid`, `transactionId` and `purchaseId` only change through `…/payment`. (b) 409 until the payment is undone.

> **D20** — replaced by D23. No change: the totals, the pending amount and the comparison belong to 7.1.3.

> Approved decision: **D21 — Failure when deleting the associated expense** (or when switching it to income). (a) **Recommended:** all or nothing: after the 500, obligation and expense stay as they were. (b) It is accepted that the obligation is left pending and repeating the operation completes it.

> Approved decision: **D22 — Installments of loans with people** (consequence of D16). (a) **Recommended:** they are not registered as an obligation and this is warned about in Swagger and in the contract; if they are registered, they stay pending forever or, paying them with a separate expense in addition to the payment, they deduct twice. (b) Admit debt payments as payment and release the obligation when they are deleted.

> Approved decision: **D23 — Expense data in the obligation.** (a) **Recommended:** the response includes `payment` { `amount`, `date`, `cardId` }, without totals; without that the client cannot show what was paid nor open the purchase. (b) Only the ids until 7.1.3.

> Approved decision: **D24 — Error precedence when paying.** (a) **Recommended:** 404 of the obligation, then `OBLIGATION_ALREADY_PAID`, then those of the expense. (b) Check the expense first and then the obligation's status.

Option (a), the recommended one, was approved in D13 to D19 and D21 to D24; the criteria below reflect it.

### RF-39 — Budget

#### CA-RF39-15 — Define the budget of a category in a month
- **Given** an expense category, general or the user's, without a budget in `2026-12`
- **When** it sends `PUT /budgets` with `period` `2026-12` (or `2026-12-31`) and `amount` 600000
- **Then** it responds 200 with the budget (`period` `2026-12`, without `userId`) and one document of the user is left

#### CA-RF39-16 — Defining it again updates it (CU-22 2a)
- **Given** a budget of 600000 in `2026-12`
- **When** `PUT /budgets` is sent for the same category and month with 750000,50, and two simultaneous requests for a category without a budget
- **Then** it responds 200 with the same `id` and the new amount; in the simultaneous case both respond 200 and a single document is left
- **And** another month, another category or another user with the same general category have their own budget

#### CA-RF39-17 — Invalid data
- **When** `categoryId`, `period` or `amount` is missing; `amount` is 0, −1, 1000000000000, 10,123 or text; `period` is `2026-13` or `2026-02-30`; `categoryId` is not an id; there is an extra field (`userId`); or the category is an income one
- **Then** it responds 400 `VALIDATION_ERROR` and nothing is saved
- **And** `amount` 0,01 and 999999999999 are accepted

#### CA-RF39-18 — Nonexistent category or one belonging to another user
- **When** `PUT /budgets` is sent with it
- **Then** it responds 404 `CATEGORY_NOT_FOUND` and nothing is saved

#### CA-RF39-19 — Query the budgets of a month
- **Given** budgets of the user in `2026-11` and `2026-12`, and of another user in `2026-12`
- **When** it calls `GET /budgets?period=2026-12`
- **Then** it receives only its own of December, in creation order, without spent values; a month without a budget gives `{ items: [] }`
- **And** without `period`, with `2026-12-01` or `2026-13`, or with an unknown parameter, it responds 400

#### CA-RF39-20 — Delete a budget
- **When** the user calls `DELETE /budgets/:id` on one of its own
- **Then** it responds 204 and it is deleted; repeating it, or doing it on one of another user, responds 404 `BUDGET_NOT_FOUND` (the other's stays intact); a malformed id responds 400

### RF-40 — Fixed obligations

#### CA-RF40-26 — Register an obligation
- **When** it sends `POST /fixed-obligations` with an expense category, `period` `2026-12`, `description` «  Arriendo  » and `budgetedAmount` 1200000
- **Then** it responds 201 with «Arriendo», `paid` `false`, `transactionId`, `purchaseId` and `payment` `null`; it creates no transaction
- **And** repeating with the same `Idempotency-Key` does not create another; two equal ones with different keys are two

#### CA-RF40-27 — Invalid data and another user's category
- **When** on create or edit a required field is missing (only on create), `description` is empty or exceeds 100, `budgetedAmount` violates D7, `period` is wrong (`2026-13`, `2026-02-30`), the category is an income one, a field is sent as `null`, `paid`, `transactionId` or `purchaseId` is sent, or the `PATCH` is empty
- **Then** it responds 400 and nothing changes; a nonexistent category or one belonging to another user responds 404 `CATEGORY_NOT_FOUND`

#### CA-RF40-28 — Query the obligations of a month
- **Given** pending and paid obligations of several months, and of another user
- **When** it calls `GET /fixed-obligations?period=2026-12`
- **Then** it receives only its own of that month, in creation order, with their status, their reference and `payment` (`null` on the pending ones; `{ amount, date, cardId }` of the expense or of the purchase on the paid ones, D23); the `period` rules are those of CA-RF39-19

#### CA-RF40-29 — Edit, also when paid (D19)
- **Given** a paid obligation
- **When** `budgetedAmount`, `description`, `categoryId` or `period` are changed
- **Then** it responds 200, only what was sent changes, it stays paid with the same reference and the expense does not change

#### CA-RF40-30 — Delete, also when paid (D19)
- **When** it calls `DELETE /fixed-obligations/:id`
- **Then** it responds 204; if it was paid, the expense or the purchase is kept

#### CA-RF40-31 — Pay by creating the expense (CU-23 steps 2 and 3, and 2a)
- **Given** «Arriendo» pending for 1200000
- **When** it sends `…/payment` with `expense` { `amount` 1250000, `date` `2026-12-05`, `paymentMethod` `TRANSFER` }
- **Then** it responds 201 with `paid` `true`, `transactionId` of the new expense and `purchaseId` `null`; `budgetedAmount` stays at 1200000
- **And** a single transaction of the user was created: `EXPENSE`, `REGULAR`, 1250000, that date and method and the obligation's category; its description is the one sent or, if omitted, empty or only spaces, «Arriendo»
- **And** `payment` is `{ amount: 1250000, date: '2026-12-05', cardId: null }`

#### CA-RF40-32 — Pay with an expense or a purchase that already exists
- **Given** a pending obligation and an ordinary expense (or a card purchase) of the user, of another month, category and amount
- **When** it sends its `transactionId` (or `purchaseId`)
- **Then** it responds 201, it ends up paid with that single reference, nothing is created and the expense or the purchase does not change
- **And** `payment` carries its amount (on the purchase, the total value), its date and `cardId` (`null` on the transaction)

#### CA-RF40-33 — Invalid payment body
- **When** none of the three options arrives or two arrive; an id is malformed; in `expense` `amount`, `date` or `paymentMethod` is missing, the amount violates D7, the date is not real, the method is `CREDIT_CARD`, the description exceeds 200 or there is an extra field (`categoryId`)
- **Then** it responds 400, the obligation stays pending and nothing is created

#### CA-RF40-34 — Expenses that cannot be used (D16)
- **When** `transactionId` belongs to an income, a debt payment or a card payment, or `purchaseId` belongs to a cash advance
- **Then** it responds 400 `VALIDATION_ERROR` and the obligation stays pending
- **And** if the id does not exist or belongs to another user it responds 404 `TRANSACTION_NOT_FOUND` or `PURCHASE_NOT_FOUND`

#### CA-RF40-35 — Already paid, even simultaneously
- **When** an already paid obligation is paid, or two simultaneous payments arrive with different keys: two `expense`, two different existing ids, or one `expense` and one existing id
- **Then** one responds 201 (if it was pending) and the surplus one 409 `OBLIGATION_ALREADY_PAID`; no new unassociated transaction is left
- **And** every expense or purchase that already existed keeps existing unchanged, whether it wins or loses

#### CA-RF40-36 — An expense pays a single obligation (D9)
- **When** an expense or purchase already used is associated with a second obligation, also simultaneously
- **Then** it responds 409 `OBLIGATION_EXPENSE_IN_USE`, that obligation stays pending, and the expense and the obligation that already used it do not change

#### CA-RF40-37 — Repetition and failure of the payment
- **When** the payment is repeated with the same `Idempotency-Key`
- **Then** it returns the first response (`Idempotent-Replayed: true`) without creating another expense
- **And** if the expense is created and the write of the obligation fails, it responds 500, the expense is not left, the obligation stays pending and the same key can be retried
- **And** if what was being associated was an existing expense or purchase and the write fails, it responds 500 and that expense or purchase keeps existing unchanged

#### CA-RF40-38 — Undo the payment (D18)
- **When** it calls `DELETE …/payment` on one paid with a transaction or with a purchase
- **Then** it responds 204, it ends up `paid` `false` with both references and `payment` as `null`, and the expense or the purchase is kept and can be used again; on a pending one it also responds 204 without changes

#### CA-RF40-39 — Obligations of another user
- **When** the user does `PATCH`, `DELETE`, `POST …/payment` or `DELETE …/payment` on an obligation belonging to another user or nonexistent
- **Then** it responds 404 `OBLIGATION_NOT_FOUND` and nothing changes or is created; a malformed id responds 400

#### CA-RF40-40 — Deleting the expense returns it to pending (D17)
- **Given** a paid obligation
- **When** its transaction (`DELETE /transactions/:id`) or its purchase (`DELETE /cards/:cardId/purchases/:id`) is deleted
- **Then** it responds 204 and the obligation ends up `paid` `false` with both references as `null`; the other obligations do not change

#### CA-RF40-41 — Editing the expense (D17)
- **When** the associated transaction becomes `INCOME`
- **Then** the obligation goes back to pending
- **And** changing its amount, date, category, method or description, or editing the associated purchase, leaves it paid and `payment` shows the new amount and date; a rejected `PATCH` does not change it

#### CA-RF40-42 — A failure when removing the expense changes nothing (D21)
- **When** one of the writes fails when deleting the associated transaction or purchase, or when switching the transaction to income
- **Then** it responds 500; the obligation stays paid with its reference and the expense or the purchase stays as it was
- **And** repeating the operation without the failure completes it (CA-RF40-40 and 41)
- **And** if after the first completed write all the following ones fail (the compensation too), no obligation is left paid with a nonexistent or income expense; it also holds when paying with `expense`

> Added in reinforcement (developer decision): the only exception to «no obligation stays paid with a nonexistent or income expense» is CA-RF40-48 when the write that restores it to pending also fails; there it is only logged, and the user fixes it with `DELETE /fixed-obligations/:id/payment` (CA-RF40-38).

#### CA-RF40-43 — Delete a category (D11, RF-12)
- **Given** a personal category with obligations (pending and paid) and budgets of two months, and a budget in «Otros egresos»
- **When** `DELETE /categories/:id` is called
- **Then** it responds 204; the obligations move to «Otros egresos» without changing status or references, the category's budgets are deleted, and the «Otros egresos» one and the obligations of other categories do not change
- **And** if it fails halfway, the category still exists and repeating the request completes the operation

#### CA-RF40-44 — Without a session there is no access
- **When** any of the nine routes is called without a valid token
- **Then** it responds 401 `INVALID_SESSION` and nothing changes

#### CA-RF40-45 — Paying while the expense or the obligation is deleted
- **When** a `transactionId` or `purchaseId` is associated while another request deletes that expense or switches the transaction to income
- **Then**, when both finish and in any order, no obligation exists that is paid with a nonexistent or income expense
- **And** if the obligation is deleted while it is paid with `expense`, the payment responds 404 `OBLIGATION_NOT_FOUND` and no stray expense is left
- **And** if the obligation is edited while it is paid with `expense`, it ends up edited and paid, with a single expense

> Added in the review of the tests (edit during the payment): pending approval.

> Added in reinforcement (developer decision): «no obligation exists that is paid with a nonexistent or income expense» has a single exception, CA-RF40-48: if the write that restores the obligation to pending fails, it is only logged and the obligation stays paid until the user undoes the payment with `DELETE /fixed-obligations/:id/payment` (CA-RF40-38).

#### CA-RF40-46 — Warning about loan installments (D22)
- **When** the description of `POST /fixed-obligations` is consulted in Swagger
- **Then** it warns that installments of loans with people are not registered as an obligation

#### CA-RF40-47 — Error precedence when paying (D24)
- **Given** a well-formed body whose expense does not exist or is already in use
- **When** the obligation belongs to another user or is nonexistent, or is already paid (also if its own expense is sent)
- **Then** it responds, respectively, 404 `OBLIGATION_NOT_FOUND` and 409 `OBLIGATION_ALREADY_PAID`, never the expense's error
- **And** with a malformed body it responds 400 before any of them

### Added in reinforcement (pending approval)

> Added in reinforcement: the criteria below come from the surviving Stryker mutants of 7.1.2 and from a decision of the developer (CA-RF40-48). They add no endpoint or field; they pin down behavior the code already has (or, in CA-RF40-48, must have).

#### CA-RF40-48 — A failed restore does not hide the real error when paying
- **Given** a payment with `transactionId` or `purchaseId` where, after the obligation was marked as paid, the expense disappears (it is deleted) or stops being valid (the transaction becomes `INCOME`)
- **When** the write that puts the obligation back to pending also fails
- **Then** the client still gets the real answer: 404 `TRANSACTION_NOT_FOUND`, 404 `PURCHASE_NOT_FOUND` or 400 `VALIDATION_ERROR`, never a 500 `INTERNAL_ERROR`
- **And** the failure of the restore is only logged (error level, with the cause)
- **And** (developer decision) this is the only exception to «no obligation stays paid with a missing or income expense»: when the restore fails the obligation stays paid with its reference, the failure is only logged, and the user fixes it with `DELETE /fixed-obligations/:id/payment` (CA-RF40-38); the tests stop at the response and the log
- **And** when the restore works, it only touches that obligation: the obligations of other users (and the user's other ones) keep their status and references

#### CA-RF40-49 — Order and cleanup when the expense is removed (D17, D21)
- **When** a transaction is deleted, a transaction becomes `INCOME` or a purchase is deleted, and the obligation it pays exists
- **Then** the obligation is already pending when the expense is written (deleted or changed), not only after
- **And** if the final step that puts it back to pending (a second time, in case another request paid it meanwhile) fails, the operation still responds as if it had worked (204 or 200) and an error-level log with the id of the expense is emitted
- **And** if the expense write fails and the restore fails too, it responds 500, the obligation stays pending, the expense still exists, and an error-level log with the id of the obligation is emitted

#### CA-RF40-50 — The stray expense of a failed payment (D21)
- **Given** a payment with `expense` where the obligation is deleted meanwhile
- **When** deleting the expense that was just created also fails
- **Then** it responds the real error (404 `OBLIGATION_NOT_FOUND`) and an error-level log with the ids of the expense and the obligation is emitted

#### CA-RF40-51 — Errors of budgets and obligations: codes and messages
> Developer decision: only `code` and `action` are pinned for the 404 and 409 errors; the exact text is pinned for the 400 ones.

- **Given** a budget, an obligation, a category, a transaction or a purchase that does not exist, is not valid for the operation, or conflicts with another obligation
- **When** any of those errors occurs in `PUT /budgets`, `DELETE /budgets/:id`, the `/fixed-obligations` routes or `POST /fixed-obligations/:id/payment`
- **Then** the 404 and 409 ones are identified by their `code` and `action` (`BUDGET_NOT_FOUND`, `OBLIGATION_NOT_FOUND`, `OBLIGATION_ALREADY_PAID`, `OBLIGATION_EXPENSE_IN_USE`, `CATEGORY_NOT_FOUND`, `TRANSACTION_NOT_FOUND`, `PURCHASE_NOT_FOUND`); the text of their `message` is not part of the contract
- **And** the 400 ones, which the client shows, are lists with exactly: `categoryId debe ser una categoría de egresos: se presupuesta y se paga un gasto`; `Envía exactamente una de estas opciones: transactionId, purchaseId o expense`; `transactionId debe ser un egreso ordinario: no sirven ingresos, pagos de tarjeta ni abonos a deudas`; `purchaseId debe ser una compra: un avance en efectivo no sirve para pagar`

#### CA-RF40-52 — A paid obligation never shows another user's expense
- **Given** an obligation whose reference points to a transaction or purchase of another user (data the API cannot create, but that a failure or a manual change could leave)
- **When** the obligations of the month are listed (or the obligation is edited)
- **Then** `payment` is `null`: nothing of the other user's expense (amount, date, card) is shown

#### CA-RF39-21 — A failure when defining a budget is retried only if it was a duplicate key (CU-22 2a)
- **When** the write of `PUT /budgets` fails with a duplicate key because another request created it first
- **Then** it retries once and responds 200 with the new amount and a single document
- **And** if the retry also hits a duplicate key, it does not retry again: it responds 500 `INTERNAL_ERROR` and nothing is saved
- **And** any other failure of the write is not retried: it responds 500 `INTERNAL_ERROR` and nothing is saved

---

## Package 7.1.3 — Amount pending payment and budget versus actual (RF-41, RF-42)

Status: Approved (2026-12-16)

### Scope

In: the calculation and reading of (1) the amount pending payment of a month (RF-41) and (2) the comparison per category between budgeted and actual (RF-42), with their Swagger documentation. WBS criterion: «The results match those of the promoter's spreadsheet for the same data» (see D37: those values are not available).

**Not** in: screens (7.1.4); indicators (RF-43); recurring incomes and contributions (7.2); saving any total; debts with people (RF-41 only names obligations and card payments; D22); any change to the budget, obligation, card or report endpoints.

**Known limits:** card fixed charges have no category, so they count in the pending amount (card estimate) but never in the actual spending of a category (same as `GET /reports/categories`); they have no history, so an active charge also applies to past months (approved in 5.3.1). An obligation that duplicates a card fixed charge counts twice until it is marked as paid: they are not matched by name or amount. Card payments count in the month of their date (D28): December's installment paid on `2027-01-02` leaves December pending and makes January show less than what is owed.

### Sources

- RF-41: «view the amount pending payment for the month, corresponding to the fixed obligations not yet marked as paid and the estimated card payments».
- RF-42: «view the comparison between budgeted and actual per category, using the budgeted value as projection while there is no actual value».
- CU-24: pending = unpaid obligations plus estimated card payments; alternative 1a, «the month has no budget: the system shows only the actual».
- ADR-014: spending per category counts card purchases in the month of the purchase and excludes card payments and debt payments. RNF-11: full precision, rounding only when presenting.
- Already approved: card projection (5.3.1: `total` = current installments + active fixed charges) and paid amount per month (5.3.2: card payments by the month of their `date`).

### Contract (approved, D25 and D35)

`GET /budgets/summary?period=YYYY-MM`. Requires a session; no side effects; no `Idempotency-Key`; no `X-Time-Zone`.

```
200 {
  period: "YYYY-MM",
  pending: {
    obligations: number,        // sum of budgetedAmount of the unpaid obligations of the month
    cards: number,              // sum of byCard[].pending
    total: number,              // obligations + cards
    byCard: [ { cardId, name, estimated, paid, pending } ]
  },
  categories: [ { categoryId, name, systemKey, budgeted, actual, difference, projected, percentage } ],
  totals: { budgeted, actual, projected }
}
```

`budgeted`, `difference` and `percentage` are `number | null`; everything else is a number (ids and names are strings; `categoryId` and `systemKey` may be `null`). Amounts in pesos, unrounded. Errors: 400 `VALIDATION_ERROR`, 401 `INVALID_SESSION`, 500 `INTERNAL_ERROR`.

Pure function (D35): `calculateBudgetSummary` in `src/budgets/budget-summary.ts`.

```
calculateBudgetSummary({
  budgets:     { categoryId: string; amount: number }[],
  obligations: { categoryId: string; budgetedAmount: number; paid: boolean }[],
  spending:    { categoryId: string | null; amount: number }[],   // several entries of a category add up
  cards:       { cardId: string; estimated: number; paid: number }[],
}) => {
  pending:    { obligations, cards, total, byCard: { cardId, estimated, paid, pending }[] },
  categories: { categoryId, budgeted, actual, difference, projected, percentage }[],
  totals:     { budgeted, actual, projected },
}
```

It receives the data of one user and one month already filtered; it does not add names or sort by name (the service does). It drops the cards with `estimated` 0 and `paid` 0 and keeps the others in the order received; the order of its `categories` is not part of its contract.

In the response, `byCard` and `categories` are ordered by name, ignoring case and accents («Sin categoría» last).

### Base data

User with month `2026-12`:

- Categories: «Alimentación», «Transporte», «Hogar» (general), «Servicios», «Tecnología» (personal).
- Budgets: Alimentación 600.000; Transporte 150.000; Servicios 250.000.
- Obligations: «Arriendo» (Hogar, 1.200.000), paid with an expense of 1.250.000 on `2026-12-05` in Hogar; «Energía» (Servicios, 120.000) and «Agua» (Servicios, 60.000), pending.
- Expenses in Alimentación: 200.000,50 on `2026-12-01` and 100.000 on `2026-12-31`.
- Card «Visa», E.A. 29,21 %: purchase of 1.254.700 in 12 installments, Tecnología, dated `2026-12-10`, first payment `2026-12`; active fixed charge 30.000 and inactive fixed charge 99.999.
- Card payment of 50.000 to «Visa» on `2026-12-15`.
- Noise that must not count: a budget of 999.000 and a pending obligation of 777.000 in `2026-11`; expenses of 999.999 on `2026-11-30` and 888.888 on `2027-01-01`; in December, an income of 5.000.000, a loan received of 300.000 and a debt payment of 90.000.

The amounts of the criteria are shown with 2 decimals; the response is unrounded and the tests compare to 6 decimals (99.802,133172; 149.802,133172; 279.802,133172).

### Decisions approved by the developer (2026-12-16)

The developer approved option (a), the recommended one, in D25 to D37; the criteria below reflect it. D38 was added at the request of the frontend and approved the same day.

> Approved decision: **D25 — Route and shape.** (a) **Recommended:** a single `GET /budgets/summary?period` with the contract above: CU-24 is one screen and it avoids reading the same data twice; `byCard` lets the screen explain the card figure without recalculating it (RNF-11). (b) Two routes (`…/pending` and `…/comparison`). (c) As (a) without `byCard`.

> Approved decision: **D26 — Card payments already registered.** (a) **Recommended:** «pending» is what is still missing: per card, `max(0, estimated − paid)`, where `estimated` is the `total` of the projection of the month and `paid` the card payments dated in that month; paying extra on one card does not reduce another. (b) The pending amount is the whole estimate, whether paid or not (a paid card would stay «pending», unlike a paid obligation). (c) Net all cards together.

> Approved decision: **D27 — Cents left after paying.** The estimate is unrounded (119.802,13317…) and the user pays 119.802 or 119.802,13. (a) **Recommended:** a card with `estimated − paid < 0,5` has pending 0, the same frontier as a settled debt (6.2.4); otherwise the exact difference. The comparison is made in millionths of a peso, as debts do, to absorb floating-point noise; what is returned is not rounded. (b) Exact difference: a paid card would show pending 0,13.

> Approved decision: **D28 — Unpaid amounts of earlier months.** (a) **Recommended:** they are not carried over: the month shows only its own obligations, card estimate and card payments (each obligation belongs to one `period`, D2); what was overpaid in a month is not carried either. Consequence: a card payment counts in the month of its date, so December's installment paid on `2027-01-02` leaves December pending and reduces January, which shows less than what is owed. It is warned about in Swagger. (b) Add the arrears of previous months: it needs a starting month and a balance per card that no RF describes.

> Approved decision: **D29 — What «budgeted» is in a category.** RF-39 (budget per category) and RF-40 (obligations with budgeted value and category) both give a budgeted value. (a) **Recommended:** the category's budget if it exists; if not, the sum of the `budgetedAmount` of its obligations of the month, paid and pending; if neither, `null`. The budget is not added to the obligations, so nothing counts twice; a category with rent registered only as an obligation does not look unbudgeted. (b) Only the budget: obligations do not take part in RF-42. (c) Budget plus obligations (counts twice when the budget already includes them). (d) The greater of the two.

> Approved decision: **D30 — Projected value.** Example: Servicios, budget 250.000, «Energía» paid with 130.000 and «Agua» (60.000) pending. (a) **Recommended:** if `actual` is greater than 0, `actual` plus the pending obligations of the category; if `actual` is 0, the larger of the budget (0 if there is none) and the pending obligations (example: 190.000). The budgeted value stands in for what has no actual value yet, known pending debt is not forgotten and a paid obligation never adds to `projected`, so money paid from another month or category is not projected again by its obligation. A category that does have a budget still projects it while its `actual` is 0, even if its obligation was paid elsewhere. (b) The literal wording of RF-42 per category: `actual` if it is greater than 0; if not, `budgeted` (130.000: forgets «Agua», and counts twice an obligation paid elsewhere). (c) The greater of `actual` and `budgeted` (250.000).

> Approved decision: **D31 — Which categories appear.** (a) **Recommended:** those with a budget, an obligation (D29) or actual spending in the month; with `name` and `systemKey` (as in `GET /reports/categories`), ordered by name ignoring case and accents; spending whose category cannot be found goes to one entry `categoryId: null`, «Sin categoría», at the end. (b) All expense categories, with zeros. (c) Only those with a budget (contradicts CU-24 1a).

> Approved decision: **D32 — No budget and sign of the difference.** (a) **Recommended:** `budgeted: null`, `difference: null`, `projected = actual` (without budget there are no pending obligations either, D29); `difference = actual − budgeted` (positive = exceeded), the same sense as `paid − total` in cards. (b) `budgeted: 0` without budget (every expense would look exceeded). (c) Return `remaining = budgeted − actual`.

> Approved decision: **D33 — Totals.** (a) **Recommended:** `totals` = sum of `budgeted` (nulls count as 0), of `actual` and of `projected` over all entries; no total difference, because it would mix categories with and without budget. (b) Also `difference` over the budgeted categories only. (c) No totals.

> Approved decision: **D34 — Obligation paid with an expense of another month or category** (allowed by D16). (a) **Recommended:** `actual` comes only from the movements, by their date and category, so it matches the reports (ADR-014); the obligation just stops being pending. Example: December's rent paid on `2026-11-30` adds to November's actual and December's Hogar shows actual 0 (and, without a budget, projected 0, D30). (b) Attribute the paid amount to the month and category of the obligation: no longer matches the reports.

> Approved decision: **D35 — Where the calculation lives.** (a) **Recommended:** the pure function of the contract, tested directly (and measured by Stryker), plus HTTP tests, as in 5.3.1. (b) HTTP tests only, without code names.

> Approved decision: **D36 — `period`.** (a) **Recommended:** required, as in the other budget routes; no `X-Time-Zone`. (b) Optional, the current month of the `X-Time-Zone`.

> Approved decision: **D37 — Spreadsheet values.** The promoter's spreadsheet («Presupuesto_v2», Numbers) is not in `docs` and there are no values from it for this calculation; only the installment reference (1.254.700, 12, 29,21 % → 119.802,13). The figures below come from the FRs, ADR-014 and the formula, under the recommended options. (a) **Recommended:** approve them and proceed with the implementation; the comparison with the spreadsheet stays open as an issue until the promoter provides an example month (budgeted, actual, obligations, card payments and resulting totals), and a mismatch is corrected, with approval. (b) Block the package until then.

> Approved decision: **D38 — Percentage used per category.** Each entry of `categories` also has `percentage`: `actual / budgeted × 100`, unrounded (RNF-11) and not capped (it can exceed 100); `null` when `budgeted` is `null`. `budgeted` is that of D29 (the budget or, without it, the sum of the obligations). `totals` has no percentage.

---

## RF-41 — Amount pending payment of the month

### CA-RF41-01 — Unpaid obligations plus what is still due on the cards
- **Given** the base data
- **When** `GET /budgets/summary?period=2026-12`
- **Then** it responds 200 with `period` `2026-12`, `pending.obligations` 180000, `pending.cards` 99802,13, `pending.total` 279802,13 and `byCard` with one entry: «Visa», `estimated` 149802,13, `paid` 50000, `pending` 99802,13 (figures to 2 decimals; unrounded in the response)

### CA-RF41-02 — A paid obligation stops adding (CU-23)
- **Given** the base data
- **When** «Energía» is paid for 150.000 (more than budgeted) or for 1.000 (less), or with an expense of another month or with a card purchase
- **Then** `pending.obligations` is 60000 in every case
- **And** after undoing that payment, or deleting the expense or purchase that paid it, it is 180000 again

### CA-RF41-03 — Only the obligations of the queried month
- **Given** the base data
- **When** `2026-11`, `2027-01` and a month without any data of obligations are queried
- **Then** `pending.obligations` is, respectively, 777000, 0 and 0: what is unpaid is not carried to the next month (D28)

### CA-RF41-04 — The card estimate is that of the projection
- **Given** a card with an installment purchase, a cash advance, a single interest-free installment, an active and an inactive fixed charge, a purchase whose first payment is after the month and one already finished
- **When** the summary of a month is queried
- **Then** the card's `estimated` equals the `total` of `GET /cards/:cardId/projection?month=` for that month: current installments of purchases and cash advances plus active charges
- **And** an active charge also counts in a past month

### CA-RF41-05 — Payments are subtracted card by card (D26)
- **Given** card A with `estimated` 149802,13 and two payments of the month adding 200.000, and card B with `estimated` 80.000 and no payments
- **When** the summary is queried
- **Then** A has `paid` 200000 and `pending` 0 (never negative), B has `pending` 80000 and `pending.cards` is 80000 (figures to 2 decimals; unrounded in the response)

### CA-RF41-06 — Less than half a peso left is paid (D27)
- **Given** a card whose estimate is one fixed charge of 1.000,50
- **When** the payments of the month add 1.000, 1.000,01, 1.000,50 or 999
- **Then** `pending` is, respectively, 0,50, 0, 0 and 1,50
- **And** with the purchase of 1.254.700 in 12 installments and a payment of 119.802, `pending` is 0; with 119.801 it is 1,13 (to 2 decimals; unrounded in the response)

### CA-RF41-07 — A payment counts in the month of its date
- **Given** a card with a fixed charge of 100.000 and payments of 10.000 on `2026-11-30`, 20.000 on `2026-12-01`, 30.000 on `2026-12-31` and 40.000 on `2027-01-01`
- **When** `2026-12` is queried
- **Then** `paid` is 50000 and `pending` 50000

### CA-RF41-08 — Only the card's payments reduce the card
- **Given** a card with a fixed charge of 100.000
- **When** there are, in the month, an ordinary expense, a debt payment, a loan received, a cash advance of that card and a payment to another card
- **Then** this card's `paid` is 0 (the cash advance only raises `estimated` by its current installment)

### CA-RF41-09 — Without data everything is zero
- **Given** a user without budgets, obligations, cards or movements
- **When** any month is queried
- **Then** it responds 200 with `pending` `{ obligations: 0, cards: 0, total: 0, byCard: [] }`, `categories: []` and `totals` `{ budgeted: 0, actual: 0, projected: 0 }`

### CA-RF41-10 — What does not add to the pending amount
- **Given** budgets without obligations, a loan with a person with balance, ordinary expenses of the month and nothing else
- **When** the month is queried
- **Then** `pending.total` is 0
- **And** an obligation «Streaming» of 30.000 and a card fixed charge «Streaming» of 30.000 add 60.000 together

### CA-RF41-11 — Which cards appear in `byCard` and in which order
- **Given** a card with nothing current and no payments in the month, and another with nothing current and a payment of the month
- **When** the month is queried
- **Then** the first does not appear and the second appears with `estimated` 0 and `pending` 0
- **And** with cards «visa» and «Amex» with something to pay, `byCard` lists «Amex» first: by name, ignoring case and accents

---

## RF-42 — Budget versus actual per category

### CA-RF42-01 — Budgeted, actual, difference and projected per category
- **Given** the base data
- **When** `GET /budgets/summary?period=2026-12`
- **Then** `categories` has exactly, in this order:

| Category | `budgeted` | `actual` | `difference` | `projected` | `percentage` |
|---|---|---|---|---|---|
| Alimentación | 600000 | 300000,50 | −299999,50 | 300000,50 | 50,000083 |
| Hogar | 1200000 | 1250000 | 50000 | 1250000 | 104,166667 |
| Servicios | 250000 | 0 | −250000 | 250000 | 0 |
| Tecnología | `null` | 1254700 | `null` | 1254700 | `null` |
| Transporte | 150000 | 0 | −150000 | 150000 | 0 |

- **And** `totals` is `{ budgeted: 2200000, actual: 2804700,50, projected: 3204700,50 }`

### CA-RF42-02 — Actual follows the cash-flow rule (ADR-014)
- **Given** a month with an ordinary expense, a card purchase in 12 installments, an income, a loan received, a debt payment, a card payment, a cash advance and an active card fixed charge
- **When** the month is queried
- **Then** only the expense and the full value of the purchase (in the month it was bought, not its installments) count as `actual`
- **And** in the following months that purchase adds nothing to `actual`, although its installment adds to the pending amount
- **And** `actual` of each category equals that of `GET /reports/categories` for the same month

### CA-RF42-03 — Month boundaries, without time zone
- **Given** expenses and card purchases on the first and last day of `2026-12` and of `2028-02` (day 29), and on the adjacent days
- **When** each month is queried, also sending `X-Time-Zone` `America/Bogota`, `Asia/Tokyo` or an invalid one
- **Then** only those dated inside the month count and the header changes nothing

### CA-RF42-04 — The budgeted value is the projection while there is no actual (D30)
- **Given** a budget of 600.000 and no obligations
- **When** the category has spent 0; 0,01; 600.000; or 700.000,75
- **Then** `projected` is, respectively, 600000, 0,01, 600000 and 700000,75, and `difference` is −600000, −599999,99, 0 and 100000,75

### CA-RF42-05 — A category without budget shows only the actual (CU-24 1a)
- **Given** a month without budgets or obligations, with expenses in two categories
- **When** the month is queried
- **Then** both have `budgeted` `null`, `difference` `null` and `projected` equal to `actual`, and `totals.budgeted` is 0

### CA-RF42-06 — Budget and obligations of the same category (D29)
- **Given** Servicios with obligations of 120.000 (paid) and 60.000 (pending)
- **When** it has a budget of 250.000, or it has none
- **Then** `budgeted` is 250000 in the first case and 180000 in the second: they are never added together

### CA-RF42-07 — Obligation paid in another month or category (D30, D34)
- **Given** no budgets; «Arriendo» of December (Hogar, 1.200.000) paid with an expense of 1.200.000 on `2026-11-30` in Hogar, and «Agua» of December (Servicios, 60.000) paid with an expense of 60.000 in December in Alimentación
- **When** both months are queried
- **Then** November's Hogar has `actual` 1200000; December's Hogar has `budgeted` 1200000, `actual` 0, `difference` −1200000 and `projected` 0; December's Servicios has `budgeted` 60000, `actual` 0, `difference` −60000 and `projected` 0; December's Alimentación has `budgeted` `null`, `actual` 60000 and `projected` 60000
- **And** December's `totals.projected` is 60000 and neither obligation is pending

### CA-RF42-08 — Which categories appear and how (D31)
- **Given** a general category and personal ones with a budget, an obligation or spending, one without anything, an income category with income, and an expense whose category no longer exists
- **When** the month is queried
- **Then** only those with budget, obligation or spending appear, each with `categoryId`, `name` and `systemKey` (`null` on personal ones), ordered by name ignoring case and accents; the orphan expense is in a last entry `categoryId` `null`, `name` «Sin categoría»

### CA-RF42-09 — Changes are reflected immediately
- **Given** the base data already queried
- **When** an expense or purchase is edited (amount, date, category) or deleted, or a budget is replaced or deleted
- **Then** the next query reflects it
- **And** with a purchase of 40.000 added in «Servicios», deleting that category leaves no «Servicios» entry and «Otros egresos» has `budgeted` 180000 (its obligations; the 250.000 budget disappears, D11), `actual` 40000, `difference` −140000 and `projected` 220000; `pending.obligations` stays 180000

### CA-RF42-10 — Full precision (RNF-11)
- **Given** expenses of 0,10 and 0,20 and a budget of 0,30
- **When** the month is queried
- **Then** `actual` is 0,30 (to 6 decimals), `difference` is 0 (to 6 decimals) and nothing is rounded to pesos (the installment 119802,13317… is returned with its decimals)

### CA-RF42-11 — Pending obligations in the projection (D30)
- **Given** Servicios with budget 250.000 and the pending obligations «Energía» (120.000) and «Agua» (60.000)
- **When** «Energía» (120.000) is paid with 130.000, both in the month and in Servicios
- **Then** `actual` is 130000 and `projected` 190000; a paid obligation does not add to it
- **And** with `actual` 0, `projected` is the larger of the budget and the pending obligations: 250000 with 180.000 pending, 300000 if the pending ones add 300.000, and 180000 without a budget

### CA-RF42-12 — Percentage used of what was budgeted (D38)
- **Given** Alimentación with budget 600.000 and 750.000 spent; Transporte with budget 150.000 and nothing spent; Servicios without budget, with obligations of 120.000 and 60.000 and 45.000 spent; and Tecnología without budget or obligations, with 80.000 spent
- **When** the month is queried
- **Then** `percentage` is, respectively, 125 (not capped), 0, 25 and `null`, and `totals` has only `budgeted`, `actual` and `projected`
- **And** with a budget of 250.000 and those obligations in Servicios and 100.000 spent, `percentage` is 40: over the budget, not over the obligations (D29)

---

## RF-41 and RF-42 — Access, input and documentation

### CA-RF41-12 — Invalid query
- **When** `period` is missing, is `2026-13`, `2026-1`, `2026-12-01`, `abc` or repeated, or there is an unknown parameter (`userId`, `month`)
- **Then** it responds 400 `VALIDATION_ERROR`

### CA-RF41-13 — Without a session there is no access
- **When** the route is called without a token or with an invalid one
- **Then** it responds 401 `INVALID_SESSION`

### CA-RF41-14 — Another user's data never counts
- **Given** the user with the base data, and another user with budgets, obligations, cards, charges, purchases, card payments and expenses in the same month, some in the same general categories
- **When** the user queries `2026-12`
- **Then** the result is that of CA-RF41-01 and CA-RF42-01, and no id or name of the other user appears

### CA-RF41-15 — Reading changes nothing
- **Given** the base data
- **When** the summary is queried twice
- **Then** both responses are equal and no document is created, modified or deleted

### CA-RF41-16 — Documented route
- **When** `GET /budgets/summary` is consulted in Swagger
- **Then** it has tag, summary, detailed description (what counts and what does not, D26 to D34, including that a card payment counts in the month of its date, so December's installment paid on 2 January leaves December pending and makes January show less than owed), session, the `period` parameter, every response field with description and example, and the responses 200, 400, 401 and 500
