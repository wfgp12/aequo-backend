# Acceptance criteria — 7. Indicators of the month

Status: Approved (2026-12-18). Criteria CA-RF43-01 to 29 and decisions D1 to D9 approved by the developer, all with option (a): D1 cash-flow expenses (regular + card payments + debt payments, no pending amount); D2 percentages over the net own income; D3 `savings = net − expenses`, percentages add up to 100, no clamp; D4 `null` percentages without own income; D5 no rounding, no cap; D6 any valid month, reuse of the existing calculations, one read of the report; D7 `GET /indicators` in the new `indicators` module with `calculateIndicators`; D8 the nine keys (`deductedContributions`); D9 nothing stored, no `Idempotency-Key`. **Added after gate A (2026-12-18), pending the developer's approval together with the red tests:** CA-RF43-30 (the application registers the module), the module and controller file locations in the Contract, the CA-RF43-05 variants and the «solo aquí» wording of CA-RF43-28.

> **Package of issue #106 (`GET /indicators` with optional `from` and `to`, 2026-12-22):** criteria CA-RF43-31 to 58 and decisions D10 to D14 are at the end of this file, **approved by the developer on 2026-12-22** (the recommended option of D10 to D14). The criteria above (CA-RF43-01 to 30) keep their meaning for the month case; the only two that gain a note are CA-RF43-01 and CA-RF43-22.

## Package 7.3.1 — Indicators calculation, backend (RF-43)

### Scope

In: one read endpoint that gives, for a month, the own income, the money received through loans or cash advances (kept apart), the percentage of the own income committed in expenses and the percentage saved, with the pure calculation function and its Swagger documentation. WBS deliverable: «Indicators service with its unit test suite». WBS criterion: «Loans and advances are never part of the own income in any test case».

**Not** in:

- Screens (7.3.2, frontend) and the tests of the whole subpackage.
- Any change to what `GET /reports/*`, `GET /savings/*`, `GET /contributions/*` and `GET /budgets/*` answer: the indicators consume them, they do not alter them (CA-RF43-26).
- Storing anything: the indicators are calculated on reading, there is no collection and nothing for `deleteAccount` to delete.
- Indicators over a range or a history (a series per month): one month per call (D6).
- Savings goals, recommendations, budget versus actual and the amount pending payment (their own endpoints); the pending amount is not added to the percentages (D1).

### Sources

- RF-43: «The system must let the user see separately the own income of the month and the money received through loans or cash advances, together with the percentage of the own income committed in expenses and the percentage saved».
- ADR-014: the own income excludes `BORROWED_MONEY` and is the basis of the % saved and the % committed; the month balance counts what really comes in or goes out (`REGULAR`, card payments and debt payments); a card purchase does not affect the balance on the day of purchase, the card payment does.
- RNF-11: every financial calculation lives in the backend, with full precision; the client rounds. ADR-019: contract in English, user-facing texts in Spanish. `CLAUDE.md`: `X-Time-Zone`, Swagger, `userId`.
- 7.2.2 (`07-contributions.md`, D59): «the indicators of the month (7.3.1) will consume the net own income».
- What already exists and must not be contradicted: `GET /reports/period` (`income`, `borrowedMoney`, `expenses`, `cardPayments`, `debtPayments`, `balance`, `availableMoney`), `GET /savings/progress` (`ownIncome`, `expenses` = regular expenses + card payments + debt payments, `monthSavings` = `ownIncome − expenses` = `balance`), `GET /contributions/summary` (`ownIncome`, `deducted`, `netOwnIncome`), and `GET /budgets/summary` (`pending`).

### Contract (depends on D1 to D9)

`GET /indicators?month=YYYY-MM`, with the optional `X-Time-Zone` header. Requires a session; no side effects; no `Idempotency-Key`.

```
200 {
  period: "YYYY-MM",
  ownIncome: number,             // gross own income of the month (= income of GET /reports/period)
  deductedContributions: number, // what the social-security contributions take off it (= deducted of GET /contributions/summary), 0 if inactive
  netOwnIncome: number,          // ownIncome - deductedContributions
  borrowedMoney: number,         // money received through loans and cash advances, apart from the own income
  expenses: number,              // regular expenses + card payments + debt payments of the month
  savings: number,               // netOwnIncome - expenses (can be negative)
  committedPercentage: number | null, // expenses / netOwnIncome * 100
  savedPercentage: number | null      // savings / netOwnIncome * 100
}
```

- Exactly these nine keys, every amount in pesos with full precision, unrounded (RNF-11). The percentages are `null` when `netOwnIncome` is 0 (D4).
- Errors: 400 `VALIDATION_ERROR`, 401 `INVALID_SESSION`, 500 `INTERNAL_ERROR`. No error code of its own: there is no resource to look up by id, so there is no 404.
- Files (D7, added after gate A, 2026-12-18): the module is `src/indicators/indicators.module.ts` and exports the class `IndicatorsModule`; the controller stays in `src/indicators/*.controller.ts` (the tests discover it there); `AppModule` imports `IndicatorsModule` (CA-RF43-30).
- Pure function (D7): `calculateIndicators({ ownIncome, deductedContributions, borrowedMoney, expenses })` exported from `src/indicators/indicators.ts`, which returns the same eight figures without `period`: `{ ownIncome, deductedContributions, netOwnIncome, borrowedMoney, expenses, savings, committedPercentage, savedPercentage }`.

### Terms used in the criteria

- **Own income** (`ownIncome`): exactly the `income` of `GET /reports/period?month=` (ADR-014): `INCOME` with `flowType` `REGULAR`. It is never increased by a loan, a cash advance or any `BORROWED_MONEY` transaction, however it was registered.
- **Borrowed money** (`borrowedMoney`): exactly the `borrowedMoney` of `GET /reports/period?month=`: the `BORROWED_MONEY` transactions of the month, whichever way they were created: a loan received (`POST /debts/loans`), a card cash advance (`POST /cards/:cardId/cash-advances`) or a transaction with `flowType` `BORROWED_MONEY` stored directly (no public route creates one without a debt or a card). It is reported apart and is in no other figure.
- **Expenses** (`expenses`): the money that really left in the month (D1): regular expenses + card payments (by the date of the payment) + debt payments. A card purchase is not in it on the day of purchase and neither are its installments (ADR-014); a cash advance and a loan are not in it either. It is the `expenses` of `GET /savings/progress`.
- **Deducted contributions** and **net own income**: those of `GET /contributions/summary` for the same month (`deducted`, `netOwnIncome`); here the key is `deductedContributions` (see D8); with the configuration inactive or never saved they are 0 and `ownIncome` (D2).
- **Savings** (`savings`): `netOwnIncome − expenses` (D3). With the contributions inactive it equals `monthSavings` of `GET /savings/progress` and the `balance` of `GET /reports/period`.
- **Percentages** (D3): `committedPercentage = expenses / netOwnIncome × 100` and `savedPercentage = savings / netOwnIncome × 100`; they always add up to 100.
- Every amount and percentage in the criteria is compared with a tolerance (`toBeCloseTo`), never with strict equality (the backend works in floating point). The `null` ones are compared strictly.

### Base data

Unless a criterion says otherwise: a user with the general categories «Salario» (income) and «Alimentación» (expense), no contributions configuration, and in `2026-12`: an `INCOME` `REGULAR` transaction of 3000000 (Salario), an expense of 1200000 (Alimentación) and a loan received of 1000000 registered with `POST /debts/loans`. Result: `ownIncome` 3000000, `borrowedMoney` 1000000, `expenses` 1200000, `savings` 1800000, `committedPercentage` 40, `savedPercentage` 60.

The contributions configuration of the worked example (from 7.2.2) is: `active` `true`, `contributionBase` 2000000, `healthPercentage` 4, `pensionPercentage` 4, `arlPercentage` 0.522 (`total` 170440).

---

## Decisions that need the developer's approval

> Pending decision: **D1 — What counts as «expenses» in the % committed.** (a) **Recommended:** the money that really left in the month: regular expenses + card payments (by their date) + debt payments, the same `expenses` that `GET /savings/progress` already uses. A card purchase does not count the day it is made, its card payment does, so nothing is counted twice (ADR-014) and `savings` is the `monthSavings`/`balance` the app already shows. The amount pending payment of 7.1.3 is **not** added: it is a forecast, not money out, and the payment would count again when it happens. Cost: a month with big card purchases looks better than it is, and the month the card is paid looks worse (the same behavior as the balance); installment purchases do not raise the % committed until their payment, and the Swagger description must say so (CA-RF43-28). (b) The spending of the month by category (ADR-014): regular expenses + card purchases in the month of purchase, without card payments, with debt payments counted or not: the % reflects what the user consumed, but `savings` then differs from `monthSavings` and `balance` (two different «saved» figures on screen) and a decision about debt payments is needed. (c) As (a) plus the pending payment of 7.1.3: the percentage would change when an obligation is marked as paid although no money moved, and the later payment would count twice. (d) As (b) plus the pending amount.

> Pending decision: **D2 — Base of the percentages.** (a) **Recommended:** the net own income (`ownIncome` minus the contributions deducted, 7.2.2), as 7.2.2 announced. With the contributions inactive or never configured, net and gross are the same, so most users see no difference; with them active, `savings` is `netOwnIncome − expenses`, which is lower than `monthSavings` of `GET /savings/progress` (that endpoint keeps the gross income, 7.2.2 D59a). The response carries `ownIncome`, `deductedContributions` and `netOwnIncome`, so the client can explain the gap. Costs, which the Swagger description must also state (CA-RF43-28): with the contributions active there are two «savings» figures in the app (`monthSavings` gross in `GET /savings/progress`, `savings` net here) over different bases, and the identity `availableMoney` of the report = `savings + borrowedMoney` stops holding (it still holds with `monthSavings`); and if the user also registers the real payment of the PILA as an expense, the contributions would be counted twice (deducted from the income and as an expense). (b) The gross own income: it matches the savings screens, but ignores what RF-45 wants deducted and the percentage saved would count as saved the money that goes to social security. (c) Both bases in the response (a second pair of percentages): more fields and a choice nobody asked for.

> Pending decision: **D3 — Definition of the % saved and relation with what exists.** (a) **Recommended:** `savings = netOwnIncome − expenses`, `savedPercentage = savings / netOwnIncome × 100` and `committedPercentage = expenses / netOwnIncome × 100`, so they add up to 100 and the saved one is negative when the user spent more than the income (it is not clamped: −25 says the user is 25 % over, as `progressPercentage` of savings has no cap and `monthSavings` can be negative). The `savings` amount is in the response so the client can show it. (b) Clamp the saved percentage at 0 (and keep the committed one above 100): loses the information of how deep the deficit is and the two no longer add up to 100. (c) Define the % saved as `actualSavings` of the savings goals: it depends on the user having registered a goal for the month and is another module's data; RF-43 speaks of the percentage saved of the month, not of goal compliance.

> Pending decision: **D4 — Own income 0.** (a) **Recommended:** if `netOwnIncome` is 0 (a month with no own income, only borrowed money, a future month, or contributions that take all of it), `committedPercentage` and `savedPercentage` are `null` (there is no base), never `0`, `NaN` or `Infinity`; the amounts stay as they are (`expenses` can be greater than 0 and `savings` negative). It follows `progressPercentage` of savings, which is `null` when it has no base. In Swagger both are `nullable` with an example. (b) Return 0 and 0: it says «you saved nothing and committed nothing» for a user who spent money, and hides that there is no base. (c) 100 committed and 0 saved when there are expenses: invents a figure.

> Pending decision: **D5 — Rounding and range.** (a) **Recommended:** nothing is rounded (RNF-11, like contributions and reports): 1000000 over 3000000 gives 33.33333333333333 and 66.66666666666667, and the client rounds to the percentage point. `committedPercentage` goes from 0 with no upper limit (125 is a user who spent 25 % more than their net own income), `savedPercentage` goes from minus infinity to 100 (exactly 100 with no expenses). Expenses are never negative, so committed is never below 0 and saved never above 100. (b) Round to 2 decimals: contradicts NFR-11 and the rest of the API. (c) Cap both between 0 and 100: hides the overspending and the two stop adding up to 100.

> Pending decision: **D6 — Which months and what is reused.** (a) **Recommended:** any valid `YYYY-MM`, past or future, with or without data (no data is a normal answer, CA-RF43-02); without `month`, the current month in `X-Time-Zone` (UTC without the header), like `GET /contributions/summary` and `GET /savings/progress`. One month per call, no range. The service **reuses** the existing calculations instead of recalculating, and reads the month's report **once** (it applies `calculateContributions` to the report's own income with the saved configuration, rather than also calling the summary, which would read the report a second time and could mix two readings), so every shared figure equals by construction that of the other endpoints; the tests check that equality and the invariant of CA-RF43-29 through the public endpoints (CA-RF43-19), not the internals. (b) Only past months and the current one (400 for the future): no RF asks for it and a future month is legitimate (budgeting). (c) Recalculate everything in a new query: it would duplicate the ADR-014 rules in a second place and risk two endpoints disagreeing.

> Pending decision: **D7 — Route, module and names.** (a) **Recommended:** `GET /indicators?month=YYYY-MM` in a new module `indicators` (`src/indicators/`): `IndicatorsService`, `IndicatorsController`, DTOs in `src/indicators/dto/`, and the pure function `calculateIndicators` in `src/indicators/indicators.ts`. The module imports the report and the contributions services (which the reports and incomes modules would have to export); `CLAUDE.md` already names `IndicatorsService` as the service of the module and the glossary would add the `indicators` module, the route and the keys of the contract. (b) A route inside `reports` (`GET /reports/indicators`): the reports module would depend on contributions, which depends on reports (a circular dependency). (c) Put the figures in `GET /reports/period` or in `GET /savings/progress`: changes already merged endpoints and their criteria and mixes the net and gross own income in one answer.

> Pending decision: **D8 — Fields of the response.** (a) **Recommended:** the nine keys of the contract: the own income and the borrowed money apart (RF-43), the contributions deducted and the net own income (D2), `expenses` and `savings` as amounts so the client can show the figure behind each percentage, and the two percentages. `availableMoney`, the balance and the breakdown by category are not repeated: they have their own endpoints. The key `expenses` has the meaning of `GET /savings/progress` (it includes card and debt payments), not that of `GET /reports/period` (where `expenses` leaves them out); the documentation says so. The response key is `deductedContributions` (and so is the input of `calculateIndicators`), while `GET /contributions/summary` calls the same figure `deducted`: next to `expenses` and `savings` a bare `deducted` would not say what was deducted; the documentation states they are the same figure. (b) Only the four figures RF-43 names (own income, borrowed money, the two percentages): the client could not explain the percentages. (c) Name the amount `outflows` or `totalExpenses` to avoid the clash with `expenses` of the reports: clearer, but a third meaning for the same Spanish word «egresos»; the English glossary already uses `expenses` for this figure in savings.

> Pending decision: **D9 — Concurrency, idempotency and stored state.** (a) **Recommended:** nothing is stored and `GET` is repeatable: no `Idempotency-Key`, no `Idempotent-Replayed` header, no new collection, and the month is calculated at the moment of the call (a movement registered, edited or deleted is reflected at once, CA-RF43-23). (b) Cache the monthly result: a stale figure after an edit, a collection to delete with the account and an invalidation rule, for a cheap calculation.

---

## RF-43 — The indicators of the month

### CA-RF43-01 — Own income, borrowed money, expenses and percentages of the base data

- **Given** the base data
- **When** it calls `GET /indicators?month=2026-12`
- **Then** it responds 200 with `period` `2026-12`, `ownIncome` 3000000, `deductedContributions` 0, `netOwnIncome` 3000000, `borrowedMoney` 1000000, `expenses` 1200000, `savings` 1800000, `committedPercentage` 40 and `savedPercentage` 60
- **And** the body has exactly the nine keys of the contract (no `_id`, `userId`, `balance`, `availableMoney` or any other)
- **And** `period` is always `YYYY-MM`

> Depends on D1, D2, D3 and D8.
>
> *Note (issue #106):* this holds for every request that carries `month` or no date parameter; a request with `from` and `to` has its own shape (CA-RF43-31, D10).

### CA-RF43-02 — A month without data

- **Given** a user with no movement in the month (also a month in the future such as `2030-01`, and a month in the past such as `2020-01`)
- **When** it calls `GET /indicators?month=<that month>`
- **Then** it responds 200 (not an error, not a 404) with `ownIncome`, `deductedContributions`, `netOwnIncome`, `borrowedMoney`, `expenses` and `savings` all 0, and `committedPercentage` and `savedPercentage` `null`
- **And** a user who has never registered anything gets the same
- **And** with the worked example saved and active, a month without own income (empty, or with only a loan) gives `deductedContributions` 0 (the deduction never exceeds the own income, 7.2.2 D63), `netOwnIncome` 0 and both percentages `null`, while the contributions summary of that month still shows its concepts (`total` 170440)

> Depends on D2, D4 and D6.

## RF-43 — Loans and advances are never own income (WBS criterion)

### CA-RF43-03 — A loan received (debt) is not own income

- **Given** the base data with the loan of 1000000 registered through `POST /debts/loans` in `2026-12`
- **When** it calls the indicators of `2026-12`
- **Then** `ownIncome` is 3000000 (not 4000000), `borrowedMoney` 1000000, and the percentages are 40 and 60 (calculated over 3000000, not over 4000000: they would be 30 and 70)
- **And** with the same month without the loan the figures are the same, except `borrowedMoney` (0): the loan does not move the own income, the expenses, the savings or the percentages

> Depends on D1 to D3.

### CA-RF43-04 — A card cash advance is not own income

- **Given** the base data without the loan, and a cash advance of 500000 on a card in `2026-12` (`POST /cards/:cardId/cash-advances`)
- **When** it calls the indicators of `2026-12`
- **Then** `ownIncome` 3000000, `borrowedMoney` 500000, `expenses` 1200000, `savings` 1800000, and the percentages 40 and 60: the advance is not own income and it is not an expense (the money received is not spending)

### CA-RF43-05 — A `BORROWED_MONEY` transaction is not own income

- **Given** the base data without the loan, and a transaction of type `INCOME` and `flowType` `BORROWED_MONEY` of 250000 stored directly in `2026-12`, with no debt and no card
- **When** it calls the indicators of `2026-12`
- **Then** `ownIncome` 3000000, `borrowedMoney` 250000 and the percentages 40 and 60
- **And** *(added after gate A, 2026-12-18)* the same holds if that transaction carries the category «Salario» (an income category: the own income is not decided by category or by `type` `INCOME` alone), and, with the worked example saved and active, with an income of 3000000, an expense of 1414780 and that transaction: `ownIncome` 3000000, `deductedContributions` 170440, `netOwnIncome` 2829560, `borrowedMoney` 250000, `expenses` 1414780, 50 and 50

### CA-RF43-06 — Loan, advance and borrowed transaction in the same month

- **Given** the base data (with its loan of 1000000), plus a cash advance of 500000 and the `BORROWED_MONEY` transaction of 250000, all in `2026-12`
- **When** it calls the indicators of `2026-12`
- **Then** `borrowedMoney` is 1750000 (the three added up), `ownIncome` stays 3000000, `netOwnIncome` 3000000, `expenses` 1200000, `savings` 1800000 and the percentages 40 and 60: none of the three ways touches the own income
- **And** a month in which there is **only** that borrowed money (no income, no expense) gives `ownIncome` 0, `netOwnIncome` 0, `borrowedMoney` 1750000, `expenses` 0, `savings` 0 and both percentages `null`, not 100

> Depends on D4.

### CA-RF43-07 — Money received that is then spent counts as an expense, not as income

- **Given** an income of 3000000, a loan of 1000000 and an expense of 2400000 in `2026-12`
- **When** it calls the indicators
- **Then** `ownIncome` 3000000, `borrowedMoney` 1000000, `expenses` 2400000, `savings` 600000, `committedPercentage` 80 and `savedPercentage` 20: the loan does not make the user look as if they saved more (counting the loan as income it would be (4000000 − 2400000) / 4000000 = 40 %)

> Depends on D1 to D3.

### CA-RF43-08 — Borrowed money in other months or of other users does not appear

- **Given** the base data without its loan, plus a loan of 1000000 dated `2026-11-30`, a cash advance dated `2027-01-01`, and a loan of another user dated in `2026-12`
- **When** it calls the indicators of `2026-12`
- **Then** `borrowedMoney` is only what belongs to the user in `2026-12` (0 here) and the other months and the other user's loan do not appear

## RF-43 — What counts as expenses (ADR-014)

### CA-RF43-09 — A card purchase does not count on the day of purchase

- **Given** the base data and a purchase of 1000000 in 12 installments on a card, dated `2026-12-10`
- **When** it calls the indicators of `2026-12` and then those of `2027-01`
- **Then** `2026-12` keeps `expenses` 1200000 and the percentages 40 and 60; the purchase is in no figure, and `2027-01` has no expenses (`expenses` 0, `ownIncome` 0, percentages `null`): the installments are not payments

> Depends on D1.

### CA-RF43-10 — A card payment counts in the month of its date

- **Given** the base data and the card purchase of CA-RF43-09, plus a card payment of 600000 dated `2026-12-20` and another of 100000 dated `2027-01-05`
- **When** it calls the indicators of `2026-12` and of `2027-01`
- **Then** `2026-12` has `expenses` 1800000, `savings` 1200000, `committedPercentage` 60 and `savedPercentage` 40; `2027-01` has `expenses` 100000 with `ownIncome` 0 and both percentages `null`
- **And** the purchase and its payment are never both counted: in `2026-12` the expenses are 1200000 + 600000, not 1200000 + 1000000 + 600000

> Depends on D1.

### CA-RF43-11 — A debt payment counts as an expense

- **Given** the base data (with its loan of 1000000 and its debt) and a payment of 300000 to that debt in `2026-12`
- **When** it calls the indicators
- **Then** `expenses` 1500000, `savings` 1500000, `committedPercentage` 50 and `savedPercentage` 50, while `ownIncome` stays 3000000 and `borrowedMoney` 1000000 (paying the debt does not return the loan to the own income nor remove it from the borrowed money)

> Depends on D1.

### CA-RF43-12 — Regular expenses, card payments and debt payments together

- **Given** the base data, the card purchase of 1000000, a card payment of 600000 and a debt payment of 300000, all in `2026-12`
- **When** it calls the indicators
- **Then** `expenses` 2100000 (1200000 + 600000 + 300000), `savings` 900000, `committedPercentage` 70 and `savedPercentage` 30

> Depends on D1.

### CA-RF43-13 — The pending amount is not added

- **Given** the base data, a fixed obligation of 500000 not paid in `2026-12` and a card with a purchase of 1200000 in 12 installments dated `2026-11-10` (so the month has an estimated card payment pending in `GET /budgets/summary`)
- **When** it calls the indicators, then pays the obligation with `POST /fixed-obligations/:id/payment` and `expense` `{ amount: 500000, date: '2026-12-05', paymentMethod: 'CASH' }` and calls them again; then, with a second obligation of 400000, pays it with `purchaseId` of a card purchase of 400000 dated `2026-12-06`, and calls them again
- **Then** before paying, `expenses` is 1200000 and the percentages 40 and 60 (the pending amount of `GET /budgets/summary` is in no figure); after paying with the expense, `expenses` is 1700000 only because the real expense now exists (`committedPercentage` about 56.67), not because of the obligation; after paying with the card purchase `expenses` does not change (a purchase is not an expense of the day, D1) and neither do the percentages

> Depends on D1.

## RF-43 — The base of the percentages

### CA-RF43-14 — Contributions inactive or never configured: net equals gross

- **Given** the base data, and either no configuration saved or the worked example saved with `active` `false`
- **When** it calls the indicators of `2026-12`
- **Then** `deductedContributions` is 0, `netOwnIncome` equals `ownIncome` (3000000) and the figures are those of CA-RF43-01

> Depends on D2.

### CA-RF43-15 — Contributions active: the percentages are over the net own income

- **Given** in `2026-12` two incomes of 3000000 and 500000 (own income 3500000), a loan of 1000000, one expense of 1664780, and the worked example saved and active
- **When** it calls the indicators
- **Then** `ownIncome` 3500000, `deductedContributions` 170440, `netOwnIncome` 3329560, `borrowedMoney` 1000000, `expenses` 1664780, `savings` 1664780, `committedPercentage` 50 and `savedPercentage` 50
- **And** `ownIncome`, `deductedContributions` and `netOwnIncome` equal `ownIncome`, `deducted` and `netOwnIncome` of `GET /contributions/summary?month=2026-12`

> Depends on D2.

### CA-RF43-16 — Contributions that take all the own income

- **Given** a month with a single income of 100000, an expense of 50000 and the worked example saved (`total` 170440)
- **When** it calls the indicators
- **Then** `ownIncome` 100000, `deductedContributions` 100000 (never more than the income), `netOwnIncome` 0, `expenses` 50000, `savings` −50000, and both percentages `null` (there is no base); none is `NaN` or `Infinity`
- **And** with an income of exactly 170440 the net is 0 and the percentages are `null`; with an income of 170441 (strict border) the net is 1, `savings` −49999, `committedPercentage` 5000000 and `savedPercentage` −4999900: the percentages exist and have no cap

> Depends on D2 and D4.

## RF-43 — Edge values of the percentages

### CA-RF43-17 — No own income: percentages without a base

- **Given** a month with only a loan of 1000000 and an expense of 200000 (the own income is 0)
- **When** it calls the indicators
- **Then** `ownIncome` 0, `netOwnIncome` 0, `borrowedMoney` 1000000, `expenses` 200000, `savings` −200000, and `committedPercentage` and `savedPercentage` are `null` (strictly `null`: not `0`, `NaN`, `Infinity` or `-Infinity`)
- **And** the response is valid JSON with those two keys present

> Depends on D4.

### CA-RF43-18 — Limits: no expenses, expenses equal to the income and expenses above the income

- **Given** an income of 3000000 and, one case at a time, no expenses; an expense of exactly 3000000; and an expense of 3750000 (with an income of 3000000)
- **When** it calls the indicators
- **Then** the first gives `committedPercentage` 0 and `savedPercentage` 100; the second gives 100 and 0 with `savings` 0; the third gives `savings` −750000, `committedPercentage` 125 and `savedPercentage` −25 (no cap at 100 or at 0)
- **And** in every case the two percentages add up to 100
- **And** with an income of 3000000 and an expense of 1000000, `committedPercentage` is 33.333333 and `savedPercentage` 66.666667 (compared with 6 decimals): nothing is rounded to the point

> Depends on D3 and D5.

## RF-43 — Consistency with the other endpoints

### CA-RF43-19 — Shared figures equal those of the reports, savings and contributions

- **Given** a month with incomes (two categories), regular expenses, a card purchase, a card payment, a debt payment, a loan, a cash advance and another user's data in the same month, with no contributions configured
- **When** it calls the indicators and, for the same month, `GET /reports/period`, `GET /savings/progress` and `GET /contributions/summary`
- **Then** `ownIncome` equals `income` of the report, `ownIncome` of savings and `ownIncome` of the contributions; `borrowedMoney` equals `borrowedMoney` of the report; `expenses` equals `expenses` of savings and equals the report's `expenses + cardPayments + debtPayments`; `savings` equals `monthSavings` of savings and `balance` of the report; `netOwnIncome` equals that of the contributions summary
- **And** with the contributions inactive the identity `availableMoney` of the report = `savings + borrowedMoney` holds
- **And** with the worked example saved, `ownIncome` still equals the others and `netOwnIncome` the contributions one, while `savings` equals `monthSavings − deducted` (the two «savings» figures differ by the contributions, D2) and `availableMoney` of the report no longer equals `savings + borrowedMoney`

> Depends on D1, D2, D6 and D8.

### CA-RF43-20 — Month boundaries

- **Given** in `2026-12`: an income of 1000000, an expense of 200000 and a loan of 400000, all dated `2026-12-01`; an income of 500000, an expense of 100000 and a cash advance of 150000, all dated `2026-12-31`; and outside the month: an income of 9000000, an expense of 7000000 and a loan of 800000 dated `2026-11-30`, and the same income and expense with a cash advance of 600000 dated `2027-01-01`. In `2028-02`: an income of 2000000, an expense of 500000 and a loan of 300000 dated `2028-02-29`, and an income of 777000 dated `2028-03-01`
- **When** it calls the indicators of `2026-12` and of `2028-02`
- **Then** `2026-12` has `ownIncome` 1500000, `expenses` 300000, `borrowedMoney` 550000, `savings` 1200000, `committedPercentage` 20 and `savedPercentage` 80 (nothing of `2026-11-30` or `2027-01-01` enters, loans and advances included)
- **And** `2028-02` has `ownIncome` 2000000, `expenses` 500000, `borrowedMoney` 300000, 25 and 75 (the `2028-03-01` income does not enter)

## RF-43 — Query, session and time zone

### CA-RF43-21 — The month and the time zone

- **Given** the instant `2026-12-01T03:00:00Z`, movements in `2026-11` and in `2026-12`
- **When** it calls the indicators without `month` and with `X-Time-Zone` `America/Bogota` (still November 30), and then without the header
- **Then** the first answers `period` `2026-11` with the November figures and the second `period` `2026-12`; with `month=2026-12` the zone changes nothing

> Depends on D6.

### CA-RF43-22 — Invalid query

- **When** it calls `GET /indicators` with `month` `2026-13`, `2026-1`, `2026-12-01`, `abc` or empty; with an unknown parameter (`period=2026-12`, `from=2026-12`); or with `X-Time-Zone` `Marte/Olimpo` or empty (also when `month` is present)
- **Then** it responds 400 `VALIDATION_ERROR` (`message` is an array) and nothing changes

> *Note (issue #106):* `from` stops being an unknown parameter, but `from=2026-12` stays a 400 (it is not `YYYY-MM-DD`, and `from` without `to` is also a 400), so what this criterion asserts does not change; the unknown parameters are still rejected (`period`, `since`, `until`). The rules of `from` and `to` are in CA-RF43-45 to 47.

### CA-RF43-23 — Calculated on reading

- **Given** the base data and the indicators of `2026-12` already read
- **When** the expense is edited to 1500000 (`PATCH /transactions/:id`), the loan is deleted (`DELETE /debts/:debtId/loans/:loanId`; `DELETE /transactions/:id` answers 409 for a loan), and then the income is deleted (`DELETE /transactions/:id`)
- **Then** each new reading reflects it at once: `expenses` 1500000 with percentages 50 and 50; then `borrowedMoney` 0 (the own income and the percentages do not change when the loan goes); then `ownIncome` 0 with the percentages `null`

> Depends on D9.

### CA-RF43-24 — Each user is calculated alone

- **Given** two users with different movements and different contributions configurations in the same month
- **When** each calls the indicators
- **Then** each gets only its own figures; the income, the loans, the payments or the configuration of one never appear in the other's, and a user with no movements gets the zeros of CA-RF43-02 while the other has data

### CA-RF43-25 — Without a session there is no access

- **When** it calls `GET /indicators` without a token or with an invalid one
- **Then** it responds 401 `INVALID_SESSION`

### CA-RF43-26 — Reading changes nothing

- **Given** the base data, the worked example saved, and the answers (status and body) of `GET /reports/period?month=2026-12`, `GET /savings/progress?month=2026-12`, `GET /contributions/summary?month=2026-12`, `GET /budgets/summary?period=2026-12`, `GET /transactions` and `GET /contributions/settings`, plus a recurring income due and not yet generated (a clock past its day of the month) and the counts of the `transactions`, `idempotencykeys` and `contributionsettings` collections
- **When** the indicators are called several times (with and without an `Idempotency-Key`) and the same calls are repeated
- **Then** every answer is identical to the one before, the number of transactions and the `updatedAt` of the configuration do not change, the three counts are the same, the due recurring income is not generated (reading creates no transaction: only `POST /recurring-incomes/generation` does) and so its month does not appear in `ownIncome`, and the indicators answer carries no `Idempotent-Replayed` header

> Depends on D9.

### CA-RF43-29 — The net own income is never negative and always adds up

- **Given** the cases of CA-RF43-01, 15, 16, 17, 19 and 20, with the contributions inactive and active
- **When** the indicators of each are read
- **Then** in every answer `netOwnIncome` is greater than or equal to 0, `ownIncome − deductedContributions` equals `netOwnIncome`, `deductedContributions` never exceeds `ownIncome`, `savings` equals `netOwnIncome − expenses`, and the two percentages add up to 100 when they are numbers

> Depends on D2, D6 and D3. Checked only through the response.

### CA-RF43-30 — The application registers the indicators module *(added after gate A, 2026-12-18; pending the developer's approval)*

- **Given** the application module (`AppModule`) and the indicators module (`src/indicators/indicators.module.ts`, class `IndicatorsModule`)
- **When** the imports of `AppModule` and the controllers of `IndicatorsModule` are inspected
- **Then** `AppModule` imports `IndicatorsModule`, and `IndicatorsModule` publishes a controller of the route `/indicators` with a `GET` handler at its root
- **And** without this the route would exist only in the test harness and the real application would answer 404 on `GET /indicators`

> Depends on D7. Precedents: CA-RF34-12 (`DebtsModule`), CA-RF39-14.

## RF-43 — The calculation as a pure function

### CA-RF43-27 — `calculateIndicators`

- **Given** `calculateIndicators({ ownIncome, deductedContributions, borrowedMoney, expenses })`
- **When** it is called with: 3000000, 0, 1000000 and 1200000; 3500000, 170440, 1000000 and 1664780; 100000, 100000, 0 and 50000; 3000000, 0, 0 and 0; 3000000, 0, 0 and 3750000; 0, 0, 1000000 and 200000; and the first case again with a `borrowedMoney` of 0 and of 99999999
- **Then** it returns, in order: (1) `netOwnIncome` 3000000, `savings` 1800000, `committedPercentage` 40, `savedPercentage` 60; (2) `netOwnIncome` 3329560, `savings` 1664780, `committedPercentage` 50, `savedPercentage` 50; (3) `netOwnIncome` 0, `savings` −50000, `committedPercentage` `null`, `savedPercentage` `null`; (4) `netOwnIncome` 3000000, `savings` 3000000, `committedPercentage` 0, `savedPercentage` 100; (5) `netOwnIncome` 3000000, `savings` −750000, `committedPercentage` 125, `savedPercentage` −25; (6) `netOwnIncome` 0, `savings` −200000, both percentages `null`; and in the last two calls (7, 8) every figure equal to the first case's except `borrowedMoney` (it never enters in the own income, the savings or the percentages)
- **And** every result carries exactly the eight keys of the contract, the two percentages are strictly `null` when there is no base (never `NaN`, `Infinity` or `0`), and `committedPercentage + savedPercentage` is 100 when they are numbers
- **And** it does not modify the object it receives and gives the same result when called twice
- **And** a negative or `NaN` input is out of the contract: it is never called with it and no test fixes what it returns

> Depends on D3, D4, D5 and D7.

## RF-43 — Documentation (CLAUDE.md §7)

### CA-RF43-28 — Documented route

- **When** `GET /indicators` is consulted in Swagger
- **Then** it has the tag `indicators` (with its description in `src/common/swagger.ts`), summary, a detailed description (what each figure is and its formula, that loans, cash advances and any `BORROWED_MONEY` are kept apart and never part of the own income, what counts as expenses and why a card purchase does not on its day, that the percentages are over the net own income, that they add up to 100, that they can pass 100 or be negative, that they are `null` without own income, that nothing is rounded, the month and the time zone, that `expenses` here includes card and debt payments, that an installment purchase with a card does not raise the % committed until its card payment (D1), that with the contributions active `savings` is net and differs from `monthSavings` of `GET /savings/progress` and `availableMoney` no longer equals `savings + borrowedMoney`, and that if the user also registers the real payment of the PILA as an expense the contributions are counted twice, D2), session, `X-Time-Zone`, every field of the DTO with description and example (the two percentages `nullable`), and its responses (200, 400, 401, 500)
- **And** the general description in `src/common/swagger.ts` lists `GET /indicators` among the endpoints that accept `X-Time-Zone`, and its note on the contributions («Ningún otro endpoint resta los aportes…») is updated: the indicators now consume the net own income, as 7.2.2 announced; the sentence keeps saying that no other endpoint subtracts the contributions besides `/contributions/summary` and `/indicators` (so CA-RF45-30 keeps passing)
- **And** the note in `swagger.ts` names `/indicators` (with the slash) in the same sentence as «ningún otro … aporte» (added after gate A, 2026-12-18)
- **And** the description of `GET /contributions/summary` (`contributions.controller.ts`, about lines 72 and 78) no longer says it is the only endpoint that subtracts the contributions nor that the contributions are subtracted «solo aquí»
- **And** the changed production texts keep the phrases that `contributions-swagger.spec.ts` requires (about lines 147 and 171): in `swagger.ts` (about line 43) a sentence with «ningún otro» (or «no resta/descuenta») and «aporte»; in the summary description the ideas of calculating on reading («calcul» + «consult/lectura») and «resumen» or «ingreso propio neto» (about line 78); in the `PUT` description the idea that it applies to all the months («todos los meses»); and `GET /indicators` joins the `X-Time-Zone` list of `swagger.ts` (about line 42)

> Depends on D2, D7 and D8.

---

## Package of issue #106 — `GET /indicators` with optional `from` and `to` (RF-43, module `indicators`)

Status: **Approved (2026-12-22).** The developer approved criteria CA-RF43-31 to 58 and the recommended option of each decision: D10 (a) ten keys with `from` and `to` instead of `period`, one DTO; D11 (a) contributions month by month; D12 (a) the time zone does not affect a range; D13 (c) cap of 120 calendar months with a 400 and the message `from y to no pueden abarcar más de 120 meses`; D14 (a) slice rule without proration. **Correction found while writing the tests:** the text of D10 (e) says that with (a) the existing Swagger tests keep passing as they are; that is wrong. With one DTO that also documents `period`, `from` and `to` (eleven properties), the existing test `indicators-swagger.spec.ts` «documenta cada una de las nueve claves de la respuesta» (it compares the property list of the 200 schema with the nine keys) fails once the DTO is extended, and needs a one-line adaptation (the eleven keys, with `period`, `from` and `to` optional). It is not changed here: it waits for the developer's approval (CA-RF43-54). (revised 2026-12-22 after gate A: CA-RF43-52 rewritten without fixing the implementation, CA-RF43-56 to 58 added, D10, D13 and D14 widened). Package outside the original WBS, approved by the developer, isolated mode (money). Requested by the frontend: the Inicio screen in «Rango» mode shows «Egresos» and today cannot include card payments or debt payments, which `GET /indicators` does count for one month.

### Scope

In: the same endpoint accepts a date range (`from` + `to`, `YYYY-MM-DD`, both included) instead of a month, with the same selection semantics as `GET /reports/period`, and answers the same figures (own income, borrowed money, expenses, savings, percentages, contributions) over that range.

**What does not change (month case):** `GET /indicators` and `GET /indicators?month=YYYY-MM` answer exactly as before: the same nine keys, `period` as `YYYY-MM`, the same figures, the same errors and the same Swagger text for the month. Criteria CA-RF43-01 to 30 and their tests stay as they are. The pure function `calculateIndicators` and its eight figures do not change (CA-RF43-53). `GET /reports/*`, `GET /savings/*`, `GET /contributions/*` and `GET /budgets/*` do not change either (CA-RF43-26 still holds).

**Not in:** a series per month or an average per month inside the range (that is `GET /reports/trend`); ranges in `GET /savings/*` or `GET /contributions/summary`; storing anything (still calculated on reading, no `Idempotency-Key`).

### Sources

- The frontend request above and `coordination/contracts/indicadores.md` (observation «Rango»: «bastaría con añadir `from` y `to` opcionales (aditivo)»).
- `GET /reports/period` and `03-reports.md` (CA-RF14-06 to 13): `month` or `from` + `to`, `YYYY-MM-DD`, both ends included, `from` not after `to`, `month` not mixed with `from` or `to`, `from` and `to` together; dates are stored at midnight UTC of their day and compared as they are, so the time zone does not move a range.
- ADR-014 (cash flow), RNF-11 (full precision, the client rounds), ADR-0019 (English contract, Spanish user texts), 7.2.2 (`07-contributions.md`, D59, D63: the configuration applies to every month; the deduction of a month never exceeds that month's own income).
- Existing criteria CA-RF43-01 to 30 of this file.

### Contract (depends on D10 to D14)

`GET /indicators?from=YYYY-MM-DD&to=YYYY-MM-DD`, with the optional `X-Time-Zone` header. Same route, same session, same errors (400 `VALIDATION_ERROR`, 401 `INVALID_SESSION`, 500 `INTERNAL_ERROR`), no side effects, no `Idempotency-Key`. The query accepts, all optional: `month` **or** the `from` + `to` pair; with neither, the current month in the zone (as today).

```
200 (with from + to) {
  from: "YYYY-MM-DD",            // the effective range, as GET /reports/period echoes it
  to: "YYYY-MM-DD",
  ownIncome, deductedContributions, netOwnIncome,
  borrowedMoney, expenses, savings,
  committedPercentage, savedPercentage   // the same eight figures and meaning as the month case, over the range
}                                        // no `period` key (D10)
200 (with month, or with nothing)  // unchanged: the nine keys of the contract above, with `period`
```

The eight figures keep their definitions («Terms used in the criteria» above) with «the month» read as «the range». The shape depends on the **parameters sent**, not on the content: `from=2026-12-01&to=2026-12-31` answers the range shape even though it covers a whole month.

### Terms used in the criteria (range package)

- **Month slice:** for each calendar month the range touches, the part of that month inside the range: from `max(from, first day of the month)` to `min(to, last day of the month)`. A range inside one month has one slice; `2026-12-15` to `2027-01-15` has two (`2026-12-15`..`2026-12-31` and `2027-01-01`..`2027-01-15`).
- Percentages, rounding, `null` and the identities are those of the month case; a tolerance (`toBeCloseTo`) is used for amounts and percentages, `null` is compared strictly.
- «The reports» means `GET /reports/period` with the same `from` and `to`.

### Range data «R»

A user with the general categories «Salario» (income) and «Alimentación» (expense), a card, no contributions configuration (unless the criterion says so), and these movements (dates stored at midnight UTC):

| Month | Movements |
|---|---|
| `2026-09-30` (outside) | income 7000000, expense 6000000 |
| `2026-10` | income 3000000 (10-05); expense 1000000 (10-10); loan received 500000 (10-15, `POST /debts/loans`, creates debt D); card purchase 600000 in 3 installments (10-12) |
| `2026-11` | income 3000000 (11-05); expense 1400000 (11-10); card payment 200000 (11-20) |
| `2026-12` | income 3000000 (12-05); expense 1200000 (12-10); payment of 300000 to debt D (12-15); card cash advance 250000 (12-20) |
| `2027-01-01` (outside) | income 5000000, expense 4000000, cash advance 900000 |

Result for `from=2026-10-01&to=2026-12-31`: `ownIncome` 9000000, `deductedContributions` 0, `netOwnIncome` 9000000, `borrowedMoney` 750000, `expenses` 4100000 (regular 3600000 + card payment 200000 + debt payment 300000), `savings` 4900000, `committedPercentage` 45.55555555555556 and `savedPercentage` 54.44444444444444. By month (`?month=`): `2026-10` expenses 1000000 and borrowed 500000; `2026-11` expenses 1600000 and borrowed 0; `2026-12` expenses 1500000 and borrowed 250000.

The contributions configuration of the worked example (7.2.2) is unchanged: `active` `true`, `contributionBase` 2000000, `healthPercentage` 4, `pensionPercentage` 4, `arlPercentage` 0.522 (`total` 170440).

---

## Decisions that need the developer's approval (issue #106)

> Decided (approved by the developer on 2026-12-22, option (a)): **D10 — What the response carries to say which range it covers (`period`).** Today `period` is the string `YYYY-MM` and the criteria promise «exactly nine keys». (a) **Recommended:** the shape follows the request. With `month` or nothing: the nine keys, `period` as today (nothing changes for the month case). With `from` + `to`: ten keys, `from` and `to` (`YYYY-MM-DD`, the effective range) **instead of** `period`, then the same eight figures. The effective range is echoed like `GET /reports/period` does, the client does not have to remember what it asked, and a range request that happens to be a whole month still has the range shape (no guessing from the content). Cost: the Adapter reads two shapes (`period` present or `from`/`to` present); the Swagger DTO documents `period`, `from` and `to` as optional and says which request gives which. (b) `period` as `YYYY-MM-DD/YYYY-MM-DD` (the same key with another format): the same type but a string the client must parse and a contract that lies about the name («period» was a month). (c) Always add `from` and `to` (and `period` stays `YYYY-MM` or `null` in a range): the month case would answer eleven keys, which changes CA-RF43-01 and its tests, against «the month case must not change». (d) `period` as an object `{ from, to }` in a range and a string in a month: one key with two types, worse for the Adapter than (a). (e) The same JSON as (a), documented in Swagger with **two response DTOs** (`oneOf`: the month DTO with its nine keys and a range DTO with its ten) instead of one DTO with optional `period`, `from` and `to`: the OpenAPI schema says exactly which keys come with which request and a generated client gets two precise types. Cost: the 200 response of the month case stops being a single schema, which changes what the existing Swagger tests of the month read (`indicators-swagger.spec.ts`, CA-RF43-28, «the nine keys of the response DTO») and they would have to be adapted with the developer's approval. *Correction (2026-12-22):* the original text of this option said that with (a) those tests keep passing as they are; that is not true: with (a) the DTO has eleven properties and the existing test that compares the 200 schema with the nine keys also needs a one-line adaptation (see «Approved changes» at the end of the file), so both options need the developer's approval for that test. **Recommendation: (a) with one DTO**, because it is the one that leaves the month case and its tests untouched; (e) is the better schema if the developer accepts adapting those tests.

> Decided (approved by the developer on 2026-12-22, option (a)): **D11 — How the social-security contributions apply to a range that covers several months.** Today the contributions are monthly: `deducted = min(total, ownIncome of that month)`, and the configuration applies to every month (7.2.2). A range can contain many months. (a) **Recommended:** month by month. For each month slice (see «Terms»), `deducted = min(total, own income of the slice)`; the range's `deductedContributions` is the sum, `netOwnIncome = ownIncome − deductedContributions`. A range of whole months gives exactly the sum of the monthly answers (so the range «3 meses» equals what the user sees adding the three monthly screens), a month with no own income deducts 0 as it does today (the empty month of CA-RF43-02), and a range that is exactly one whole month gives the same as `?month=`. Cost: one report read per month slice instead of one (D13 bounds it), and the partial-month rule of D14. Example that tells the options apart: own income only in October (3000000) and the worked example active, range `2026-10-01` to `2026-12-31`: (a) deducts 170440; (c) 511320. (b) No deduction in a range: `deductedContributions` 0 and `netOwnIncome` = `ownIncome`. One read, trivial, but the same user sees a net income in «Mes» and a gross one in «Rango» without notice, and the percentages differ from the sum of the months. (c) `min(total × number of months touched, own income of the range)`: one read, but income concentrated in one month absorbs the contributions of the empty months (October only: 511320 deducted when only one month had income) and it contradicts «an empty month deducts 0». (d) The month formula over the whole range, `min(total, range income)`: one read, but a 12-month range would deduct a single month's contributions: silently wrong.

> Decided (approved by the developer on 2026-12-22, option (a)): **D12 — Time zone with a range.** (a) **Recommended:** `from` and `to` are calendar dates compared as they are (as `GET /reports/period` does, because transactions are stored at midnight UTC of their day): `X-Time-Zone` has **no effect** on a range, only on the default month when no date parameter is sent. An invalid `X-Time-Zone` is still a 400 even with `from` and `to` (as with `month`, CA-RF43-22), so the header's behavior is the same on every request. (b) Ignore the header completely when `from` and `to` come: an invalid zone would then pass on a range and be a 400 on a month. (c) Interpret `from` and `to` in the zone: they would no longer match `GET /reports/period` for the same query, and the same transaction would fall in different ranges depending on the header.

> Decided (approved by the developer on 2026-12-22, option (c)): **D13 — Limits of the range (length, past and future).** None of the options restricts the past or the future: a range with no movements, or entirely in the future or the past, is a normal 200 with zeros and `null` percentages (CA-RF43-35). The question is the length. Why it matters: with D11(a) the work is one report read per calendar month the range touches, so `from=0001-01-01&to=9999-12-31` (both valid `YYYY-MM-DD`) would make about 120,000 reads in one call; and with N reads the risk comes back that D6 avoided, of two readings of the same data that could disagree if a movement changes between them. (a) No cap, one read per slice, like `GET /reports/period`, which has no cap: simplest and consistent, but the 120,000-read call above is possible, so it is **not** recommended with D11(a). (b) A cap of 366 days with a 400 above it: protects the server, but the front's «12 meses» sits on the edge (a 12-month range is 365 or 366 days depending on the start) and a day count is a poor unit for a rule that works by months. (c) **Recommended:** a cap in calendar months, for example 120 months (10 years), counted as the number of calendar months the range touches (`2016-01-01` to `2025-12-31` is 120 and answers; `2016-01-01` to `2026-01-01` is 121 and answers 400; `2016-12-31` to `2026-12-01` is 121 months although it is less than 10 years, so it is a 400): the work is bounded (at most 120 reads), the front's 3, 6 and 12 months are far from the limit, and the 400 follows the style of the other range errors (own message and own border criterion, CA-RF43-56). Cost: a rule nobody asked for, different from `GET /reports/period`; it does not remove the N-reads risk, it only bounds it to 120. (d) A cap larger than 120 months: same objection, less protection. (e) No cap but **one aggregated read per month** inside the `reports` module (a new method of `ReportsService` that groups the transactions of the range by calendar month in a single query), which the indicators then use for the slices: one reading, no mixing risk, no cap and no 120,000 reads. Cost: it touches the `reports` module (a new method; no endpoint of reports changes) and the criteria cannot require how the read is done; a range of 9999 years would still return up to 120,000 slices in the calculation, with a much cheaper query. Honest recommendation: (c), the smallest change that bounds the cost; (e) is the cleaner design if the developer accepts touching `reports`, and (c) and (e) can be combined. If (c) or (d) is chosen, the cap value and the text of the 400 must be approved; CA-RF43-56 proposes 120 months and `from y to no pueden abarcar más de 120 meses`.

> Decided (approved by the developer on 2026-12-22, option (a)): **D14 — A month only partly inside the range (applies if D11(a) is chosen).** `2026-12-15` to `2027-01-15` covers half of December and half of January. (a) **Recommended:** the slice rule, no proration: each partly covered month deducts `min(total, own income of the slice)`, the full monthly `total` capped by the income that falls inside the range. Simple and predictable, and it never deducts more than the income shown. Cost: a half month with a big income deducts a whole month's contributions, and a half month where the salary falls outside the range deducts 0 even though that month's contributions exist; the Swagger description must say so. (b) Prorate `total` by the days covered (`total × days in the slice / days in the month`) and cap by the slice income: closer to «what belongs to those days», but it invents a rule the RF does not state and breaks the sum-of-months equality with fractions of days. (c) Look at the whole calendar month's own income (outside the range too) to decide the deduction: it uses money the range does not show, so the figures stop being explainable from the range alone. (d) Deduct **only for slices that cover the whole calendar month** (first to last day) and 0 for every partial slice: it never deducts more than the monthly total in any set of ranges, and a range of whole months gives the same as (a). Cost: a range that ends today (the current month in progress) shows that month with no deduction, so for that month the «Rango» net income would be higher than the «Mes» one for the same user, and `?from=2026-12-10&to=2026-12-20` is always gross; the Swagger description must say so. **Consequence of (a), stated on purpose:** two ranges that split one month (`1`–`15` and `16`–`31`) each deduct the full `total` (capped by their own income), so the sum of the two answers is **not** the month's answer (it deducts the total twice); the Swagger description must warn that the contributions are applied per range slice and are not additive across ranges (CA-RF43-57, CA-RF43-54). With (d) this cannot happen. Recommendation stays (a): it matches «Mes» for a month in progress, which is the likely use of the front's «Rango»; (d) is the conservative one if the front's ranges always end on a last day of the month or if over-deducting is the worse error; the developer may ask the front how its ranges end.

---

## RF-43 — Indicators over a range of dates (issue #106)

### CA-RF43-31 — A valid range gives the figures of the range

- **Given** the range data «R»
- **When** it calls `GET /indicators?from=2026-10-01&to=2026-12-31`
- **Then** it responds 200 with `from` `2026-10-01`, `to` `2026-12-31`, `ownIncome` 9000000, `deductedContributions` 0, `netOwnIncome` 9000000, `borrowedMoney` 750000, `expenses` 4100000, `savings` 4900000, `committedPercentage` 45.55555555555556 and `savedPercentage` 54.44444444444444 (amounts and percentages compared with `toBeCloseTo`, 6 decimals for the percentages)
- **And** the body has exactly the ten keys of the range contract (`from`, `to` and the eight figures): no `period`, `_id`, `userId`, `balance` or `availableMoney`
- **And** nothing of `2026-09-30` or `2027-01-01` enters any figure (income, expenses and cash advance included)
- **And** `from` and `to` are `YYYY-MM-DD` strings equal to the ones sent

> Depends on D10 (shape).

### CA-RF43-32 — The month case does not change, and a whole-month range gives the same figures

- **Given** «R» and, for the second part, the worked contributions example saved and active
- **When** it calls `GET /indicators?month=2026-12` and `GET /indicators?from=2026-12-01&to=2026-12-31`, and then `GET /indicators` with no parameter, and `?month=2028-02` against `?from=2028-02-01&to=2028-02-29` on a user with an income of 2000000 and an expense of 500000 in `2028-02`
- **Then** the month answer has the same nine keys and the same shape as CA-RF43-01: `period` `2026-12`, no `from` or `to`, `ownIncome` 3000000, `borrowedMoney` 250000, `expenses` 1500000, `savings` 1500000, 50 and 50; with no parameter, `period` is the current month in the zone, as today
- **And** the range answer has the same eight figures as the month answer (in both cases: with the contributions inactive, and active, where `deductedContributions` is 170440 and `netOwnIncome` 2829560 in `2026-12`), changing only the key that names the period (`period` against `from` and `to`)
- **And** the same equality holds for `2028-02` (a leap month, 29 days): 25 and 75 in both

> Depends on D10 and D11 (a whole month in a range deducts like the month does).

### CA-RF43-33 — Both ends are included; a single day is a valid range

- **Given** a user with an income and an expense on each of `2026-12-09` (100000 and 10000), `2026-12-10` (200000 and 20000), `2026-12-20` (400000 and 40000) and `2026-12-21` (800000 and 80000)
- **When** it calls `?from=2026-12-10&to=2026-12-20`, and then `?from=2026-12-10&to=2026-12-10`
- **Then** the first counts the 10th and the 20th only: `ownIncome` 600000, `expenses` 60000, `savings` 540000, `committedPercentage` 10 and `savedPercentage` 90
- **And** the second counts only the 10th: `ownIncome` 200000, `expenses` 20000, 10 and 90, with `from` and `to` both `2026-12-10`

### CA-RF43-34 — A range that crosses months, years and a leap day

- **Given** a user with an income of 1000000 on each of `2026-12-14`, `2026-12-15`, `2026-12-31`, `2027-01-01`, `2027-01-15` and `2027-01-16`, an expense of 100000 on each of the same dates, and, in 2028, an income of 1000000 on each of `2028-02-27`, `2028-02-28`, `2028-02-29`, `2028-03-01` and `2028-03-02` with an expense of 300000 on `2028-02-29`
- **When** it calls `?from=2026-12-15&to=2027-01-15` and `?from=2028-02-28&to=2028-03-01`
- **Then** the first counts four incomes and four expenses (the 15th, 31st, 1st and 15th): `ownIncome` 4000000, `expenses` 400000, `committedPercentage` 10 and `savedPercentage` 90
- **And** the second counts the 28th, the 29th and the 1st: `ownIncome` 3000000, `expenses` 300000, 10 and 90 (the leap day is inside)

### CA-RF43-35 — A range without movements, in the past or in the future

- **Given** a user with no movement in the range (also a range in the future such as `2030-01-01` to `2030-12-31`, in the past such as `2020-01-01` to `2020-03-31`, and a user who never registered anything)
- **When** it calls the indicators with that range
- **Then** it responds 200 (not an error, not a 404) with `from` and `to` as sent, `ownIncome`, `deductedContributions`, `netOwnIncome`, `borrowedMoney`, `expenses` and `savings` all 0, and `committedPercentage` and `savedPercentage` `null`
- **And** the same range that ends after today (`from` in the past, `to` in the future) is accepted

> Depends on D13 (no restriction on the past or the future).

### CA-RF43-36 — Expenses of a range = regular + card payments + debt payments

- **Given** «R»
- **When** it calls the indicators of `2026-10-01` to `2026-12-31`, of `2026-11-01` to `2026-11-30` (the card payment), of `2026-12-01` to `2026-12-31` (the debt payment) and, to check that the card purchase is not an expense, of `2026-10-01` to `2026-10-31`
- **Then** the first has `expenses` 4100000 = 3600000 regular + 200000 card payment + 300000 debt payment; the second `expenses` 1600000, `savings` 1400000, `committedPercentage` 53.333333 and `savedPercentage` 46.666667 (compared with 6 decimals); the third `expenses` 1500000, 50 and 50; the fourth `expenses` 1000000: the card purchase of 600000 made on `2026-10-12` is in no figure of October (ADR-014) and its payment of `2026-11-20` counts in the range that contains the date of the payment
- **And** for each of the four ranges named in this criterion, `expenses` is the `expenses + cardPayments + debtPayments` of `GET /reports/period` for the same `from` and `to` (the figure of `GET /savings/progress`, not the `expenses` of the report); the general identity for any range is CA-RF43-44
- **And** the pending amount of `GET /budgets/summary` and the installments of the purchase are not added

### CA-RF43-37 — Loans and advances are never own income in a range (WBS criterion)

- **Given** «R» plus a transaction of type `INCOME` and `flowType` `BORROWED_MONEY` of 100000 stored directly on `2026-11-12`, with the category «Salario» and with no debt or card (the loan of `2026-10-15` and the cash advance of `2026-12-20` are already in «R»)
- **When** it calls the indicators of `2026-10-01` to `2026-12-31`
- **Then** `ownIncome` stays 9000000, `borrowedMoney` is 850000 (500000 + 250000 + 100000), `expenses` 4100000, `savings` 4900000 and the percentages 45.55555555555556 and 54.44444444444444: none of the three ways of receiving borrowed money touches the own income, the expenses, the savings or the percentages (calculated over 9000000, not over 9850000)
- **And** a range with **only** borrowed money (`2026-12-16` to `2026-12-31` in «R», which only has the cash advance) gives `ownIncome` 0, `netOwnIncome` 0, `borrowedMoney` 250000, `expenses` 0, `savings` 0 and both percentages `null`, not 100
- **And** paying the debt of the loan inside the range (the 300000 of `2026-12-15`) counts as an expense and does not remove the loan from `borrowedMoney` nor return it to the own income

### CA-RF43-38 — The percentages of a range: over the net own income of the whole range, unrounded, adding up to 100

- **Given** a user with an income of 3000000 in the range and, one case at a time, no expense; an expense of exactly 3000000; an expense of 3750000; and an expense of 1000000
- **When** it calls the indicators of that range (`from` and `to` around the movements)
- **Then** the first gives `committedPercentage` 0 and `savedPercentage` 100; the second 100 and 0 with `savings` 0; the third `savings` −750000, 125 and −25 (no cap at 100 or at 0); the fourth 33.333333 and 66.666667 (compared with 6 decimals): nothing is rounded
- **And** in every case the two percentages add up to 100 and `savings` is `netOwnIncome − expenses`
- **And** a user with an income of 3000000 and an expense of 1500000 in October and an income of 1000000 and an expense of 1000000 in November, asked for `2026-10-01` to `2026-11-30`, gets `ownIncome` 4000000, `expenses` 2500000, `committedPercentage` 62.5 and `savedPercentage` 37.5: the percentage is over the income of the whole range, not the average of the monthly ones (50 and 100, which would give 75)

### CA-RF43-39 — A range with no net own income: percentages `null`

- **Given** «R» and the range `2026-12-11` to `2026-12-31` (it has the debt payment of 300000 and the cash advance of 250000, no own income), and a second user whose contributions (worked example) take all the income of a one-month range: an income of 100000 and an expense of 50000 in `2026-12`, range `2026-12-01` to `2026-12-31`
- **When** it calls the indicators of each range
- **Then** the first gives `ownIncome` 0, `netOwnIncome` 0, `borrowedMoney` 250000, `expenses` 300000, `savings` −300000, and `committedPercentage` and `savedPercentage` strictly `null`
- **And** the second gives `ownIncome` 100000, `deductedContributions` 100000 (never more than the income), `netOwnIncome` 0, `expenses` 50000, `savings` −50000 and both percentages `null`
- **And** none of the percentages is `0`, `NaN`, `Infinity` or `-Infinity`, and the JSON carries both keys

### CA-RF43-40 — Contributions active over whole months: the sum of the months

- **Given** «R» and the worked contributions example saved and active
- **When** it calls the indicators of `2026-10-01` to `2026-12-31`, and `?month=` for `2026-10`, `2026-11` and `2026-12`
- **Then** the range gives `ownIncome` 9000000, `deductedContributions` 511320 (3 × 170440), `netOwnIncome` 8488680, `borrowedMoney` 750000, `expenses` 4100000, `savings` 4388680, `committedPercentage` 48.29961784399931 and `savedPercentage` 51.7003821560007 (percentages compared with `toBeCloseTo`, 6 decimals, like CA-RF43-27, 31 and 38)
- **And** `deductedContributions` of the range equals the sum of the three monthly ones (170440 each), and so do `ownIncome`, `borrowedMoney` and `expenses` (1000000 + 1600000 + 1500000); each month equals `deducted` of `GET /contributions/summary` for that month

> Depends on D11 (a).

### CA-RF43-41 — Contributions over a range: a month without income deducts 0, a month with less income than the total deducts that income

- **Given** the worked contributions example active, and one case at a time: (1) incomes of 3000000 in `2026-10` and in `2026-12` and none in `2026-11`; (2) incomes of 3000000 in `2026-10` and `2026-12` and of 100000 in `2026-11`, with an expense of 1000000 on `2026-12-10`
- **When** it calls the indicators of `2026-10-01` to `2026-12-31`
- **Then** (1) gives `ownIncome` 6000000, `deductedContributions` 340880 (two months, not three), `netOwnIncome` 5659120; (2) gives `ownIncome` 6100000, `deductedContributions` 440880 (170440 + 100000 + 170440), `netOwnIncome` 5659120, `expenses` 1000000, `savings` 4659120, `committedPercentage` 17.67059189414609 and `savedPercentage` 82.32940810585391 (percentages compared with `toBeCloseTo`, 6 decimals)
- **And** in both cases `deductedContributions` never exceeds `ownIncome` and `netOwnIncome` is never negative

> Depends on D11 (a).

### CA-RF43-42 — Contributions over a range that cuts months: the slice rule

- **Given** the worked contributions example active, incomes of 3000000 on `2026-12-05` (outside the range) and `2026-12-20`, of 500000 on `2027-01-10` and of 2000000 on `2027-01-20` (outside), and an expense of 1000000 on `2026-12-22`
- **When** it calls the indicators of `2026-12-15` to `2027-01-15`
- **Then** `ownIncome` 3500000, `deductedContributions` 340880 (170440 for the slice of December and 170440 for the slice of January), `netOwnIncome` 3159120, `expenses` 1000000, `savings` 2159120, `committedPercentage` 31.654384765377703 and `savedPercentage` 68.3456152346223 (percentages compared with `toBeCloseTo`, 6 decimals)
- **And** with the income of `2027-01-10` of 100000 instead of 500000 the deduction is 270440 (170440 + 100000, capped by the income of the slice), `ownIncome` 3100000 and `netOwnIncome` 2829560

> Depends on D11 (a) and D14 (a). If D14 changes, this criterion changes.

### CA-RF43-43 — Contributions inactive or never configured: net equals gross in a range

- **Given** «R» and either no configuration saved or the worked example saved with `active` `false`
- **When** it calls the indicators of `2026-10-01` to `2026-12-31`
- **Then** `deductedContributions` is 0, `netOwnIncome` equals `ownIncome` (9000000) and the figures are those of CA-RF43-31

> With D11 (b) this would also be the answer with the contributions active.

### CA-RF43-44 — The figures of a range match the reports of the same range

- **Given** «R» (and, for the second part, the contributions example active)
- **When** it calls `GET /indicators` and `GET /reports/period` with `from=2026-10-01&to=2026-12-31`, and also for `2026-11-01` to `2026-11-30`
- **Then** `ownIncome` equals `income` of the report, `borrowedMoney` equals `borrowedMoney` of the report, `expenses` equals the report's `expenses + cardPayments + debtPayments`, `from` and `to` equal the report's, and, with the contributions inactive, `savings` equals the report's `balance` and `availableMoney` of the report equals `savings + borrowedMoney`
- **And** with the contributions active, `ownIncome` and `borrowedMoney` still equal the report's, `savings` equals the report's `balance` minus `deductedContributions` and `availableMoney` of the report no longer equals `savings + borrowedMoney`
- **And** a range that is exactly one whole month gives the same eight figures as `GET /indicators?month=` for that month (CA-RF43-32)

### CA-RF43-45 — Invalid `from` or `to`: format, real date and order

- **When** it calls `GET /indicators` with: `from=20-10-2026&to=2026-10-31`; `from=2026-10-01&to=2026-1-31`; `from=2026-10&to=2026-10-31`; `from=2026-02-30&to=2026-03-01`; `from=2027-02-29&to=2027-03-01` (not a leap year); `from=2026-10-01&to=2026-13-01`; `from=&to=2026-10-31`; `from=abc&to=abc`; and with `from=2026-10-20&to=2026-10-10` (`from` after `to`)
- **Then** every one responds 400 `VALIDATION_ERROR` (`message` is an array) and nothing is calculated
- **And** the messages are the ones `GET /reports/period` uses for the same query, which start with the name of the field: `from debe tener el formato YYYY-MM-DD` (wrong format), `from debe ser una fecha real del calendario (YYYY-MM-DD)` (a day that does not exist), `to` with the same texts, and `from no puede ser posterior a to` (the order); the test sends the same query to both endpoints and compares the status and the `message` array
- **And** `from=2026-10-10&to=2026-10-10` (equal dates) and `from=2026-10-01&to=2026-10-31` are valid

### CA-RF43-46 — `from` and `to` go together and do not mix with `month`; unknown parameters

- **When** it calls `GET /indicators` with only `from=2026-10-01`; only `to=2026-10-31`; `month=2026-10&from=2026-10-01&to=2026-10-31`; `month=2026-10&from=2026-10-01`; `month=2026-10&to=2026-10-31`; and with `period=2026-10`, `since=2026-10-01` or `until=2026-10-31`
- **Then** every one responds 400 `VALIDATION_ERROR` with `message` an array: for a single end, `from y to deben enviarse juntos`; for `month` with `from` or `to` (also with only one of them), `month no se puede combinar con from ni to: elige un mes o un rango`; the unknown parameters are rejected as they are today. **Precedence (decided here):** each query above breaks exactly one rule (the one with `month` and a single end breaks the «not combinable» rule and is answered with that message, as `GET /reports/period` does), so for the first five the test compares the status and the `message` array with `GET /reports/period` for the same query; **when a query breaks several rules at once** (for example a wrong format together with `from` after `to`, or `month` invalid together with `from` and `to`) this criterion asserts **only** status 400, `VALIDATION_ERROR` and that `message` is an array, not which messages come or in what order
- **And** the `month` rules do not change: `month=2026-13`, `2026-1`, `2026-12-01`, `abc` or empty answer 400 with the message the indicators already give (`month debe tener el formato YYYY-MM con un mes de 01 a 12`; it is not changed to match the reports' text, which differs in two words)

### CA-RF43-47 — The time zone does not move a range

- **Given** «R»
- **When** it calls `?from=2026-10-01&to=2026-12-31` with `X-Time-Zone` `America/Bogota`, `Pacific/Kiritimati` (UTC+14), `Pacific/Pago_Pago` (UTC−11) and with no header, and `?from=2026-12-01&to=2026-12-31` with and without the header; and with `X-Time-Zone` `Marte/Olimpo` or empty together with `from` and `to`
- **Then** the figures and the `from` and `to` are identical in every valid case (the zone only decides the default month when no date parameter is sent, CA-RF43-21 unchanged), and the invalid or empty zone answers 400 `VALIDATION_ERROR` as it does with `month`

> Depends on D12 (a).

> **Variant of CA-RF43-47 — approved by the developer on 2026-12-22 (a normal criterion and test now).** The data «R» do not tell D12 (a) from D12 (c): its movements fall at midday of their day, so a zone that moved the range would hardly change a figure. Proposed addition: with the data of CA-RF43-58 (a movement of each kind on the day of `from`, on the day of `to` and on the neighbouring days `2026-12-09` and `2026-12-21`), the indicators of `2026-12-10` to `2026-12-20` have the same figures (those of CA-RF43-58) with `X-Time-Zone` `Pacific/Kiritimati`, `Pacific/Pago_Pago` and with no header. It is written as a normal test (two cases, one per zone, against the answer with no header). The invalid zone case also gains a control (the same range with a valid zone answers 200), which only strengthens the existing assertion.

### CA-RF43-48 — A long range answers with the same rules

- **Given** the worked contributions example active, an income of 1000000 on `2020-01-01` and another on `2026-12-31`, and an expense of 500000 on `2023-06-15`
- **When** it calls the indicators of `2020-01-01` to `2026-12-31` (seven years)
- **Then** it responds 200 with `ownIncome` 2000000, `deductedContributions` 340880 (only the two months with income deduct), `netOwnIncome` 1659120, `expenses` 500000, `savings` 1159120, `committedPercentage` 30.136457881286464 and `savedPercentage` 69.86354211871354 (percentages compared with `toBeCloseTo`, 6 decimals)
- **And** a range of seven years is not rejected by length

> Depends on D11 (a) and D13 (c), (d) or (e): seven years is 84 months, inside the proposed cap of 120 months, so the criterion holds with any of them; with D13 (a) it holds too. The cap itself is CA-RF43-56.

### CA-RF43-49 — Without a session there is no access

- **When** it calls `GET /indicators?from=2026-10-01&to=2026-12-31` without a token or with an invalid one, and also with an invalid range (`from` after `to`) without a token
- **Then** it responds 401 `INVALID_SESSION` in every case (the session is checked before the query, so the invalid range does not get a 400)

### CA-RF43-50 — Each user is calculated alone in a range

- **Given** two users with different movements, loans, payments and contributions configurations inside the same range
- **When** each calls the indicators of that range
- **Then** each gets only its own figures: the income, the loans, the cash advances, the card payments, the debt payments or the configuration of one never appear in the other's, and a user with no movements gets the zeros of CA-RF43-35 while the other has data

### CA-RF43-51 — Calculated on reading, nothing stored, repeatable

- **Given** «R», the indicators of `2026-10-01` to `2026-12-31` already read, a recurring income due and not yet generated, and the counts of `transactions`, `idempotencykeys` and `contributionsettings`
- **When** the expense of `2026-11-10` is edited to 2000000 (`PATCH /transactions/:id`) and then deleted, and the range is read again each time, and the same range is read several times with and without an `Idempotency-Key`
- **Then** each reading reflects the change at once (`expenses` 4700000 with the edit; 2700000 after deleting it), repeated readings give the same answer, no `Idempotent-Replayed` header, no transaction is generated for the due recurring income, and the three counts do not change

> Same as CA-RF43-23 and CA-RF43-26 for the range.

### CA-RF43-52 — The figures of a range are the sum of the reports of its month slices

- **Given** «R» and the user of CA-RF43-42 (range `2026-12-15` to `2027-01-15`), each with the worked contributions example active and inactive
- **When** it calls the indicators of the range, and `GET /reports/period` for each month slice of the range (for «R»: `2026-10-01`..`2026-10-31`, `2026-11-01`..`2026-11-30`, `2026-12-01`..`2026-12-31`; for the second user: `2026-12-15`..`2026-12-31` and `2027-01-01`..`2027-01-15`)
- **Then** `ownIncome` is the sum of the `income` of the slices, `borrowedMoney` the sum of their `borrowedMoney`, `expenses` the sum of their `expenses + cardPayments + debtPayments`, and, with the contributions active, `deductedContributions` the sum over the slices of `min(total, income of the slice)` (D11 (a), D14 (a)); `savings`, `netOwnIncome` and the two percentages follow from those sums by the definitions of the contract (the percentages over the net of the whole range, not summed)
- **And** the month case does not change: `?month=X` still answers what CA-RF43-01, 21 and 32 describe, and `GET /indicators?month=X` equals the range of that whole month (CA-RF43-32)
- **And** this is checked only through HTTP, with `GET /reports/period` as the oracle (as in CA-RF43-44); no criterion fixes how many times or with which arguments the service reads, nor which queries it makes. The existing unit test of the month at service level keeps the signature `IndicatorsService.get(userId, month, zone)` unchanged; no criterion fixes the signature of the range entry point and no unit test of the range at service level is written

> Depends on D11 and D14 (with other options the sums change: D11 (b) gives `deductedContributions` 0, D14 (d) gives 0 for the partial slices). The tests of this package do not require a single reading: the risk of mixing readings (D13) is a design question, not observable through the answer.

### CA-RF43-53 — The pure function does not change

- *(Regression guard: the function and CA-RF43-27 already exist and pass in `develop`; the tests of this criterion are expected to be green from the start, they are not red tests.)*
- **Given** `calculateIndicators({ ownIncome, deductedContributions, borrowedMoney, expenses })` as CA-RF43-27 defines it
- **When** it is called with the totals of a range («R»: 9000000, 0, 750000, 4100000; with contributions: 9000000, 511320, 750000, 4100000)
- **Then** it returns the eight figures of CA-RF43-31 and CA-RF43-40 (45.55555555555556 and 54.44444444444444; 48.29961784399931 and 51.7003821560007), with no new parameter, no new key and no change in the cases of CA-RF43-27, which keep passing as they are

### CA-RF43-54 — The range is documented in Swagger (CLAUDE.md §7)

- **When** `GET /indicators` is consulted in Swagger
- **Then** the endpoint keeps everything CA-RF43-28 requires for the month, and also documents `from` and `to` as optional query parameters with description and example (`YYYY-MM-DD`, both included, they go together, not combinable with `month`, `from` not after `to`)
- **And** the detailed description explains: that with `from` and `to` the same figures are calculated over the range; that the answer carries `from` and `to` instead of `period` (D10); that loans, cash advances and any `BORROWED_MONEY` are never own income in a range either; that `expenses` of a range includes card payments by the date of the payment and debt payments; that the percentages are over the net own income of the whole range and are not an average of the months; how the contributions are applied across months (D11) and, if D14 (a), that a month partly inside the range deducts at most the income of its slice with no proration, so that **two ranges that split a month each deduct the full monthly total and the sum of their answers is not the answer of the month** (the contributions are applied per slice and are not additive across ranges; with D14 (d) the text says instead that a partial month is not deducted); that `X-Time-Zone` has no effect on a range (D12); the maximum length if D13 (c) or (d) is chosen (and that there is none otherwise); the 400 cases (format, real date, order, only one end, `month` mixed with them)
- **And** with D10 (a) the response DTO documents `period`, `from` and `to` (each optional, with description and example, and the text saying which request gives which); with D10 (e) the 200 response is a `oneOf` of two DTOs (the month one and the range one) each with all its keys documented; in both cases it keeps the eight figures with description and example (the two percentages `nullable`)
- **And** the 400 response description mentions the range errors, and the general description in `src/common/swagger.ts` tells the client that `GET /indicators` also accepts `from` and `to`
- **And** the phrases that the existing Swagger tests (`indicators-swagger.spec.ts`, `contributions-swagger.spec.ts`, `swagger.spec.ts`) search for stay in the description; the new rules go in additional lines

> Depends on D10 to D14. The 400 response description also mentions the maximum length of CA-RF43-56 when it exists.

### CA-RF43-55 — The invariants of CA-RF43-29 also hold in a range

- **Given** the range cases CA-RF43-31, 35, 37, 38, 39, 40, 41, 42 and 48, with the contributions inactive and active
- **When** the indicators of each are read
- **Then** in every answer `netOwnIncome` is greater than or equal to 0, `ownIncome − deductedContributions` equals `netOwnIncome`, `deductedContributions` never exceeds `ownIncome`, `savings` equals `netOwnIncome − expenses`, and the two percentages add up to 100 when they are numbers
- **And** only through the response (no internals)

> Depends on D3, D10 and D11. Checked only through the response.

### CA-RF43-56 — Maximum length of the range *(D13 (c) approved on 2026-12-22; 120 calendar months)*

- **Given** a user with an income of 1000000 on `2016-01-01` and another on `2026-01-01`
- **When** it calls the indicators of `2016-01-01` to `2025-12-31` (120 calendar months), of `2016-01-01` to `2026-01-01` (121), of `2016-12-31` to `2026-12-01` (121 months although it is under ten years) and of `1000-01-01` to `9999-12-31`
- **Then** the first answers 200 (`ownIncome` 1000000: the income of `2026-01-01` is outside); the other three answer 400 `VALIDATION_ERROR` with `message` an array that contains `from y to no pueden abarcar más de 120 meses`, and nothing is calculated
- **And** the length is counted in calendar months touched, not in days, and the check is independent of the contributions configuration and of `X-Time-Zone`
- **And** with `from` after `to` or a malformed date the errors of CA-RF43-45 are the ones answered (which precedence applies when both rules are broken is not asserted: only status 400 and an array `message`)

> Decided with D13 (c): the value 120 and the text of the message were approved on 2026-12-22.
>
> Decided (2026-12-23, D15 option b): the huge-range example is `from=1000-01-01&to=9999-12-31` (answers 400 with `from y to no pueden abarcar más de 120 meses`); the high border stays `9999-12-31`. The shared validator `CalendarDate` is **not** changed (it goes back to strict `IsISO8601`), so dates with a year from `0000` to `0099` keep answering a 400 validation error as before; ranges in years of three digits are covered by CA-RF43-60.
>
> The test of `1000-01-01` to `9999-12-31` has a time limit: an implementation without the cap would try to read every month, and the test must fail by time or by status, not hang. The cases with `from` after `to` (like the multi-rule cases of CA-RF43-46) are a regression guard that already passes today (through the unknown-parameter 400).

### CA-RF43-57 — A range inside one month, and two ranges that split a month *(D11 (a) and D14 (a))*

- **Given** the worked contributions example active, an income of 1000000 on `2026-12-05`, an income of 2000000 on `2026-12-20`, an expense of 100000 on `2026-12-12`; and, for the first part, another user with an income of 3000000 on `2026-12-05`, an income of 1000000 on `2026-12-15` and an expense of 100000 on `2026-12-12`
- **When** the first user calls the indicators of `2026-12-01` to `2026-12-15`, of `2026-12-16` to `2026-12-31` and of `2026-12-01` to `2026-12-31` (also `?month=2026-12`); and the second user those of `2026-12-10` to `2026-12-20`
- **Then** for the second user, a slice of a single month that does not cover it whole: `ownIncome` 1000000 (the income of `2026-12-05` is outside), `deductedContributions` 170440, `netOwnIncome` 829560, `expenses` 100000, `savings` 729560, `committedPercentage` 12.054583152514587 and `savedPercentage` 87.94541684748542 (percentages compared with `toBeCloseTo`, 6 decimals)
- **And** for the first user, `2026-12-01` to `2026-12-15` gives `ownIncome` 1000000, `deductedContributions` 170440, `netOwnIncome` 829560; `2026-12-16` to `2026-12-31` gives `ownIncome` 2000000, `deductedContributions` 170440, `netOwnIncome` 1829560; and the whole month gives `ownIncome` 3000000, `deductedContributions` 170440, `netOwnIncome` 2829560
- **And** the two half-month answers add up to `deductedContributions` 340880, which is **not** the 170440 of the month: the contributions are not additive across ranges (the Swagger description says so, CA-RF43-54)

> Depends on D11 (a) and D14 (a). With D14 (d) the partial slices deduct 0 (`deductedContributions` 0 and net equal to gross in the second user's range and in the two half months) and only the whole month deducts 170440; with D14 (b) the figures are prorated by days; with D14 (c) they use the whole month's income. The criterion is rewritten with the option approved.

### CA-RF43-58 — Loans, advances, card payments and debt payments on the exact day of `from` and of `to`

- **Given** a user with a card (a purchase of 1000000 made before the range), an income of 1000000 on `2026-12-10` and an expense of 200000 on `2026-12-20`; **inside** the range `2026-12-10` to `2026-12-20`: a loan of 400000 on `2026-12-10` (debt B), a card payment of 100000 on `2026-12-10`, a cash advance of 150000 on `2026-12-20` and a payment of 50000 to debt B on `2026-12-20`; **outside**: a loan of 800000 on `2026-12-09` (debt A) with a payment of 30000 to A on the same day, a card payment of 70000 on `2026-12-09`, a cash advance of 600000 on `2026-12-21` and a card payment of 90000 on `2026-12-21`
- **When** it calls the indicators of `2026-12-10` to `2026-12-20`
- **Then** `ownIncome` 1000000, `borrowedMoney` 550000 (400000 + 150000: the loan of the 9th and the advance of the 21st do not enter), `expenses` 350000 (200000 regular + 100000 card payment of the 10th + 50000 debt payment of the 20th; the payments of the 9th and the 21st do not enter), `savings` 650000, `committedPercentage` 35 and `savedPercentage` 65
- **And** the same figures as `GET /reports/period` for those dates (CA-RF43-44), and none of the four kinds of movement changes the own income

### CA-RF43-59 — A slice with only borrowed money deducts 0 *(added after gate A and approved by the developer on 2026-12-22)*

- **Given** «R» with the worked contributions example active
- **When** it calls the indicators of `2026-12-16` to `2026-12-31` (the range has only the cash advance of 250000)
- **Then** `ownIncome` 0, `deductedContributions` 0, `netOwnIncome` 0, `borrowedMoney` 250000, `expenses` 0, `savings` 0 and both percentages `null`: borrowed money is never own income, so it never creates a deduction
- **And** in a range of several months, a month that has only borrowed money (a loan of 500000 in November, with incomes of 3000000 in October and December) deducts 0: `deductedContributions` 340880, `ownIncome` 6000000, `netOwnIncome` 5659120, `borrowedMoney` 500000

> Depends on D11 (a). It follows from `min(total, own income of the slice)` with an own income of 0; it is written down so that an implementation that deducted over `borrowedMoney` does not pass.


### CA-RF43-60 — A valid range in three-digit years answers 200 with one reading per month, never 500 *(added on 2026-12-23, D15 option b)*

- **Given** a user with the worked contributions example active, and own incomes of 1000000 on `0500-03-15`, 2000000 on `0500-04-15` and 3000000 on `0500-05-30`, and an expense of 500000 on `0500-04-20` (every movement at midday UTC, so the zone does not move it to another day)
- **When** it calls the indicators of `0500-03-01` to `0500-05-31`
- **Then** the answer is 200 (never 500) with `from` `0500-03-01` and `to` `0500-05-31` as sent, `ownIncome` 6000000, `deductedContributions` 511320 (170440 in each of the three months), `netOwnIncome` 5488680, `borrowedMoney` 0, `expenses` 500000, `savings` 4988680, `committedPercentage` 9.109658424247725 and `savedPercentage` 90.89034157575227 (percentages with `toBeCloseTo`, 6 decimals)
- **And** a range that crosses from year `0999` to year `1000` (`0999-11-01` to `1000-02-28`, four calendar months) also answers 200: with incomes of 1000000 on `0999-11-15`, 2000000 on `1000-01-15` and 1000000 on `1000-02-28` and an expense of 400000 on `1000-01-20`, `ownIncome` is 4000000, `deductedContributions` 511320 (December `0999` has no income and deducts 0), `netOwnIncome` 3488680, `expenses` 400000, `savings` 3088680, `committedPercentage` 11.465654631551187 and `savedPercentage` 88.53434536844881
- **And** the last day of a month in a three-digit year is read correctly: a leap February (`0400-02-01` to `0400-02-29`, with an income of 1000000 on `0400-02-29`) answers 200 with `ownIncome` 1000000 and `deductedContributions` 170440, and `0500-02-01` to `0500-02-28` (500 is not a leap year) answers 200
- **And** the 120-month cap still counts these years: `0500-01-01` to `0509-12-31` (120 months) answers 200 and `0500-01-01` to `0510-01-01` (121) answers 400 with `from y to no pueden abarcar más de 120 meses`

> Why: the month helpers of the range (the month of a date, the months between two dates and the last day of a month) must not drop the zero padding of the year to four digits; a year of three digits is a valid `YYYY-MM-DD`. Years `0000` to `0099` are **not** covered here: they keep answering 400 (see the decision of CA-RF43-56). The expected red today depends on the current implementation, which the tester does not see: a 500 or a wrong figure (a month read outside its slice) is expected if the helpers do not pad the year.

---

## Approved changes (issue #106, approved by the developer on 2026-12-22)

> **Adaptation of the existing Swagger test of CA-RF43-28 — approved and applied on 2026-12-22 (one change, in `src/indicators/indicators-swagger.spec.ts`).** With D10 (a) the 200 schema has eleven properties, so the test «CA-RF43-28 documenta cada una de las nueve claves de la respuesta con descripción y ejemplo, y los porcentajes como anulables» fails once the DTO is extended. Exact change, and nothing else in the file: (1) in the constant `FIELDS` (about lines 26 to 36), add `'from'` after `'expenses'` and `'to'` after `'savings'`, so that the list in alphabetical order is `borrowedMoney, committedPercentage, deductedContributions, expenses, from, netOwnIncome, ownIncome, period, savedPercentage, savings, to`; (2) rename that test to «CA-RF43-28 documenta cada una de las once claves de la respuesta (period, from y to opcionales) con descripción y ejemplo, y los porcentajes como anulables». The rest of the test (description and example of every property, the two percentages `nullable`) does not change and still holds. The new test `indicators-range-swagger.spec.ts` already requires that `period`, `from` and `to` are optional and that the eight figures are required.

> **Alternative B for the message checks of CA-RF43-45 and 46 — approved and applied on 2026-12-22.** The tests compare the `message` array with the one `GET /reports/period` gives for the same query, in the same order, and two queries carry no fixed text in the criterion (`from=&to=2026-10-31` and `from=abc&to=abc`). The order of the messages is not part of any contract. Option B: compare the two arrays sorted (order does not matter) and add the fixed texts the reports give today: `from=&to=2026-10-31` gives `from debe tener el formato YYYY-MM-DD` and `from debe ser una fecha real del calendario (YYYY-MM-DD)`; `from=abc&to=abc` gives those two plus `to debe tener el formato YYYY-MM-DD` and `to debe ser una fecha real del calendario (YYYY-MM-DD)`. It does not change what CA-RF43-45 and 46 require («the same messages as `/reports/period`»): it only makes the check independent of the order and gives those two queries an explicit text. Applied: the tests compare the two arrays sorted and carry those fixed texts.
