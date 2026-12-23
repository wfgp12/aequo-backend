# Acceptance criteria — 10. Profile: number of registered transactions (RF-49 proposed)

Status: **Approved by the architect (2026-12-23, delegated by the developer).** Decisions D1 to D5 are **Decided** (below). The architect cut four criteria that repeated tests of other modules (the old 08, 09, 14 and 16) and the rest were renumbered without gaps (14 criteria).

> **Notice about the ID prefix.** `CA-RF49-nn` is free (no criterion or test uses it; RF-48 is the pending debt, `criteria/08-card-debt.md`). The architect registers RF-49 in the Specification (D1). Proposed wording: «RF-49. El sistema debe mostrar en el perfil del usuario desde cuándo es miembro y cuántos movimientos ha registrado.» `memberSince` already exists; this package adds the count.

## Package 108 — `transactionCount` in `GET /users/me` (RF-49 proposed)

### Scope

In:

- `GET /users/me` adds the field `transactionCount`: an integer ≥ 0 with the number of documents of the collection `transactions` of the authenticated user, **of any type and any `flowType`** (`REGULAR`, `BORROWED_MONEY`, `DEBT_PAYMENT`, `CARD_PAYMENT`). It is the number of items that `GET /transactions` lists for the user, with no filter, going through every page.
- Its Swagger documentation (what it counts and what it does not).

**Not** in:

- Card purchases and cash-advance installments (`creditpurchases`) are **not** counted. A cash advance does create one `BORROWED_MONEY` transaction, and that one is counted.
- `POST /auth/login`: its `user` object **does not change** (`id`, `name`, `email`, `photoUrl`, `memberSince`). The field goes only in `GET /users/me`.
- `createdAt`: `GET /users/me` already answers `memberSince` (ISO 8601, UTC); no `createdAt` is added.
- Counts by type, by month or by category; a `GET /transactions` total; cached or stored counters. **Nothing is stored**: the number is calculated on reading (no new collection or field, no migration, ADR-003). Being a read, it is repeatable and has no `Idempotency-Key`.
- Any parameter, filter or `X-Time-Zone` for the count: it counts every transaction of the user, whatever its date.

### Sources

- Assignment of the architect (issue #108, light mode): the desktop profile of the front shows «Miembro desde» and «Movimientos registrados» only if the API delivers them (`coordination/STATUS-front.md`, 2026-12-23).
- `CLAUDE.md` section 5 (ADR-014: card purchases live in `creditpurchases`, they are not transactions; a loan received, a cash advance, a debt payment and a card payment are transactions with their `flowType`), the `userId` convention of the account deletion (RF-04), section 7 (Swagger), ADR-019 (contract in English, user texts in Spanish).
- What already exists and must not be contradicted: `GET /users/me` answers `200` with exactly `id`, `name`, `email`, `photoUrl` and `memberSince` and `401` `Sesión inválida o vencida` without a valid session or when the user no longer exists (`src/auth/auth.integration.spec.ts`, `GET /users/me`); `GET /transactions` lists with a cursor (`items`, `nextCursor`, 20 by default and 100 at most), so «the number of items it lists» is the sum over all the pages.

### Contract

`GET /users/me` — session required, no parameters. `200` with exactly these six keys (never the Firebase UID or internal fields):

```
{
  id: string,
  name: string,
  email: string,
  photoUrl: string | null,
  memberSince: string,        // ISO 8601 UTC, unchanged
  transactionCount: number    // integer >= 0, calculated on reading
}
```

`POST /auth/login` keeps `user` with the five keys it has today. Errors of `GET /users/me`: `401 INVALID_SESSION` (no token, invalid, expired or the user no longer exists) and `500 INTERNAL_ERROR`; there is no `404` (nothing is looked up by id).

### Test data

User A and user B have their own session. A «transaction» is a document of `transactions` with the user's `userId`. «Registering» goes through the real endpoint (`POST /transactions`, `POST /debts/loans`, `POST /debts/:debtId/payments`, `POST /cards/:cardId/payments`, `POST /cards/:cardId/purchases`, `POST /cards/:cardId/cash-advances`) or, when it says «seeded», directly in the in-memory collection.

---

## Decisions (Decided by the architect on 2026-12-23, delegated by the developer)

> **Decided — D1: requirement number.** `RF-49`; the architect writes it in the Specification. If another number is ever chosen, only the prefix of the IDs changes.

> **Decided — D2: two response shapes.** `POST /auth/login` keeps the `user` DTO as it is today and `GET /users/me` answers a profile DTO that adds `transactionCount`. Sharing one class would also document the field in the login response, which must not change (CA-RF49-09 and 13). The criteria only fix the observable result: the login does not carry the field and its Swagger schema does not mention it.

> **Decided — D3: card purchases are not counted.** The field counts `transactions` only. Cost: a user who only buys with a card sees `0` movements although he has purchases; a cash advance adds one (its `BORROWED_MONEY` transaction). Stated in Swagger (CA-RF49-14) so the label of the screen is not misleading.

> **Decided — D4: approved tests that change.** Authorized: the tests that fix the exact keys of `GET /users/me` now carry `transactionCount` (`src/auth/auth.integration.spec.ts`: the two profiles and the exact keys). The unit test of `AuthService.getProfile` (`src/auth/auth.service.spec.ts`) does **not** fix the shape of `GET /users/me` and stays as it is (it checks the five public fields of the user DTO). The login expectations do not change. The description of the `users` tag in `src/common/swagger.ts` only describes endpoints, not fields: nothing to change there.

> **Decided — D5: everything counts, whatever its date.** Transactions dated in the future, very old ones and the ones generated by a recurring income are counted like any other; there is no time-zone rule.

---

## RF-49 — The count of transactions in `GET /users/me`

### CA-RF49-01 — A user without transactions has zero

- **Given** a user who has just logged in and has registered nothing
- **When** they call `GET /users/me`
- **Then** it responds `200` and `transactionCount` is exactly the number `0` (not `null`, not missing, not a text, not `NaN`)

### CA-RF49-02 — Each registered transaction adds one

- **Given** a user with no transactions
- **When** they register, one at a time, an income of $2.000.000, an expense of $50.000 and a second expense of $30.000 through `POST /transactions`, calling `GET /users/me` after each
- **Then** `transactionCount` is `1`, `2` and `3`, always an integer

### CA-RF49-03 — It counts only the user's own transactions

- **Given** user A with 3 transactions and user B with 5, in the same system categories
- **When** each calls `GET /users/me` with their own session
- **Then** A gets `3` and B gets `5`; a transaction of one never changes the number of the other (the user comes only from the JWT: the endpoint takes no id or parameter)

### CA-RF49-04 — It counts every `flowType`

- **Given** a user with: one `REGULAR` income, one `REGULAR` expense, a loan received (`BORROWED_MONEY` with `debtId`), a payment to that debt (`DEBT_PAYMENT`), and a payment of a credit card (`CARD_PAYMENT` with `cardId`)
- **When** they call `GET /users/me`
- **Then** `transactionCount` is `5` (one per document, with no distinction of type or `flowType`)

### CA-RF49-05 — A cash advance adds one transaction; a card purchase adds none

- **Given** a user with a card and `transactionCount` `0`
- **When** they register a card purchase of $80.000 in 1 installment and a cash advance of $500.000 in 6 installments (which saves its `BORROWED_MONEY` transaction), calling `GET /users/me` after each
- **Then** after the purchase `transactionCount` is still `0` (`creditpurchases` are not transactions, ADR-014) and after the cash advance it is `1` (the installments of the advance are not counted, only the transaction of the money received)

> Depends on D3.

### CA-RF49-06 — It is the same number that `GET /transactions` lists

- **Given** a user with 45 transactions of different types, categories, `flowType` and dates (more than one page of 20), some of them dated in the future
- **When** they call `GET /users/me` and then go through every page of `GET /transactions` without filters, following `nextCursor` until it is `null`
- **Then** `transactionCount` is `45` and equals the total number of `items` obtained

> Depends on D5. A larger case (250 seeded transactions, more than the maximum page of 100) gives `250`: the count has no cap and does not depend on the page size.

### CA-RF49-07 — Deleting a transaction lowers the count

- **Given** a user with 3 transactions
- **When** they delete one with `DELETE /transactions/:id` and call `GET /users/me`, and then they delete another one and call it again
- **Then** `transactionCount` is `2` and then `1`; deleting the same id again (it answers `404`) does not lower it further

### CA-RF49-08 — The profile keeps its other five keys unchanged

- **Given** a user with a name, an email, a photo and some transactions
- **When** they call `GET /users/me`
- **Then** the answer has **exactly** the six keys of the contract (`email`, `id`, `memberSince`, `name`, `photoUrl`, `transactionCount`), `id`, `name`, `email` and `photoUrl` equal what `POST /auth/login` answered, `memberSince` is the same ISO 8601 UTC text as in the login and does not change when transactions are registered, there is no `createdAt` and nothing about the Firebase UID

> Depends on D2, D4.

### CA-RF49-09 — The login does not include the count

- **Given** a user who logs in with `POST /auth/login`, once new (first login) and once with an existing account that has transactions
- **When** the login responds
- **Then** `user` has exactly `id`, `name`, `email`, `photoUrl` and `memberSince` (no `transactionCount`), in both cases, and `accessToken` and `expiresIn` are unchanged

> Depends on D2.

### CA-RF49-10 — Without a valid session there is no access

- **When** `GET /users/me` is called without a token, with a token that this backend did not issue, and with an expired one
- **Then** each responds `401` (`INVALID_SESSION`, `Sesión inválida o vencida`) and no number is returned

### CA-RF49-11 — An account that no longer exists is not a profile

- **Given** a valid JWT of a user whose account was deleted (`DELETE /users/me`), who had transactions
- **When** they call `GET /users/me`
- **Then** it responds `401` (as today), without `transactionCount`; and if the same person logs in again, the new account has `transactionCount` `0` (the transactions of the old account were deleted with it)

### CA-RF49-12 — If counting fails there is no partial profile

- **Given** a user with a valid session and the read of the `transactions` collection made to fail
- **When** they call `GET /users/me`
- **Then** it responds `500 INTERNAL_ERROR` without a body of profile data (never a profile with `transactionCount` `0` or missing); once the collection answers again, the same call responds `200`

---

## RF-49 — Documentation (CLAUDE.md §7)

CA-RF49-13 and 14 are checked in two ways (as in `criteria/08-card-debt.md`, CA-RF48-76 and 77): (1) **automatic and structural**: `src/common/swagger.spec.ts` keeps passing, plus a **keyword check** on the descriptions (each listed stem must appear; no full sentence is fixed); and (2) a **review checklist** that the architect ticks by reading `/api/docs`, which is **not** an automated test.

### CA-RF49-13 — The Swagger schema of the login does not show the field

- **When** `POST /auth/login` is consulted in Swagger
- **Then** the schema of `user` has exactly the five properties it has today (`email`, `id`, `memberSince`, `name`, `photoUrl`) and **not** `transactionCount`; and `GET /users/me` documents its `200` response with a schema that has the six properties

> Depends on D2.

### CA-RF49-14 — `transactionCount` is documented

- **When** `GET /users/me` is consulted in Swagger
- **Then** (automatic) the property `transactionCount` has `description` and `example` (an integer), it is typed as a number (`integer` or `number`) and required, and `src/common/swagger.spec.ts` keeps passing; the text of the operation and of the property contain the stems `movimiento` or `transacci`, `tarjeta`, `no se guarda` and `calcula`
- **And** (review checklist, not a test) the text says in plain words: that it is the number of transactions of the user of **any type** (ingresos, egresos, préstamos recibidos y avances, pagos de deuda y pagos de tarjeta), the same that `GET /transactions` lists; that **card purchases are not counted** (a cash advance is, as one transaction); that it is calculated when reading and nothing is stored; and that the other five fields have not changed

> Depends on D3.

---

## Criteria index

- **Count:** CA-RF49-01 to 07. D3 (05), D5 (06).
- **Shape and login:** CA-RF49-08, 09. D2, D4.
- **Session, deleted account and errors:** CA-RF49-10 to 12.
- **Documentation:** CA-RF49-13, 14. D2, D3.
- **Total:** 14 criteria. The old 08 (edit and delete a category), 09 (idempotency), 14 (repeatable read) and 16 (two users with the same Google data) were cut by the architect: other modules already test them.

### Decisions

D1 to D5 are **Decided** (architect, 2026-12-23, delegated by the developer). No criterion waits for an undecided rule.

### Values and rules to be contrasted with the promoter's spreadsheet

Not applicable: there is no financial calculation in this package, only a count of documents.
