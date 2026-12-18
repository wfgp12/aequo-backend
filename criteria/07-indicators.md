# Acceptance criteria — 7. Indicators of the month

Status: Approved (2026-12-18). Criteria CA-RF43-01 to 29 and decisions D1 to D9 approved by the developer, all with option (a): D1 cash-flow expenses (regular + card payments + debt payments, no pending amount); D2 percentages over the net own income; D3 `savings = net − expenses`, percentages add up to 100, no clamp; D4 `null` percentages without own income; D5 no rounding, no cap; D6 any valid month, reuse of the existing calculations, one read of the report; D7 `GET /indicators` in the new `indicators` module with `calculateIndicators`; D8 the nine keys (`deductedContributions`); D9 nothing stored, no `Idempotency-Key`. **Added after gate A (2026-12-18), pending the developer's approval together with the red tests:** CA-RF43-30 (the application registers the module), the module and controller file locations in the Contract, the CA-RF43-05 variants and the «solo aquí» wording of CA-RF43-28.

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
