# Acceptance criteria — 6. Debts

Status: 6.1.1 Approved (2026-11-26) · 6.1.2 Approved (2026-11-27) · 6.1.3 Approved (2026-11-28) · 6.2.1 Approved (2026-12-04) · Correction of 6.2.1 (#114) Approved (2026-12-24) · Payment method (#127) Approved (2026-12-31)

## Package 6.1.1 — Model the Debt entity (RF-34, RF-36)

Approved by the developer on 2026-11-26.

### Scope

Only the entity (Mongoose schema) `Debt` is included, collection `debts`, and its registration in a `DebtsModule` imported by the application. Board criterion: «The amount borrowed and the amount paid are obtained from the associated transactions, not from duplicated fields (ADR-014)».

**Not** included: the debt endpoints and loan registration (6.1.2, including adding up amounts, RF-35), the interest and balance calculation (6.1.3), nor the payments and status query (6.2.x, RF-37 and RF-38). Since there are no endpoints, the 400, 404 (another user's data) and 409 cases belong to 6.1.2. The criteria are tested without a database (`validateSync()` or `validate()` on a model created with the schema and reading `schema.indexes()`, as in 5.1.1 and 5.2.1).

### Sources

- RF-34: «register a loan received, indicating whom the money is owed to, the amount and the date, reflecting it as available money without counting it as own income». The amount and the date belong to the transaction, not to the debt.
- RF-36: «indicate whether a loan is interest-free or whether it generates interest, either through a rate or a fixed amount».
- RF-35 and CU-19 (step 2 and alternative 2a: «A debt with that person already exists: the amount is added to the existing debt»). CU-20 alternative 3a: «The payment leaves the balance at zero: the system marks the debt as settled».
- Logical model and class diagram (Technical Design Document): `debts` = `userId` (FK, index), `creditor: String`, `interestType: InterestType`, `interestValue: Number`, `settled: Boolean`. `InterestType` = `NO_INTEREST`, `RATE`, `FIXED_AMOUNT`. `transactions.debtId` (optional FK).
- ADR-014: «creditor (free text), interest type (no interest, rate or fixed amount), its value and status. The amount borrowed and the amount paid are not stored: they are calculated from the associated transactions». Amounts in Colombian pesos, full precision (RNF-11).
- ADR-001 (references by `ObjectId`), `CLAUDE.md` (`userId` field, anemic entities, closed enumerations in the schema).

### Names contract (approved, D1)

- Entity `Debt` and schema `DebtSchema` in `src/debts/debt.schema.ts`; collection `debts`; `timestamps: true`.
- Enumeration `InterestType` in `src/debts/debt.enums.ts`. The tests use the text values, they do not import the enumeration.
- `DebtsModule` in `src/debts/debts.module.ts`, which registers the model with the name `Debt` (the same `ref` that `transactions.debtId` already declares); `AppModule` imports it.

| Field | Type | Required | Default | Rules |
|---|---|---|---|---|
| `userId` | ObjectId, ref `User` | yes | — | |
| `creditor` | String | yes | — | trims spaces, from 1 to 50 (D3) |
| `interestType` | `InterestType` | yes | `NO_INTEREST` (D5) | closed enumeration |
| `interestValue` | Number | yes | `0` | depends on `interestType` (D6 to D8) |
| `settled` | Boolean | yes | `false` (D10) | |

### Decisions approved by the developer (2026-11-26)

The developer approved the recommended option in D1 to D11; the criteria below already reflect it. None of them is fully defined in an RF or an ADR.

> **D7 remains to be confirmed against the spreadsheet before package 6.1.3.** It does not affect this schema.

- **D1 — Names, files and module.** (a) **Recommended:** those in the contract above, a module of its own `debts`, like `cards`. (b) Register the model in `CardsModule` or `TransactionsModule` (mixes responsibilities).
- **D2 — Fields.** (a) **Recommended:** exactly the five in the logical model; no date, amount, description, balance or interest (the date and the description are in each transaction). (b) Add `description` or a debt date: no RF asks for them.
- **D3 — `creditor`.** (a) **Recommended:** required, trimmed, maximum 50 (the cap of the card name). (b) Maximum 100. (c) No cap. There is no source for the cap.
- **D4 — Repeated debts with the same person.** (a) **Recommended:** at most **one active debt** (`settled: false`) per user and creditor, case-insensitive, with a partial unique index; settled ones do not get in the way. It satisfies CU-19 2a without ambiguity. Cost: it does not allow two loans from the same person with different interest conditions at the same time, and reopening a settled one when there is already an active one would collide with the index (6.1.2 or 6.2.1 must resolve it). (b) Always unique per user and creditor: a new loan reopens the old debt and inherits its interest. (c) No uniqueness: the user chooses which debt to add to (CU-19 step 2) and different conditions are allowed; 2a would become a suggestion of the screen. In (a) and (b), «José» and «Jose» remain different (accents are distinguished, as in the cards).
- **D5 — `interestType` not indicated.** (a) **Recommended:** `NO_INTEREST` by default; `null` is rejected. Forgetting to copy it when there is interest does not go unnoticed, because a value other than 0 is rejected (D8). (b) Required with no default value.
- **D6 — How the value of a rate is stored.** (a) **Recommended:** fraction (2 % = `0,02`), greater than 0 and up to 1 inclusive, the same as `effectiveAnnualRate` of the card; the cap catches the mistake of sending `2` for 2 %. Rate 0 is rejected: «no interest» already has its own type (the card does accept 0). (b) Percentage from 0 to 100. (c) Same as (a) but admitting 0.
- **D7 — What the rate means (period and formula).** It does not change the schema with any fraction option, but it fixes what is asked of the user and blocks 6.1.3. (a) **Recommended:** **monthly** simple rate on the principal balance, as a loan between people is usually agreed. (b) Effective annual, like the cards (reuses `i = (1 + EA)^(1/12) − 1`). (c) A single percentage on the amount lent, with no time. **The developer must confirm it against their spreadsheet** (it is not in `../docs`). It is also not defined from which date the interest runs, whether it is simple or compound, nor whether the fixed amount is a total or per month.
- **D8 — `interestValue` according to the type.** (a) **Recommended:** `NO_INTEREST` requires exactly `0`; `FIXED_AMOUNT` requires a finite number greater than 0, in pesos, with no cap and with decimals; `RATE` according to D6. Default `0`, `null` is rejected. (b) `null` when there is no interest. (c) Ignore the value when there is no interest (allows junk data).
- **D9 — Where the relation between type and value is validated.** (a) **Recommended:** in the schema, because the range of a money field depends on the other and so no future writer skips it; also when changing only the type of a saved debt. (b) In the service (6.1.2), like the cross-field rules of `Transaction`; the schema would only require `interestValue >= 0` and criteria CA-RF36-04 to 07 and 09 would move to 6.1.2.
- **D10 — Debt status.** (a) **Recommended:** `settled` as a stored logical field (logical model, CU-20 3a), required, `false` by default, `null` rejected (a `null` would fall out of the index of D4). Who changes it belongs to 6.1.2 and 6.2.1. (b) Do not store it and calculate it from the balance: it cannot get out of sync, but it contradicts the logical model and makes the partial index of D4 (a) impossible.
- **D11 — Indexes.** (a) **Recommended:** in `debts`, an index by `userId` (list all) and the partial unique one of D4; do **not** add an index to `transactions.debtId` (the logical model does not mark it and the queries already filter by user). (b) Also add `{ debtId: 1 }` in `transactions` for the balance of 6.1.3.

---

## RF-34 — Register loans received

### CA-RF34-01 — A valid debt is accepted and keeps its values

- **Given** a valid `userId`
- **When** a debt is created with `creditor` «Juan Pérez», without indicating interest type, value or status
- **Then** the validation reports no errors and the document has that user and creditor, `interestType` `NO_INTEREST`, `interestValue` 0 and `settled` `false`

### CA-RF34-02 — The debt does not store calculable amounts

- **Given** the debt schema
- **When** its fields are listed and a debt is created additionally sending `amount`, `borrowedAmount`, `paid`, `balance`, `interest` and `date`
- **Then** the fields are exactly `userId`, `creditor`, `interestType`, `interestValue` and `settled` (plus `_id`, `__v`, `createdAt` and `updatedAt`) and the extra data does not remain in the document (ADR-014)

> Approved decision: D2.

### CA-RF34-03 — Collection and creation and modification dates

- **Given** the debt schema
- **When** its options are read
- **Then** the collection is `debts` and `timestamps` is active

### CA-RF34-04 — `userId` is a reference to user, named exactly that

- **Given** the debt schema
- **When** `userId` is inspected
- **Then** it is `ObjectId` with a reference to `User` (ADR-001, RF-04)

### CA-RF34-05 — Without a user there is no debt

- **Given** a debt with everything else valid
- **When** `userId` is missing, is `null` or is `no-es-un-id`
- **Then** the validation fails only on `userId`

### CA-RF34-06 — The creditor is required and is trimmed

- **Given** a debt with everything else valid
- **When** `creditor` is missing, is `null`, empty or only spaces
- **Then** the validation fails only on `creditor`; and with «  Juan Pérez  » it is accepted and stays «Juan Pérez»

### CA-RF34-07 — Maximum length of the creditor

- **Given** a debt with everything else valid
- **When** `creditor` has 50 characters, 50 surrounded by spaces, or 51
- **Then** the first two are accepted and the one with 51 fails only on `creditor`

> Approved decision: D3.

### CA-RF34-08 — Settled status

- **Given** a debt with everything else valid
- **When** `settled` is not indicated, is `true`, is `null` or is the text `quizás`
- **Then** when not indicated it is `false`, `true` is accepted, and `null` and `quizás` fail only on `settled`

> Approved decision: D10.

### CA-RF34-09 — Index to list the user's debts

- **Given** the debt schema
- **When** its indexes are read
- **Then** there is a non-unique index `{ userId: 1 }`

> Approved decision: D11.

### CA-RF34-10 — Only one active debt per person (RF-35, CU-19 2a)

- **Given** the debt schema
- **When** its indexes are read
- **Then** there is a unique index `{ userId: 1, creditor: 1 }`, with partial filter `{ settled: false }` and collation `{ locale: 'es', strength: 2 }`: «juan» and «Juan» are the same person, another user can have their own «Juan» and a settled debt does not prevent a new one

> Approved decision: D4.

### CA-RF34-11 — Loans and payments are associated with the debt from the transaction

- **Given** the `Transaction` model that already exists
- **When** a loan (`INCOME`, `BORROWED_MONEY`, $500.000, without category) and a payment (`EXPENSE`, `DEBT_PAYMENT`, $100.000, without category) with the same `debtId` are validated
- **Then** both are valid, keep `debtId`, and `debtId` is an `ObjectId` with a reference to `Debt`: the amount borrowed and the amount paid come from there (their calculation belongs to 6.1.3)

> Note: this is already satisfied in `develop`; the test will be born green and protects the board criterion.

### CA-RF34-12 — The module registers the model and the application loads it

- **Given** `DebtsModule`
- **When** the module is compiled and the imports of `AppModule` are reviewed
- **Then** `DebtsModule` registers the model `Debt` and `AppModule` imports `DebtsModule` (without this, deleting the account would leave the debts orphaned)

> Approved decision: D1.

### CA-RF34-13 — Deleting the account deletes the user's debts (RF-04)

- **Given** two debts of the user (one active and one settled) and one of another user
- **When** the user calls `DELETE /users/me`
- **Then** it responds 204, the user's two debts are deleted and the other user's one remains intact

---

## RF-36 — Interest type of a loan

### CA-RF36-01 — The three forms of interest are accepted

- **Given** a debt with valid user and creditor
- **When** it is created with `NO_INTEREST` and 0, with `RATE` and `0,02`, or with `FIXED_AMOUNT` and 150000
- **Then** all three are valid and keep type and value exactly, without rounding

> Approved decision: D6 and D7 (meaning of `0,02`).

### CA-RF36-02 — Without indicating interest, the debt is interest-free

- **Given** a debt without `interestType` or `interestValue`
- **When** it is created
- **Then** it is valid, with `NO_INTEREST` and 0

> Approved decision: D5.

### CA-RF36-03 — `InterestType` is a closed enumeration

- **Given** the debt schema
- **When** the allowed values are read and `LOAN`, `tasa`, empty, `null` and the number 1 are tried
- **Then** the allowed ones are exactly `NO_INTEREST`, `RATE` and `FIXED_AMOUNT`, and each invalid case fails on `interestType`

### CA-RF36-04 — Without interest, the value must be 0

- **Given** a `NO_INTEREST` debt
- **When** `interestValue` is `0,02`, 150000 or −1, or the type is not indicated and the value is `0,02`
- **Then** each one fails only on `interestValue`

> Approved decision: D8 and D9.

### CA-RF36-05 — Limits of the rate

- **Given** a `RATE` debt
- **When** the value is `0,0001` or 1, and separately 0, `−0,02`, `1,01` or 2
- **Then** `0,0001` and 1 are accepted; the others fail only on `interestValue`

> Approved decision: D6.

### CA-RF36-06 — The rate and the fixed amount require a value

- **Given** a `RATE` or `FIXED_AMOUNT` debt
- **When** `interestValue` is not indicated
- **Then** it fails only on `interestValue`

### CA-RF36-07 — Limits of the fixed amount

- **Given** a `FIXED_AMOUNT` debt
- **When** the value is `0,01`, `150000,50` or 25000000, and separately 0 or −1
- **Then** the first three are accepted without rounding and 0 and −1 fail only on `interestValue`

> Approved decision: D8.

### CA-RF36-08 — The interest value must be a finite number

- **Given** a debt of any of the three types
- **When** `interestValue` is `null`, the text `abc` or infinite
- **Then** each one fails only on `interestValue`

### CA-RF36-09 — Changing the type without adjusting the value is rejected

- **Given** a debt already saved with `RATE` and `0,02`, and another with `FIXED_AMOUNT` and 150000
- **When** only `interestType` is changed (the first to `NO_INTEREST`, the second to `RATE`) and the document is validated
- **Then** both fail on `interestValue`

> Approved decision: D9.

---

## What the following packages will need from the model

- **6.1.2 (loans):** create the debt and its `INCOME` `BORROWED_MONEY` transaction with `debtId`; find the creditor's active debt or choose it by id (D4); decide what happens if the interest of the new amount differs from the stored one and what is done when lending on a settled debt; verify owner (404) and translate the duplicate into 409; `@Idempotent()`.
- **6.1.3 (balance):** the transactions by `userId` and `debtId` (borrowed = sum of `BORROWED_MONEY`, paid = sum of `DEBT_PAYMENT`), with their dates; D7 resolved and reference cases from the spreadsheet.
- **6.2.1 (payments):** `EXPENSE` `DEBT_PAYMENT` transaction without category; mark `settled`, and decide whether more than the balance can be paid and when it is reopened.

## Criteria index of package 6.1.1

- **RF-34:** CA-RF34-01 to CA-RF34-13.
- **RF-36:** CA-RF36-01 to CA-RF36-09.
- **Total:** 22 criteria.

---

## Package 6.1.2 — Registration of loans received (RF-34, RF-35, RF-36)

Status: **Approved** by the developer on 2026-11-27, with the recommended option in D1 to D11.

### Scope

WBS deliverable: «Debt and loan endpoints». WBS criterion: «A loan increases the available money without increasing the own income of the month».

Included: register a loan (creates the debt or adds to the one that already exists), indicate its interest, query the debts with their loans and undo a wrongly registered loan.

Not included: interest and balance calculation (6.1.3), payments and the change of `settled` (6.2.1), amounts borrowed, paid, balance and total owed (RF-38), nor screens. There is no `PATCH` of debts or loans, nor `GET /debts/:id`.

### Sources

- RF-34, RF-35, RF-36; CU-19 (steps 1 to 4 and alternative 2a); ADR-014; decisions D1 to D11 of 6.1.1.
- Repo conventions: card cash advances and payments (transaction without category, compensation if the second write fails), `POST /transactions` (amounts and dates), 404 without distinguishing another user's data, `@Idempotent()`, strict contract (unknown field → 400).

### Contract (approved, D11)

All routes require a session (JWT).

| Action | Route | Success | Errors |
|---|---|---|---|
| Register loan | `POST /debts/loans` (`@Idempotent()`) | `201` | 400, 401, 409, 422, 500 |
| List debts | `GET /debts` | `200` | 401, 500 |
| Delete a loan | `DELETE /debts/:debtId/loans/:loanId` | `204` | 400, 401, 404, 409, 500 |

Body of `POST /debts/loans`:

| Field | Required | Rules |
|---|---|---|
| `creditor` | yes | text; spaces are trimmed; 1 to 50 |
| `amount` | yes | number greater than 0, maximum 2 decimals, up to 999999999999 |
| `date` | yes (D8) | `YYYY-MM-DD`, real day; past or future |
| `description` | no (D9) | trimmed text, 1 to 200; without it «Préstamo recibido» |
| `interestType` | no (D5) | `NO_INTEREST`, `RATE`, `FIXED_AMOUNT` |
| `interestValue` | depending on the type (D5, D10) | `NO_INTEREST`: 0 or omitted. `RATE`: fraction greater than 0 and up to 1. `FIXED_AMOUNT`: pesos greater than 0, maximum 2 decimals, up to 999999999999 |

Response `201`:

```json
{
  "debtCreated": true,
  "debt": { "id": "…", "creditor": "Juan Pérez", "interestType": "NO_INTEREST", "interestValue": 0, "settled": false, "createdAt": "2026-11-27T15:00:00.000Z" },
  "loan": { "id": "…", "amount": 500000, "date": "2026-11-10", "description": "Préstamo recibido", "createdAt": "2026-11-27T15:00:00.000Z" }
}
```

`debtCreated` is `false` when the amount was added to a debt that already existed. `loan.id` is the id of its transaction.

Response `200` of `GET /debts`: `{ "items": [ … ] }`, like the other listings. Each element of `items` is a debt (the `debt` fields above) with `loans`: an array with the `loan` fields. Without debts, `{ "items": [] }`.

Messages: 404 «Deuda no encontrada» or «Préstamo no encontrado». 409 «Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo», «Ya se está registrando un préstamo de esa persona: vuelve a intentarlo» and «No puedes eliminar el único préstamo de una deuda con abonos». The 400 messages are an array and start with the field name.

### Decisions approved by the developer (2026-11-27)

The recommended option was approved in D1 to D11. In D10: the rate is **simple monthly** (`0,02` = 2 % per month) and the fixed amount is the **total** interest of the debt, not per month. D1 includes adjusting the already approved tests on the exact shape of `GET /reports/period`. There are three: CA-RF20-12, the «all zero» cases (CA-RF13-02 and CA-RF20-10) and CA-RF20-01, which compares the whole body.

> Approved decision: **D1 — What «available money» is when receiving a loan.** Today `GET /reports/period` does not add `BORROWED_MONEY` to the balance (decision 1 of `03-reports.md`) and the savings available (RF-22) starts from own income, but payments do subtract. Example of a month: salary $3.000.000, loan $1.000.000 and expenses $3.500.000 ($500.000 remain in the pocket).
> - (a) Change nothing: `income` 3.000.000, `borrowedMoney` 1.000.000, `balance` −500.000 and savings available −500.000. Zero code, but no figure of the backend says that $500.000 remain and the WBS criterion is only visible in `borrowedMoney`.
> - (b) The balance adds the money received: `balance` 500.000. `/reports/period`, `/reports/trend` and `/reports/comparison` (balance), ADR-014, CA-RF20-06 and CA-RF28-08 change; besides, `monthSavings` of the progress uses the balance, so the debt would count as savings unless that calculation is separated.
> - (c) **Recommended:** new field `availableMoney = balance + borrowedMoney` in `GET /reports/period`: `balance` −500.000 and `availableMoney` 500.000. It is additive; balance, trend, comparison and savings do not change. Consequences: **already approved tests** on the exact shape of the response must be adjusted (CA-RF20-12 and the «all zero» cases, in `reports-period.integration.spec.ts`); it also applies to cash advances; it is per period (it does not carry over what was not spent in previous months, like the whole report); and it is not the same as the savings `available` (RF-22), which does not change.
>
> Approved (c).

> Approved decision: **D2 — Correcting a mistyped loan.** No RF asks for editing or deleting, and `/transactions` answers 409 to what is not `REGULAR`.
> - (a) Nothing for now: a wrong amount, date or name stays forever and falsifies the reports and the balance.
> - (b) **Recommended:** only delete a loan (like card payments); it is corrected by deleting and registering again. If it was the only one of the debt, the debt is also deleted (this is how name and interest are corrected). If it is the only one and the debt has payments, `409`. It is an endpoint that no RF asks for.
> - (c) Delete and also `PATCH` of the debt and of the loan: more convenient, quite a bit more surface.
>
> Approved (b). 6.2.1 must decide what happens if, when deleting a loan, the amount paid exceeds the amount borrowed.

> Approved decision: **D3 — `paymentMethod`**, required in `transactions` and not asked for by RF-34.
> - (a) **Recommended:** the server stores `CASH`, as in cash advances, and it is not accepted in the body. Consequence: a loan received by transfer appears as cash in the movements listing (no total depends on it).
> - (b) Optional in the body (`CASH`, `DEBIT`, `TRANSFER`), `CASH` by default. It can be added later without breaking anyone.
> - (c) Required: one more field in a form for people without accounting knowledge.

> Approved decision: **D4 — How an amount is added (RF-35).**
> - (a) **Recommended:** the same `POST /debts/loans`: if the user has an active debt with that `creditor` (case-insensitive, accent-sensitive) it is added to it; if not, it is created. «Choosing an existing debt» (CU-19, step 2) is sending its name. The debt keeps the name as it was written the first time and `debtCreated` reports what happened. If two different requests create the same debt at the same time, the second one receives `409` and is retried. Consequence: a name written differently («Juan» and «Juan P.») creates another debt; the screen must suggest the existing ones.
> - (b) `POST /debts` (creates; `409` if it already exists) and `POST /debts/:debtId/loans` (adds): more explicit, two endpoints and the client decides which one to use.

> Approved decision: **D5 — Interest indicated when adding an amount.** The debt has a single interest (the fixed amount is also one per debt: adding a loan does not add another).
> - (a) **Recommended:** without `interestType` or `interestValue` the debt's one is kept; if they arrive and match, it is accepted; if they differ, `409` and nothing is stored. Sending either of the two counts as indicating the interest (type omitted = `NO_INTEREST`, value omitted = 0) and it is validated the same as in a new debt. Consequence: two active loans from the same person with different conditions cannot be held (this already came from D4 of 6.1.1).
> - (b) Ignore the new interest: it never fails, but the user believes it was left with other conditions.
> - (c) Update the debt's one: it silently changes the interest of what was lent before.

> Approved decision: **D6 — The previous debt with that person is settled.**
> - (a) **Recommended:** a new debt is created, with its own interest; the settled one remains as history.
> - (b) Reopen the settled one: a single debt per person, it mixes already paid loans with new ones and forces deciding its interest.

> Approved decision: **D7 — Querying debts.** RF-38 (amounts and total) belongs to 6.2.
> - (a) **Recommended:** minimal `GET /debts`, which answers `{ "items": [ … ] }`: all debts (active and settled) with their loans, without calculated figures, sorted by `creditor` (case-insensitive, like the cards) and, with the same name, the most recently created first; the loans, from newest to oldest. It allows choosing the debt (CU-19) and knowing which id to delete; 6.2 adds fields to it without breaking the contract.
> - (b) No `GET` until 6.2: the front cannot do step 2 of CU-19 nor delete. CA-RF34-23 to CA-RF34-25 are removed.

> Approved decision: **D8 — `date`.** (a) **Recommended:** required, like the RF-34 list and like `POST /transactions`; this way `X-Time-Zone` is not needed. (b) Optional, today by default in the zone of `X-Time-Zone`, like purchases and payments (one more header and a `400` for an invalid zone).

> Approved decision: **D9 — `description`.** (a) **Recommended:** optional, «Préstamo recibido» by default (like payments; this way the movements listing does not come out blank). (b) Do not accept it and always use that text.

> Approved decision: **D10 — Meaning of the rate and of the fixed amount.** The front needs to know what to ask for and Swagger what to explain before data exists. (a) **Recommended:** document what D7 of 6.1.1 left: **simple monthly** rate (`0,02` = 2 % per month); the developer confirms it now against their spreadsheet, together with whether the fixed amount is total or per month. (b) Leave it unexplained until 6.1.3: values typed before could mean something else.
>
> Approved (a), confirmed: **simple monthly** rate (`0,02` = 2 % per month) and fixed amount as **total** interest of the debt (not per month). It resolves that part of D7 of 6.1.1; Swagger and the screen must say it this way. The other questions of D7 (from when the interest runs and on what balance) belong to 6.1.3.

> Approved decision: **D11 — Route names and shape of the response.** (a) **Recommended:** the contract above, which the front reviews before implementing it. (b) Other names or shapes that the front asks for.
>
> Adjustment approved by the developer (requested by the front when reviewing the contract): `GET /debts` answers `{ "items": [ … ] }` and not a loose array; without debts, `{ "items": [] }`. The rest of the shape and the order do not change.

### Base scenario

User A with a session. **Base loan:** `{ "creditor": "Juan Pérez", "amount": 500000, "date": "2026-11-10" }`. Unless stated otherwise, A has no debts. «Nothing is stored» means neither new debt nor transaction, nor changes in the existing ones.

---

## RF-34 — Register the loan

### CA-RF34-14 — A person's first loan creates the debt

- **Given** the base scenario
- **When** A sends the base loan to `POST /debts/loans`
- **Then** it responds `201` with `debtCreated` `true`, `debt` (`creditor` «Juan Pérez», `NO_INTEREST`, 0, `settled` `false`) and `loan` (`amount` 500000, `date` `2026-11-10`, `description` «Préstamo recibido»), with exactly the properties of the contract; one debt of A remains

> Decisions D4, D9 and D11.

### CA-RF34-15 — The loan is stored as money received associated with the debt

- **Given** the base loan registered
- **When** the transactions collection is read
- **Then** there is exactly one, of A, with `type` `INCOME`, `flowType` `BORROWED_MONEY`, `amount` 500000, `date` 2026-11-10T00:00:00.000Z, `paymentMethod` `CASH`, `categoryId` `null`, `cardId` `null`, `debtId` that of the debt, and its `_id` is `loan.id`

> Decision D3.

### CA-RF34-16 — It increases the available money without increasing own income (WBS criterion)

- **Given** in November 2026 an ordinary income of $3.000.000 and an ordinary expense of $3.500.000
- **When** A registers a loan of $1.000.000 dated November 10 and queries `GET /reports/period?month=2026-11` before and after
- **Then** `availableMoney` goes from −500.000 to 500.000 and `borrowedMoney` from 0 to 1.000.000; `income` (3.000.000), `expenses` (3.500.000) and `balance` (−500.000) do not change; in a month without movements `availableMoney` is 0; and `GET /reports/categories?month=2026-11` does not change

> Decision D1.

### CA-RF34-17 — It does not count toward savings

- **Given** an ordinary income of $3.000.000 in November and a `PERCENTAGE` goal of 20
- **When** A registers the base loan and queries `GET /savings/progress?month=2026-11`
- **Then** `ownIncome` is 3.000.000, `goal.goalAmount` 600.000, `monthSavings` 3.000.000 and `available` 2.400.000, the same as before the loan

### CA-RF34-18 — Limits of the amount

- **Given** the base scenario
- **When** `amount` is 0,01, 1254700,55 or 999999999999; and separately it is missing, is `null`, 0, −1, 10,001, 1000000000000 or the text `"500000"`
- **Then** the first three respond `201` and keep the exact value; the others `400` with a message that starts with `amount` and nothing is stored

### CA-RF34-19 — Date of the loan

- **Given** the base scenario
- **When** `date` is `2020-01-31`, `2028-02-29` or `2030-12-31`; and separately it is missing, is `null`, `2026-02-30`, `10-11-2026` or `2026-11-10T15:00:00Z`
- **Then** the first three respond `201` and are stored at UTC midnight of that day; the others `400` with a message that starts with `date` and nothing is stored

> Decision D8.

### CA-RF34-20 — The creditor is required, is trimmed and has a cap

- **Given** the base scenario
- **When** `creditor` is missing, is `null`, empty, only spaces, a number or has 51 characters; and separately it has 50, or is «  Juan Pérez  »
- **Then** the first ones respond `400` with a message that starts with `creditor` and nothing is stored; the last two respond `201`, with the name without spaces at the ends

### CA-RF34-21 — Optional description

- **Given** the base scenario
- **When** `description` is «  Para el arriendo  » or of 200 characters; and separately `null`, empty, only spaces, a number or of 201
- **Then** the first two respond `201` (the first is stored as «Para el arriendo»); the others `400` with a message that starts with `description` and nothing is stored

> Decision D9.

### CA-RF34-22 — What the server sets is not sent, and without a session there is no loan

- **Given** the base loan
- **When** `paymentMethod`, `type`, `flowType`, `categoryId`, `debtId`, `userId` or `settled` is added to it; and separately it is sent without a session or with an invalid one
- **Then** each extra field responds `400` and the lack of a session `401`; nothing is stored

> Decision D3.

### CA-RF34-23 — List the debts with their loans

- **Given** A with loans from «pedro» (one), from «Ana» (two: November 5 and 20) and a settled debt of «Zoe» with one loan
- **When** they query `GET /debts`
- **Then** it responds `200` with exactly the property `items`, and in it Ana, pedro and Zoe in that order, each with exactly the properties of the contract (without calculated amounts); Ana's loans come out with the one of the 20th first; Zoe has `settled` `true`

> Decision D7.
>
> Changed by decision D1 of 6.1.3 (2026-11-28): the response gains `totalOwed` and each debt `borrowed`, `interest`, `paid` and `balance` (CA-RF38-04).

### CA-RF34-24 — Only the user's own debts and loans are seen

- **Given** user B with a debt and its loan, and A with a loan, a payment toward the debt of that loan and a cash advance (`BORROWED_MONEY` without `debtId`)
- **When** A queries `GET /debts`
- **Then** in `items` only A's debt appears, and in `loans` only its loan (neither the advance, nor the payment, nor anything from B)

> Decision D7.

### CA-RF34-25 — Without debts, and without a session

- **Given** a user without debts
- **When** they query `GET /debts`; and separately it is queried without a session
- **Then** it responds `200` with `{ "items": [] }`; without a session, `401`

> Decision D7.
>
> Changed by decision D1 of 6.1.3 (2026-11-28): without debts it responds `{ "totalOwed": 0, "items": [] }`.

### CA-RF34-26 — The loan is not touched from `/transactions`

- **Given** the base loan registered
- **When** A lists `GET /transactions` and then tries `PATCH` and `DELETE /transactions/<loan.id>`
- **Then** the listing brings it with `flowType` `BORROWED_MONEY`; both respond `409` and nothing changes

### CA-RF34-27 — Delete a loan from a debt with several

- **Given** a debt of A with loans of $500.000 and $200.000 in November
- **When** A calls `DELETE /debts/:debtId/loans/:loanId` of the $200.000 one, and repeats the request
- **Then** the first responds `204`, the debt and the $500.000 loan remain and `borrowedMoney` of November is 500.000; the repetition responds `404`

> Decision D2.

### CA-RF34-28 — Deleting the only loan deletes the debt

- **Given** a debt of A with a single loan and no payments, registered with `RATE` `0,02`
- **When** A deletes that loan and registers another from the same person without indicating interest
- **Then** the deletion responds `204` and neither the debt nor the transaction remains; the new one responds `201` with `debtCreated` `true` and `NO_INTEREST`

> Decision D2.

### CA-RF34-29 — The only loan of a debt with payments is not deleted

- **Given** a debt of A with a loan and a payment (`DEBT_PAYMENT` stored directly in the database)
- **When** A deletes the loan
- **Then** it responds `409` and nothing is deleted

> Decision D2.

### CA-RF34-30 — Delete: another user's, nonexistent or invalid data

- **Given** a debt of A with a loan, another of A with a loan and a payment, an ordinary expense of A and a debt of B with its loan
- **When** A tries to delete: B's loan in B's debt; B's loan under a debt of A; in a nonexistent debt; under the first debt the loan of the second; the id of the payment; the id of the ordinary expense; with ids `abc`; and it is tried without a session
- **Then** another user's or nonexistent debt → `404` «Deuda no encontrada»; what is not a loan of that debt → `404` «Préstamo no encontrado»; invalid ids → `400`; without a session → `401`. Nothing is deleted

> Decision D2.

### CA-RF34-31 — The registration is not duplicated (idempotency)

- **Given** the base loan sent with an `Idempotency-Key`
- **When** it is repeated with the same key and body; with the same key and another amount; and, with `IDEMPOTENCY_REQUIRED=true`, without header
- **Then** the repetition returns the same response with `Idempotent-Replayed: true` and there is still one debt and one transaction; another body → `422`; without header → `400`

### CA-RF34-32 — If the save fails, no half-made debt remains

- **Given** that saving the transaction fails, once for a new person and once for one with an active debt
- **When** A registers the loan
- **Then** it responds `500`; in the first case no new debt remains and in the second the existing debt and its loans remain intact

### CA-RF34-33 — The endpoints are documented

- **Given** the Swagger documentation
- **When** it is generated and `src/common/swagger.spec.ts` reviews it
- **Then** the three endpoints meet the rules of section 7 of `CLAUDE.md`: tag `debts`, summary, detailed description, success and error responses, examples in each field and idempotency header in the `POST`

---

## RF-35 — Add amounts to an existing loan

### CA-RF35-01 — Another loan from the same person is added to their debt

- **Given** the base loan registered
- **When** A registers another of $200.000 with `creditor` «Juan Pérez»
- **Then** it responds `201` with `debtCreated` `false` and the same `debt.id`; there is a single debt and two transactions with that `debtId`

> Decision D4.

### CA-RF35-02 — The name is compared without upper/lower case or end spaces, and with accents

- **Given** the base loan registered
- **When** A registers loans with «  JUAN PÉREZ  » and then with «Juan Perez»
- **Then** the first is added to the existing debt, which is still named «Juan Pérez»; the second creates another debt

> Decision D4.

### CA-RF35-03 — Another user's debt does not count

- **Given** user B with an active debt with «Juan Pérez»
- **When** A registers the base loan
- **Then** it responds `201` with `debtCreated` `true`: A has their own debt, and B's and its loans do not change

### CA-RF35-04 — A settled debt does not receive new amounts

- **Given** a debt of A with «Juan Pérez» with `settled` `true` (stored like that in the database)
- **When** A registers the base loan and then another of $200.000
- **Then** the first responds `debtCreated` `true` with a new debt and `settled` `false`; the second is added to that new debt; the settled one does not change

> Decision D6.

### CA-RF35-05 — Two simultaneous creations of the same debt

> Change approved by the developer on 2026-12-07 (option A). It replaces the previous behavior, in which the loan that collided with the duplicate key responded `409` `DEBT_CONCURRENT_REGISTRATION` and stored nothing.

- **Given** that A has no active debt with «Juan Pérez»
- **When** A registers two loans of «Juan Pérez» at the same time and both look for the active debt before it exists: one creates it and the other, when creating it, receives a duplicate key from the database (code 11000)
- **Then** both respond `201`: the one that created the debt with `debtCreated` `true` and the other with `debtCreated` `false` and the same `debt.id`; a single active debt of «Juan Pérez» remains with the two loans and no loan without a debt; when listing it (`GET /debts`), its `borrowed` is the sum of the two (500000 + 200000 = 700000)
- The same if the one that collides writes the creditor differently in upper/lower case or end spaces (`  juan pérez  `), as in CA-RF35-02: it is added to the same debt, which keeps the name `Juan Pérez`

Within that debt the usual rules continue:

- **Given** the same crossing, where the debt is created by the loan with `RATE` `0,02`
- **When** the one that collides does not indicate interest
- **Then** it responds `201` with `debtCreated` `false` and the debt keeps `RATE` `0,02` (CA-RF36-13)

- **Given** the same crossing, where the debt is created by the loan with `RATE` `0,02` and the one that collides indicates `RATE` `0,03`
- **When** the one that collides is added to the created debt
- **Then** it responds `409` `DEBT_INTEREST_MISMATCH` (CA-RF36-14) and does not store its loan; the debt stays at `RATE` `0,02` with a single loan

Last resort:

- **Given** that creating the debt responds duplicate key **always** and the active debt never appears when looked up (the collision repeats endlessly)
- **When** A registers the loan
- **Then** the request ends (the service retries a bounded number of times) and responds `409` `DEBT_CONCURRENT_REGISTRATION` (not `500`), without storing anything

> Decision D4, modified on 2026-12-07 (option A).

---

## RF-36 — Interest of the loan

### CA-RF36-10 — The three forms of interest when registering

- **Given** three people without a debt
- **When** A registers a loan from each one with `NO_INTEREST`, with `RATE` and `0,02`, and with `FIXED_AMOUNT` and 150000,50
- **Then** all three respond `201` and the stored and returned debt keeps type and value exactly; the `amount` of the loan does not include interest

> Decision D10.

### CA-RF36-11 — Without indicating interest

- **Given** the base scenario
- **When** A registers without `interestType` or `interestValue`
- **Then** the debt is left `NO_INTEREST` and 0

### CA-RF36-12 — An invalid interest is 400, never 500

- **Given** the base scenario, and separately A with an active debt of the same person
- **When** it is sent: `interestType` `LOAN` or `null`; `interestValue` `null` or text; `RATE` without value, or with 0, −0,02 or 2; `FIXED_AMOUNT` without value, or with 0, −1, 10,001 or 1000000000000; `NO_INTEREST` with 150000; or `interestValue` 0,02 without type
- **Then** each one responds `400` with a message that starts with `interestType` or `interestValue` and nothing is stored

### CA-RF36-13 — When adding without indicating interest, or with the same, the debt's one is kept

- **Given** an active debt of A with «Juan Pérez», `RATE` `0,02`
- **When** A registers a loan without `interestType` or `interestValue`, and another with `RATE` and `0,02`
- **Then** both respond `201`, are added to the debt and it remains at `RATE` `0,02`

> Decision D5.

### CA-RF36-14 — When adding with a different interest it is rejected

- **Given** an active debt of A with «Juan Pérez», `RATE` `0,02`
- **When** A registers another loan with `RATE` `0,03`, with `FIXED_AMOUNT` 150000, with `NO_INTEREST`, or only with `interestValue` 0
- **Then** each one responds `409` and nothing is stored: the debt keeps `RATE` `0,02` and its loans

> Decision D5.

---

## Reinforcement of 6.1.2

> Added in reinforcement. Approved by the developer on 2026-11-27.

The tests of these criteria are already in `develop` and keep in their name the ID of the criterion they were born from, which is indicated in each one.

### CA-RF34-34 — If deleting the debt fails, the loan is not lost

- **Given** a debt of A with a single loan and no payments, and that the deletion of the debt fails
- **When** A deletes that loan
- **Then** it responds `500` and the debt and the loan remain as they were

Test: `debts-list-delete.integration.spec.ts`, «CA-RF34-28 si falla el borrado de la deuda…».

### CA-RF34-35 — Simultaneous writes on the same debt

- **Given** an active debt of A
- **When** at the same time a loan is added to it and the one it had is deleted (in any order of arrival), or both its loans are deleted at the same time
- **Then** both requests respond successfully (`201` and `204`, or `204` and `204`) and no loan without a debt nor debt without loans remains

Test: `debts-concurrency.integration.spec.ts`, the three «CA-RF34-28 …».

### CA-RF35-06 — A failure when creating the debt that is not a duplicate

- **Given** that creating the debt fails with an error other than duplicate key (for example, code 121)
- **When** A registers the loan
- **Then** it responds `500` (not `409`) and nothing is stored

Test: `loans-creditor-interest.integration.spec.ts`, «CA-RF35-05 otro error al crear la deuda…».

## Criteria index of package 6.1.2

- **RF-34:** CA-RF34-14 to CA-RF34-35.
- **RF-35:** CA-RF35-01 to CA-RF35-06.
- **RF-36:** CA-RF36-10 to CA-RF36-14.
- **Total:** 33 criteria.

---

## Package 6.1.3 — Interest and balance calculation (RF-36, RF-38)

Status: **Approved** by the developer on 2026-11-28, with the recommended option in D1 to D13.

### Scope

WBS criterion: «The balance equals borrowed plus interest minus paid in all test cases».

Included: calculate for each debt the amount borrowed, the interest (no interest, rate or fixed amount), the amount paid and the balance; the total owed; and deliver them in `GET /debts` (D1).

Not included: registering or deleting payments, changing `settled` nor limiting how much is paid (6.2.1); number of installments or estimated installment (the frontend confirmed there is none); querying the balance at a chosen date; screens. Since there is not yet a payments endpoint, the tests seed the transactions directly.

### Sources

- RF-36, RF-38 and CU-21 («The system shows per debt the amount borrowed, the interest, the amount paid and the balance» and «the total owed»); CU-20 (the payment reduces the balance; if it reaches zero it is marked settled).
- RNF-11: calculations in the backend with full precision; rounded to the peso only when presenting.
- ADR-014: the debt does not store amounts. Borrowed = `BORROWED_MONEY` transactions with their `debtId`; paid = `DEBT_PAYMENT` transactions with their `debtId`.
- D10 of 6.1.2: the rate is **simple monthly** (`0,02` = 2 % per month) and the fixed amount is the **total** interest of the debt, not per month.

### Already decided (not decisions)

- Nothing is rounded in the backend.
- Simple interest: unpaid interest does not generate more interest.
- A single interest per debt; adding amounts does not add another fixed amount.
- Only the user's transactions with the `debtId` of the debt count: a cash advance (without `debtId`) is not included.

### Decisions approved by the developer (2026-11-28)

Option (a), the recommended one, was approved in D1 to D13. The approval of D1 includes adjusting the already approved tests cited there, and no others.

Common example, unless stated otherwise: loan of $1.000.000 on January 10, 2026 with a rate of 2 % per month ($20.000 per month).

> Approved decision: **D1 — Are the figures shown in `GET /debts` or is only the calculation done?** No other backend package covers RF-38 (6.2.1 is registering payments) and screen 6.2.2 expects the balance.
> - (a) **Recommended:** `GET /debts` adds `borrowed`, `interest`, `paid` and `balance` to each debt, and `totalOwed` to the response (contract below). The screen shows «Debes $1.020.000» without calculating anything.
> - (b) Only the calculation, without API: `GET /debts` stays the same and another package would have to be opened for RF-38; the frontend cannot show the $1.020.000.
> - Consequence of (a): **already approved tests** that require the previous shape must be adjusted: CA-RF34-23 and CA-RF34-25 (`debts-list-delete.integration.spec.ts`) and the list of properties of `test/debts/debts-harness.ts`. Besides, the Swagger description stops saying «without calculated figures» and the contract `contratos/deudas.md` needs the frontend's agreement.

> Approved decision: **D2 — From what date does the interest run?** Example: $1.000.000 on January 10, another $500.000 on February 25; queried on April 10.
> - (a) **Recommended:** each amount from its own date: $60.000 (3 months) + $10.000 (1 month) = **$70.000** of interest.
> - (b) Everything from the first loan: $1.500.000 × 2 % × 3 = **$90.000** (it charges interest on money that had not yet been received).
> - (c) From the day it was recorded in the app: if both are recorded on April 10, **$0**.

> Approved decision: **D3 — How are months counted?** Example: loan on January 25, queried on March 10 (44 days).
> - (a) **Recommended:** **completed** months: the interest of a month is added on the day it is completed (here February 25): **$20.000**.
> - (b) Proportional by days (30-day month): 44/30 × $20.000 = **$29.333,33**.
> - (c) Each calendar month change (February and March): **$40.000** (a loan of January 31 would already charge a month on February 1).
> - (d) A started month counts in full: **$40.000** (and $20.000 from the same day of the loan).

> Approved decision: **D4 — When is the month completed if the day does not exist?** (only with D3 (a)). Example: loan on January 31, 2026, queried on February 28.
> - (a) **Recommended:** the last day of that month, without shifting the day of the following months (February 28, March 31, April 30): **$20.000**.
> - (b) The next day (March 1): **$0**.
> - (c) Every 30 days (March 2, April 1…): **$0**.

> Approved decision: **D5 — On what balance is the rate calculated?** (open part of D7 of 6.1.1). Example: $520.000 is paid on February 10 and it is queried on August 10.
> - (a) **Recommended:** on the **outstanding principal** (what was borrowed that remains to be paid): after the payment $500.000 remain and the month costs $10.000. Interest **$80.000**, balance **$560.000**.
> - (b) On the amount originally borrowed: always $20.000 per month. Interest **$140.000**, balance **$620.000**. It is simpler (D6 to D8 disappear), but a debt already fully paid would keep generating interest forever.

> Approved decision: **D6 — If a payment is made within the month, on what principal is that month charged?** Example: $500.000 is paid on January 25 and it is queried on February 10.
> - (a) **Recommended:** on what is owed on the day the month is completed: $500.000 × 2 % = **$10.000**, balance **$510.000**. And if the payment falls **on the same day** the month is completed, first the interest is added and then the payment is applied (this way it can pay it).
> - (b) On what was owed when the month started: **$20.000**, balance **$520.000**.
> - On the same day: paying $520.000 on February 10 and querying on March 10, with (a) the balance is **$510.000**; if the payment were applied before adding the interest, **$499.200**.

> Approved decision: **D7 — Does the payment pay the interest first or the debt?** Example: $520.000 is paid on February 10 ($20.000 of interest already exists) and it is queried on August 10.
> - (a) **Recommended:** first the accumulated interest and what is left over to the principal: principal $500.000, balance **$560.000**. It is the usual (I believe it is the rule of article 1653 of the Colombian Civil Code; it is not in `../docs`).
> - (b) First to the principal: principal $480.000 and $20.000 of interest remain unpaid, balance **$557.600** (favors the debtor).

> Approved decision: **D8 — With several amounts, which is paid first?** It matters because each one completes a month on a different day. Example: $1.000.000 on January 10 and $500.000 on January 25; $500.000 is paid on January 28 and it is queried on March 10.
> - (a) **Recommended:** the oldest: balance **$1.030.000**.
> - (b) The most recent: **$1.040.000**.
> - (c) Split in proportion: **$1.033.333,33**.

> Approved decision: **D9 — What happens if the amount paid exceeds what is owed?** It can happen when deleting a loan, even if 6.2.1 rejects overpaying. Example: $1.020.000 is owed on February 10 and $1.100.000 is paid; besides, $550.000 is owed to another person.
> - (a) **Recommended:** the balance is left at **−$80.000** (in favor), so borrowed + interest − paid always holds; the total owed only adds positive balances: **$550.000**. If later the same debt receives another amount, the surplus reduces it from its date.
> - (b) The balance is shown as **$0** and total $550.000: cleaner, but the $80.000 disappear from view and the WBS criterion is not met in that case.
> - (c) Negative balance and a total that also subtracts: total **$470.000** (what some owe me covers what I owe others).

> Approved decision: **D10 — Future dates and what «today» is.** Example: loan of January 10; on November 27 a payment of $100.000 dated December 1 is recorded.
> - (a) **Recommended:** it counts **everything recorded**, whatever its date (like the reports of its month); time only affects the interest, which runs by months completed up to today. Balance: $1.000.000 + $200.000 − $100.000 = **$1.100.000**. «Today» is the day in the zone of `X-Time-Zone` (UTC without the header; invalid → `400`). Zone example: on February 10 at 03:00 UTC, in Bogotá it is still February 9: interest **$0** in Bogotá and **$20.000** without the header.
> - (b) Ignore what has a future date until it arrives: balance **$1.200.000** (what was recorded is not seen).

> Approved decision: **D11 — Does a `settled` debt keep generating interest?**
> - (a) **Recommended:** the calculation does not look at `settled`: it comes only from the transactions. A paid debt (payment of $1.020.000 on February 10) has no principal and on July 10 it still has balance **$0**. Marking it only with zero balance belongs to 6.2.1. If the database had one marked settled without being paid, it would keep showing (and adding) what it owes.
> - (b) If it is settled, the balance is forced to **$0** and the interest is frozen: one marked by mistake with $1.000.000 pending would show $0.

> Approved decision: **D12 — When is the fixed amount charged?** Example: $1.000.000 lent today with fixed interest of $150.000.
> - (a) **Recommended:** in full from the moment the debt exists: today you owe **$1.150.000** (that is how it was agreed; there is no term).
> - (b) On completing the first month: today **$1.000.000** and in a month $1.150.000.
> - Spreading it by months is not possible: there is no number of installments.

> Approved decision: **D13 — Where the calculation lives (names).**
> - (a) **Recommended:** a pure function, like `cuota-credito.ts`: `calculateDebtBalance(debt, today)` in `src/debts/debt-balance.ts`, where `debt` is `{ interestType, interestValue, loans: { amount, date: Date }[], payments: { amount, date: Date }[] }` and `today` is `YYYY-MM-DD`; it returns `{ borrowed, interest, paid, balance }`. The day of each `date` is the UTC one and the order of the arrays does not matter. `DebtsService` uses it when listing; the `calculateBalance(debtId)` method of `CLAUDE.md` is added in 6.2.1, when someone needs it.
> - (b) Create `DebtsService.calculateBalance(userId, debtId, today)` right now: a method with no caller. It would be necessary if D1 (b) is chosen.

### Contract (approved, D1)

`GET /debts`, with optional header `X-Time-Zone`. Example of April 10, 2026 (case M1). `POST /debts/loans` and the `DELETE` do not change.

```json
{
  "totalOwed": 1570000,
  "items": [
    {
      "id": "…", "creditor": "Juan Pérez", "interestType": "RATE", "interestValue": 0.02, "settled": false, "createdAt": "…",
      "borrowed": 1500000,
      "interest": 70000,
      "paid": 0,
      "balance": 1570000,
      "loans": [{ "id": "…", "amount": 500000, "date": "2026-02-25", "description": "Préstamo recibido", "createdAt": "…" }]
    }
  ]
}
```

(The example shows only one of the two loans.) Payments are not listed (6.2.1). There are no new errors: only the `400` for invalid time zone, which already comes out with `code` `VALIDATION_ERROR` and `action`.

### Reference cases

Figures in pesos, calculated by hand; they are compared with `toBeCloseTo(value, 6)`. `RATE` is 0,02 unless indicated. Dates without a year are 2026. «—» = does not depend on any decision (apart from D13, the names).

| Case | Interest | Loans | Payments | Today | Borrowed | Interest | Paid | Balance | Depends on |
|---|---|---|---|---|---|---|---|---|---|
| S1 | no interest | 500.000 on 10-Jan | — | 27-Nov | 500.000 | 0 | 0 | 500.000 | — |
| S2 | no interest | 500.000 on 10-Jan; 200.000 on 25-Feb | 150.000 on 10-Mar | 27-Nov | 700.000 | 0 | 150.000 | 550.000 | — |
| F1 | fixed 150.000 | 1.000.000 on 27-Nov | — | 27-Nov | 1.000.000 | 150.000 | 0 | 1.150.000 | D12 |
| F2 | fixed 150.000 | 1.000.000 on 10-Jan; 500.000 on 25-Feb | 400.000 on 10-Mar | 27-Nov | 1.500.000 | 150.000 | 400.000 | 1.250.000 | — |
| F3 | fixed 150.000,50 | 1.254.700,55 on 10-Jan | — | 27-Nov | 1.254.700,55 | 150.000,50 | 0 | 1.404.701,05 | — |
| T1 | rate | 1.000.000 on 10-Jan | — | 10-Jan | 1.000.000 | 0 | 0 | 1.000.000 | D3 |
| T2 | rate | same | — | 9-Feb | 1.000.000 | 0 | 0 | 1.000.000 | D3 |
| T3 | rate | same | — | 10-Feb | 1.000.000 | 20.000 | 0 | 1.020.000 | D3 |
| T4 | rate | same | — | 10-Apr | 1.000.000 | 60.000 | 0 | 1.060.000 | D3 |
| T5 | rate | same | — | 10-Jan-2027 | 1.000.000 | 240.000 | 0 | 1.240.000 | D3 (compound would give 1.268.241,79) |
| T6 | rate | 1.254.700 on 15-Jan | — | 15-Jan-2027 | 1.254.700 | 301.128 | 0 | 1.555.828 | D3 |
| T7 | rate 0,015 | 333.333 on 15-Jan | — | 15-Apr | 333.333 | 14.999,985 | 0 | 348.332,985 | D3 (unrounded) |
| C1 | rate | 1.000.000 on 31-Jan | — | 27-Feb / 28-Feb | 1.000.000 | 0 / 20.000 | 0 | 1.000.000 / 1.020.000 | D3, D4 |
| C2 | rate | same | — | 30-Mar / 31-Mar / 30-Apr | 1.000.000 | 20.000 / 40.000 / 60.000 | 0 | 1.020.000 / 1.040.000 / 1.060.000 | D3, D4 |
| C3 | rate | 1.000.000 on 31-Jan-2028 | — | 28-Feb-2028 / 29-Feb-2028 | 1.000.000 | 0 / 20.000 | 0 | 1.000.000 / 1.020.000 | D4 (leap year) |
| C4 | rate | 1.000.000 on 28-Feb | — | 27-Mar / 28-Mar | 1.000.000 | 0 / 20.000 | 0 | 1.000.000 / 1.020.000 | D4 |
| C5 | rate | 1.000.000 on 30-Nov | — | 28-Feb-2027 | 1.000.000 | 60.000 | 0 | 1.060.000 | D4 (year change) |
| C6 | rate | 1.000.000 on 29-Feb-2028 | — | 28-Feb-2029 | 1.000.000 | 240.000 | 0 | 1.240.000 | D4 |
| M1 | rate | 1.000.000 on 10-Jan; 500.000 on 25-Feb | — | 10-Apr | 1.500.000 | 70.000 | 0 | 1.570.000 | D2, D3 |
| A1 | rate | 1.000.000 on 10-Jan | 520.000 on 10-Feb | 10-Mar | 1.000.000 | 30.000 | 520.000 | 510.000 | D5, D6, D7 |
| A2 | rate | same | same | 10-Aug | 1.000.000 | 80.000 | 520.000 | 560.000 | D5, D6, D7 |
| A3 | rate | same | 10.000 on 10-Feb | 10-Mar | 1.000.000 | 40.000 | 10.000 | 1.030.000 | D5, D6, D7 (unpaid interest does not generate interest) |
| A4 | rate | same | 500.000 on 25-Jan | 10-Feb | 1.000.000 | 10.000 | 500.000 | 510.000 | D5, D6 |
| A5 | rate | same | 1.000.000 on 25-Jan | 10-Jul | 1.000.000 | 0 | 1.000.000 | 0 | D5, D6 |
| A6 | rate | same | 1.020.000 on 10-Feb | 10-Jul | 1.000.000 | 20.000 | 1.020.000 | 0 | D5, D6, D11 |
| A7 | rate | 1.000.000 on 10-Jan; 500.000 on 25-Jan | 500.000 on 28-Jan | 10-Mar | 1.500.000 | 30.000 | 500.000 | 1.030.000 | D5, D8 |
| A8 | rate | 1.000.000 on 10-Jan; 500.000 on 25-Feb | 1.230.000 on 10-Apr | 10-May | 1.500.000 | 76.800 | 1.230.000 | 346.800 | D5, D6, D7, D8 |
| E1 | no interest | 500.000 on 10-Jan | 600.000 on 10-Feb | 27-Nov | 500.000 | 0 | 600.000 | −100.000 | D9 |
| E2 | rate | 1.000.000 on 10-Jan | 1.100.000 on 10-Feb | 10-Jun | 1.000.000 | 20.000 | 1.100.000 | −80.000 | D5, D6, D9 |
| E3 | rate | 1.000.000 on 10-Jan; 200.000 on 5-Mar | 1.100.000 on 10-Feb | 5-Apr | 1.200.000 | 22.400 | 1.100.000 | 122.400 | D5, D6, D9 |
| V1 | rate | 1.000.000 on 15-Dec | — | 27-Nov | 1.000.000 | 0 | 0 | 1.000.000 | D10 |
| V2 | rate | 1.000.000 on 10-Jan | 100.000 on 1-Dec | 27-Nov | 1.000.000 | 200.000 | 100.000 | 1.100.000 | D10 |

### CA-RF36-15 — Without interest

- **Given** a `NO_INTEREST` debt
- **When** its balance is calculated (S1, S2)
- **Then** `interest` is 0 regardless of the time elapsed and the balance is the one in the table

### CA-RF36-16 — Fixed amount

- **Given** a `FIXED_AMOUNT` debt
- **When** its balance is calculated (F1 to F3)
- **Then** `interest` is the fixed amount only once, regardless of how many loans there are, the time or the payments

> Approved decision: D12.

### CA-RF36-17 — Simple monthly rate by completed months

- **Given** a `RATE` debt
- **When** its balance is calculated (T1 to T7)
- **Then** each completed month adds principal × rate, without interest on interest and without rounding

> Approved decision: D3.

### CA-RF36-18 — End of month, leap years and year change

- **Given** loans from the 28th to the 31st
- **When** its balance is calculated (C1 to C6)
- **Then** the month is completed on the same day of the following month or, if it does not exist, the last day of that month, without shifting the day of later months

> Approved decision: D4.

### CA-RF36-19 — Each loan runs from its date

- **Given** a `RATE` debt with two loans of different dates
- **When** its balance is calculated (M1)
- **Then** each amount generates interest from its own date

> Approved decision: D2.

### CA-RF36-20 — How payments act on the interest

- **Given** a `RATE` debt with payments
- **When** its balance is calculated (A1 to A8)
- **Then** each payment pays first the accumulated interest and then the principal of the oldest loan; each month is charged on the outstanding principal on the day it is completed (the interest of that day is added before applying the payment)

> Approved decision: D5 to D8.

### CA-RF38-01 — The balance is borrowed plus interest minus paid (WBS criterion)

- **Given** each case of the table, and A8 with the arrays of loans and payments in reverse order
- **When** its balance is calculated
- **Then** `borrowed` is the sum of the loans, `paid` that of the payments, `balance` = `borrowed` + `interest` − `paid`, and the order in which they arrive changes nothing

> Approved decision: D13.

### CA-RF38-02 — Paid above what is owed

- **Given** a debt with more paid than borrowed plus interest
- **When** its balance is calculated (E1 to E3)
- **Then** the balance is negative, generates no interest and the surplus reduces a later loan from its date

> Approved decision: D9.

### CA-RF38-03 — Movements with a future date

- **Given** a loan or a payment with a date later than today
- **When** the balance is calculated (V1, V2)
- **Then** it counts in `borrowed` or `paid`, and the interest only includes the months completed up to today

> Approved decision: D10.

### CA-RF38-04 — `GET /debts` brings the figures of each debt

- **Given** A with three debts, queried on April 10, 2026: «Ana» (the loans of M1), «Pedro» (the loans and the payment of S2) and «Zoe» (those of E2, marked `settled`)
- **When** they query `GET /debts`
- **Then** it responds `200` with `totalOwed` and `items`; each debt has the previous properties plus `borrowed`, `interest`, `paid` and `balance`: Ana 1.500.000 / 70.000 / 0 / 1.570.000, Pedro 700.000 / 0 / 150.000 / 550.000 and Zoe 1.000.000 / 20.000 / 1.100.000 / −80.000. The calculation writes nothing to the database (nor changes `settled`)

> Approved decision: D1, D9 and D11.

### CA-RF38-05 — Total owed

- **Given** the three debts of CA-RF38-04, and separately a user without debts
- **When** they query `GET /debts`
- **Then** `totalOwed` is 2.120.000 (sum of the positive balances, without subtracting Zoe's); without debts the response is `{ "totalOwed": 0, "items": [] }`

> Approved decision: D1 and D9.

### CA-RF38-06 — Only each debt's own transactions count

- **Given** a debt of A with a loan and a payment; besides a cash advance of A without `debtId`, another debt of A, and a transaction of B that (seeded like that in the database) points to the first debt of A; B has their own debt
- **When** A queries `GET /debts`
- **Then** the figures of the first debt come only from its loan and its payment, `totalOwed` adds only the two debts of A and nothing of B appears

### CA-RF38-07 — «Today» is the client's day

- **Given** the loan of T1 and the instant 2026-02-10T03:00:00Z
- **When** `GET /debts` is queried without header, with `X-Time-Zone: America/Bogota` and with `Zona/Invalida`
- **Then** without header `interest` is 20.000; in Bogotá it is 0; the invalid zone responds `400` (`code` `VALIDATION_ERROR`)

> Approved decision: D10.

### CA-RF38-08 — Documentation

- **Given** the Swagger documentation
- **When** it is generated
- **Then** `GET /debts` documents the header `X-Time-Zone`, the `400` response, and `totalOwed`, `borrowed`, `interest`, `paid` and `balance` with description and example

> Approved decision: D1.

### Note for 6.2.1

The balance is not rounded, so a payment of the displayed figure (to the peso) can leave cents: 6.2.1 must decide from what balance a debt is considered settled, whether overpaying is allowed and when it is reopened.

## Criteria index of package 6.1.3

- **RF-36:** CA-RF36-15 to CA-RF36-20.
- **RF-38:** CA-RF38-01 to CA-RF38-08.
- **Total:** 14 criteria.

---

## Correction of 6.1.2 — Undoing a new debt leaves no orphan loans (RF-34, RF-35)

Status: Approved by the developer on 2026-11-28 (option A in all the decisions)

### The failure

Two loans from a creditor without a debt arrive almost at the same time. The first creates the debt; the second finds it and stores its loan (`201`). If the save of the first fails, its rollback deletes the debt and the loan of the second is left pointing to a debt that does not exist.

**Rule:** the newly created debt is only undone if no loan of it remained, whatever the order in which the two requests cross. The case of a single loan that fails is already covered by CA-RF34-32, which does not change (like CA-RF34-35 and CA-RF35-05).

### Decisions approved by the developer (2026-11-28)

> Approved decision: **D1 — with what data the surviving debt is left.** (A) **Recommended:** it keeps the `creditor` and the interest with which it was created, even if that request failed; the response of the second loan shows them. (B) Rewrite it with the data of the second: one more write that can also fail.

> Approved decision: **D2 — if the failure occurs before the second one saves.** (A) **Recommended:** it is not fixed whether the second keeps the debt it had found or ends up in a new one (`debtCreated`, `debt.id`, and with them the name or the interest, can come from either of the two requests); only that it responds `201` and its debt exists. (B) Require one of the two results: it ties the tests to how the crossing is resolved.

> Approved decision: **D3 — scope of the guarantee.** (A) **Recommended:** with a single instance of the server, like CA-RF34-35 (today Render runs one). (B) Also with several instances or cuts between the two writes: it requires MongoDB transactions, which is another package.

Data: user A without debts. **First:** `{ "creditor": "Juan Pérez", "amount": 500000, "date": "2026-11-10" }`. **Second:** `{ "creditor": "juan pérez", "amount": 200000, "date": "2026-11-11" }`.

### CA-RF34-36 — The first fails after the second saved: the debt stays

- **Given** the first with `RATE` `0,02`, the second without indicating interest, and that the second finds the debt created by the first and stores its loan before the save of the first fails
- **When** both requests finish and A queries `GET /debts`
- **Then** the first responds `500` and the second `201` with `debtCreated` `false`; a single debt remains («Juan Pérez», `RATE` `0,02`) with a single loan, the one of 200000 (`borrowed` 200000), and its `debtId` is that of that debt

> Decision D1.

### CA-RF34-37 — The first fails before the second saves: the second is not orphaned

- **Given** that the second already found the debt created by the first, and the save of the first fails before the second saves its own (neither indicates interest)
- **When** both requests finish
- **Then** the first responds `500` and the second `201`; there is exactly one debt of that creditor, it is the `debt.id` of the response, and exactly one transaction, the second's, with that `debtId`

> Decision D2.

### CA-RF34-38 — If both fail, nothing remains

- **Given** the two loans crossed as in CA-RF34-36 or CA-RF34-37 (the second finds the first's debt), and that both saves fail, in any order
- **When** both requests finish, and A then registers the first without failures
- **Then** both respond `500` and no debt or transaction remains; the later registration responds `201` with `debtCreated` `true`

### Criteria index of the correction

- **RF-34:** CA-RF34-36 to CA-RF34-38. Total: 3 criteria.

---

## Package 6.2.1 — Registering debt payments (RF-37, RF-38)

Status: **Approved** by the developer on 2026-12-04, with the option recommended in D1 to D12 (including the changes to CA-RF34-29, CA-ERR-04, CA-ERR-11 and CA-ERR-12).

### Scope

WBS deliverable: «Payments endpoint». CU-20 criterion: «The payment reduces the balance and affects the month's balance, without showing up as consumption by category».

In scope: registering a payment toward the user's own debt (a `DEBT_PAYMENT` expense with `debtId`), marking the debt `settled` when the payment leaves the balance at zero (CU-20 3a), listing the payments of a debt (Figma «Historial de abonos»), undoing a wrongly registered payment, and the new errors with their `code` and `action`.

Out of scope: the interest and balance calculation (already in 6.1.3: `calculateDebtBalance` is reused, with no new rules), editing a payment (there is no `PATCH`; it is deleted and registered again, like loans and card payments), paying toward an individual loan within the debt (the payment belongs to the **debt**: CU-20 says «the user opens a debt»; RF-37 speaks of «a loan» in the sense of the debt with that person), the `DebtsService.calculateBalance` method from `CLAUDE.md` (nobody needs it yet) and screens.

### Sources

- RF-37: «register payments toward a loan as expenses associated with it». RF-38: see, per debt, what was lent, the interest, what was paid and the balance, and the total owed.
- CU-20 (amount and date; the system recalculates the balance; 3a: if it reaches zero, it is marked settled) and its postcondition. CU-21.
- ADR-014: the payment is an `EXPENSE` transaction with `flowType` `DEBT_PAYMENT` and `debtId`; it counts in the month's balance (subtracts) and is excluded from spending by category; the debt does not store what was paid. The period report already separates it into `debtPayments` (it is not `expenses` proper).
- 6.1.3: D5 to D8 (the payment first pays the interest and then the principal of the oldest loan; a month's interest is charged on the outstanding principal), D9 (negative balance if overpaid, «even if 6.2.1 rejects overpaying»), D10 («today» according to `X-Time-Zone`; everything registered counts, even if its date is in the future) and the «Note for 6.2.1» (balances are not rounded: it must be fixed from which balance a debt is considered settled).
- 6.1.2: D2 (no editing, only delete and register again; «6.2.1 must decide what happens if, when deleting a loan, what was paid exceeds what was lent»), D3 (`paymentMethod` fixed by the server to `CASH`), D6 (a settled debt does not receive loans), D8 (`date` required), partial unique index `{ userId, creditor }` with `settled: false` (CA-RF34-10).
- Repo conventions: `@Idempotent()`, errors with `code` and `action` (`conCodigo`; `contratos/errores.md`), 404 without distinguishing other users' data, strict contract (unknown field → `400`), writes on a debt go through the per-debt row of `DebtsService`, detailed Swagger (`CLAUDE.md` §7).

### Ambiguities in the RF and what is assumed

- RF-37 does not say whether the payment may exceed the balance, nor from which balance `settled` is set (CU-20 3a says «at zero» and the balance is not rounded), nor whether payments can be deleted. These are D1, D2, D4 and D5.
- RF-37 does not ask for a payment method, but `transactions.paymentMethod` is required (D3).
- CU-20 asks for «amount and date»; the other fields (`description`) are a design decision, just like in loans.
- «Expenses associated with it»: interpreted as a `DEBT_PAYMENT` expense with the debt's `debtId`, with no link to a particular loan.
- There is no RF for listing payments; the front end asks for it (Figma «Historial de abonos») and RF-38 («what was paid») backs it up (D11).

### Approved decisions (D1 to D12)

Each one carries the recommended option and the alternatives. **The interest calculation figures have not been checked against the promoter's spreadsheet** (see D8); the same goes for the whole of package 6.1.3.

> **D1 — From which balance the debt is considered settled (and how far a payment may overshoot).** Balances are not rounded (T7 gives 348.332,985) and a payment has at most 2 decimals, so the balance almost never reaches exactly 0 and whoever pays «the figure shown on screen» leaves cents behind.
> - (a) Exact: settled only if the balance is ≤ 0. Paying the displayed value (348.333) would leave the debt open with 0,015 outstanding and paying 348.332,99 would leave it at −0,005; the debt would become almost impossible to settle.
> - (b) **Recommended:** tolerance of **half a peso**, which is what the screen shows as $0 when rounded to the peso. After the payment, the remaining balance `s`: if `−0,5 < s < 0,5`, the debt is settled (even if `balance` is still 0,495 in the response: neither the payment nor the balance is rounded or adjusted); if `s ≥ 0,5`, it stays active; if `s ≤ −0,5`, the payment is rejected (D2). It is the same tolerance for settling and for overshooting. Test boundaries, with the T7 balance (348.332,985): payment 348.332,48 → 0,505 (active); 348.332,49 → 0,495 (settled); 348.333,48 → −0,495 (settled, accepted); 348.333,49 → −0,505 (rejected).
> - (c) Tolerance of one cent: it does not cover rounding to the peso and forces the user to type decimals.

> **D2 — Can a payment exceed the balance? And paying toward an already settled debt?**
> - (a) **Recommended:** no. If the payment would leave the balance at `−0,5` or less: `409` with new code `DEBT_PAYMENT_EXCEEDS_BALANCE` (action: «Abona como máximo el saldo pendiente»). If the debt is already settled (`settled` `true`) or its current balance is less than 0,5: `409` with new code `DEBT_SETTLED` (action: «Esta deuda ya está saldada: no necesita más abonos»). The order is: validate the body (`400`), the debt (`404`), settled (`409`), excess (`409`). 6.1.3 already assumed that «6.2.1 rejects overpaying»; the negative balance remains as a defensive situation (D9 of 6.1.3), not as a normal path.
> - (b) Allow it: negative balance («in favor»), `settled` `true`. Zero rejection code, but one extra keystroke is saved silently and the surplus payment distorts the balance.
> - (c) Trim the payment to the balance: the balance does not match what the user typed. Discarded.
>
> **Change by proposal A (2026-12-06), package 6.2.4 (the detail is in D1 of 6.2.4):** of D1 (b) and D2 (a), only the lower boundary changes. The payment is rejected with `DEBT_PAYMENT_EXCEEDS_BALANCE` only if the resulting balance is **less than −0,5** (strictly); with exactly −0,5 it is accepted and the debt is settled. Where it says above «`s ≤ −0,5` is rejected» or «−0,5 or less», read «`s < −0,5`». Nothing else changes (`−0,5 < s < 0,5` or `s = −0,5` settled; `s ≥ 0,5` active; paying with a balance below 0,5 is `DEBT_SETTLED`).

> **D3 — `paymentMethod` of the payment.** It is required in `transactions` and RF-37 does not ask for it.
> - (a) **Recommended:** the server stores `CASH` and it is not accepted in the body (`400`), just like in loans (D3 of 6.1.2). No total depends on it.
> - (b) Optional in the body (`CASH`, `DEBIT`, `TRANSFER`), default `TRANSFER` like card payments. It can be added later without breaking anyone.
> - (c) Required in the body: one more field for people with no accounting knowledge.

> **D4 — Can payments be deleted, and what happens to `settled`?** No RF asks for it; the front end said «if applicable». Without this, a payment with a wrong amount, date or debt distorts the balance and the debt balance forever.
> - (a) **Recommended:** yes, `DELETE /debts/:debtId/payments/:paymentId` (`204`). The balance goes up again. If the debt was `settled` and after deleting the balance is `≥ 0,5`, it **is reopened** (`settled` `false`). If, when reopening it, another active debt with the same creditor already exists (it was created after this one was settled, 6.1.2 D6), the unique index prevents it: `409` with new code `DEBT_ALREADY_ACTIVE` (action: «Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda») and nothing is deleted. It resolves what 6.1.1 left for 6.2.1.
> - (b) Yes, but a settled debt is immutable history: deleting a payment of a settled one answers `409 DEBT_SETTLED`. It avoids the index case; it does not allow correcting the payment that settled it (for example, registered on the wrong debt).
> - (c) They are not deleted: nobody asks for it and the balance would be left with errors that cannot be fixed.

> **D5 — Can a loan be deleted from a debt that has payments?** Today (6.1.2) only the **only** loan of a debt with payments is blocked; deleting another one may leave what was paid above what was lent (negative balance, D9 of 6.1.3) or leave an active debt with balance 0 that no longer accepts payments (D2).
> - (a) **Recommended:** block **any** loan of a debt with payments (`409 DEBT_HAS_PAYMENTS`): payments are deleted first (D4). That way negative balances are never reached from the API and `settled` only changes when paying or when deleting a payment. It costs one extra step when correcting a loan of a debt with payments. It changes the text of an approved criterion: CA-RF34-29 and the `DEBT_HAS_PAYMENTS` row in CA-ERR-04 (the message no longer says «el único préstamo»; see CA-RF34-39).
> - (b) Leave 6.1.2 as it is and recalculate `settled` when deleting a loan that is not the only one: more logic and cases (negative balance, reopening) to avoid one step in a rare case.

> **D6 — `action` of `DEBT_HAS_PAYMENTS` and of the new codes.**
> - (a) **Recommended:** `DEBT_HAS_PAYMENTS`: «Elimina primero sus abonos» (like `CARD_HAS_PAYMENTS`: «Elimina primero sus pagos»); it changes CA-ERR-04 (D2 of 8.3.8 left it without `action` «until 6.2»). The new codes with `conCodigo` and their `action`: `DEBT_PAYMENT_NOT_FOUND` (404; «Actualiza la lista: puede que ya se haya eliminado»), `DEBT_PAYMENT_EXCEEDS_BALANCE` (409), `DEBT_SETTLED` (409), `DEBT_ALREADY_ACTIVE` (409), with the texts of D2 and D4. They are added to the catalog, to `contratos/errores.md` and to the description in `swagger.ts`.
> - (b) Leave `DEBT_HAS_PAYMENTS` without `action`: the front end shows only `message`.

> **D7 — Other users' data and ids that do not match.**
> - (a) **Recommended:** as in loans: another user's or nonexistent debt → `404` `DEBT_NOT_FOUND` («Deuda no encontrada»), never `403`; in the `DELETE`, an id that is not a payment of that debt (payment of another debt or of another user, a loan, an ordinary expense, already deleted) → `404` `DEBT_PAYMENT_NOT_FOUND` («Abono no encontrado»); malformed ids → `400`.
> - (b) A single `404` code: it loses the difference the front end uses to reload the right list.

> **D8 — Calculation rule with interest.** (a) **Recommended:** no new rule. The balance used for settling and for rejecting excesses is that of `calculateDebtBalance` from 6.1.3 (D5 to D8: the payment first pays interest and then the principal of the oldest loan; completed month on the outstanding principal; the interest of the day the month is completed is added before the payment; everything registered counts, even if its date is in the future), with «today» according to `X-Time-Zone`. The criteria reuse cases A1, A2 and T7 of 6.1.3 end to end. **Those figures are still not checked against the promoter's spreadsheet** (article 1653 of the Colombian Civil Code cited in D7 of 6.1.3 is not in `../docs` either): if the spreadsheet gives another value, 6.1.3 changes and not this package. (b) Wait to check the spreadsheet before approving this package.

> **D9 — Routes and response shape.**
> - (a) **Recommended:** payments **nested** in their debt, like card payments: `POST /debts/:debtId/payments` (`@Idempotent()`, `201`), `GET /debts/:debtId/payments` (`200`), `DELETE /debts/:debtId/payments/:paymentId` (`204`). `POST` body: `{ amount, date, description? }` (`amount` and not `value`, like loans). `POST` response: `{ payment, debt }`, where `debt` carries the same as an element of `GET /debts` without `loans` (with `settled`, `paid`, `balance` already updated), so the screen shows the new balance without another call. `POST` and `DELETE` accept `X-Time-Zone` (they decide the «today» of the balance and of `settled`).
> - (b) `POST /debts/payments` with `debtId` in the body, like `POST /debts/loans` with `creditor`: the id in the body can be forged and the listing is left without a natural route.
> - (c) `POST` response with `payment` only: the front end must request `GET /debts` to see the balance.

> **D10 — `date` of the payment.**
> - (a) **Recommended:** required (`YYYY-MM-DD`, real day; past or future), like loans (D8 of 6.1.2) and like CU-20 («amount and date»). It is not validated against the loans' date: a payment before the first loan is accepted and the 6.1.3 calculation already handles it (it reduces a later loan from its date). A future date counts toward what was paid (D10 of 6.1.3).
> - (b) Optional, default today according to `X-Time-Zone`, like card payments. The front end may ask for it for convenience; it is added later without breaking anyone.
> - (c) Do not allow dates before the first loan or in the future: one more `400`, with no source in the RF.

> **D11 — Where payments are listed.**
> - (a) **Recommended:** its own endpoint `GET /debts/:debtId/payments`, `{ "items": [ … ] }` with `id`, `amount`, `date`, `description` and `createdAt`, from newest to oldest (by `date`, then creation). `GET /debts` does not change (6.1.3 said «payments are not listed»), so it does not grow with each payment.
> - (b) A `payments` array inside each debt of `GET /debts`: a single call for the front end, but the debt list loads all the payments of all the debts.

> **D12 — If the second write fails.** Registering the payment is two writes when it settles the debt (the transaction and `settled`); deleting it, two when it reopens the debt.
> - (a) **Recommended:** compensation, like loans: if the second fails, the first is undone and `500` is returned, so the state and the response match and the idempotency key is released for retrying. Known limit: a process crash between the two leaves the state half done (MongoDB transactions would be another package).
> - (b) Treat the payment as registered and answer `201` with an outdated `settled`: the card payment does this with `comparison: null`, but here the incomplete data is the debt's state, which the calculation does not correct.

### Proposed contract (with D9 (a))

All routes require a session (JWT).

| Action | Route | Success | Errors |
|---|---|---|---|
| Register payment | `POST /debts/:debtId/payments` (`@Idempotent()`, `X-Time-Zone` optional) | `201` | 400, 401, 404, 409, 422, 500 |
| List payments | `GET /debts/:debtId/payments` | `200` | 400, 401, 404, 500 |
| Delete payment | `DELETE /debts/:debtId/payments/:paymentId` (`X-Time-Zone` optional) | `204` | 400, 401, 404, 409, 500 |

`POST` body:

| Field | Required | Rules |
|---|---|---|
| `amount` | yes | number greater than 0, at most 2 decimals, up to 999999999999 |
| `date` | yes (D10) | `YYYY-MM-DD`, real day; past or future |
| `description` | no | trimmed text, 1 to 200; without it «Abono a deuda» |

`201` response:

```json
{
  "payment": { "id": "…", "amount": 100000, "date": "2026-11-15", "description": "Abono a deuda", "createdAt": "2026-11-27T15:00:00.000Z" },
  "debt": {
    "id": "…", "creditor": "Juan Pérez", "interestType": "NO_INTEREST", "interestValue": 0, "settled": false, "createdAt": "…",
    "borrowed": 500000, "interest": 0, "paid": 100000, "balance": 400000
  }
}
```

`payment.id` is the id of its transaction. `200` response of the listing: `{ "items": [ { "id", "amount", "date", "description", "createdAt" } ] }`; without payments, `{ "items": [] }`.

New errors (with `code` and `action`, D6): `404` `DEBT_PAYMENT_NOT_FOUND` «Abono no encontrado»; `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`, `DEBT_SETTLED`, `DEBT_ALREADY_ACTIVE`. `DEBT_HAS_PAYMENTS` gains `action`. The `400` messages are an array and start with the field name.

Exact texts (fixed when writing the tests; the criteria did not give them): `DEBT_PAYMENT_NOT_FOUND` «Abono no encontrado»; `DEBT_PAYMENT_EXCEEDS_BALANCE` «El abono supera el saldo de la deuda»; `DEBT_SETTLED` «La deuda ya está saldada»; `DEBT_ALREADY_ACTIVE` «Ya tienes otra deuda activa con esa persona: no se puede reabrir esta»; `DEBT_HAS_PAYMENTS` «No puedes eliminar un préstamo de una deuda con abonos» (previously «…el único préstamo…»). The `action` texts are those of D2, D4 and D6.

### Base scenario

User A with a session. **Base debt:** «Juan Pérez», `NO_INTEREST`, with a loan of $500.000 dated 2026-11-10 (registered through `POST /debts/loans`). **Base payment:** `{ "amount": 100000, "date": "2026-11-15" }`. «Today» is 2026-11-27 (fixed clock, no `X-Time-Zone`, that is, UTC). The base balance is 500.000. «Nothing is saved» means no new transactions nor changes to existing ones nor to the debt (including `settled`).

---

## RF-37 — Registering payments toward a debt

### CA-RF37-01 — A valid payment is registered and returns the new balance

- **Given** the base scenario
- **When** A sends the base payment to `POST /debts/<debt>/payments`
- **Then** it responds `201` with exactly the properties `payment` and `debt` of the contract: `payment` with `amount` 100000, `date` `2026-11-15`, `description` «Abono a deuda»; `debt` with the same `id`, «Juan Pérez», `settled` `false`, `borrowed` 500000, `interest` 0, `paid` 100000 and `balance` 400000

> Decisions D3, D9 and D10.

### CA-RF37-02 — The payment is saved as a `DEBT_PAYMENT` expense associated with the debt

- **Given** the base payment registered
- **When** the transactions collection is read
- **Then** besides the loan there is exactly one payment transaction, belonging to A, with `type` `EXPENSE`, `flowType` `DEBT_PAYMENT`, `amount` 100000, `date` 2026-11-15T00:00:00.000Z, `paymentMethod` `CASH`, `categoryId` `null`, `cardId` `null`, `debtId` that of the debt and its `_id` is `payment.id`

> Decision D3.

### CA-RF37-03 — It affects the month's balance without being own income nor spending by category

- **Given** in November 2026 an ordinary income of $3.000.000 and an ordinary expense of $500.000, and the base debt
- **When** A registers the base payment and queries `GET /reports/period?month=2026-11` and `GET /reports/categories?month=2026-11` before and after
- **Then** `debtPayments` goes from 0 to 100.000, `balance` from 2.500.000 to 2.400.000 and `availableMoney` also drops 100.000; `income`, `expenses` and `borrowedMoney` do not change; the category report does not change (neither `total` nor categories)

> Source: ADR-014 and CU-20 (postcondition). CA-RF20-05 already requires it for payments seeded in the database; this one checks it with a payment registered through the API.

### CA-RF37-04 — With interest, the balance comes from the 6.1.3 calculation

- **Given** a debt of A with `RATE` `0,02` and a loan of $1.000.000 dated 2026-01-10 (cases A1 and A2)
- **When** A registers a payment of 520000 dated `2026-02-10` and «today» is 2026-03-10; and then, with «today» 2026-08-10, queries `GET /debts`
- **Then** the `debt` of the `201` carries `borrowed` 1000000, `interest` 30000, `paid` 520000 and `balance` 510000 with `settled` `false`; and on August 10 `GET /debts` carries `interest` 80000 and `balance` 560000 (compared with `toBeCloseTo(value, 6)`)

> Decision D8 (6.1.3 figures, not checked against the promoter's spreadsheet).

### CA-RF37-05 — Several payments reduce the balance until it is settled

- **Given** the base scenario (balance 500.000)
- **When** A registers payments of 100000, 150000 and 250000, in that order
- **Then** the balances in the responses are 400000, 250000 and 0; `settled` is `false` in the first two and `true` in the third; `GET /debts` carries `paid` 500000, `balance` 0 and `totalOwed` 0

> Decision D1.

### CA-RF37-06 — A payment that leaves the balance at zero marks the debt as settled (CU-20 3a)

- **Given** the base scenario
- **When** A registers a payment of 500000
- **Then** it responds `201` with `balance` 0 and `debt.settled` `true`; the stored debt has `settled` `true`

### CA-RF37-07 — Half-peso tolerance when settling (the balance is not rounded)

- **Given** a debt of A with `RATE` `0,015` and a loan of 333333 dated 2026-01-15, «today» 2026-04-15 (case T7: balance 348.332,985)
- **When** A registers, each time on that same debt in its initial state, a payment of 348332,48; another of 348332,49; another of 348333,48; and another of 348333,49
- **Then** the first responds `201` with `settled` `false` and `balance` 0,505; the second `201` with `settled` `true` and `balance` 0,495; the third `201` with `settled` `true` and `balance` −0,495; the fourth `409` with code `DEBT_PAYMENT_EXCEEDS_BALANCE` and nothing is saved (the `balance` is not rounded; it is compared with `toBeCloseTo(value, 6)`)

> Decision D1.

### CA-RF37-08 — A payment cannot exceed the balance

- **Given** the base scenario (balance 500.000)
- **When** A registers a payment of 500001 and one of 600000
- **Then** both respond `409` with `code` `DEBT_PAYMENT_EXCEEDS_BALANCE` and `action` «Abona como máximo el saldo pendiente»; nothing is saved and the debt stays active; a payment of 500000 does respond `201`

> Decision D2.

### CA-RF37-09 — A settled debt does not receive payments

- **Given** a debt of A with `settled` `true` (that of CA-RF37-06 or saved that way in the database)
- **When** A registers a payment of 100 or of 0,01
- **Then** it responds `409` with `code` `DEBT_SETTLED` and `action` «Esta deuda ya está saldada: no necesita más abonos»; nothing is saved

> Decision D2.

### CA-RF37-10 — Amount limits

- **Given** the base scenario, and separately a debt with a loan of 999999999999
- **When** `amount` is 0,01, 123,45 or 500000; on the second debt 999999999999; and separately it is missing, `null`, 0, −1, 10,001, 1000000000000 or the text `"100000"`
- **Then** the first ones respond `201` and keep the exact value; the others `400` with `code` `VALIDATION_ERROR` and a message that starts with `amount`, and nothing is saved

### CA-RF37-11 — Payment date

- **Given** the base scenario
- **When** `date` is `2026-11-10`, `2026-11-30` (future) or `2020-01-31` (before the loan); and separately it is missing, `null`, `2026-02-30`, `15-11-2026` or `2026-11-15T15:00:00Z`
- **Then** the first three respond `201` and are saved at midnight UTC of that day; the others `400` with a message that starts with `date` and nothing is saved. With the future one, the payment counts in `paid` and `balance` immediately (D10 of 6.1.3)

> Decision D10.
>
> **Change by issue #114** (see the correction at the end of this file): `2020-01-31` (before the loan) no longer responds `201` but `409` `DEBT_PAYMENT_BEFORE_LOAN` (CA-RF37-43). The other rows do not change. It also replaces the sentence of D10 (a) that says «a payment before the first loan is accepted».

### CA-RF37-12 — Optional description

- **Given** the base scenario
- **When** `description` is «  Cuota de noviembre  » or 200 characters long; and separately `null`, empty, only spaces, a number or 201 characters long
- **Then** the first two respond `201` (the first is saved as «Cuota de noviembre»); the others `400` with a message that starts with `description` and nothing is saved

### CA-RF37-13 — What the server sets is not sent, and without a session there is no payment

- **Given** the base payment
- **When** `paymentMethod`, `type`, `flowType`, `categoryId`, `debtId`, `userId`, `settled` or an unknown field is added to it; and separately it is sent without a session or with an invalid one
- **Then** each extra field responds `400` and the missing session `401`; nothing is saved

> Decision D3.

### CA-RF37-14 — Payments are made only toward the user's own debts

- **Given** a debt of B with its loan, and A's base debt
- **When** A sends the base payment to B's debt, to a debt id that does not exist, and to `abc`
- **Then** the first two respond `404` with `code` `DEBT_NOT_FOUND` and message «Deuda no encontrada» (not `403`); `abc` responds `400`; nothing is saved and B's debt does not change (neither its `settled` nor its figures)

> Decision D7.

### CA-RF37-15 — «Today» is the client's day

- **Given** a debt of A with `RATE` `0,02` and a loan of 1000000 dated 2026-01-10, and the instant 2026-02-10T03:00:00Z
- **When** A registers a payment of 1020000 dated `2026-02-10`, without a header and with `X-Time-Zone: America/Bogota` (each time on the debt in its initial state); and with `Zona/Invalida`
- **Then** without a header «today» is February 10: `201` with `interest` 20000, `balance` 0 and `settled` `true`; in Bogotá «today» is the 9th: the interest is 0 and the payment would exceed the balance, so it responds `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`; the invalid zone responds `400` with `code` `VALIDATION_ERROR` and saves nothing

> Decisions D8 and D9.

### CA-RF37-16 — The registration is not duplicated (idempotency)

- **Given** the base payment sent with an `Idempotency-Key`
- **When** it is repeated with the same key and body; with the same key and another amount; and, with `IDEMPOTENCY_REQUIRED=true`, without a header
- **Then** the repetition returns the same response with `Idempotent-Replayed: true` and there is still a single payment (the balance is 400.000); another body → `422`; no header → `400`

### CA-RF37-17 — If saving fails, nothing is changed

- **Given** that saving the payment transaction fails
- **When** A registers the base payment
- **Then** it responds `500` (with `code` `INTERNAL_ERROR`) and the debt and its transactions stay as they were

### CA-RF37-18 — If marking the debt as settled fails, the payment does not stay

- **Given** the base scenario and that updating the debt (marking it `settled`) fails
- **When** A registers a payment of 500000
- **Then** it responds `500`, the payment does not remain (the transaction is undone) and the debt keeps `settled` `false` and its balance of 500.000

> Decision D12.

### CA-RF37-19 — Two simultaneous payments do not together exceed the balance

- **Given** the base scenario (balance 500.000)
- **When** A sends two payments of 300000 at the same time (with different idempotency keys)
- **Then** one responds `201` and the other `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`, in any order of arrival; a single payment remains and the balance is 200.000

> Decision D2 and the per-debt row of `DebtsService`.

### CA-RF37-20 — A payment and the deletion of the only loan, at the same time

- **Given** a debt of A with a single loan and no payments
- **When** at the same time a payment is registered and that loan is deleted (in any order of arrival)
- **Then** either the payment responds `201` and the deletion `409` `DEBT_HAS_PAYMENTS` (debt, loan and payment remain), or the deletion responds `204` and the payment `404` `DEBT_NOT_FOUND` (nothing remains); a payment without a debt never remains

### CA-RF37-21 — The payment is not touched from `/transactions`

- **Given** the base payment registered
- **When** A lists `GET /transactions` and then tries `PATCH` and `DELETE` on `/transactions/<payment.id>`
- **Then** the listing carries it with `flowType` `DEBT_PAYMENT` and `type` `EXPENSE`; both respond `409` with `code` `TRANSACTION_OWNED_BY_OTHER_MODULE` and nothing changes

### CA-RF37-22 — Deleting a payment

- **Given** the base debt with the base payment registered
- **When** A calls `DELETE /debts/:debtId/payments/:paymentId`, and repeats the request
- **Then** the first responds `204` and the payment transaction no longer exists; `GET /debts` goes back to `paid` 0 and `balance` 500000, and November's `debtPayments` and `balance` go back to their previous value; the repetition responds `404` with `code` `DEBT_PAYMENT_NOT_FOUND`

> Decision D4.

### CA-RF37-23 — Deleting the payment that settled the debt reopens it

- **Given** a debt settled by a payment of 500000 (CA-RF37-06), and another debt with two payments that leave it settled (one of 499999,99 and another of 0,01)
- **When** A deletes the 500000 payment of the first, and the 0,01 one of the second
- **Then** the first responds `204`, is left `settled` `false` and with `balance` 500000; the second responds `204` and **stays** `settled` `true` (its remaining balance, 0,01, is less than 0,5)

> Decisions D1 and D4.

### CA-RF37-24 — A debt is not reopened if there is already another active one with that person

- **Given** a settled debt of A with «Juan Pérez» (with its payment) and, afterwards, another active debt of A with «juan pérez» (6.1.2 D6)
- **When** A deletes the payment of the settled one
- **Then** it responds `409` with `code` `DEBT_ALREADY_ACTIVE` and `action` «Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda»; the payment remains and the settled one stays `settled`

> Decision D4.

### CA-RF37-25 — Deleting: other users' data, nonexistent or invalid

- **Given** a debt of A with a loan and a payment, another debt of A with a loan and a payment, an ordinary expense of A and a debt of B with its loan and its payment
- **When** A tries to delete: B's payment on B's debt; B's payment under one of A's debts; on a nonexistent debt; under the first debt, the payment of the second; the id of a loan; the id of the ordinary expense; with ids `abc`; and it is tried without a session
- **Then** another user's or nonexistent debt → `404` `DEBT_NOT_FOUND`; what is not a payment of that debt → `404` `DEBT_PAYMENT_NOT_FOUND` «Abono no encontrado»; invalid ids → `400`; without a session → `401`. Nothing is deleted

> Decision D7.

### CA-RF37-26 — If reopening the debt fails, the payment is not lost

- **Given** a debt settled by its payment and that updating the debt (reopening it) fails
- **When** A deletes that payment
- **Then** it responds `500` and the payment and the debt (`settled` `true`) stay as they were

> Decision D12.

### CA-RF37-27 — The endpoints are documented

- **Given** the Swagger documentation
- **When** it is generated and `src/common/swagger.spec.ts` reviews it
- **Then** the three endpoints meet the rules of section 7 of `CLAUDE.md`: tag `debts`, summary, detailed description (how the balance is calculated, the settled tolerance, the effects on the balance and that there is no editing), success and error responses (including `404` and `409` with the new codes), examples in each field, `Idempotency-Key` header on the `POST` and `X-Time-Zone` on the `POST` and the `DELETE`

### CA-RF37-28 — The new codes and the `action` of `DEBT_HAS_PAYMENTS`

- **Given** the error catalog
- **When** each of these errors is triggered
- **Then** the response carries `code` and `action` as follows: `DEBT_PAYMENT_NOT_FOUND` (404; «Actualiza la lista: puede que ya se haya eliminado»), `DEBT_PAYMENT_EXCEEDS_BALANCE` (409), `DEBT_SETTLED` (409), `DEBT_ALREADY_ACTIVE` (409) with the texts of D2 and D4, and `DEBT_HAS_PAYMENTS` with «Elimina primero sus abonos»; the general Swagger description mentions them

> Decision D6. It changes CA-ERR-04 (the `DEBT_HAS_PAYMENTS` row is no longer «—» and the catalog gains four rows), CA-ERR-11 and CA-ERR-12.

### CA-RF34-39 — A loan cannot be deleted from a debt with payments

- **Given** a debt of A with two loans ($500.000 and $200.000) and a payment of $100.000
- **When** A deletes either of the two loans
- **Then** it responds `409` with `code` `DEBT_HAS_PAYMENTS` and `action` «Elimina primero sus abonos»; nothing is deleted; after deleting the payment, the same deletion responds `204`

> Decisions D5 and D6. **It changes** CA-RF34-29 (the message no longer says «el único préstamo»; today: «No puedes eliminar el único préstamo de una deuda con abonos») and the text of the `DEBT_HAS_PAYMENTS` row in CA-ERR-04. If the developer chooses D5 (b), this criterion is removed.

---

## RF-38 — Seeing what was paid on each debt

### CA-RF38-09 — Listing a debt's payments

- **Given** a debt of A with payments of 100000 (Nov 15), 50000 (Nov 20) and 30000 (Nov 20, registered after the previous one); another debt of A with its payment; a debt of B with its payment
- **When** A queries `GET /debts/<debt>/payments`
- **Then** it responds `200` with exactly the property `items`, with the three payments of that debt in this order: the 30000 one, the 50000 one and the 100000 one (most recent date first and, with the same date, the last registered first); each with exactly `id`, `amount`, `date` (`YYYY-MM-DD`), `description` and `createdAt`; without loans, without payments of other debts or of B

> Decision D11.

### CA-RF38-10 — Without payments, another user's or invalid debt, and without a session

- **Given** a debt of A without payments and a debt of B
- **When** A queries `GET /debts/<debt>/payments`, B's, a nonexistent one, `abc`, and it is queried without a session
- **Then** the first responds `200` with `{ "items": [] }`; B's and the nonexistent one `404` `DEBT_NOT_FOUND`; `abc` `400`; without a session `401`

> Decisions D7 and D11.

### CA-RF38-11 — `GET /debts` reflects the registered payments

- **Given** the three debts of CA-RF38-04, queried on April 10, 2026
- **When** A registers a payment of 550000 toward «Pedro» (balance 550.000) and queries `GET /debts`
- **Then** «Pedro» has `paid` 700000, `balance` 0 and `settled` `true`; `totalOwed` goes from 2.120.000 to 1.570.000 (only Ana remains); Ana's and Zoe's debts do not change

> Decisions D1 and D2. Figures from CA-RF38-04 (not checked against the promoter's spreadsheet).

---

## Criteria index of package 6.2.1

- **RF-37:** CA-RF37-01 to CA-RF37-28.
- **RF-34:** CA-RF34-39 (depends on D5).
- **RF-38:** CA-RF38-09 to CA-RF38-11.
- **Total:** 32 criteria.
- **Approved criteria that change if the recommendations are approved:** CA-RF34-29 and CA-ERR-04 (D5, D6); CA-ERR-11 and CA-ERR-12 (new codes).

---

## Reinforcement of 6.2.1

> Added in reinforcement (Stryker on `debts.service.ts`). **Pending approval** by the developer. They do not change approved criteria: they clarify what D1, D2 and CA-RF38-09 already said.

### CA-RF37-29 — Exact boundaries of the half-peso tolerance

- **Given** the base debt (no interest, loan of 500000, balance 500.000)
- **When** A registers a payment of 499999,5 (exactly 0,5 remains) and, on the debt in its initial state, another of 500000,5 (it would be exactly −0,5)
- **Then** the first responds `201` with `balance` 0,5 and the debt **stays active** (`settled` `false`); the second responds `201` with `balance` −0,5 and `debt.settled` `true` (the stored debt is left `settled` `true`)

> Decision D1: `s ≥ 0,5` stays active; `s = −0,5` is settled and only `s < −0,5` is rejected.
>
> **Change by proposal A (2026-12-06):** the second case used to expect `409` `DEBT_PAYMENT_EXCEEDS_BALANCE` and nothing saved (boundary `s ≤ −0,5`); now exactly −0,5 is accepted and settles (see D1 of 6.2.4). The first case does not change.

### CA-RF37-30 — «Already settled» by the stored state or by the balance

- **Given** a debt with `settled` `true` but with an outstanding balance of 500.000 (saved that way in the database), and another with `settled` `false` but balance 0 (loan and payment of 500000 saved that way)
- **When** A registers a payment of 100 toward each
- **Then** both respond `409` `DEBT_SETTLED` and nothing is saved

> Decision D2: «if the debt is already settled (`settled` `true`) or its current balance is less than 0,5».

### CA-RF37-31 — The `settled` writes only touch the payment's debt

- **Given** two debts of A and the payment of the second
- **When** a payment settles the second; and, separately, the payment that had settled the second and reopens it is deleted; and, separately, the deletion of that payment fails after reopening it
- **Then** the first debt keeps its `settled` in the three cases; in the last one the second goes back to `settled` `true`, the payment remains and it responds `500`; if instead the debt was not settled and the deletion fails, it responds `500` and the debt does not change

> Decision D12 (compensation).

### CA-RF38-12 — Order of ties in the listings

- **Given** three payments (and, separately, three loans) of the same date on a debt: two with the same registration time and one registered earlier but with a time later than the others
- **When** A queries `GET /debts/<debt>/payments` and `GET /debts` (`loans`)
- **Then** they come out by most recent registration time first and, with the same time, the one with the larger id first

> Decisions D11 and 6.1.2 D7 (CA-RF38-09).

### Reinforcement index

- **RF-37:** CA-RF37-29 to CA-RF37-31. **RF-38:** CA-RF38-12. Total: 4 criteria.

---

## Package 6.2.4 — Correction of 6.2.1: the half-peso boundary and the loan / payment race (RF-37, RF-34, RF-35)

Status: **Approved** by the developer on 2026-12-04, with the option recommended in D1 to D4, the nuance of the millionth in D1 and the counterproposal of CA-RF35-08 (without `DEBT_ALREADY_ACTIVE`).

> **Change by proposal A (2026-12-06), approved by the developer («apply it»):** the lower boundary of D1 goes from «`s ≤ −0,5` is rejected» to «`s < −0,5` is rejected» (and `s = −0,5` is settled). Criteria that change: **CA-RF37-33** (rewritten: exactly −0,50 is accepted and settles), **CA-RF37-29** of 6.2.1 (its second case, 500000,5, becomes `201` settled). **New criteria:** CA-RF37-38 (the rejection starts at the first value below −0,5), CA-RF37-39 (rounding edge with interest by rate), CA-RF37-40 (`GET /debts`) and CA-RF37-41 (reopening from −0,50). Criteria with no change of result, with a note: CA-RF37-34 (all its rows hold the same), CA-RF37-36 (now a settled debt may have a balance in [−0,5; 0,5)). Decision D1 of 6.2.1 and its D2 text keep the corresponding note. The Swagger texts of the payment (`debts.controller.ts`, `register-payment.dto.ts`: «−0,5 o menos») change to say «menos de −0,5»; no test requires those texts (`debts-swagger.spec.ts` only asks that they mention «medio peso» or «0,5»), so no Swagger tests are touched. **Production texts that remain outdated** (for the implementer): `src/common/swagger.ts` line 82 («−0,5 o menos», «menor que medio peso en valor absoluto»); `src/debts/dto/debt-response.dto.ts` line 34 («en valor absoluto», false with s = −0,5); `src/debts/debts.controller.ts` ~156 and ~176-178; `src/debts/dto/register-payment.dto.ts` line 16.

### Scope

Correction (`fix:`) of two real failures of package 6.2.1, found when reviewing it; the approved criteria did not catch either.

1. **Half-peso boundary with floating point.** D1 of 6.2.1 dictates: after paying, with remaining balance `s`, `−0,5 < s < 0,5` settles the debt, `s ≥ 0,5` leaves it active, `s ≤ −0,5` rejects the payment (`DEBT_PAYMENT_EXCEEDS_BALANCE`), and paying toward an already settled debt is `DEBT_SETTLED`. The balance is calculated in floating point (`borrowed + interest − paid`) and compared with 0,5 as is: with amounts in cents that give a balance of 0,50, floating-point noise leaves it a hair below (`0,7 − 0,2` gives `0,49999999999999994`) and the debt is settled by mistake; a balance of −0,50 may end up a hair above −0,5 and a payment that overshoots is accepted. The 6.2.1 criteria only used values that are exact in binary (499999,5), which is why they did not see it.
2. **Race between a loan and the payment that settles the debt.** Registering a loan looks up the creditor's active debt **before** entering that debt's row. If between the lookup and its turn a payment settles the debt, the loan is saved on a `settled` debt and it ends up `settled: true` with a positive balance, against D6 of 6.1.2 («a settled debt does not receive loans»).

Out of scope: changes to the contract, routes, error codes, texts or Swagger (nothing the client sees changes except the incorrect results of these cases); MongoDB transactions for several instances (a limit already noted in 6.1.2 and D12 of 6.2.1).

### Sources

- 6.2.1: D1 (half-peso tolerance, the balance is not rounded), D2 (`DEBT_PAYMENT_EXCEEDS_BALANCE`, `DEBT_SETTLED`), D4 (deleting a payment reopens the debt if the remaining balance is `≥ 0,5`), D12; CA-RF37-04 to 09, 19, 20, 23, 29 and 30.
- 6.1.2: D4 (the loan is added to the creditor's **active** debt), D6 (a settled debt does not receive amounts: another is created), D5 (a single interest per debt), CA-RF35-04, CA-RF35-05, CA-RF34-35.
- RNF-11: the backend calculates with full precision and only rounds when presenting.

### Decisions (to approve)

> **D1 — What «balance of exactly 0,50» means with floating point.** The balance is calculated with floating-point numbers: sums and subtractions of values with cents, or with interest by rate, leave noise that grows with the magnitude of the amounts (for example `0,7 − 0,2` gives a hair less than 0,5). It must be decided what the balance is compared with ±0,5.
> - (a) **Recommended:** the balance is rounded to **millionths of a peso (6 decimals)** **only to decide** (settled / active / excess / already settled / reopen on delete). What is returned and shown **does not change**: `balance`, `borrowed`, `interest` and `paid` in the responses remain the unrounded numbers (RNF-11); the tolerance is for deciding, not for presentation. Why 6 decimals and not cents: balances with interest by rate have more than two decimals (T7: 348.332,985) and D1 of 6.2.1 already fixes that 0,495 settles and 0,505 does not; rounding to cents would take 0,495 to 0,50 and leave it active.
> - (b) Compare with an epsilon (`|s − 0,5| < 1e-9`): the same effect with one more arbitrary number, and the noise grows with the magnitude, so it stops working sooner than (a).
> - (c) Exact decimal arithmetic (decimal library or integer cents): it solves the noise at the root, but it forces deciding the rounding of interest by rate (RNF-11 asks for full precision) and adds a dependency: another package.
>
> **Explicit rule of (a), and nuance with respect to D1 of 6.2.1 (for the developer to see):** differences smaller than one millionth of a peso are treated as equal. With (a), a balance of 0,4999996 counts as 0,5 and the debt stays **active**; D1 of 6.2.1, read to the letter, would have settled it. **Retracted by proposal A (2026-12-06):** the approved version also said that a balance of −0,4999996 «counts as −0,5 and the payment is **rejected**»; this is no longer so: a balance of that order is **accepted** (see the decision window below). Besides, that example was badly written: −0,4999996 is above −0,5. In practice it only changes balances with interest by rate that fall within less than a millionth of the boundary; the boundary values of 6.2.1 (0,495, 0,505, exactly 0,5) do not change.
>
> **Known limit of (a):** floating-point noise grows with the magnitude of the amounts. Up to about a thousand million pesos it is of the order of 1e-7 and the millionth absorbs it; with amounts of the order of 1e10 or more it exceeds the millionth and the half-peso boundary may be decided wrongly (an independent review measured that at 1e10 it already fails in about 14 % of the combinations tried). The maximum allowed is 999.999.999.999: the criteria only guarantee up to a thousand million (CA-RF37-32 and 33 test it with 999.999.999,70). It is the limit of the data type, not of the rule.
>
> **Change by proposal A (2026-12-06) — lower boundary.** The rule that decides, with `s` the resulting balance already rounded to millionths (only to decide): `s < −0,5` → rejected with `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`; `−0,5 ≤ s < 0,5` → the debt is **settled** (including exactly `s = −0,5`); `s ≥ 0,5` → it stays active; paying toward a debt with `settled` `true` or with a current balance below 0,5 → `409` `DEBT_SETTLED`; when deleting a payment it is reopened if the remaining balance is `≥ 0,5` (no change). What is returned (`balance`, etc.) remains unrounded.
>
> **Why.** The client only sends payments in whole pesos. With the boundary `s ≤ −0,5`, a debt with a balance of exactly `x,5` (e.g. 100,5) could not be finished paying: the whole-peso payment that leaves it at −0,5 was rejected, and the next smaller whole one left it active with 0,5. With rule A, every debt with a balance of `x,5` is closed with whole pesos. The tolerance is symmetric only downward: the debt is considered paid up to half a peso too much (−0,5 included), but overshooting by more than half a peso is not accepted. On the other side nothing changes: with a remaining balance of exactly 0,5 the debt stays active.
>
> **Decision window, defined with `Math.round`.** Let `r = Math.round(s × 1.000.000)`, the resulting balance in millionths of a peso (`Math.round` takes .5 toward +∞). The payment is **accepted** if `r ≥ −500000` and **rejected** (`DEBT_PAYMENT_EXCEEDS_BALANCE`) if `r ≤ −500001`; the debt is **settled** if `r ≤ 499999` and **active** if `r ≥ 500000`. Said in pesos: on the lower side a balance down to −0,5000005 inclusive is accepted (−0,5000004 is accepted; −0,5000006 is rejected) and, on the upper side, a balance of 0,4999994 settles and one of 0,4999995 or more leaves it active (0,4999996 leaves it active). Balances exactly on one of those half-millionths are not tested (floating point decides).
>
> **Effect on floating point.** The values that give exactly −0,50 in cents may come out of floating point as −0,4999999999999998 (currently accepted by chance) or as −0,5000000000000001 (currently rejected). With rule A both must give `201` and settled; rounding to millionths to decide is enough. A `s < −0,5` comparison without rounding would wrongly reject the negative-noise rows (CA-RF37-33, «trap» rows). With payments in cents the noise never crosses −0,51 (one cent away), so there is no rejection row «that is accepted today» with cents: the rows of CA-RF37-38 are non-regression. The rounding edge is tested with real API values using interest by rate (CA-RF37-39). Change due to the millionth: a balance of −0,5000004 counts as −0,5 and is **accepted** (it used to be rejected).

> **D2 — What happens with a loan that arrives while a payment settles the debt (race).** Currently the loan, with the active debt already read, enters after the payment and ends up on a settled debt. Principle common to all options: the result must be that of **some one-after-another execution**, and never a `settled` debt with a positive balance.
> - (a) **Recommended:** on entering its turn, the loan checks that the debt is still active. If it is already settled, it is treated like the loan to a creditor without an active debt (6.1.2 D6): it **opens a new debt** (with the interest the loan indicates, or no interest if it indicates none), responds `201` with `debtCreated` `true` and the new debt in `debt`. The settled one stays as history. Both movements are registered and the responses are consistent with the final state. If, instead, the loan enters **before** the payment, it is added to the debt and the payment is decided with the balance that includes that loan (it may no longer settle it, or settle it if it covers it).
> - (b) Reject the loan with `409` (new code, e.g. `DEBT_SETTLED`): honest, but the user loses a real loan they just received and must retry.
> - (c) Reopen the settled debt (`settled` `false`) and add the loan to it: it contradicts D6 of 6.1.2 (a single debt per person would mix what was already paid with the new).
>
> How it is tested (not part of the criterion): the crossing pattern of CA-RF37-19 and 20 (`cross`). For the order «the payment settles first»: the **payment** is the request that stops right before marking the debt `settled` (update operation on the debts) and the **loan** is then launched: it reads the still-active debt and is left waiting for its turn in the row; when the payment is released, it settles and the loan enters with a debt that is no longer active. For the order «the loan enters first»: the **loan** stops right before saving its transaction and the **payment** is launched, which waits for its turn.

> **D3 — Different interest in that race.** Currently a loan with an interest different from the debt's receives `409` `DEBT_INTEREST_MISMATCH` **before** entering the row, comparing against the debt as it read it. In the race of D2, if the payment settles before its turn, in a serial execution (first the payment, then the loan) that same loan would have opened a new debt with its own interest.
> - (a) **Recommended:** the interest is compared with the debt as it is **at the loan's turn**: if it is already settled there is nothing to compare (new debt with the loan's interest); if it is still active, the usual comparison (CA-RF36-14). That way the result matches some serial execution.
> - (b) Leave the `409` as it is: in series (first the payment, then the loan) that loan would have gone in with `201`, so the `409` is not the result of any serial execution and breaks the principle of D2; it is only defended as conservative. CA-RF35-09 is removed. Not recommended.

> **D4 — Scope of the criteria and what does not change.** (a) **Recommended:** no approved criterion of 6.2.1 changes: CA-RF37-04 to 09, 29 and 30 (and CA-RF37-23) still hold as they are with the same values; the new criteria only add the cases that the comparison with 0,5 decided wrongly. The «already passes» rows of the tables below are non-regression tests of the values that floating point does represent well. No separate criterion is added for the exact binary values of 6.2.1 (CA-RF37-29 and 07 already cover them). (b) Rewrite CA-RF37-29 with cents: it loses the proof that 499999,5 keeps working.

### Base scenario

That of 6.2.1: user A with a session, «today» is 2026-11-27 (UTC, no `X-Time-Zone`), «Nothing is saved» means no new transactions nor changes to existing ones nor to the debt (including `settled`). Each case starts from **its own debt without interest** of «Juan Pérez» with the indicated loan, dated 2026-11-10, and the payments dated `2026-11-15`, unless stated otherwise. The balances in the responses are compared with `toBeCloseTo(value, 6)`; each row indicates the resulting balance.

---

## RF-37 — The half-peso boundary in cents

### CA-RF37-32 — A remaining balance of exactly 0,50 leaves the debt active

- **Given** a debt of A with each of these loans (no interest unless indicated), to which the payment indicated by the row is registered

  | Loan | Payment(s) | Balance | Currently |
  |---|---|---|---|
  | 0,70 | 0,20 | 0,50 | fails |
  | 22.294,26 | 3.505,40 and then 18.788,36 | 0,50 | fails |
  | 15.290,13 with `FIXED_AMOUNT` of 957,82 | 16.247,45 | 0,50 | fails |
  | 1.700,70 | 1.700,20 | 0,50 | already passes |
  | 1.000.000,70 | 1.000.000,20 | 0,50 | already passes |
  | 999.999.999,70 | 999.999.999,20 | 0,50 | already passes (limit of D1) |
  | 999.999.999,70 | 500.000.000,10 and then 499.999.999,10 | 0,50 | already passes (limit of D1) |

- **When** A registers that payment (in the second row, the two payments in order; the debt is left in the state of the row after the last one)
- **Then** it responds `201` with `balance` 0,5 and `debt.settled` `false`; the stored debt keeps `settled` `false`; `GET /debts` carries `balance` 0,5 and the debt counts in `totalOwed` (0,5)

> Decision D1. The «fails» rows are failure 1 of the scope; the «already passes» ones prevent the fix from breaking the values that floating point represented well.

### CA-RF37-33 — A payment that would leave the balance at exactly −0,50 is accepted and settles the debt

> **Change by proposal A (2026-12-06):** before, this criterion said «A payment that would leave the balance at −0,50 is rejected» (`409` `DEBT_PAYMENT_EXCEEDS_BALANCE`). Now it is accepted: `s = −0,5` is settled and only `s < −0,5` is rejected (CA-RF37-38). The same value rows are kept; the result changes and the floating-point noise «trap» rows are added.

- **Given** a debt of A with each of these loans, to which the payment indicated by the row is registered

  | Loan | Payment | Balance that would remain | Floating point | Currently |
  |---|---|---|---|---|
  | 1,51 | 2,01 | −0,50 | −0,4999999999999998 | already passes (accepted by chance) |
  | 26.982,33 with `FIXED_AMOUNT` of 655,52 | 27.638,35 | −0,50 | −0,499999999996362 | already passes (accepted by chance) |
  | 999.999.999,70 | 80.015.430,24 and 31.147.764,80 (already registered), then 888.836.805,16 | −0,50 | −0,49999988079071045 | already passes (accepted by chance; limit of D1) |
  | 0,50 | 1,00 | −0,50 | −0,5 | fails (currently rejected) |
  | 1.000,20 | 1.000,70 | −0,50 | −0,5 | fails (currently rejected) |
  | 999.999.999,20 | 999.999.999,70 | −0,50 | −0,5 | fails (currently rejected; limit of D1) |
  | 0,57 | 1,07 | −0,50 | −0,5000000000000001 | fails (currently rejected; trap: `s < −0,5` without rounding is not enough) |
  | 0,60 | 1,10 | −0,50 | −0,5000000000000001 | fails (same) |
  | 1.023,63 | 1.024,13 | −0,50 | −0,5000000000001137 | fails (same) |

- **When** A registers that payment (in the third row, the first two payments are registered beforehand and are accepted)
- **Then** it responds `201` with `balance` −0,5 (`toBeCloseTo(-0.5, 6)`, unrounded) and `debt.settled` `true`; the stored debt is left `settled` `true` and the payment is saved (the debt's payment list carries it)

> Decision D1 (with the change by proposal A). All rows start from a prior balance of 0,50 or more (if it were less, the debt would already be settled and the response would be `DEBT_SETTLED`, CA-RF37-35). The «Floating point» columns are what `loan + interest − paid` gives in Node (verified on 2026-12-06).

### CA-RF37-34 — On each side of the boundary, with cents

- **Given** a debt of A with each of these loans, to which the payment indicated by the row is registered (each case on the debt in its initial state)

  | Loan | Payment | Balance | Result |
  |---|---|---|---|
  | 0,69 | 0,20 | 0,49 | `201`, `settled` `true` |
  | 0,71 | 0,20 | 0,51 | `201`, `settled` `false` |
  | 0,50 | 0,99 | −0,49 | `201`, `settled` `true` |
  | 0,50 | 1,01 | −0,51 | `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`, nothing is saved |

- **When** A registers each payment
- **Then** the result of the last column, with the `balance` of the third in the response when it is `201`

> Decision D1. Proposal A (2026-12-06): no change of result in any row; with rule A the last row is still the first whole-cent value that is rejected (−0,51), and exactly −0,50 is tested in CA-RF37-33.

### CA-RF37-35 — With a balance of exactly 0,50, the debt is not «already settled»

- **Given** a debt of A with a loan of 0,70 and a payment of 0,20 saved that way in the database with `settled` `false` (balance 0,50; it is the state that the payment of CA-RF37-32 must leave, and currently the API would leave it `settled` `true`, which is why it is seeded); and separately a debt of A with a loan of 0,69 and a payment of 0,20 saved that way in the database with `settled` `false` (balance 0,49)
- **When** A registers a payment of 0,10 toward the first and, separately, a payment of 0,10 toward the second
- **Then** the first's responds `201` with `balance` 0,4 and `debt.settled` `true`; the second's responds `409` with `code` `DEBT_SETTLED` and nothing is saved. And on the first in its initial state, a payment of 0,50 responds `201` with `balance` 0 and `settled` `true`

> Decisions D1 and D2 of 6.2.1: «already settled» is `settled` `true` or a current balance below 0,5. Currently the first case wrongly responds `409` `DEBT_SETTLED`.

### CA-RF37-36 — Deleting a payment: reopens with 0,50 remaining, not with less

- **Given** a debt of A with a loan of 0,70 and two payments (0,20 and then 0,50) that leave it settled (`settled` `true`, balance 0); and another of A with a loan of 0,69 and two payments saved that way in the database, of 0,20 and 0,49, with `settled` `true`
- **When** A deletes the 0,50 payment of the first and, separately, the 0,49 one of the second
- **Then** the first responds `204` and is left `settled` `false` with `balance` 0,5 (currently it is wrongly not reopened); the second responds `204` and **stays** `settled` `true` (the remaining balance, 0,49, is less than 0,5); and, on the first in its initial state, deleting the 0,20 payment responds `204` and the debt **stays** `settled` `true` (remaining balance 0,20)

> Decisions D1 and D4 of 6.2.1. Proposal A (2026-12-06): no row changes result. With rule A a settled debt may be left with a balance in [−0,5; 0,5) (e.g. exactly −0,5, CA-RF37-33); deleting a payment is decided the same way: it is reopened only if the remaining balance is `≥ 0,5`.

### CA-RF37-37 — What is returned is not rounded

- **Given** a debt of A with `RATE` `0,0123456789` (CA-RF36-05 allows it) and a loan of 1000 dated 2026-10-10, and «today» 2026-11-27 (one completed month: interest 12,3456789)
- **When** A registers a payment of 1000 dated `2026-11-15` and reads the response and `GET /debts`
- **Then** it responds `201` with `debt.settled` `false` and `balance` equal to 12,3456789 with a tolerance of 1e-9 (`toBeCloseTo(12.3456789, 9)`): the balance carries more than 6 decimals, so it is not rounded to millionths; `interest` is 12,3456789 with the same tolerance, `borrowed` 1000 and `paid` 1000; the same in `GET /debts`

> Decision D1: rounding to millionths is only used to decide; it changes no returned figure (RNF-11). It already holds currently; the criterion prevents the fix from changing the response. It does not fix the order of the floating-point operations.

### CA-RF37-38 — A payment that would leave the balance below −0,50 is rejected

> **Added by proposal A (2026-12-06).** It is the rejection that CA-RF37-33 used to cover, now starting from the first value below −0,5.

- **Given** a debt of A with each of these loans, to which the payment indicated by the row is attempted

  | Loan | Payment | Balance that would remain | Currently |
  |---|---|---|---|
  | 0,50 | 1,01 | −0,51 | already passes |
  | 1.000,20 | 1.000,71 | −0,51 | already passes |
  | 1.023,63 | 1.024,14 | −0,51 | already passes |
  | 999.999.999,20 | 999.999.999,71 | −0,51 | already passes (limit of D1) |
  | 500.000 | 500.001 | −1 | already passes |

- **When** A sends that payment
- **Then** it responds `409` with `code` `DEBT_PAYMENT_EXCEEDS_BALANCE` and the `action` of CA-RF37-08; nothing is saved and the debt stays active with its previous balance
- **And**, on a debt with a loan of 0,50 and a payment of 1,00 that left it at −0,50 (CA-RF37-33, settled), a new payment of 0,01 responds `409` `DEBT_SETTLED` and nothing is saved

> Decision D1 with the change by proposal A. With payments in cents there is no value below −0,5 that floating point leaves above (the noise is much smaller than a cent), which is why the rows «already pass»: they protect that the fix of CA-RF37-33 does not stop rejecting the payments that really overshoot. The last sentence fails currently because the 1,00 payment is rejected.

### CA-RF37-39 — The rounding-to-millionths edge, with interest by rate

> **Added by proposal A (2026-12-06), at the review's request.** It fixes the decision window of D1 with values the API can indeed produce (payments have 2 decimals, but the rate admits 10).

- **Given** a debt of A with `RATE` and a loan of 1000 dated 2026-10-10, and «today» 2026-11-27 (one completed month: the interest is 1000 × the rate), to which the payment indicated by the row is registered (dated `2026-11-15`)

  | Rate | Interest | Payment | Balance that would remain | Result | Currently |
  |---|---|---|---|---|---|
  | `0,0004999996` | 0,4999996 | 1001 | −0,5000004 | `201`, `settled` `true` (accepted) | fails (currently rejected) |
  | `0,0004999994` | 0,4999994 | 1001 | −0,5000006 | `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`, nothing is saved | already passes |
  | `0,0004999996` | 0,4999996 | 1000 | 0,4999996 | `201`, `settled` `false` (stays active) | fails (currently it settles) |
  | `0,0004999994` | 0,4999994 | 1000 | 0,4999994 | `201`, `settled` `true` | already passes |

- **When** A registers the payment
- **Then** the result of the indicated column; when it is `201`, the `balance` of the response is that of the column, unrounded (`toBeCloseTo(value, 6)`)

> Decision D1 (window with `Math.round`). Verified in Node with the service's calculation (`loan + interest − paid`): −0,5000003999999763 → r = −500000 (accepts); −0,5000006000000212 → r = −500001 (rejects); 0,49999960000002375 → r = 500000 (active); 0,4999993999999788 → r = 499999 (settled).

### CA-RF37-40 — `GET /debts` after a payment that leaves −0,50: settled, without adding to the total owed

> **Added by proposal A (2026-12-06), at the review's request.**

- **Given** a debt of A with a loan of 0,50 toward which A registers a payment of 1,00 (balance −0,50, CA-RF37-33)
- **When** A queries `GET /debts`
- **Then** the debt comes out with `settled` `true` and `balance` −0,5 (`toBeCloseTo(-0.5, 6)`, unrounded) and **does not add** to `totalOwed`, which is 0 (only positive balances add)

> Decision D1 with the change by proposal A. `totalOwed` already ignores negative balances; the criterion prevents the fix from changing it. It fails currently because the API rejects the 1,00 payment.

### CA-RF37-41 — Deleting the payment that left the debt at −0,50 reopens it with a balance of 0,50

> **Added by proposal A (2026-12-06), at the review's request.** It complements CA-RF37-36 (the reopening rule does not change: it is reopened if the remaining balance is ≥ 0,5).

- **Given** a debt of A with a loan of 0,50 and a payment of 1,00 that left it settled with a balance of −0,50: (a) registered through the API (CA-RF37-33) and (b) saved that way in the database with `settled` `true`
- **When** A deletes that payment
- **Then** it responds `204`, the debt is left `settled` `false` and `GET /debts` carries `balance` 0,5 (`toBeCloseTo(0.5, 6)`) and `totalOwed` 0,5

> Decision D4 of 6.2.1 with the change by proposal A. Case (b) already passes currently (non-regression); (a) fails currently because the API rejects the 1,00 payment.

---

## RF-35 — A loan and the payment that settles the debt, at the same time

Scenario: debt of A with «Juan Pérez», no interest, with a loan of 500.000 (date 2026-11-10) and no payments; the new loan is `{ "creditor": "Juan Pérez", "amount": 200000, "date": "2026-11-20" }` and the payment, `{ "amount": 500000, "date": "2026-11-25" }`. Both requests are launched at the same time, with different idempotency keys.

### CA-RF35-07 — The payment settles first and the loan had already read the active debt

- **Given** the scenario, and that the loan reaches the debt's row after the payment left it settled (the loan had already read the debt as active)
- **When** the payment of 500000 and the loan of 200000 are sent at the same time
- **Then** the payment responds `201` with `balance` 0 and `debt.settled` `true`; the loan responds `201` with `debtCreated` `true`, a `debt.id` **different** from the settled one and `debt.settled` `false`; two debts of «Juan Pérez» remain: the first `settled` `true` with `borrowed` 500000, `paid` 500000 and `balance` 0 and the second `settled` `false` with `borrowed` 200000 and `balance` 200000; the new loan is associated with the new debt and with no other; **no debt is left `settled` with a positive balance**; `totalOwed` is 200000
- **And** after that race, deleting the 500000 payment of the settled debt responds `409` with `code` `DEBT_ALREADY_ACTIVE` (there is another active debt with that person, CA-RF37-24): the payment remains and the settled debt stays `settled`
- **And**, on the debt in its initial state, if creating the transaction of the loan that opens the new debt fails (the payment's does get saved), the loan responds `500`, **the new debt does not remain** nor transactions without a debt, and the settled debt does not change (it stays `settled` `true`, with its payment and its loan of 500000)

> Decision D2 (a). Currently the loan is saved on the settled debt (`debtCreated` `false`) and the latter is left `settled` `true` with a balance of 200000. The part about the save failure relies on CA-RF34-36 to 38 (undoing the new debt); to trigger it, only the second transaction creation of the race must fail.

### CA-RF35-08 — The loan enters first and the payment is decided with it

- **Given** the scenario, and that the loan reaches the debt's row before the payment (the loan already read the active debt and is about to save its transaction when the payment arrives)
- **When** the loan of 200000 and the payment of 500000 are sent at the same time; and, separately, on the debt in its initial state, the loan and a payment of 700000
- **Then** in the first case the loan responds `201` with `debtCreated` `false` and the same `debt.id`, and the payment responds `201` with `balance` 200000 and `settled` `false`: a single, active debt, with `borrowed` 700000, `paid` 500000 and `balance` 200000; in the second case (the payment, without that loan, would have exceeded the balance) the loan responds `201` with `debtCreated` `false` and the payment responds `201` with `balance` 0 and `settled` `true`: a single debt, `settled` `true` with `borrowed` 700000 and `paid` 700000
- **And** in the second case, deleting the 700000 payment responds `204` and the debt is reopened (`settled` `false`, `balance` 700000), because there is no other active debt with that person

> Decision D2 (a). It is today's behavior; it is fixed so that the fix does not break it. The `DEBT_ALREADY_ACTIVE` of CA-RF35-07 does not apply here: there is no second debt (counterproposal to the review's finding, which asked for it in both).

### CA-RF35-09 — With another interest, the loan is compared with the debt as it is at its turn

> Decision D3 (a) approved.

- **Given** the scenario with a debt of `RATE` `0,02` and a loan of 500000 dated 2026-11-10 (with «today» 2026-11-27 no month has been completed: the interest is 0 and the balance is 500000), and a loan of 200000 that indicates `NO_INTEREST`
- **When** a payment of 500000 dated `2026-11-25` (which settles it: balance 0) and that loan are sent at the same time, so that the payment settles first (the loan had already read the active debt)
- **Then** the payment responds `201` with `settled` `true`; the loan responds `201` with `debtCreated` `true`: it opens a new `NO_INTEREST` debt with `interestValue` 0 and balance 200000, and the settled one does not change (`RATE` `0,02`, `settled` `true`, balance 0); and, on the debt in its initial state, that same loan sent **alone** (without a payment) still responds `409` `DEBT_INTEREST_MISMATCH` (CA-RF36-14)

> Decisions D2 and D3 (a).

### CA-RF35-10 — Two loans at the same time while a payment settles the debt

- **Given** the scenario (debt without interest of 500000), a payment of 500000 that settles the debt and is stopped right before marking it `settled`, and two loans to the same creditor: `{ "amount": 200000, "date": "2026-11-20" }` and `{ "amount": 200000, "date": "2026-11-21" }`
- **When** while the payment is stopped the two loans are launched at the same time (with different idempotency keys; both read the still-active debt) and then the payment is released
- **Then** the payment responds `201` with `settled` `true`; **both loans respond `201`**: one with `debtCreated` `true` (opens the new debt) and the other with `debtCreated` `false` and the **same** `debt.id` as the first, in any order between them; **neither responds `409`** `DEBT_CONCURRENT_REGISTRATION` because of this crossing (since the change of 2026-12-07 to CA-RF35-05, not even two colliding creations respond `409`, except for the last resort of CA-RF35-05: the one that collides is added to the created debt); two debts of «Juan Pérez» remain: the settled one (`settled` `true`, `borrowed` 500000, `paid` 500000, `balance` 0) and an active one with both loans (`borrowed` 400000, `balance` 400000); `totalOwed` is 400000; no transaction is left without a debt

> Decision D2 (a). In series (payment, loan, loan) the first loan opens the new debt and the second is added to it. Currently both are saved on the settled one. To test it, two requests must be launched while the first is stopped (the `cross` helper accepts a single `second`; the tester may extend it in `test/`).

---

## Criteria index of package 6.2.4

- **RF-37:** CA-RF37-32 to CA-RF37-41 (38 to 41 added by proposal A).
- **RF-35:** CA-RF35-07 to CA-RF35-10.
- **Total:** 14 criteria.
- **Approved criteria that change:** none (D4) until proposal A (2026-12-06), which changes CA-RF37-33 and CA-RF37-29 of 6.2.1 and adds CA-RF37-38 to CA-RF37-41; and the change of 2026-12-07 (option A), which rewrites CA-RF35-05 of 6.1.2 (the loan that collides when creating the debt is added to it instead of responding `409`). The total does not change: CA-RF35-05 belongs to 6.1.2.
- **Pending decision by the developer:** D1 to D4; the amount limit of D1 (guaranteed up to a thousand million) and the numbering (the race criteria go as `CA-RF35-xx`, «Add amounts to an existing loan», not as `CA-RF34-xx`).

---

## Package 6.2.3 — Debt and payment tests (RF-34 to RF-38)

Status: **Approved** by the developer on 2026-12-08, with D1 of 6.2.3 = (b) and D2 of 6.2.3 = (a).

### Scope

WBS criterion: «The tests reach the minimum coverage of the Quality Plan» (coverage ≥ 80 % in services; *mutation score* ≥ 75 % in the logic files). The module already has its tests (6.1.1 to 6.1.3, 6.2.1, 6.2.4); this package only closes the gaps that let real behaviors through. It does not repeat existing criteria nor add screen tests (the front end's are in the other repository).

### Starting measurement (2026-12-08, `develop` d981182)

Coverage from `npx vitest run src/debts --coverage` (450 tests, all pass), limited to `src/debts`:

| File | Statements | Branches | Functions | Lines | Uncovered |
|---|---|---|---|---|---|
| `debts.service.ts` | 100 % | 98,38 % | 100 % | 100 % | branch of line 121 (`interestValue ?? 0` when only `interestType` arrives): CA-RF36-22 |
| `debt-balance.ts` | 100 % | 100 % | 100 % | 100 % | — |
| `debts.controller.ts` | 100 % | 100 % | 100 % | 100 % | — |
| `debt.schema.ts` | 100 % | 87,5 % | 100 % | 100 % | line 37: decorator branch, no observable behavior |
| `dto/payment-response.dto.ts`, `dto/debt-response.dto.ts` | 100 % | 50 % | 100 % | 100 % | decorator metadata branches, no observable behavior |

All files exceed 80 %. Surviving mutants of `debts.service.ts` (Stryker of 2026-12-07, 95,0 %), handled below.

### Values from the promoter's spreadsheet

In `../docs` there are no spreadsheet values for debts: ADR-013 and ADR-014 name the Numbers sheet «Deudas», but with no figures; the only documented reference case is the cards one («Televisor», $1.254.700 in 12 installments at 29,21 % E.A.), which does not apply to debts (a debt's rate is simple monthly, D10 of 6.1.2). There are none in `criteria/` either. The 6.1.3 figures (including T6 and F3, which use 1.254.700 only as an amount) are still calculated by hand.

> Approved decision (2026-12-08): **(b)**. The package is closed with the 6.1.3 figures, which **are not checked against the promoter's spreadsheet**.
>
> **D1 of 6.2.3 — Check against the promoter's spreadsheet.** (a) **Recommended:** the developer shares one or two real cases from their «Deudas» sheet (loan with rate and with fixed amount, payments with date, query date and the balance the sheet gives) and they are added here as `GET /debts` criteria; if the sheet calculates differently (for example, compound interest or by days), that is a new decision about 6.1.3, not a test. (b) Close the package with the 6.1.3 figures and note that they are not checked.

### Discarded mutants (equivalent or not observable)

- **The error when creating the debt that is not an object** (`esClaveDuplicada` without `?.`): Mongoose never rejects with `null` or `undefined`, and even so both paths end in `500`. Equivalent; not pursued.
- **The loan's retry limit (5 versus 6, `<` versus `<=`):** it changes how many times it is retried internally, not the result: after the last attempt the same `409` `DEBT_CONCURRENT_REGISTRATION` is answered without saving anything (CA-RF35-05). Fixing the exact number would be testing an internal detail. Equivalent.
- **Never releasing the debt's row** (the cleanup condition forced to `false`, or the block emptied): the row stays in memory, but each task still waits for the previous one and the result of every request is the same. It only shows in memory consumption. Equivalent.
- **The creditor ordering of `GET /debts`:** CA-RF34-23 already covers it (it requires `Ana`, `pedro`, `Zoe`, in that order). The mutant that survives on that line is not the creditor one: it is the tie-break by id (`_id: -1` to `+1`), which is handled in CA-RF34-40.

On the other hand, **releasing the row while another task is waiting** (the condition forced to `true`, or `===` changed to `!==`) does change the result with three requests: CA-RF37-42.

### Base scenario

That of 6.2.1: user A with a session, «today» is 2026-11-27 (UTC, no `X-Time-Zone`), debt of «Juan Pérez» with a loan dated 2026-11-10. «Nothing is saved» means no new transactions nor changes to existing ones nor to the debt.

## RF-36 — Interest when adding a loan

### CA-RF36-21 — The same value with another interest type is rejected

- **Given** an active debt of A with «Juan Pérez» in `RATE` `0,02` and a loan; and, in a separate case, an active debt of A with «Juan Pérez» in `FIXED_AMOUNT` `1` and a loan
- **When** A registers a loan to «Juan Pérez» with `FIXED_AMOUNT` `0,02` (first case) or with `RATE` `1` (second case)
- **Then** each responds `409` `DEBT_INTEREST_MISMATCH` with the message «Ya tienes una deuda activa con esa persona con otro interés: no indiques el interés o envía el mismo» (contract of 6.1.2, line 290 of this file) and nothing is saved: the debt keeps its type, its value and its single loan. Both bodies are valid: sent to a person without a debt, they respond `201`

> It clarifies CA-RF36-14 (D5 of 6.1.2: a debt has a single interest, type and value): the approved cases always changed the value, so it was never checked that the type is also compared. All the adding paths (the direct one, the collision when creating of CA-RF35-05 and the race of CA-RF35-09) go through the same comparison; the direct addition is enough.

### CA-RF36-22 — Only `interestType` `NO_INTEREST` on a debt without interest is added

- **Given** an active debt of A with «Juan Pérez», `NO_INTEREST` and `interestValue` `0`, with a loan
- **When** A registers a loan to «Juan Pérez» with `"interestType": "NO_INTEREST"` and without `interestValue`
- **Then** it responds `201` with `debtCreated` `false` and the same `debt.id`; the debt stays at `NO_INTEREST` `0` and has two loans

> It clarifies CA-RF36-13: the omitted value counts as 0 (D5 of 6.1.2, as already happens with only `interestValue` `0`).

## RF-37 — Consecutive writes on the same debt

### CA-RF37-42 — Three consecutive payments to the same debt are handled one at a time

- **Given** the base debt without interest with a loan of 500000 (balance 500.000)
- **When** A sends, each with its own `Idempotency-Key` (the second and the third have the same body), a payment of 100000; while it is being handled, another of 300000; and when the first has already responded and the second is still being handled, a third of 300000
- **Then** the first responds `201` with `balance` 400000, the second `201` with `balance` 100000 and the third `409` `DEBT_PAYMENT_EXCEEDS_BALANCE` without saving anything; the debt stays active with two payments (400000 paid) and `GET /debts` shows `balance` 100000

What makes the case deterministic (part of the criterion):

- the first payment stops at the saving of its transaction and the second is then launched; the first is only released when the second is already waiting in the debt's row (without database operations);
- the second's stop is armed from the start but catches only the **second** transaction creation (its own), not the first's: arming it after the first responds would not be deterministic, because the second's turn starts when the first's service finishes, before its response reaches the client;
- the third is launched **after** the first responded;
- it stops the second at the saving of its transaction, **after** it read the balance;
- the test checks that this stop took place (the second was stopped at that point when the third was launched); if it did not, the test fails instead of passing without crossing the requests.

> It clarifies CA-RF37-19 (D12 of 6.2.1: writes on the same debt go in a row): with two requests it was already tested; with a third that arrives when the first has finished, it must still wait for the second. The `cross` helper stops a single request at its first operation, so the harness is extended in `test/debts/`.

## RF-34 — Order of the debts

### CA-RF34-40 — Two debts of the same creditor registered at the same time

- **Given** two debts of A with «Ana» with the same registration time (`createdAt`), seeded that way in the database: first the active one and then the settled one, which has the larger id
- **When** A queries `GET /debts`
- **Then** the settled one (larger id) comes out first and then the active one, the reverse of the order in which they were seeded

> Approved decision (2026-12-08): **(a)**. With the same creditor and registration time, the debt with the larger id first.
>
> **D2 of 6.2.3 — Tie-break of debts with the same creditor and time.** CA-RF34-23 (D7 of 6.1.2) only says «with the same name, the most recently created first»; it does not say what happens with the same time. (a) **Recommended:** the larger id first, the same rule that CA-RF38-12 approved for loans and payments (the id grows with the creation order). (b) Do not fix it: it is almost impossible outside seeded data (two debts of the same creditor in the same millisecond) and the mutant is left as not relevant; this criterion is removed.

## Criteria index of package 6.2.3

- **RF-36:** CA-RF36-21 and CA-RF36-22.
- **RF-37:** CA-RF37-42.
- **RF-34:** CA-RF34-40 (D2 of 6.2.3 (a)).
- **Total:** 4 criteria.
- **Approved criteria that change:** none; all four clarify approved criteria (CA-RF36-13, CA-RF36-14, CA-RF37-19, CA-RF34-23).
- **Decisions:** D1 of 6.2.3 (b) and D2 of 6.2.3 (a), approved on 2026-12-08.
- **Tests:** `src/debts/debts-reinforcement.integration.spec.ts`.

---

## Correction of 6.2.1 — A payment cannot be dated before the oldest loan (RF-37, issue #114)

Status: **Approved** by the developer on 2026-12-24, with option (a), the recommended one, in D1 to D3 (including the change to the CA-RF37-11 test).

### Scope

Today `POST /debts/:debtId/payments` accepts a payment dated before the loan it pays (D10 (a) of 6.2.1).

**Approved rule:** a payment whose `date` is earlier than the `date` of the **oldest loan** of that debt is rejected with `409` `DEBT_PAYMENT_BEFORE_LOAN`. The same day is allowed. The oldest loan is the one with the earliest `date`, whatever the order in which the loans were registered. Payments already saved with an earlier date are left as they are: they are listed, they count in the figures and they can be deleted as always.

Out of scope: migrating or flagging the payments already saved; the balance calculation (`calculateDebtBalance` does not change); loans.

**Deleting or editing loans needs no new criterion:** a loan of a debt with payments cannot be deleted (CA-RF34-39) and a loan cannot be edited or deleted from `/transactions` (CA-RF34-26, `TRANSACTION_OWNED_BY_OTHER_MODULE`), so neither can leave a payment before every loan. Only the simultaneous case is added (CA-RF37-50).

### Base scenario

That of 6.2.1: user A with a session, «today» is 2026-11-27 (UTC, no `X-Time-Zone`), debt of «Juan Pérez», `NO_INTEREST`, with a loan of $500.000 dated 2026-11-10. «Nothing is saved» means no new transactions nor changes to existing ones nor to the debt (including `settled`).

### Decisions (approved: (a) in the three)

> **D1 — Which error wins when several apply.**
> - (a) **Recommended:** body and ids (`400`) → `DEBT_NOT_FOUND` (404) → `DEBT_SETTLED` → `DEBT_PAYMENT_BEFORE_LOAN` → `DEBT_PAYMENT_EXCEEDS_BALANCE`. A settled debt takes no payment whatever the date, so fixing the date would not help. With a wrong date, the date is fixed first and then the amount is checked.
> - (b) Date before settled: the user corrects the date only to be told that the debt takes no payments.
> - (c) Excess before date: the user lowers the amount and is then rejected for the date.

> **D2 — `message`.** (a) **Recommended:** «La fecha del abono es anterior a la del préstamo más antiguo de la deuda». (b) Include the date of that loan in the text: more helpful, but every other `message` of the module is fixed.

> **D3 — `action`.** (a) **Recommended:** «Elige la fecha del préstamo más antiguo o una posterior». (b) No `action`: the front end shows only `message`.

---

### CA-RF37-43 — The day before the loan is rejected

- **Given** the base scenario
- **When** A registers a payment of 100000 dated `2026-11-09` and, separately, one dated `2020-01-31`
- **Then** both respond `409` with exactly `statusCode` 409, `error` «Conflict», `message` (D2), `code` `DEBT_PAYMENT_BEFORE_LOAN` and `action` (D3); nothing is saved

> Decisions D2 and D3. **It changes** CA-RF37-11 (`2020-01-31` no longer responds `201`).

### CA-RF37-44 — The same day as the loan is accepted

- **Given** the base scenario
- **When** A registers a payment of 100000 dated `2026-11-10`; and, on the debt in its initial state, one of 500000 dated `2026-11-10`
- **Then** the first responds `201` with `paid` 100000, `balance` 400000 and `settled` `false`; the second `201` with `balance` 0 and `settled` `true`

### CA-RF37-45 — With several loans, the oldest date rules

- **Given** a debt of A with three loans, registered in this order: $200.000 dated 2026-11-05, $300.000 dated 2026-11-01 and $100.000 dated 2026-11-10 (the oldest by date is neither the first nor the last registered)
- **When** A sends, each on the debt in that state: a payment of 100000 dated `2026-11-01`; one of 400000 dated `2026-11-02`; and one of 100000 dated `2026-10-31`
- **Then** the first responds `201` with `balance` 500000; the second `201` with `balance` 200000 (only the date of the oldest loan counts: the amount is compared with the balance of the whole debt, not with what had been lent by that date); the third `409` `DEBT_PAYMENT_BEFORE_LOAN` and nothing is saved

### CA-RF37-46 — Only the loans of that debt count

- **Given** a debt of A with «Juan Pérez» already settled, with a loan dated 2026-01-10 and its payment; a new active debt with «Juan Pérez» with a loan of $500.000 dated 2026-11-10; another debt of A («Ana») with a loan dated 2026-01-10; and a cash advance of A (`BORROWED_MONEY` without `debtId`) dated 2026-01-10
- **When** A registers a payment of 100000 dated `2026-11-09` on the new debt
- **Then** it responds `409` `DEBT_PAYMENT_BEFORE_LOAN` and nothing is saved

### CA-RF37-47 — It is checked against the loans the debt has at that moment

- **Given** a debt of A without payments, with loans dated 2026-11-01 and 2026-11-10; and, separately, the base debt
- **When** on the first, A deletes the 2026-11-01 loan and registers a payment dated `2026-11-05`; on the second, a payment dated `2026-11-05` is rejected, A then registers another loan from «Juan Pérez» dated 2026-11-01 and sends the same payment again
- **Then** the first responds `409` `DEBT_PAYMENT_BEFORE_LOAN`; on the second, the retry responds `201`

### CA-RF37-48 — A rejected payment changes nothing

- **Given** the base scenario
- **When** A registers a payment of 500000 (it would settle the debt) dated `2026-11-09` with `Idempotency-Key` K; and then sends it again with the same K and the date corrected to `2026-11-10`
- **Then** the first responds `409` `DEBT_PAYMENT_BEFORE_LOAN`; no transaction is created, the stored debt keeps `settled` `false`, `GET /debts/<debt>/payments` responds `{ "items": [] }` and `GET /debts` keeps `paid` 0 and `balance` 500000. The rejected request does not consume the key: the second responds `201`, not `422`, and without the `Idempotent-Replayed` header

### CA-RF37-49 — Which error wins

- **Given** the base debt, a settled debt of A (loan of 500000 dated 2026-11-10 and its payment) and a debt of B with a loan dated 2026-11-10
- **When** A sends, always dated `2026-11-09`: (1) `amount` 0 to the base debt; (2) 100000 to B's debt and to a debt that does not exist; (3) 600000 to the settled debt; (4) 600000 to the base debt; and (5) 600000 to the base debt dated `2026-11-10`
- **Then** (1) `400` `VALIDATION_ERROR`; (2) `404` `DEBT_NOT_FOUND` (never `403`, and it does not reveal the dates of B's loans); (3) `409` `DEBT_SETTLED`; (4) `409` `DEBT_PAYMENT_BEFORE_LOAN`; (5) `409` `DEBT_PAYMENT_EXCEEDS_BALANCE`. Nothing is saved

> Decision D1.
>
> Clarification (gate A): «settled» is that of D2 of 6.2.1 and CA-RF37-30. A debt with `settled` `false` but already paid (loan of 500000 dated 2026-11-10 and a payment of 500000 saved that way) also responds `409` `DEBT_SETTLED` to a payment dated `2026-11-09`, and nothing is saved.

### CA-RF37-50 — A payment and the deletion of the oldest loan, at the same time

- **Given** a debt of A without payments, with a loan of $200.000 dated 2026-11-01 and another of $500.000 dated 2026-11-10
- **When** at the same time a payment of 100000 dated `2026-11-05` is registered and the 2026-11-01 loan is deleted, **forcing each of the two orders** (as in CA-RF37-20), each on the debt in its initial state: (a) the payment enters first and the deletion arrives while it is being handled; (b) the deletion enters first and the payment arrives while it is being handled
- **Then** in (a) the payment responds `201` and the deletion `409` `DEBT_HAS_PAYMENTS` (both loans and the payment remain); in (b) the deletion responds `204` and the payment `409` `DEBT_PAYMENT_BEFORE_LOAN` (only the 2026-11-10 loan and no payment remain). In neither does a payment dated before every loan of its debt remain

### CA-RF37-51 — The rule compares the two dates, not «today»

- **Given** a debt of A with a loan of $500.000 dated 2026-11-30 (future: «today» is 2026-11-27); and, separately, the base debt with «today» at the instant 2026-11-10T03:00:00Z
- **When** on the first, payments dated `2026-11-27` and `2026-11-30` are registered; on the second, with `X-Time-Zone: America/Bogota` (where «today» is the 9th) and without the header, a payment dated `2026-11-10` and another dated `2026-11-09` (each on the debt in its initial state)
- **Then** on the first, `2026-11-27` responds `409` `DEBT_PAYMENT_BEFORE_LOAN` and `2026-11-30` responds `201`; on the second, with and without the header, the 10th responds `201` and the 9th `409` `DEBT_PAYMENT_BEFORE_LOAN`

### CA-RF37-52 — Payments already saved with an earlier date are not touched

- **Given** a debt of A with a loan of $500.000 dated 2026-11-10 and a payment of $100.000 dated 2026-11-05 saved that way in the database
- **When** A queries `GET /debts/<debt>/payments` and `GET /debts`; registers a payment of 100000 dated `2026-11-12`; registers another dated `2026-11-05`; and deletes the old payment
- **Then** the old payment is listed and counts (`paid` 100000, `balance` 400000); the one dated the 12th responds `201` with `balance` 300000 (the old payment does not block it); the one dated the 5th responds `409` `DEBT_PAYMENT_BEFORE_LOAN` (the old payment does not move the limit); the deletion responds `204` and the `balance` is 400000

### CA-RF37-53 — The new code is in the error catalog

- **Given** the error catalog and the general Swagger description (`src/common/swagger.ts`)
- **When** they are read
- **Then** `DEBT_PAYMENT_BEFORE_LOAN` is in the catalog with its `action` (D3) and the general description mentions it among the `409` codes

> Decision D3. **It changes** CA-ERR-04 (one more row) and CA-ERR-12 (one more code).

### CA-RF37-54 — The endpoint documents the new `409`

- **Given** the Swagger documentation of `POST /debts/:debtId/payments`
- **When** it is generated
- **Then** the `409` response mentions `DEBT_PAYMENT_BEFORE_LOAN` and its `message`; the operation description mentions the code and that the same day is allowed; and the description of `date` in the body says that it cannot be earlier than the oldest loan of the debt

### Index of the correction

- **RF-37:** CA-RF37-43 to CA-RF37-54. Total: 12 criteria.
- **Approved criteria that change:** CA-RF37-11 and D10 (a) of 6.2.1 (a payment before the loan is no longer accepted); CA-ERR-04 and CA-ERR-12 (new code).
- **Tests:** `src/debts/payments-before-loan.integration.spec.ts` (CA-RF37-43 to 52) and `src/debts/debts-swagger.spec.ts` (CA-RF37-53 and 54).

---

## Medio de pago en préstamos y abonos (RF-34, RF-37, RF-38, issue #127)

Estado: Aprobado por el desarrollador el 2026-12-31, con sus enmiendas.

Fuente: `coordination/contracts/deudas.md`, sección «medio de pago en préstamos y abonos» (acordada). Sin migración: lo ya registrado queda `CASH`. No cambian los avances en efectivo (siguen `CASH` y no admiten `paymentMethod`, CA-RF28-13) ni ningún cálculo.

Escenario base: el de 6.2.1 (deuda «Juan Pérez» sin interés, préstamo de 500000 del 2026-11-10; abono base de 100000 del 2026-11-15). «No se guarda nada» incluye deudas y transacciones.

### CA-RF34-41 — El préstamo guarda el medio de pago enviado, o `CASH` si se omite

- **Dado** A sin deudas
- **Cuando** registra préstamos en `POST /debts/loans` con `paymentMethod` `CASH`, `DEBIT`, `TRANSFER` y sin el campo
- **Entonces** cada uno responde 201 con `loan.paymentMethod` igual al enviado (`CASH` sin el campo) y su transacción guarda ese mismo valor

### CA-RF34-42 — Un medio de pago no admitido en el préstamo es 400

- **Dado** A sin deudas
- **Cuando** envía el préstamo base con `paymentMethod` `CREDIT_CARD`, `null`, vacío, `CHEQUE`, `cash`, `5` o `["CASH"]`
- **Entonces** cada uno responde 400 con `code` `VALIDATION_ERROR` y un mensaje que empieza por `paymentMethod`, y no se guarda nada

### CA-RF34-43 — El medio de pago del préstamo cuenta para la `Idempotency-Key`

- **Dado** el préstamo base registrado con `DEBIT` y la clave K
- **Cuando** se repite con K y el mismo cuerpo, y luego con K y `TRANSFER`
- **Entonces** la repetición devuelve la misma respuesta (`loan.paymentMethod` `DEBIT`, `Idempotent-Replayed: true`); la de `TRANSFER` responde 422; queda un solo préstamo, con `DEBIT`

### CA-RF37-55 — El abono guarda el medio de pago enviado, o `CASH` si se omite

- **Dado** el escenario base
- **Cuando** A registra abonos con `paymentMethod` `CASH`, `DEBIT`, `TRANSFER` y sin el campo
- **Entonces** cada uno responde 201 con `payment.paymentMethod` igual al enviado (`CASH` sin el campo) y su transacción guarda ese mismo valor

### CA-RF37-56 — Un medio de pago no admitido en el abono es 400

- **Dado** el escenario base
- **Cuando** A envía el abono base con `paymentMethod` `CREDIT_CARD`, `null`, vacío, `CHEQUE`, `cash`, `5` o `["CASH"]`
- **Entonces** cada uno responde 400 con `code` `VALIDATION_ERROR` y un mensaje que empieza por `paymentMethod`, y no se guarda nada

### CA-RF37-57 — El medio de pago del abono cuenta para la `Idempotency-Key`

- **Dado** el abono base registrado con `DEBIT` y la clave K
- **Cuando** se repite con K y el mismo cuerpo, y luego con K y `TRANSFER`
- **Entonces** la repetición devuelve la misma respuesta (`payment.paymentMethod` `DEBIT`, `Idempotent-Replayed: true`); la de `TRANSFER` responde 422; queda un solo abono, con `DEBIT`

### CA-RF38-13 — Los listados devuelven el medio de pago de cada movimiento

- **Dado** una deuda de A con un préstamo y un abono guardados en la base con `CASH` (como los anteriores a este cambio), y además un préstamo `TRANSFER` y un abono `DEBIT` registrados por la API
- **Cuando** A consulta `GET /debts` y `GET /debts/:debtId/payments`
- **Entonces** cada préstamo y cada abono trae su propio `paymentMethod`: `CASH` los guardados antes, `TRANSFER` y `DEBIT` los nuevos

### CA-RF34-44 — El medio de pago no cambia ningún cálculo

- **Dado** en noviembre de 2026 un ingreso ordinario de 3000000 y un egreso ordinario de 500000, ambos `CASH`
- **Cuando** A registra después un préstamo de 500000 `TRANSFER` y un abono de 100000 `DEBIT`
- **Entonces** `GET /reports/period?month=2026-11` trae `income` 3000000, `expenses` 500000, `borrowedMoney` 500000, `debtPayments` 100000, `balance` 2400000 y `availableMoney` 2900000; `GET /debts` trae `borrowed` 500000, `paid` 100000, `balance` 400000 y `totalOwed` 400000; y `GET /transactions/last-payment-method` sigue respondiendo `CASH` para `INCOME` y para `EXPENSE` (CA-RF51-06)

### CA-RF34-45 — Swagger documenta el medio de pago

- **Dado** el documento de la API
- **Cuando** se revisan `POST /debts/loans`, `POST /debts/:debtId/payments`, `GET /debts` y `GET /debts/:debtId/payments`
- **Entonces** en los dos cuerpos `paymentMethod` es opcional, con descripción, ejemplo y exactamente `CASH`, `DEBIT` y `TRANSFER`; y en el `loan` y el `payment` de las respuestas aparece con descripción y ejemplo

### Enmiendas a lo aprobado

Aprobar esta sección aprueba estas enmiendas; lo demás de cada criterio y prueba queda igual.

| Criterio o prueba | Qué cambia |
|---|---|
| D3 de 6.1.2 y D3 de 6.2.1 | `paymentMethod` pasa a ser opcional en el cuerpo (`CASH`, `DEBIT`, `TRANSFER`), con `CASH` por defecto también en el abono |
| CA-RF34-14, CA-RF34-23, CA-RF37-01, CA-RF38-09 | el `loan` y el `payment` traen además `paymentMethod`. Prueba: `LOAN_KEYS` (y por él `PAYMENT_KEYS`) en `test/debts/debts-harness.ts` |
| CA-RF34-15, CA-RF37-02 | `CASH` es el valor cuando no se envía (las pruebas no cambian) |
| CA-RF34-22 | `paymentMethod` sale de los campos que no se envían; se quita su fila en `loans-register.integration.spec.ts` |
| CA-RF37-13 | igual; se quita su fila en `payments-register.integration.spec.ts` |
| CA-RF34-33 | `debts-swagger.spec.ts`: el cuerpo del préstamo pasa de seis a siete campos |
| CA-RF37-27 | `debts-swagger.spec.ts`: el cuerpo del abono pasa de tres a cuatro campos |
