# Acceptance criteria — 8. Pending debt and card data (RF-48 proposed)

Status: **Approved by the architect (2026-12-23, delegated by the developer).** Gate A of the `reviewer` passed «with changes» (no blocks) and the changes are applied in this version. Decisions D1 to D11 are **Decided** (below); the criteria that depend on each one name it (`> Depends on …`) and the index at the end groups them. CA-RF48-78 to 82 were **added after gate A** (marked) and wait to be seen together with the red tests.

> **Notice about the ID prefix.** The assignment asked for `CA-RF46-nn` and said RF-46 is not in the Requirements Specification yet. It is: version 2.1 (2026-12-16) already has **RF-46** (recommendations about the month's savings) and **RF-47** (language of the interface), and `criteria/04-recommendations.md` already uses about 109 criteria `CA-RF46-nn` (and `criteria/09-system-category-key.md` uses `CA-RF47-nn`). Reusing the prefix would make two different tests answer to the same ID. This file therefore uses **`CA-RF48-nn`**, the next free requirement (decided in D11). Proposed wording for the Specification (to be written by the architect): «RF-48. El sistema debe mostrar al usuario la deuda pendiente de cada tarjeta de crédito y el total de lo que debe en tarjetas y préstamos, y, cuando el usuario registre el cupo y el día de pago de una tarjeta, su cupo disponible y su próximo pago.»

## Packages 105 and 107 — Pending debt, `GET /debt-summary` and card data (RF-48 proposed)

### Scope

In:

- **#105** — one read endpoint `GET /debt-summary` (D4) with `{ cards, loans, total }`: what the user still owes on their credit cards, what they still owe on their loans received, and the sum.
- **#107** — `GET /cards` adds to each card `totalDebt`, `availableCredit` and `nextPayment`; the card gains three optional data, `creditLimit`, `cutoffDay` and `paymentDay`, accepted by `POST /cards` and `PATCH /cards/:id`. The other card responses carry the same figures (D6).
- The pure calculations that give those figures (D9) and their Swagger documentation.

**Not** in:

- Any change to the projection (`GET /cards/:cardId/projection`), to card payments, to purchases, to cash advances or to `GET /debts`: the new figures **consume** them and never alter them (CA-RF48-53).
- `cutoffDay` as a rule: it is informational only (CA-RF48-29). No purchase moves to another month and no installment changes because of it.
- Late-payment interest, minimum payments, penalties, bank integrations, notifications or alerts about the payment day (the Charter excludes push notifications and bank integration). `nextPayment` is a figure on reading, not a reminder.
- What others owe the user (the app only registers loans **received**, RF-34; D3).
- The pending amount of the budget (`GET /budgets/summary`), the monthly indicators (`GET /indicators`) and the range `from`/`to` of #106.
- Storing the debt: nothing is stored, there is no collection and nothing new for `deleteAccount` (CA-RF48-70). The three new card data are optional fields of the existing `cards` document: documents without them stay valid and **no migration is needed** (ADR-003: it does not apply before the first deployment with real users; a missing field reads as `null`). This **reverses** D8 of 5.1.1 («with migration») for these three optional fields (D11).

### Sources

- Assignment of the architect (2026-12-23): the front desktop needs a pending-debt rule shared by three screens; the rules already **agreed with the front** (listed below) are written as criteria and are not discussed again.
- RF-30, RF-31 (`05-cards.md` 5.3.1): the estimated month total (installments in force + active fixed charges) and the outstanding balance after the month's payment (sum of the installments of the later months, with interest, **without fixed charges**: «a fixed charge is not a debt», 5.3.1 D2). RF-32 (5.3.2): card payments, `paid` and `difference` of a month; D5 of 5.3.2: a payment is not assigned to a specific installment. RF-28: a cash advance is an installment purchase. RF-25 / ADR-014: each purchase keeps its own rate.
- RF-34 to RF-41 and `06-debts.md` (6.1.3, 6.2.1): the debt module registers **loans received**; each debt has `borrowed`, `interest`, `paid`, `balance`, and `GET /debts` answers `totalOwed` = the sum of the **positive** balances (CA-RF38-05, D9 of 6.1.3), with the interest running to «today» in `X-Time-Zone`.
- ADR-014: card purchases are not transactions; the card payment is (`CARD_PAYMENT` with `cardId`). RNF-11: every calculation lives in the backend, with full precision; the client rounds. ADR-019: contract in English, user texts in Spanish. `CLAUDE.md`: `userId` convention, `X-Time-Zone`, Swagger.
- Scope exclusions of the Charter (checked on 2026-12-23): credit limit, cut-off day and payment day of a card are **not** in the exclusions list. The 5.3.1 note «credit limit, cut-off day or payment day (the schema does not store them)» was a scope note of that package, not a project exclusion; this package supersedes it (D11).
- What already exists and must not be contradicted: `GET /cards` (`{ items }` ordered by name without distinguishing case, six keys per card, no parameters), `GET /cards/:cardId/projection` (`installments`, `fixedCharges`, `total`, `outstandingBalance`, `paid`, `difference`, `details`), `GET /debts` (`totalOwed`, `balance`), `calculateProjection` (`card-projection.ts`), `dayInZone` and `@TimeZone()` (`X-Time-Zone`).

### Already agreed with the front (not decisions)

1. `cutoffDay` is **informational**: it does not change in which month a purchase falls nor any installment.
2. `paymentDay` and `cutoffDay` are **not validated against each other**.
3. A day that does not exist in a short month is **adjusted to the last day** of that month (day 31 in April is April 30; day 30 or 31 in February is the 28th, or the 29th in leap years).
4. `nextPayment.date` is the next date with `paymentDay` that is **today or later**, according to `X-Time-Zone`.
5. `nextPayment.amount` is the estimate of the month of that date (installments in force + active fixed charges, as in the projection, RF-33) **minus** the card payments already registered in that month, **minimum 0**.
6. `creditLimit` ≥ 0 (pesos); `cutoffDay` and `paymentDay` are integers from 1 to 31; out of range, not an integer, or text → `400` with a Spanish message.
7. `availableCredit = creditLimit − totalDebt`, can be **negative**, `null` when the card has no limit.
8. The sum of the `totalDebt` of the cards is exactly the `cards` of `GET /debt-summary`.
9. `nextPayment` is `null` when the card has no `paymentDay`; the existing cards stay valid without the three data.
10. `GET /cards` must not run one projection per card (performance, D10).

Also already decided in the repository: nothing is rounded in the backend (RNF-11), money is compared with a tolerance (`toBeCloseTo`), never with strict equality (floating point); the `null` ones are compared strictly.

### Contract (D1 to D8)

`GET /cards` — session required, optional header `X-Time-Zone`, no parameters. `200 { items: [card…] }`, ordered by name without distinguishing case, as today. Each card has **exactly** these twelve keys (`userId`, `_id` and `__v` never):

```
{
  id: string,
  name: string,
  effectiveAnnualRate: number,
  interestFreeSingleInstallment: boolean,
  creditLimit: number | null,       // pesos; null when not registered
  cutoffDay: number | null,         // integer 1..31; informational
  paymentDay: number | null,        // integer 1..31
  totalDebt: number,                // pending debt of the card (D1, D2), unrounded, never negative, without fixed charges
  availableCredit: number | null,   // creditLimit - totalDebt; null without creditLimit
  nextPayment: { amount: number, date: "YYYY-MM-DD" } | null,   // null without paymentDay
  createdAt: string,
  updatedAt: string
}
```

- **The debt formula** (D1, D2). With `M` = the month of «today» in the client's zone, and, of the projection of `M` (`GET /cards/:cardId/projection?month=M`): `I` = `installments`, `F` = `fixedCharges`, `O` = `outstandingBalance`, `P` = `paid` (the card payments dated in `M`):

  `totalDebt = O + max(0, I − max(0, P − F))`

  Read: what is still to come after this month (`O`) + this month's installments not yet covered, where the payments of the month cover first the fixed charges and then the installments; a payment above the month's total does not lower the future installments. The fixed charges are not debt (they are in `nextPayment.amount`, which is what is paid that month).
- `POST /cards` and `PATCH /cards/:id` accept, besides today's fields, the optional `creditLimit`, `cutoffDay` and `paymentDay`. `totalDebt`, `availableCredit` and `nextPayment` are calculated and are **not** accepted in the body (`400`). `POST`, `PATCH` and `GET /cards/:id` answer the same twelve keys (D6).
- `GET /debt-summary` (D4) — session required, optional header `X-Time-Zone`, no parameters, no side effects, no `Idempotency-Key`. `200 { cards: number, loans: number, total: number }`, exactly three keys, unrounded pesos. Errors: `400 VALIDATION_ERROR`, `401 INVALID_SESSION`, `500 INTERNAL_ERROR`; there is no `404` (no resource is looked up by id).
- Pure functions (D9), in `src/cards/card-debt.ts`, without Nest, Mongoose or database; the `purchases` and `charges` have the shape of `calculateProjection` and a payment is `{ amount: number, date: Date }`:
  - `calculateCardDebt({ today, purchases, charges, payments })` → `number` (`today` is `YYYY-MM-DD`).
  - `calculateNextPayment({ paymentDay, today, purchases, charges, payments })` → `{ amount, date } | null` (`null` when `paymentDay` is `null` or `undefined`).
  - `nextPaymentDate(paymentDay, today)` → `YYYY-MM-DD`.

### Reference values and how they were obtained

- **From the promoter's spreadsheet:** only the usual one: $1.254.700 in 12 installments at 29,21 % E.A. → installment of $119.802,13 (`119802.1331718775`). The spreadsheet is not in the repository or in `../docs`; no other value here comes from it.
- **Calculated by the tester with a calculation separate from the repository's code** (Python, 50-digit decimal arithmetic, the ADR-014 formula; not `credit-installment.ts`), the same procedure as 5.3.1 and 5.3.2. With E.A. 29,21 %: A = $1.254.700 in 12 → `119802.13317188`; B = $500.000 in 6 → `89741.08506207`; B3 = $500.000 in 3 → `173913.01493311`; C = $80.000 in 1 → `81726.83193074`; D = $240.000 in 3 → `83478.24716790`; E = $100.000 in 2 → `51624.66686647`; $80.000 in 2 → `41299.73349318`; with 31 %: F = $1.254.700 in 12 → `120662.17031426`; with rate 0: G = $120.000 in 12 → `10000`. For the base scenario of December: `I` = `291270.05016469`, `F` = `55000`, `O` = `1766528.89020100`, all the installments `12A + 6B + C` = `2057798.94036569`.
- **Precision of the constants:** the constants of this file are written with **8 decimals** (full precision of the calculation, hallazgo 1 of the review: `12A` is `1437625.59806253`, not a 6-decimal rounding) and are compared with `toBeCloseTo(x, 6)`; the spreadsheet installment with `toBeCloseTo(119802.13, 2)`. Amounts stored and returned as they are (a limit, a payment value, a `totalOwed` of fixed cases) are compared exactly. Nothing is compared with a value rounded to the peso.
- All the loan figures come from the approved table of `06-debts.md` (6.1.3): S2 (Pedro) 550.000, F2 (Ana) 1.250.000, E1 (Zoe) −100.000, and the rate case T3 (a loan of $1.000.000 and one completed month at 2 % → $1.020.000).

### Test data

Unless a criterion says otherwise, the clock is at `2026-12-15T12:00:00Z` (no `X-Time-Zone`, so UTC; the reference month is `2026-12`).

- **Cards of user A:**
  - «Visa» (0,2921): the **base scenario of 5.3.1** — purchase A ($1.254.700 in 12, `firstPayment` 2026-12), cash advance B ($500.000 in 6, 2026-12), purchase C ($80.000 in 1, 2026-12), active fixed charges «Netflix» $40.000 and «Seguro» $15.000 (`55000`) and an **inactive** «Gimnasio» $60.000. Its debt at 2026-12-15 without payments is `2057798.94036569` (all the installments; the charges are not debt).
  - «Cero» (rate 0) with G (12 installments, 2026-12): debt `120000`.
  - «Débito» (0,2921, `interestFreeSingleInstallment` `true`).
  - «Futura» (0,2921) with D ($240.000 in 3, `firstPayment` 2027-02, no charges): debt `250434.74150369` (a purchase whose first payment has not arrived counts in full).
  - «Vacía» (no purchases, no charges): debt `0`.
  - «Solo cargos» (no purchases, one active charge of $55.000): debt `0`.
  - User B has their own cards «Visa» and «Cero» with the same data and payments of their own.
- **Loans of user A at 2026-12-15** (`GET /debts` → `totalOwed` `2820000`): «Pedro» no interest, loans 500.000 on 2026-01-10 and 200.000 on 2026-02-25, payment 150.000 on 2026-03-10 (balance 550.000); «Ana» `FIXED_AMOUNT` 150.000, loans 1.000.000 on 2026-01-10 and 500.000 on 2026-02-25, payment 400.000 on 2026-03-10 (balance 1.250.000); «Luis» `RATE` 0,02, a loan of 1.000.000 on 2026-11-15 (one completed month on 12-15: balance 1.020.000, and 1.000.000 on 12-14); «Zoe» no interest, a loan of 500.000 on 2026-01-10 and a payment of 600.000 on 2026-02-10 (balance **−100.000**, settled). User B has loans of their own.
- **Card payments** are registered through `POST /cards/:cardId/payments` (value with at most 2 decimals) or seeded as `CARD_PAYMENT` transactions with `cardId` when a criterion says so. The scenario of **four cards** is «Visa» base + «Cero» + «Futura» + «Vacía»: `cards` = `2057798.94036569 + 120000 + 250434.74150369 + 0` = `2428233.68186937`, `total` with the loans = `5248233.68186937`.
- Cases of the **month of the next payment** use «Visa» base (estimate of 2026-12 = `346270.05016469`; 2027-01 = `264543.21823395`; 2027-06 = `174802.13317188`; 2026-11 = `55000`, only the charges).

---

## Decisions (Decided by the architect on 2026-12-23, delegated by the developer)

> **Decided — D1: what is the «pending debt» of a card: option (b).** The installments **with interest** from the **reference month on** (the month of «today» in the client's zone: every installment of that month and of the later months, those whose first payment has not arrived included, each with its own rate) and **without fixed charges** (coherent with 5.3.1 D2: a fixed charge is not a debt; it stays in `nextPayment.amount`, which is what is paid that month). Formula, stable across months: `totalDebt = O + max(0, I − max(0, P − F))` (see the Contract). Paying the month's installment lowers the debt to `O`; a card with only fixed charges owes `0`. Known cost, stated in Swagger: the installments of **past** months are not counted (a user who did not pay November no longer sees that arrear in December: a late payment of a previous month stops showing when the month changes) and the interest of the future installments is counted (like the projection's `outstandingBalance`), not just the capital. Discarded: (a) installments plus the month's charges (changes the figure by the charges each month); (c) pending capital (needs an amortization per purchase and is another «pending» figure next to the `outstandingBalance` on screen); (d) a ledger of everything due minus everything paid (invents debt for installments before the user started using the app; payments also pay charges); (e) only the month's total or only `outstandingBalance` (other figures).

> **Decided — D2: how the card payments already made are discounted.** Only the payments **dated in the reference month**, exactly the `paid` of the projection of that month, and **against what fell due that month**: they cover first the fixed charges and then the installments of the month. A payment **does not lower the future installments**: the excess over the month's total is not carried (documented), so nothing is lost on rolling the month: the debt of December 31 with the month paid equals the debt of January 1 with no action of the user (CA-RF48-78). A payment dated in another month (also an advance payment of next month's installment, CA-RF48-79) does not count in this month's debt. This **aligns** with D5 of 5.3.2 («a payment is not assigned to a specific installment and does not deduct from `outstandingBalance`»): the new rule discounts the month's payments only against that month's installments. Discarded: the excess lowers the future installments (a payment of December would stop counting on January 1 and the debt would jump); all payments ever (an old payment would be subtracted again); not discounting.

> **Decided — D3: direction and rule of `loans`: option (a).** What the user **owes to others**, exactly the `totalOwed` of `GET /debts` for the same instant and zone: the sum of the **positive** balances (borrowed + interest to today − paid); a debt with a negative balance counts as 0 and never subtracts from the others. The debts module registers loans **received** (RF-34, RF-35) and RF-38 defines «the total owed». Cost: a surplus paid to one creditor does not offset what is owed to another (6.1.3 D9a). `loans` accrues interest **only up to today**, while `cards` includes the interest of the future installments: `total` is **committed debt**, not what would be paid today (stated in Swagger, CA-RF48-76).

> **Decided — D4: name and place of the endpoint of #105: option (a).** `GET /debt-summary` in its own new module `debt-summary` (`src/debt-summary/debt-summary.module.ts`, class `DebtSummaryModule`, controller `src/debt-summary/*.controller.ts`, `DebtSummaryService`), which imports the cards module (`CardsModule` already exports `CardsService`) and the debts module (`DebtsModule` has to export `DebtsService`); `AppModule` imports it (CA-RF48-75). A neutral name for the front, no dependency of `debts` on `cards`, and the precedent of `indicators` (7.3.1 D7). The glossary (`coordination/contracts/glosario-ingles.md`) adds the module and the route. If another option is ever approved, only CA-RF48-59, 67, 75 and 76 change the route or the module name.

> **Decided — D5: time scope: option (a).** The reference is **«today» in the client's zone** (`X-Time-Zone`, UTC without it, `400` if invalid or empty), with **no `month` parameter**: `totalDebt` and `cards` use the month of today; `nextPayment` uses today's date; `loans` runs the interest up to today (as `GET /debts`). `GET /cards`, `GET /debt-summary`, `POST /cards`, `PATCH /cards/:id` and `GET /cards/:id` accept and document the header; an unknown query parameter stays `400`. Cost: no way to ask «what will I owe in March»: the projection endpoint answers month by month.

> **Decided — D6: where the new card figures appear: option (a).** Every response that returns a card (`POST /cards`, `GET /cards`, `GET /cards/:id`, `PATCH /cards/:id`) has **the same twelve keys**, the three new data always present (`null` when not set) and the three calculated ones always computed; for a single card the calculation reads only that card's purchases, charges and payments. Cost: the four routes accept `X-Time-Zone` and the cards tests that fix the six keys change (D11).

> **Decided — D7: removing a saved `creditLimit`, `cutoffDay` or `paymentDay`: option (a).** For these three optional fields only, `null` in `PATCH` **removes** the data, and `null` in `POST` is the same as not sending it (`cutoffDay` and `paymentDay` are tested the same way as `creditLimit`, CA-RF48-28); `availableCredit` and `nextPayment` go back to `null`. The `null` of `name`, `effectiveAnnualRate` and `interestFreeSingleInstallment` stays `400`.

> **Decided — D8: limits of `creditLimit`: option (a).** A finite number from 0 (0 is valid and is not «no limit») to `MAX_AMOUNT` (999.999.999.999) with at most 2 decimals, like the value of a payment. The days are integers 1 to 31.

> **Decided — D9: pure functions and their names: option (a).** The three functions of the Contract in `src/cards/card-debt.ts` (`calculateCardDebt`, `calculateNextPayment`, `nextPaymentDate`), reusing `calculateProjection`; the service loads the purchases, charges and payments of **all** the user's cards once and calls them per card (this is what makes D10 possible). Stryker can measure the calendar and the min/max arithmetic (75 % on logic files).

> **Decided — D10: how «no projection per card» is verified: option (a).** CA-RF48-54 counts the reads (`find`, `findOne`, `countDocuments`, `exists`) on the in-memory collections of purchases, charges and transactions during one `GET /cards` and one `GET /debt-summary`, with 1 and with 6 cards: the count must be **the same**. It ties the implementation only to «reads go through the registered models», which the harness already requires (the in-memory collection has no `aggregate`).

> **Decided — D11: requirement number, reversals and the approved tests that change.** RF-48 in the Specification (version 2.2) and `CA-RF48-nn` (see the notice at the top). **Reversals and alignments registered:** (1) **5.1.1 D8** («with migration») → the three new fields are optional and need **no migration**, by ADR-003 (there is no real data yet) and because a missing field reads as `null`; (2) the note of **5.3.1** («credit limit, cut-off day or payment day are not stored») is superseded by this package; (3) **D2 aligns with D5 of 5.3.2** (see D2), no conflict. **Approved criteria and tests that change** (authorized by the architect): the «exactly these fields» of the card in 5.1.2 (`CARD_KEYS` and `expectedCard` in `test/cards/cards-harness.ts`; `cards-create.integration.spec.ts` line 28; `cards-query.integration.spec.ts` lines 31 and 61), the contract `coordination/contracts/tarjetas.md` («`null` → 400» now has the exception of D7) and the description of the `cards` tag in `src/common/swagger.ts`.

---

## RF-48 — Pending debt of a card (`totalDebt` in `GET /cards`)

Unless stated otherwise, «list» is `GET /cards` and the card is found in `items` by its `id`; the figures are those of «Test data».

### CA-RF48-01 — The promoter's reference purchase

- **Given** «Visa» with only purchase A ($1.254.700 in 12 installments at 29,21 % E.A., `firstPayment` 2026-12), no charges and no payments
- **When** the list is requested
- **Then** `totalDebt` is `1437625.59806253` (twelve installments of `119802.13317188`; `totalDebt / 12` is `119802.13` to 2 decimals) and it equals `outstandingBalance + installments` of `GET /cards/<visa>/projection?month=2026-12`

> Depends on D1.

### CA-RF48-02 — The base scenario: installments, cash advance; the fixed charges are not debt

- **Given** «Visa» base (A, cash advance B, C, charges of 55000 active and «Gimnasio» 60000 inactive) with `paymentDay` 20
- **When** the list is requested, then «Gimnasio» is activated with `PATCH …/charges/<gimnasio> { "active": true }` and it is requested again
- **Then** `totalDebt` is `2057798.94036569` (all the installments `12A + 6B + C`; **not** `2112798.94`: the 55000 of charges are not in it) and is not rounded to cents or pesos; after activating «Gimnasio» `totalDebt` is **the same** and `nextPayment.amount` goes from `346270.05016469` to `406270.05016469` (the charges are in what is paid that month)

> Depends on D1.

### CA-RF48-03 — It agrees with the projection of the reference month

- **Given** «Visa» base, then with a payment of 300000 dated `2026-12-05`, then with another payment of 346270.05 dated `2026-12-06` (646270.05 in the month), in this order
- **When** the list and `GET /cards/<visa>/projection?month=2026-12` are read after each step
- **Then** `totalDebt` equals `outstandingBalance + max(0, installments − max(0, paid − fixedCharges))` of the projection every time: `2057798.94036569`, `1812798.94036569` and `1766528.89020100`

> Depends on D1 and D2. Checked only through the two responses.

### CA-RF48-04 — A card without purchases or charges owes zero

- **Given** the cards «Vacía» (nothing registered) and a card with only an **inactive** charge
- **When** the list is requested
- **Then** both have `totalDebt` exactly `0` (the number `0`: not `null`, not missing, not `NaN`) and 200 (it is not an error)

### CA-RF48-05 — A card with a purchase but only inactive charges counts only the installments

- **Given** «Visa» with only purchase A and an inactive charge of 60000
- **When** the list is requested
- **Then** `totalDebt` is `1437625.59806253`

### CA-RF48-06 — A card with only fixed charges owes zero

- **Given** «Solo cargos» (one active charge of 55000, no purchases) with `paymentDay` 20
- **When** the list is requested, then a payment of 55000 dated `2026-12-10` is registered and it is requested again
- **Then** `totalDebt` is exactly `0` both times (a fixed charge is not a debt, D1; a payment never makes it negative) while `nextPayment.amount` is `55000` and then `0` (what is paid that month)

> Depends on D1.

### CA-RF48-07 — A purchase whose first payment has not arrived counts in full

- **Given** «Futura» (purchase D, three installments from 2027-02)
- **When** the list is requested with the clock at `2026-12-15`, `2027-02-15`, `2027-03-15` and `2027-05-15`
- **Then** `totalDebt` is `250434.74150369` (three installments) in the first two, `166956.49433579` (two) in the third and `0` in the fourth

> Depends on D1.

### CA-RF48-08 — A finished purchase owes nothing; the month of its last installment still does

- **Given** a card with only purchase E ($100.000 in 2 installments, `firstPayment` 2026-09)
- **When** the list is requested with the clock at `2026-09-15`, `2026-10-15` and `2026-11-15`
- **Then** `totalDebt` is `103249.33373294` (both installments), `51624.66686647` (the last one, in its own month) and `0`

> Depends on D1.

### CA-RF48-09 — Installments of past months are not counted

- **Given** a card with purchase A with `firstPayment` `2026-06` (installments from June 2026 to May 2027)
- **When** the list is requested with the clock at `2026-12-15`
- **Then** `totalDebt` is `718812.79903126` (the six installments from December to May); the five of June to November are assumed paid and are not part of it

> Depends on D1: this is its known cost (arrears are not seen).

### CA-RF48-10 — Each purchase keeps its own rate and its own flag

- **Given** «Visa» with purchase A (0,2921); then `PATCH /cards/<visa>` `{ "effectiveAnnualRate": 0.31 }` and purchase F ($1.254.700 in 12, `firstPayment` 2026-12); and «Débito» (flag on) with a purchase of $80.000 in 1 installment and another of $80.000 in 2 installments, both from 2026-12
- **When** the list is requested, then «Débito» is edited with `{ "interestFreeSingleInstallment": false }` and the list is requested again
- **Then** «Visa» gives `2885571.64183366` (`12A + 12F`: A keeps 0,2921, RF-25); «Débito» gives `162599.46698635` (the single installment without interest, `80000`, plus `2 × 41299.73349318`: the flag only exempts the single installment) and the same after the edit (each purchase keeps the flag it copied)

> Depends on D1.

### CA-RF48-11 — A cash advance is a purchase

- **Given** a card with only the cash advance B ($500.000 in 6 installments, 2026-12), whose `BORROWED_MONEY` transaction exists
- **When** the list is requested
- **Then** `totalDebt` is `538446.51037242` (`6B`): the debt is the installments with interest, not the 500.000 received

> Depends on D1.

### CA-RF48-12 — A zero rate: the value divided by the installments

- **Given** «Cero» (rate 0) with purchase G ($120.000 in 12, 2026-12)
- **When** the list is requested, then a payment of 10000 dated `2026-12-02` is registered and it is requested again
- **Then** `totalDebt` is exactly `120000` and then exactly `110000` (`120000 − 10000`: the payment covers the month's installment)

> Depends on D1 and D2.

### CA-RF48-13 — The reference month is the month of today

- **Given** «Visa» base and the clock at `2027-01-15T12:00:00Z`
- **When** the list is requested
- **Then** `totalDebt` is `1766528.89020100` (`11A + 5B`): the installment of December is not pending any more, and there are no charges in the debt

> Depends on D1 and D5.

### CA-RF48-14 — The month of today depends on `X-Time-Zone`

- **Given** «Visa» base and the instant `2027-01-01T03:00:00Z` (December 31 in Bogotá)
- **When** the list is requested with `X-Time-Zone: America/Bogota` and then without the header
- **Then** the first gives `2057798.94036569` (December) and the second `1766528.89020100` (January)

> Depends on D5. Variant (gate A): a payment dated `2026-12-31` is read from `America/Bogota` (still December: it lowers the debt by `100000 − 55000`) and from `Pacific/Auckland` and UTC (already January: it does not count). A payment counts by its **calendar date**, whatever the client's zone.

## RF-48 — How the payments already made lower the debt

### CA-RF48-15 — The payments of the month are deducted

- **Given** «Visa» base and a payment of 300000 dated `2026-12-05`
- **When** the list is requested, then a second payment of 46270.05 dated `2026-12-20` is registered and it is requested again
- **Then** `totalDebt` is `1812798.94036569` (`300000 − 55000` of charges comes off the month's installments) and then `1766528.89036569` (the month is covered but for `0.00016469`)

> Depends on D2.

### CA-RF48-16 — Paying the month's estimate rounded to the cent leaves the future installments plus the remainder

- **Given** «Visa» base and a payment of `346270.05` dated `2026-12-05` (the estimate of the month rounded down to the cent)
- **When** the list is requested
- **Then** `totalDebt` is `1766528.89036569`, which is the projection's `outstandingBalance` (`1766528.89020100`) plus the `0.00016469` not paid

> Depends on D2.

### CA-RF48-17 — A payment above the month's total does not lower the future installments

- **Given** «Visa» base and a payment of 400000 dated `2026-12-05`
- **When** the list is requested
- **Then** `totalDebt` is `1766528.89020100` (the `outstandingBalance`: the 53729.95 over the month's total is not carried to January and is not subtracted from it)

> Depends on D2.

### CA-RF48-18 — The debt never goes below what is still to come; it is never negative

- **Given** «Visa» base with a payment of 3000000 dated `2026-12-05`; «Vacía» with a payment of 50000; and «Solo cargos» with a payment of 55000
- **When** the list is requested
- **Then** «Visa» is exactly `1766528.89020100` (it is not lowered by the 2653729.95 that the payment exceeds the month's total), and «Vacía» and «Solo cargos» are exactly `0` (never negative, never `−0`)

> Depends on D1 and D2.

### CA-RF48-19 — Only the payments dated in the reference month count, the month's ends included

- **Given** «Visa» base and payments of 100000 dated `2026-11-30` and `2027-01-01`, and then of 100000 dated `2026-12-01` and 100000 dated `2026-12-31`
- **When** the list is requested after the first two, and after the last two
- **Then** `totalDebt` is `2057798.94036569` (the first two do not count) and then `1912798.94036569` (the last two do: `200000 − 55000 = 145000` less)

> Depends on D2. Variant (gate A): with `X-Time-Zone` `America/Bogota` and `Pacific/Auckland` (the clock `2026-12-15T12:00:00Z` is December 15 and 16) the same two cases give the same results: the payments of `2026-11-30`, `2026-12-01`, `2026-12-31` and `2027-01-01` count by their calendar date, never shifted by the zone.

### CA-RF48-20 — Only `CARD_PAYMENT` transactions of that card and that user lower it

- **Given** «Visa» base, and in the database: a payment of «Débito» of 700000 dated `2026-12-08`; the cash advance of «Visa» (`BORROWED_MONEY` with its `cardId`, 500000, 2026-12-10); an ordinary expense of 20000; a payment toward a debt of 30000 (without `cardId`); a payment of user B of 90000 on B's «Visa»; and the base payment of 300000 of A on «Visa» dated `2026-12-05`
- **When** A requests the list
- **Then** the debt of A's «Visa» is `1812798.94036569`: only the 300000 was counted

> Depends on D2.

### CA-RF48-21 — The figure is calculated on reading and reflects every change

- **Given** «Visa» base with its list already read (`2057798.94036569`)
- **When** the user, one change at a time, registers a payment of 300000, deletes it (`DELETE /cards/<visa>/payments/<id>`), deactivates «Netflix», deletes purchase C and changes B to 3 installments, requesting the list after each one
- **Then** the debt goes `1812798.94036569`, back to `2057798.94036569`, `2057798.94036569` (deactivating a charge changes nothing in the debt), `1976072.10843495` (without C: `−81726.83193074`) and `1959364.64286187` (B in 3 installments of `173913.01493311` instead of 6 of `89741.08506207`); every value also equals what the projection of the month gives (CA-RF48-03), and none is stale (nothing is cached)

> Depends on D1 and D2.

## RF-48 — The new data of the card (`creditLimit`, `cutoffDay`, `paymentDay`)

### CA-RF48-22 — Create a card with the three data

- **Given** a user with a session
- **When** they send `POST /cards` with `{ "name": "Visa Bancolombia", "effectiveAnnualRate": 0.2921, "creditLimit": 5000000, "cutoffDay": 25, "paymentDay": 10 }`
- **Then** it responds `201` and the card has `creditLimit` `5000000` (exact), `cutoffDay` `25` and `paymentDay` `10`; the single document in the database has the user's `userId` and those three values

> Depends on D6 for what else the response carries.

### CA-RF48-23 — Without the data, they are `null`, and the existing cards stay valid

- **Given** a card created without the three data, and another seeded directly in the database as before this change (without the three fields at all)
- **When** the list is requested, a card is requested by id and the seeded one is renamed with `PATCH`
- **Then** both have `creditLimit`, `cutoffDay` and `paymentDay` equal to `null` (strictly `null`: not `0`, not missing), `availableCredit` `null` and `nextPayment` `null`; nothing fails and no migration is needed (ADR-003); the rename works

> Depends on D6, D11.

### CA-RF48-24 — Edit each data alone

- **Given** a card with name «Visa», rate 0,2921, the flag on and the three data of CA-RF48-22
- **When** it is edited, one request at a time, with `{ "creditLimit": 8000000 }`, `{ "cutoffDay": 3 }` and `{ "paymentDay": 28 }`
- **Then** each responds `200`, changes only that data and leaves everything else exactly as it was (name, rate, flag and the other two data); `updatedAt` moves forward and `createdAt` does not

### CA-RF48-25 — Valid values and limits

- **Given** a user with a session
- **When** they create cards with `creditLimit` `0`, `-0` (raw JSON text `-0`), `0.01`, `0.29`, `1.15`, `8.2` (decimals that floating point does not represent exactly), `1500000.5` and `999999999999`, and with `cutoffDay` and `paymentDay` `1` and `31`; and they edit a card with the same values
- **Then** every request responds `201` or `200` and saves the exact value (0 is saved as `0`, not as «no limit»; `-0` is accepted as a valid `0` and is saved and returned as `0`, checked with `Object.is`)

> Depends on D8.

### CA-RF48-26 — `creditLimit` invalid

- **Given** a user with a session
- **When** they send `creditLimit` `-1`, `-0.01`, `"5000000"` (text), `true`, `[]`, `{}`, `0.001`, `1000000000000`, `999999999999.01` and `1e400` (raw JSON text; it is read as an infinite number), in `POST` and in `PATCH`
- **Then** each responds `400` with `message` as an array and a text in Spanish that starts with `creditLimit`, and nothing is saved or changed

> Depends on D8. `1e400` comes from the review's nit 13. `-0` is **valid** (architect's adjustment, 2026-12-23): it is accepted as `0`, see CA-RF48-25.

### CA-RF48-27 — `cutoffDay` and `paymentDay` invalid

- **Given** a user with a session
- **When** they send, for each of the two fields, `0`, `32`, `-1`, `1.5`, `"15"`, `true`, `[]`, `{}` and `99`, in `POST` and in `PATCH`
- **Then** each responds `400` with a text in Spanish that starts with the name of that field (`cutoffDay` or `paymentDay`), and nothing is saved or changed

### CA-RF48-28 — `null` and removing a saved data

- **Given** a card with the three data of CA-RF48-22
- **When** it is edited with `{ "creditLimit": null }`, `{ "cutoffDay": null }` and `{ "paymentDay": null }`; and three cards are created, one with `"creditLimit": null`, one with `"cutoffDay": null` and one with `"paymentDay": null`
- **Then** each `PATCH` responds `200` with that data `null` and the others untouched; `availableCredit` and `nextPayment` are `null` after removing the limit and the payment day; each created card has that data `null` (the same as not sending it; the three fields are tested the same way); while `{ "name": null }`, `{ "effectiveAnnualRate": null }` and `{ "interestFreeSingleInstallment": null }` keep answering `400`

> Depends on D7.

### CA-RF48-29 — The cut-off day and the payment day are independent; the cut-off day changes nothing

- **Given** cards created with (`cutoffDay`, `paymentDay`) = (25, 10), (10, 25), (15, 15), (31, 1) and (1, 31)
- **When** they are created; and a card with purchases receives `PATCH { "cutoffDay": 25 }`, and then a new purchase dated `2026-12-28` (after the cut-off day) with `firstPayment` `2026-12`
- **Then** all five cards are accepted (the days are not validated against each other); after setting `cutoffDay`, the purchases of the card (`firstPayment`, `installment`, `lastPaymentMonth`), `GET …/projection` and its `details`, `totalDebt` and `nextPayment.amount` are **identical** to what they were before; the new purchase keeps the `firstPayment` that was sent (it does not move to January); `totalDebt` grows by exactly its installments

### CA-RF48-30 — The calculated figures are not accepted in the body

- **Given** a user with a session and a card
- **When** they send `totalDebt`, `availableCredit` or `nextPayment` (each alone, with a valid value) in `POST /cards` and in `PATCH /cards/:id`, and also `userId`, `id`, `createdAt`
- **Then** each responds `400` with a text that starts with or mentions the field (the strict `ValidationPipe`), and nothing is saved

### CA-RF48-31 — What was already valid in `PATCH` stays as it was

- **Given** a card of the user
- **When** they send `{}`, `{ "foo": 1 }`, `{ "name": "otra tarjeta existente" }` (duplicate, any case) and `{ "paymentDay": 20 }`
- **Then** the first two respond `400`, the duplicate `409 Ya existe una tarjeta con ese nombre` and the last `200`: a body with only one of the new data counts as «at least one field»

## RF-48 — The available credit (`availableCredit`)

### CA-RF48-32 — The limit minus the debt

- **Given** «Visa» base with `creditLimit` 3000000
- **When** the list is requested
- **Then** `availableCredit` is `942201.05963431` (`3000000 − 2057798.94036569`) and `creditLimit` is `3000000`

> Depends on D1. It is the limit minus the **committed** debt with interest, not the bank's real available credit (CA-RF48-77).

### CA-RF48-33 — It can be negative and is not clamped

- **Given** «Visa» base with `creditLimit` 2000000
- **When** the list is requested
- **Then** `availableCredit` is `−57798.94036569`

### CA-RF48-34 — A limit of zero is a limit; without a limit it is `null`

- **Given** «Visa» base with `creditLimit` 0, «Vacía» with `creditLimit` 0, and «Cero» without limit
- **When** the list is requested
- **Then** «Visa» has `availableCredit` `−2057798.94036569`, «Vacía» has `0` (the number, not `null`) and «Cero» has `null` (even though it has a debt of 120000)

### CA-RF48-35 — It follows the payments and the edits of the limit

- **Given** «Visa» base with `creditLimit` 3000000
- **When** a payment of 300000 dated `2026-12-05` is registered, then the limit is changed to 4000000, then removed with `null` (D7), requesting the list after each step; and a card with a limit and no debt is read
- **Then** `availableCredit` is `1187201.05963431`, `2187201.05963431` and `null`; the card without debt has `availableCredit` equal to its `creditLimit`

> Depends on D2 and D7.

## RF-48 — The next payment (`nextPayment`)

### CA-RF48-36 — The next payment of the month: date and amount (the charges are in it)

- **Given** «Visa» base with `paymentDay` 20 and no payments
- **When** the list is requested
- **Then** `nextPayment` is `{ "date": "2026-12-20", "amount": 346270.05016469 }` (installments `291270.05016469` + the active charges `55000`; the date is a `YYYY-MM-DD` text and the amount an unrounded number), while `totalDebt` is `2057798.94036569`: the amount to pay this month includes the fixed charges, the debt does not

> Depends on D1.

### CA-RF48-37 — If today is the payment day, the date is today

- **Given** «Visa» base with `paymentDay` 15 and the clock at `2026-12-15T12:00:00Z`
- **When** the list is requested
- **Then** `nextPayment.date` is `"2026-12-15"` (today counts) and the amount is that of December

### CA-RF48-38 — If the day already passed, it is next month (also across the year)

- **Given** «Visa» base with `paymentDay` 5 and the clock at `2026-12-15`
- **When** the list is requested
- **Then** `nextPayment` is `{ "date": "2027-01-05", "amount": 264543.21823395 }` (the estimate of **January**: `A + B + 55000`)

### CA-RF48-39 — The day is adjusted to the last day of short months

- **Given** «Solo cargos» (so the amount is always `55000`) with `paymentDay` 31, and then the same card with 30
- **When** the list is requested, with day 31, with the clock at `2026-02-10`, `2026-02-28`, `2026-03-01`, `2026-04-10`, `2026-04-30`, `2026-05-01` and `2026-12-31`, and with day 30 at `2028-02-10` (leap year)
- **Then** `nextPayment.date` is, with day 31: `2026-02-28`, `2026-02-28` (today), `2026-03-31` (a short month does not shift the next one), `2026-04-30`, `2026-04-30` (today), `2026-05-31` and `2026-12-31` (today); with day 30 on `2028-02-10`: `2028-02-29`; and `nextPayment.amount` is `55000` in every row

> The full calendar is CA-RF48-71 and 72.

### CA-RF48-40 — The date is today's in the client's zone

- **Given** «Visa» base with `paymentDay` 30 and the instant `2026-12-01T03:00:00Z` (November 30 in Bogotá)
- **When** the list is requested with `X-Time-Zone: America/Bogota` and then without the header
- **Then** the first gives `{ "date": "2026-11-30", "amount": 55000 }` (today in Bogotá is the payment day; the estimate of November has only the charges) and the second `{ "date": "2026-12-30", "amount": 346270.05016469 }`

> Depends on D5. Variant (gate A): a payment of 20000 dated `2026-11-30` lowers the amount to `35000` in the Bogotá case (the month of the date is November) and does not change the December amount seen from UTC or `Pacific/Auckland`.

### CA-RF48-41 — The payments of that month are subtracted, with a minimum of 0

- **Given** «Visa» base with `paymentDay` 20
- **When** payments are registered, requesting the list after each: 300000 dated `2026-12-05`; then 46270.05 dated `2026-12-18`; then 10 more dated `2026-12-19`
- **Then** `nextPayment.amount` is `46270.05016469`, `0.00016469` and `0` (never negative); the `date` is `2026-12-20` throughout

### CA-RF48-42 — Only the payments of the month of the date lower it (also future-dated ones)

- **Given** «Visa» base with `paymentDay` 5 (next date `2027-01-05`)
- **When** a payment of 300000 dated `2026-12-05` is registered, and then one of 100000 dated `2027-01-02`, requesting the list after each
- **Then** `nextPayment.amount` is `264543.21823395` (a December payment does not lower January's) and then `164543.21823395` (a payment dated in January lowers it even though that day has not arrived)

### CA-RF48-43 — The amount is what is in force that month, no more

- **Given** «Visa» base with `paymentDay` 5 and the clock at `2027-05-20T12:00:00Z`; and «Futura» with `paymentDay` 10 and no charges at `2027-01-15`, and with `paymentDay` 5 at `2026-12-15`
- **When** the list is requested
- **Then** «Visa» gives `{ "date": "2027-06-05", "amount": 174802.13317188 }` (A plus the charges; B and C already ended); «Futura» at `2027-01-15` gives `{ "date": "2027-02-10", "amount": 83478.24716790 }` and at `2026-12-15` with day 5 gives `{ "date": "2027-01-05", "amount": 0 }` (its first installment is February)

### CA-RF48-44 — Without a payment day, there is no next payment

- **Given** «Visa» base with debt and `creditLimit`, without `paymentDay`; and the same with only `cutoffDay` 25
- **When** the list is requested
- **Then** `nextPayment` is strictly `null` in both (`availableCredit` and `totalDebt` are still calculated)

### CA-RF48-45 — With a payment day and nothing to pay, the amount is 0 but there is a date

- **Given** «Vacía» with `paymentDay` 10
- **When** the list is requested
- **Then** `nextPayment` is `{ "date": "2027-01-10", "amount": 0 }` (the 10th of December already passed on the 15th): a card with a payment day is never `null` just because it owes nothing

### CA-RF48-46 — It agrees with the projection and the payments of the month

- **Given** «Visa» base with `paymentDay` 20 in several states: no payments, a payment of 300000, a payment of 400000 (all dated December) and the clock at `2026-12-25` (next date in January)
- **When** the list and `GET /cards/<visa>/projection?month=<month of nextPayment.date>` are read
- **Then** `nextPayment.amount` equals `max(0, total − paid)` of that projection (that is, `max(0, −difference)`) every time

### CA-RF48-47 — The exact shape of `nextPayment`

- **Given** a card with `paymentDay`
- **When** the list is requested
- **Then** `nextPayment` has **exactly** the keys `amount` (number) and `date` (text `YYYY-MM-DD`), nothing else

## RF-48 — `GET /cards`: shape, session, effects and performance

### CA-RF48-48 — The twelve keys, the order and the empty case

- **Given** user A with «Visa», «Cero» and «Vacía» (some with the three data and some without), and a user with no cards
- **When** each requests the list
- **Then** A gets `{ items }` with exactly the twelve keys of the contract in every card, the types of the contract (`null` where it applies), the cards ordered by name without distinguishing case as before, and no `userId`, `_id` or `__v`; the other user gets `{ "items": [] }`

> Depends on D6.

### CA-RF48-49 — The time-zone header and the parameters

- **Given** a user with cards
- **When** the list is requested with `X-Time-Zone: Zona/Invalida`, with an empty header, and with a parameter (`?month=2026-12`, `?userId=…`)
- **Then** each responds `400` (the zone ones with a text that starts with `X-Time-Zone`); without the header it responds `200` using UTC

> Depends on D5. The same header rule for the other card routes is CA-RF48-81.

### CA-RF48-50 — Each user sees only their own data

- **Given** user A with «Visa» base and user B with a card also named «Visa» with other purchases, charges, payments, limit and payment day
- **When** each requests the list
- **Then** the debt, the available credit and the next payment of each come only from their own data (the user comes from the JWT); a card of the other is never shown

### CA-RF48-51 — Without a session there is no access

- **When** `GET /cards` and `GET /debt-summary` are called without a token or with an invalid one, and `POST /cards` and `PATCH /cards/:id` with the new data
- **Then** all respond `401` (`INVALID_SESSION`) and nothing is saved

### CA-RF48-52 — Reading writes nothing and is repeatable

- **Given** «Visa» base, a card payment, saved idempotency keys, and the variable `IDEMPOTENCY_REQUIRED` enabled
- **When** the list is requested several times, with and without an `Idempotency-Key`, and also with every collection configured so that every write fails
- **Then** every answer is `200` and identical; there is no `Idempotent-Replayed` header, no key is saved, and the collections of cards (and their `updatedAt`), purchases, charges, transactions and idempotency are unchanged

### CA-RF48-53 — Reading does not change the other endpoints

- **Given** the answers (status and body) of `GET /cards/<visa>/projection?month=2026-12`, `GET /cards/<visa>/purchases`, `GET /cards/<visa>/payments`, `GET /debts` and `GET /reports/period?month=2026-12`
- **When** `GET /cards` and `GET /debt-summary` are called several times
- **Then** every one of those answers is identical to the one before

### CA-RF48-54 — The number of reads does not grow with the number of cards

- **Given** a user with 1 card and another with 6 cards, each card with purchases, charges and a payment, and a counter on the reads (`find`, `findOne`, `countDocuments`, `exists`) of the purchases, charges and transactions collections
- **When** `GET /cards` is called once for each user, and `GET /debt-summary` once for each
- **Then** the number of reads on each of the three collections is **the same** with 1 and with 6 cards, in each endpoint (the debt is not calculated with one projection per card)

> Depends on D10.

### CA-RF48-55 — A card that is removed stops counting

- **Given** «Solo cargos» (debt 0, a charge of 55000) and «Vacía», and «Visa» base (with purchases)
- **When** «Solo cargos» is deleted (`DELETE /cards/<id>`, its charge goes with it) and «Visa» is deleted
- **Then** «Solo cargos» disappears from the list; the `cards` figure of the summary does not change by its deletion (it owed 0); the deletion of «Visa» still answers `409` (it has purchases) and its debt stays

## RF-48 — The new figures in the other card responses

### CA-RF48-56 — `POST /cards` answers the full shape

- **Given** a user with a session and the clock at `2026-12-15`
- **When** they create a card with `creditLimit` 5000000 and `paymentDay` 10, and another without the three data
- **Then** the first responds `201` with the twelve keys: `totalDebt` `0`, `availableCredit` `5000000` and `nextPayment` `{ "date": "2027-01-10", "amount": 0 }`; the second has the three data `null`, `totalDebt` `0`, `availableCredit` `null` and `nextPayment` `null`

> Depends on D6 and D5 (the header is accepted).

### CA-RF48-57 — `GET /cards/:id` gives the same card as the list

- **Given** «Visa» base with `creditLimit`, `paymentDay` and a payment
- **When** it is requested by id and in the list
- **Then** the twelve keys and every value are identical in both; another user's or a nonexistent id keeps answering `404 Tarjeta no encontrada` and a malformed one `400`

> Depends on D6.

### CA-RF48-58 — `PATCH /cards/:id` answers recalculated figures

- **Given** «Visa» base without limit or payment day
- **When** it is edited with `{ "creditLimit": 3000000 }`, then with `{ "paymentDay": 20 }`, then with `{ "effectiveAnnualRate": 0.31 }`
- **Then** the responses carry `availableCredit` `942201.05963431`, then `nextPayment` `{ "date": "2026-12-20", "amount": 346270.05016469 }`, and in the third `totalDebt` still `2057798.94036569` (the new rate applies only to later purchases)

> Depends on D6.

## RF-48 — The debt summary (`GET /debt-summary`)

### CA-RF48-59 — The three keys

- **Given** user A with the cards and the loans of «Test data»
- **When** they call `GET /debt-summary`
- **Then** it responds `200` with exactly the keys `cards`, `loans` and `total`, all numbers (no `userId`, `_id`, `items` or any other)

> Depends on D4 for the route.

### CA-RF48-60 — `cards` is the sum of the cards' `totalDebt`

- **Given** the four cards «Visa» base, «Cero», «Futura» and «Vacía»
- **When** they call the summary and the list of cards
- **Then** `cards` is `2428233.68186937` and equals the sum of the `totalDebt` of the four cards of the list (`2057798.94036569 + 120000 + 250434.74150369 + 0`); and it keeps being equal after a payment of 300000 on «Visa», after deleting a purchase and after changing a rate (the two endpoints cannot disagree)

> Depends on D1, D2 and D5.

### CA-RF48-61 — `loans` is what the user owes: the `totalOwed` of `GET /debts`

- **Given** the debts «Pedro» (550.000), «Ana» (1.250.000), «Luis» (1.020.000) and «Zoe» (−100.000, settled)
- **When** they call the summary and `GET /debts`
- **Then** `loans` is `2820000` and equals `totalOwed`; «Zoe»'s negative balance does not subtract (it would be `2720000`) and a debt already settled in zero adds nothing

> Depends on D3.

### CA-RF48-62 — The total is the sum

- **Given** the four cards and the four debts
- **When** they call the summary
- **Then** `total` is `5248233.68186937` (`cards + loans`, to 6 decimals, unrounded)

### CA-RF48-63 — Without cards, without debts, or without anything

- **Given** a user with only debts, one with only cards, and one with neither (also a user with cards that owe zero)
- **When** each calls the summary
- **Then** the first gets `cards` `0` and `total` equal to `loans`; the second `loans` `0` and `total` equal to `cards`; the third `{ "cards": 0, "loans": 0, "total": 0 }` (the numbers `0`, not `null` and not an error)

### CA-RF48-64 — «Today» is the client's day

- **Given** the instant `2026-12-15T03:00:00Z` (December 14 in Bogotá) and the data of «Test data»
- **When** they call the summary with `X-Time-Zone: America/Bogota` and without the header
- **Then** `loans` is `2800000` in Bogotá («Luis» has not completed his month) and `2820000` without the header; `cards` is the same in both (December); `total` differs by exactly `20000`

> Depends on D5.

### CA-RF48-65 — It reflects every operation at once

- **Given** the summary already read (`cards` `2428233.68186937`, `loans` `2820000`)
- **When** A registers, one at a time, a card payment of 300000 dated `2026-12-05` on «Visa», a debt payment of 550000 to «Pedro», a new loan received of 100000 from «Pedro» (his debt was settled by the payment, so it opens a new one), and a cash advance of 500000 in 6 installments dated `2026-12-10` with `firstPayment` `2026-12` on «Futura» (rate 0,2921)
- **Then** `cards` drops by `245000` (the 300000 first covers the 55000 of charges, which are not debt), `loans` drops by `550000`, `loans` rises by `100000`, and `cards` rises by `538446.51037242` (the installments of the advance, not the 500000 received): money received through a loan does not lower the card debt and the card payment does not lower the loans

> Depends on D1 and D2.

### CA-RF48-66 — Each user is calculated alone

- **Given** user A with the data of «Test data» and user B with other cards, purchases, payments and loans (also a card and a debtor with the same names)
- **When** each calls the summary
- **Then** each gets only their own figures, and a user with no data gets zeros while the other has debt

### CA-RF48-67 — Session, parameters and time zone

- **When** `GET /debt-summary` is called without a token or with an invalid one; with a parameter (`?month=2026-12`, `?userId=…`, `?from=2026-12`); and with `X-Time-Zone` `Zona/Invalida` or empty
- **Then** the first responds `401 INVALID_SESSION`, and the others `400 VALIDATION_ERROR` (`message` is an array; the zone one starts with `X-Time-Zone`); nothing changes

> Depends on D4 and D5.

### CA-RF48-68 — It writes nothing, needs no `Idempotency-Key` and is repeatable

- **Given** the data of «Test data», idempotency keys already saved and `IDEMPOTENCY_REQUIRED` enabled
- **When** the summary is called several times, with and without an `Idempotency-Key`, and with every collection configured so that writes fail
- **Then** every answer is `200` and identical, without the header `Idempotent-Replayed`, no key is saved and the collections (cards, purchases, charges, transactions, debts, idempotency keys) are unchanged

### CA-RF48-69 — If reading fails there is no partial answer

- **Given** the data of «Test data» and the read of debts (or of purchases) made to fail
- **When** the summary is called
- **Then** it responds `500 INTERNAL_ERROR` with no body of figures (never `{ "cards": …, "loans": 0 }`)

> The harness has to be able to make reads fail (today it only simulates failing writes); the tester adds that helper in `test/`.

### CA-RF48-70 — The account's deletion leaves nothing

- **Given** a user with cards that carry `creditLimit`, `cutoffDay` and `paymentDay`, purchases, payments and debts
- **When** the account is deleted (`DELETE /users/me`)
- **Then** no `cards` document of the user remains (the field is `userId`, like every collection with user data); nothing about the debt is stored, so there is nothing else to delete; and a user who registers again gets `{ "cards": 0, "loans": 0, "total": 0 }`

## RF-48 — The calculation as pure functions (D9)

Unless stated otherwise, `purchases` and `charges` are those of «Visa» base and a payment is `{ amount, date }` with `date` a `Date` at 00:00 UTC.

### CA-RF48-71 — `nextPaymentDate`: the calendar table

- **Given** `nextPaymentDate(paymentDay, today)`
- **When** it is called with the rows (today, paymentDay) → date: (2026-12-15, 20) → 2026-12-20; (2026-12-15, 15) → 2026-12-15; (2026-12-15, 5) → 2027-01-05; (2026-12-31, 31) → 2026-12-31; (2026-12-31, 1) → 2027-01-01; (2026-01-31, 31) → 2026-01-31; (2026-01-31, 30) → 2026-02-28; (2026-01-30, 31) → 2026-01-31; (2026-02-10, 31) → 2026-02-28; (2026-02-28, 31) → 2026-02-28; (2026-02-28, 29) → 2026-02-28; (2026-02-28, 28) → 2026-02-28; (2026-03-01, 31) → 2026-03-31; (2026-03-31, 30) → 2026-04-30; (2026-04-10, 31) → 2026-04-30; (2026-04-30, 31) → 2026-04-30; (2026-05-01, 31) → 2026-05-31; (2026-06-30, 1) → 2026-07-01; (2026-11-30, 30) → 2026-11-30; (2027-02-28, 30) → 2027-02-28; (2028-02-10, 30) → 2028-02-29; (2028-02-29, 31) → 2028-02-29; (2028-03-01, 29) → 2028-03-29
- **Then** each returns the date of its row

### CA-RF48-72 — `nextPaymentDate`: for every day of three years and every payment day

- **Given** every `today` from `2026-01-01` to `2028-12-31` and every `paymentDay` from 1 to 31 (leap year 2028 included)
- **When** `nextPaymentDate` is called, and its answer is compared with an independent oracle written in the test (walk day by day from `today` to the first date whose day is `min(paymentDay, last day of its month)`)
- **Then** the answer is always that date: it is never before `today`, **never more than 30 days after it** (the tester checked with an independent scan that 30 is the real maximum: for example 2026-01-02 with day 1 gives 2026-02-01), and its day is the payment day or the last day of its month

### CA-RF48-73 — `calculateCardDebt`

- **Given** `calculateCardDebt({ today, purchases, charges, payments })`
- **When** it is called with «Visa» base at `2026-12-15` and, one call each: no payments; a payment of 300000 dated `2026-12-05`; of 400000; of 3000000; of 40000 and of 55000 (both below or equal to the charges); of 55001; payments dated `2026-11-30` and `2027-01-01` only; `today` `2027-01-15`; no purchases and no charges; only the inactive charge; only an active charge; the order of the arrays reversed; and `today` `2026-12-31` and `2026-12-01`
- **Then** it returns `2057798.94036569`, `1812798.94036569`, `1766528.89020100`, `1766528.89020100`, `2057798.94036569`, `2057798.94036569`, `2057797.94036569`, `2057798.94036569`, `1766528.89020100`, `0`, `0`, `0`, the same as the first, and `2057798.94036569` for both days of December (6 decimals); it never returns `NaN`, a negative number or `−0`

> Depends on D1, D2 and D9.

### CA-RF48-74 — `calculateNextPayment`, purity and invalid input

- **Given** `calculateNextPayment({ paymentDay, today, purchases, charges, payments })`
- **When** it is called with «Visa» base, `paymentDay` 20, `today` `2026-12-15`, no payments / a payment of 300000 dated `2026-12-05` / a payment of 400000; with `paymentDay` 5 and a payment dated `2027-01-02` of 100000; with `paymentDay` `null` and with `undefined`; and with `paymentDay` `0`, `32`, `1.5`, `"5"` and `today` `"2026-13-01"`, `"15-12-2026"`
- **Then** it returns `{ date: "2026-12-20", amount: 346270.05016469 }`, `{ … amount: 46270.05016469 }`, `{ … amount: 0 }`, `{ date: "2027-01-05", amount: 164543.21823395 }`, `null` and `null`; the invalid ones **throw** a `RangeError` with a message that contains the field name (`paymentDay` or `today`) and never return `NaN`; and none of the three functions modifies the arrays or the objects it receives, and each gives the same result when called twice

> Depends on D9.

## RF-48 — Documentation and registration (CLAUDE.md §7)

CA-RF48-76 and 77 are checked in two ways (review nit 15): (1) **automatic and structural**: `src/common/swagger.spec.ts` (tag, summary, detailed description, error responses, `description` and `example` on every property) plus a **keyword check** on the descriptions (each listed word or stem must appear, in any order; no full sentence is fixed); and (2) a **review checklist** that the architect or the reviewer ticks by reading `/api/docs`, which is **not** an automated test (prose is not frozen in a test).

### CA-RF48-75 — The application registers the summary module

- **Given** the application module (`AppModule`) and the module that publishes the summary (D4: `src/debt-summary/debt-summary.module.ts`, class `DebtSummaryModule`)
- **When** the imports of `AppModule` and the controllers of that module are inspected
- **Then** `AppModule` imports it, and it publishes a controller of the route `/debt-summary` with a `GET` handler at its root (without this the route would exist only in the test harness and the real application would answer 404)

> Depends on D4. Precedents: CA-RF43-30, CA-RF34-12.

### CA-RF48-76 — `GET /debt-summary` is documented

- **When** the route is consulted in Swagger
- **Then** (automatic) it has its tag (with a description in `src/common/swagger.ts`), summary, a detailed description, session (`ApiBearerAuth`), the `X-Time-Zone` header, every response-DTO field with description and example, and the responses `200`, `400`, `401` and `500`; it does **not** document `Idempotency-Key`
- **And** (keyword check) the description contains the stems `interés`, `cargo fijo`, `cuota`, `hoy`, `zona`, `redonde` and `no se guarda`
- **And** (review checklist, not a test) the description says, in one line each: what `cards`, `loans` and `total` are with their formulas; that `loans` is what the user owes and a negative balance does not subtract; the definition of the card debt (installments with the interest of the future ones, without fixed charges, payments of the month cover first the charges and then the installments, a payment above the month's total does not lower the future installments); that installments of past months are not counted and that **a late payment of a previous month stops showing when the month changes**; that it equals the sum of `totalDebt` of `GET /cards` and the `totalOwed` of `GET /debts`; that **`loans` accrues interest only up to today while `cards` includes the interest of the future installments, so `total` is committed debt, not what would be paid today**; «today» and the time zone

> Depends on D1 to D5.

### CA-RF48-77 — The cards' documentation

- **When** `GET /cards`, `POST /cards`, `PATCH /cards/:id` and `GET /cards/:id` are consulted in Swagger
- **Then** (automatic) the four document `X-Time-Zone`; the card DTO documents each of the twelve properties with description and example (the nullable ones `nullable`; `nextPayment` as a nested DTO with `amount` and `date`); the create and edit DTOs document `creditLimit`, `cutoffDay` and `paymentDay` as optional with their `minimum` and `maximum`; the general description of the `cards` tag in `src/common/swagger.ts` lists `GET /cards` and `GET /debt-summary` among the endpoints that accept `X-Time-Zone`; and `src/common/swagger.spec.ts` keeps passing
- **And** (keyword check) the descriptions contain the stems `deuda`, `cupo`, `corte`, `pago`, `cuota`, `interés`, `null`
- **And** (review checklist, not a test) the card documentation says: the formula of `totalDebt` in short and that fixed charges are not debt; that **`availableCredit` is the limit minus the debt committed with interest, NOT the real available credit of the bank**, because it counts future interest; the rule of the payment day in short months; that `cutoffDay` is informational; that `null` removes the three data (D7); and that an installment of a past month is no longer part of the debt

> Depends on D1, D5, D6, D7 and D8.

---

## Added after gate A (2026-12-23)

### CA-RF48-78 — Rolling the month changes nothing by itself

- **Given** «Cero» (G, installment 10000) with an active charge of 5000 and a payment of 15000 dated `2026-12-20` (the month's total: `10000 + 5000`); and the same card without the payment (the user did nothing)
- **When** the list is requested with the clock at `2026-12-31T12:00:00Z` and at `2027-01-01T12:00:00Z`, with no action of the user in between
- **Then** with the month paid, `totalDebt` is `110000` on both days (the debt does not go up or down by rolling the month: nothing is lost); without the payment it is `120000` on December 31 and `110000` on January 1 (the unpaid December installment stops being seen when the month changes: the known cost of D1, CA-RF48-09)

> Depends on D1 and D2 (review finding 4).

### CA-RF48-79 — A payment is attributed to the month of its date, also an advance one

- **Given** «Visa» base at `2026-12-15`
- **When** a payment of 100000 dated `2027-01-02` (an advance of January's installment) is registered, then, in another run, a payment of 500000 dated `2026-12-20` (above December's total, meant as an advance), and the list is requested at `2026-12-15` and at `2027-01-15`
- **Then** with the payment dated January: `totalDebt` is `2057798.94036569` on December 15 (it does not count yet) and `1721528.89020100` on January 15 (`1556985.67196706 + 209543.21823395 − (100000 − 55000)`); with the 500000 of December: `1766528.89020100` on December 15 and the **same** `1766528.89020100` on January 15 (the excess of December is not carried to January: documented)

> Depends on D2 (review finding 4).

### CA-RF48-80 — The payments cover first the fixed charges

- **Given** «Visa» base (active charges 55000)
- **When** payments of 40000, 55000 and 55001 dated `2026-12-05` are tried, one run each, and the list is requested
- **Then** `totalDebt` is `2057798.94036569` for 40000 and for 55000 (they pay only charges) and `2057797.94036569` for 55001 (the first peso over the charges comes off the installments)

> Depends on D1 and D2.

### CA-RF48-81 — The header is validated in every card route

- **Given** a user with a card
- **When** they call `POST /cards` (valid body), `PATCH /cards/:id` (valid body) and `GET /cards/:id` with `X-Time-Zone` `Zona/Invalida` and with an empty value
- **Then** each responds `400` with a text that starts with `X-Time-Zone` (also when the body is otherwise valid), and nothing is saved or changed; with a valid zone, or without the header, the routes answer as in CA-RF48-56 to 58

> Depends on D5 and D6 (review finding 6).

### CA-RF48-82 — `calculateCardDebt` with an invalid input throws

- **Given** `calculateCardDebt`
- **When** it is called with `today` `"2026-13-01"`, `"15-12-2026"`, `""`, `undefined`, and with a purchase of `installments` 0 or a charge with `value` `NaN`
- **Then** it **throws** a `RangeError` whose message contains the field name (`today`, `installments` or `value`) and never returns `NaN`, `Infinity` or a number (review nit 14)

> Added in reinforcement: a `today` whose four-digit year is below 100 (`"0099-12-15"`, `"0050-01-15"`) is also invalid and throws the same `RangeError` naming `today`, both in `calculateCardDebt` and in `calculateNextPayment` / `nextPaymentDate`. `Date.UTC` reads years 0 to 99 as 1900 to 1999, so without this check the date would be silently taken as another year.

> Depends on D9.

---

### CA-RF48-83 — Another user's card cannot be edited (limit and payment day)

- **Given** a card of user B with `creditLimit` and `paymentDay`
- **When** user A sends `PATCH /cards/<id of B's card>` with `{ "creditLimit": 5000000 }` and, separately, with `{ "paymentDay": 20 }`
- **Then** each responds `404` `Tarjeta no encontrada` (never `403`) and B's document stays exactly as it was

> Added after gate A (2026-12-23, accepted adjustment 4).

---

## Criteria index

- **Card debt (`totalDebt`):** CA-RF48-01 to 21 (and 78 to 80). Depend on D1 (all), D2 (03, 12, 15 to 21, 78 to 80), D5 (13, 14).
- **Card data:** CA-RF48-22 to 31 and 83. D6 (22, 23), D7 (28), D8 (25, 26), D11 (23).
- **Available credit:** CA-RF48-32 to 35. D1, D2, D7.
- **Next payment:** CA-RF48-36 to 47. D1 (36), D5 (40).
- **`GET /cards` as a whole:** CA-RF48-48 to 55 (and 81). D5 (49, 81), D6 (48, 81), D10 (54).
- **Other card responses:** CA-RF48-56 to 58. D6, D5.
- **`GET /debt-summary`:** CA-RF48-59 to 70. D1, D2 (60, 65), D3 (61), D4 (59, 67), D5 (64, 67).
- **Pure functions:** CA-RF48-71 to 74 and 82. D9 (all); 73 also D1 and D2.
- **Documentation and registration:** CA-RF48-75 to 77. D4 (75, 76), D1 to D5 (76), D1 and D5 to D8 (77).
- **Total:** 83 criteria (77 + 6 added after gate A: 78 to 82 and 83).

### Decisions

D1 to D11 are **Decided** (architect, 2026-12-23, delegated by the developer): D1 (b), D2 as written, D3 (a), D4 (a), D5 (a), D6 (a), D7 (a), D8 (a), D9 (a), D10 (a), D11. No criterion waits for an undecided rule.

### Values and rules to be contrasted with the promoter's spreadsheet

The spreadsheet is not available. The only figure verified against it is $1.254.700 in 12 installments at 29,21 % E.A. → $119.802,13. Everything else was calculated with the formula of `CLAUDE.md` section 5 (and, for loans, taken from the approved table of 6.1.3). Worth asking the promoter: (1) whether the «deuda pendiente» of a card in his sheet includes the interest of the installments not yet due (D1), and (2) how he treats a card payment larger than the month's total (D2).
