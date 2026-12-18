# Acceptance criteria — 7. Contributions (social security)

Status: 7.2.2 Approved (2026-12-17) · 7.2.4 additions approved (2026-12-18)

## Package 7.2.2 — Contributions settings and calculation, backend (RF-45)

### Scope

In: the user's contributions configuration (health, pension and ARL over a contribution base), the calculation of the month's contributions and of the net own income, what deleting the account does to it, and the Swagger documentation. WBS deliverable: «Contributions service with its unit test suite». WBS criterion: «With contributions deactivated the own income does not change; activated, they are deducted according to the configuration».

**Not** in:

- Screens (7.2.3, frontend) and the tests of the whole subpackage (7.2.4).
- The employer's contributions, the solidarity fund, the PILA rounding (to the next hundred pesos), minimum and maximum bases of the law (the base is whatever the user defines, RF-45), and tax withholding.
- Changing what `GET /reports/*`, `GET /savings/*`, `GET /budgets/*` and `GET /transactions` answer (see D59). The indicators of the month (7.3.1, RF-43) will consume the net own income this package exposes.
- Generating a transaction for the contributions (see D59, option d).
- A history of configurations per month (D64).

### Sources

- RF-45: «configure social security deductions (health, pension and ARL) with percentages and contribution base defined by the user himself, deducting them from the month's own income».
- CU-26 steps 3 and 4: the user «can activate social security deductions by indicating the contribution base and the percentages of health, pension and the value of ARL»; «the system generates the recurring income each month and deducts the contributions from the own income». Alternative 3a: «contributions are deactivated: the own income is not modified».
- Logical model: `contributionsettings` with `userId` (FK, unique); the other fields were left «to be defined in 7.2.2» (D60).
- ADR-014 (own income excludes `BORROWED_MONEY` and is the basis of the % saved and the % committed), NFR-11 (full precision, the client rounds to the peso), ADR-019 (contract in English, user-facing texts in Spanish), `CLAUDE.md` (`userId` field, idempotency, `X-Time-Zone`, Swagger).
- What already exists: `ReportsService.getByPeriod().income` is the own income of a month (`INCOME` and `REGULAR`; excludes `BORROWED_MONEY`, card payments and debt payments); `GET /savings/progress` copies it as `ownIncome`; `GET /budgets/summary` does not use income; there are no indicators yet. Recurring incomes (7.2.1) generate plain `INCOME`/`REGULAR` transactions, so they are already inside that figure.

### Contract (depends on D59, D60, D61 and D66)

All routes require a session.

| Route | Input | Success | Own errors |
|---|---|---|---|
| `GET /contributions/settings` | — | 200, `ContributionSettings` (the defaults of D60 if the user never saved one; nothing is created) | 400 (any query parameter) |
| `PUT /contributions/settings` | the five fields, all required | 200, `ContributionSettings` (creates or replaces; always 200) | 400 |
| `GET /contributions/summary?month=YYYY-MM` (`X-Time-Zone`) | `month` optional (current month in the zone if absent) | 200, `ContributionsSummary` | 400 |

- `ContributionSettings`: `{ active, contributionBase, healthPercentage, pensionPercentage, arlPercentage, updatedAt }`, exactly these six keys (no `id`, `_id`, `__v`, `createdAt` or `userId`). `updatedAt` is `string | null`: an ISO-8601 string, or `null` while the user has never saved (in Swagger: `nullable` with an example).
- `ContributionsSummary`: `{ period, active, ownIncome, health, pension, arl, total, deducted, netOwnIncome }`, exactly these nine keys, all amounts in pesos with full precision.
- No new error code: there is no resource to look up by id, so there is no 404 of their own. On all of them: 401 `INVALID_SESSION` and 500 `INTERNAL_ERROR`. `PUT` is not a creating `POST`: it carries no `Idempotency-Key` (like `PUT /budgets`).

### What the client must do (depends on D59 and D64)

- Show the net own income and the deductions from `GET /contributions/summary`: nothing else in the API subtracts them (D59).
- Warn that saving the configuration applies to **every** month, past ones included (D64).
- Round to the peso only when presenting; the sum of the rounded concepts may differ by one peso from the rounded total (NFR-11, D65).

### Terms used in the criteria

- **Own income of a month** (`ownIncome`): exactly the `income` that `GET /reports/period?month=` gives for that month (ADR-014).
- **Contribution base**: the monthly amount, defined by the user, on which the three percentages are applied. It does not depend on the income registered.
- **Concept figures**: `health = base × healthPercentage / 100`, `pension = base × pensionPercentage / 100`, `arl = base × arlPercentage / 100`; `total` is their sum.
- **Deducted**: what really comes off the own income of the month: `min(total, ownIncome)` (D63). **Net own income**: `ownIncome − deducted`.
- Every amount in the criteria is compared with a tolerance of 2 decimals (`toBeCloseTo(value, 2)`), never with strict equality: the backend works in floating point (for example 399999999999.6 may come back as 399999999999.60004).
- With the configuration inactive (or never saved), the concept figures, `total` and `deducted` are 0 and `netOwnIncome = ownIncome`.

### Base data

Unless a criterion says otherwise: user with the general category «Salario», no configuration saved, and in `2026-12` two `INCOME` `REGULAR` transactions of 3000000 and 500000 (own income 3500000), plus whatever the criterion adds. The configuration of the worked example is: `active` `true`, `contributionBase` 2000000, `healthPercentage` 4, `pensionPercentage` 4, `arlPercentage` 0.522.

---

## Decisions that need the developer's approval

> Pending decision: **D59 — What «deduct from the own income» means in data.** (a) **Recommended:** it is calculated on reading and nothing is stored per month. A new service (`ContributionsService`, pure function `calculateContributions`) takes the month's own income from the report and the configuration and answers the contributions and the net own income in `GET /contributions/summary`. **No existing endpoint changes its answer in this package:** `GET /reports/period`, `/reports/categories`, `/reports/comparison`, `/reports/trend` (balance, income and every other figure), `GET /transactions`, `GET /savings/progress` and `/savings/recommendations` (`ownIncome`, `goalAmount`, `available`, `progressPercentage`), `GET /budgets/summary`, `GET /savings/cumulative` and `GET /recurring-incomes` answer exactly as before, with the configuration active or not. The month balance does not change because no money moves when calculating (ADR-014), and nothing is counted twice. The consumers adopt the net own income in their own package: the indicators (7.3.1, % saved and % committed over the net own income) and, if the developer wants it, a later package for the savings goal in percentage. Under (a), RF-45 is delivered in the new summary endpoint only: savings progress and recommendations keep using the gross own income until the indicators package (7.3.1) consumes `netOwnIncome`. Consequence: with the worked example active, the app would show 3,500,000 as own income in savings and 3,329,560 as net own income in the summary. Cost: until then the savings screens still show the gross own income. (b) As (a), and also `GET /savings/progress` (and, through it, `/savings/recommendations`) uses the net own income as `ownIncome`: the percentage goal (`goalAmount`), `available` and `progressPercentage` change when the configuration is active. The identity «`monthSavings` = `ownIncome − expenses` = `balance`» documented today breaks (the balance does not include the contributions), and `recommendations.ts` computes its own `ownIncome − expenses`, so the two endpoints would disagree unless both are changed. It touches already merged screens and criteria. (c) As (b), and the `income` and `balance` of the reports, trend and comparison also go down: all the month's figures are consistent, but it changes ADR-014's definition of balance («money that really comes in or goes out»), every report and its tests, and the history of every month. (d) Generate a real expense (or negative income) transaction each month: rejected, because it counts the money twice (the gross income stays and the expense is added, so the % committed rises and the net own income would still be subtracted), it adds a transaction the user can edit or delete, and it needs a scheduler or a generation call like 7.2.1.

> Pending decision: **D60 — Fields, ranges and defaults of the configuration.** (a) **Recommended:** one document per user (`userId` unique; saved by upsert) with `active` (boolean), `contributionBase` (pesos, 0 to 999999999999, 2 decimals), and three percentages of the base, `healthPercentage`, `pensionPercentage` and `arlPercentage`, each from 0 to 100 inclusive and with up to 3 decimals (the ARL rates of the law have three, such as 0.522). All five are required in every `PUT` (the screen sends the whole form); an inactive configuration keeps its values and they are validated too. Any percentage can be 0 on its own (an independent worker without ARL, for example) and the base can be 0. The three percentages together cannot exceed 100 (otherwise 400): a configuration that deducts more than the base is a typing mistake. Without a saved document the user has the defaults `active` `false`, base 0 and the three percentages 0. ARL is a **percentage** of the same base (RF-45 says «porcentajes»; the «valor de ARL» of CU-26 is read as the value of the rate). (b) ARL as a fixed amount (`arlAmount`), because CU-26 says «valor»: it adds a second kind of figure and the amount does not follow the base. (c) ARL as one or the other with a mode field: more fields and rules for a need nobody asked for. (d) Do not limit the sum of the percentages.

> Pending decision: **D61 — Routes and shape.** (a) **Recommended:** the three routes of the contract: `GET` and `PUT /contributions/settings` (`PUT` creates or replaces, always 200, no `Idempotency-Key` because repeating it is harmless; two simultaneous ones leave one document) and `GET /contributions/summary?month=` (no `month`: the current month in `X-Time-Zone`, UTC without the header; an unknown query parameter, a bad month or an invalid zone: 400). `GET /contributions/settings` never creates the document. No new error code. `ContributionSettings` carries no `id` (there is one per user). (b) `POST` to create and `PATCH` to edit, with a 404 and a 409: two ways to do the same thing, plus a duplicate case. (c) `PATCH` with optional fields: the client would have to know whether the configuration exists.

> Pending decision: **D62 — Which income the contributions are deducted from.** (a) **Recommended:** the whole own income of the month, whatever its category and origin (manual or generated by a recurring income), that is, the `income` of `GET /reports/period` for that month. The amount deducted does not depend on which income it is: it comes from the base the user defined. (b) Only the income of the category «Salario» (`systemKey` `SALARY`): a user who registers the salary under another category would not get any deduction, and the independent worker's income is rarely «Salario». (c) Only the income generated by recurring incomes: ties 7.2.2 to 7.2.1 and ignores manual ones.

> Pending decision: **D63 — Months with little or no income.** (a) **Recommended:** the concept figures and `total` always follow the configuration, but `deducted = min(total, ownIncome)`, so the net own income is never negative and a month with no own income deducts 0 and has a net of 0. The user still sees what the configuration says that month. (b) No cap: the net own income can be negative (and a month without income would show −`total`), which breaks the «own income is zero: not available» rule of CU-25 and the guards `ownIncome > 0` of the recommendations. (c) In a month with no income all the figures, concepts included, are 0: hides what the user owes.

> Pending decision: **D64 — When the configuration applies (months already lived).** (a) **Recommended:** it applies to every month, past ones included, with the configuration the user has now, because nothing is stored per month: saving it again recalculates all of them. It is the simplest and has no hidden state; the cost is that activating or changing it moves the net own income of earlier months. The client must say so. (b) It applies from the month in which it is saved: needs the month stored (with the user's zone), and every later edit would remove the deduction from the months between the old and the new date. (c) Keep a history of configurations with their start month: correct, but a new collection and rules to edit the past, for something RF-45 does not ask.

> Pending decision: **D65 — Rounding.** (a) **Recommended:** the backend does not round anything (NFR-11): each concept is `base × percentage / 100` with full precision, `total` is the sum of the exact concepts (not of rounded ones) and `deducted` and `netOwnIncome` follow. The client rounds to the peso only when presenting. The example 1004000 × 0.01 % three times gives 100.4, 100.4, 100.4 and 301.2: shown rounded, the concepts add 300 and the total is 301, and that one peso of difference is expected. (b) Round each concept to the peso (or to the next hundred, as PILA does) before adding: contradicts NFR-11 and the rest of the API, and it is a legal rule of the law the package does not take on.

> Pending decision: **D66 — Names.** (a) **Recommended:** `ContributionSettings` / `ContributionSettingsSchema` in `src/incomes/contribution-settings.schema.ts` (collection `contributionsettings`, `timestamps`, `userId` unique), `ContributionsService` and the controller in `src/incomes/`, registered in `IncomesModule` (which imports `ReportsModule` for the own income). The only names the unit tests fix besides the routes and fields of the contract: `calculateContributions(settings, ownIncome)` exported from `src/incomes/contributions.ts`, where `settings` is `{ active, contributionBase, healthPercentage, pensionPercentage, arlPercentage }` and the result `{ health, pension, arl, total, deducted, netOwnIncome }` (its unit tests live in `contributions.spec.ts`). The glossary (fields, routes and `contributionsettings`) and the logical model (it only has `userId`) would have to be updated. (b) A new `ContributionsModule`: one more module for a single collection and a dependency on `incomes` it does not have.

> Pending decision: **D67 — Concurrency, idempotency, time zone and account.** (a) **Recommended:** the unique index on `userId` and an upsert make two simultaneous saves of a new user leave one document (the second retries as an update, as `PUT /budgets` does); of two simultaneous different bodies one wins whole (never a mix of the two). `X-Time-Zone` is read only by the summary, only to choose the current month; `GET` and `PUT` of the settings ignore it. `AuthService.deleteAccount()` deletes the document through the `userId` field, without code of its own. (b) Last-write-wins without a unique index: two documents may appear and which one is read becomes undefined.

---

## RF-45 — Configuration

### CA-RF45-01 — Without a saved configuration

- **Given** a user who has never saved a configuration
- **When** it calls `GET /contributions/settings`
- **Then** it responds 200 with exactly the keys `active` `false`, `contributionBase` 0, `healthPercentage` 0, `pensionPercentage` 0, `arlPercentage` 0 and `updatedAt` `null` (no `id`, `_id`, `__v`, `createdAt` or `userId`)
- **And** nothing is stored: the `contributionsettings` collection stays empty

> Depends on D60 and D61.

### CA-RF45-02 — Save the configuration

- **Given** the user without a configuration
- **When** it sends `PUT /contributions/settings` with the example of the base data (`active` `true`, 2000000, 4, 4, 0.522)
- **Then** it responds 200 with exactly those values and an `updatedAt` that is an ISO-8601 string, and the body has exactly the keys `active`, `contributionBase`, `healthPercentage`, `pensionPercentage`, `arlPercentage` and `updatedAt`: no `_id`, `__v`, `createdAt`, `userId` or `id`
- **And** `GET /contributions/settings` returns the same values with the same six keys, and a single document of the user is stored

> Depends on D60 and D61.

### CA-RF45-03 — Saving again replaces it

- **Given** the saved configuration of CA-RF45-02
- **When** it sends `PUT` with `contributionBase` 3000000, `healthPercentage` 12.5, `pensionPercentage` 0, `arlPercentage` 1.044 and `active` `true`
- **Then** it responds 200 with those five values (nothing of the previous ones remains) and `GET` returns them; there is still a single document, and with the clock advanced between the two saves `updatedAt` is strictly later than before

> Depends on D60 and D61.

### CA-RF45-04 — Deactivating keeps the values

- **Given** the saved configuration of CA-RF45-02
- **When** it sends `PUT` with `active` `false` and the other four fields as they were
- **Then** it responds 200 and `GET` returns `active` `false` with base 2000000 and the three percentages unchanged
- **And** sending `active` `true` again with the same values brings the deduction back (CA-RF45-12)

> Depends on D60.

### CA-RF45-05 — Limits that are accepted

- **When** it sends `PUT` with: `contributionBase` 0; 999999999999; 2000000.55; the three percentages in 0; one percentage in 100 and the others in 0; `arlPercentage` 0.522 and 4.999 (3 decimals); the three percentages adding exactly 100 (60, 39.5, 0.5), and sums that are not exact in binary floating point, which must be accepted too (33.333 + 33.333 + 33.334; 0.1 + 0.2 + 99.7, and the same values in the reverse order), among them sums that are exactly 100 in decimal but 100.00000000000001 in floating point, which a naive `health + pension + arl > 100` would reject (health, pension, ARL = 42.522, 51.182, 6.296; 4.549, 65.409, 30.042; 61.196, 35.901, 2.903; and 51.182, 42.522, 6.296); values with up to the allowed decimals that are not exact in binary, which must be accepted too (`contributionBase` 0.07, 0.29 and 0.55; a percentage of 1.001, 1.005 and 1.007); `active` `false` with a base and percentages that are valid
- **Then** each responds 200 and returns the values sent

> Depends on D60.

### CA-RF45-06 — Invalid data

- **Given** the saved configuration of CA-RF45-02
- **When** it sends `PUT` with: a missing field (each of the five, one at a time) or an empty body; `contributionBase` −0.01, 1000000000000, 999999999999.01 (above the cap, with decimals), 10.123 (3 decimals) or the text `"2000000"`; a percentage of −0.01, 100.01, 4.0001 (4 decimals), the text `"4"`, or `null`; `contributionBase` and each of the three percentages, one at a time, at 0.0000001 and at −0.0000001 (in JSON these numbers are written `1e-7` when converted to text); the three percentages adding more than 100 (60, 40, 0.001); `active` as `"true"`, `1` or `null`; an extra field (`userId`, `id`, `netOwnIncome`); and the same invalid values with `active` `false` (a base of −1, a percentage of 100.01, the sum 60 + 40 + 0.001): an inactive configuration keeps its values and they are validated too (D60)
- **Then** every one responds 400 `VALIDATION_ERROR` (`message` is an array) and the saved configuration stays exactly as it was, with its `updatedAt`; in particular none of them responds 500
- **And** with a user who never saved, nothing is created
- **And** the validation of decimals must not rely on a plain `IsNumber({ maxDecimalPlaces })`: for very small numbers its internal `toString().split('.')` fails and the request would end in 500 (the same flaw exists in `src/budgets/dto/amount.ts`, outside this package, which is not asked to change)

> Depends on D60.

### CA-RF45-07 — Idempotent and without a key

- **When** it sends the same `PUT` twice, with no `Idempotency-Key`, and a third time with an `Idempotency-Key`
- **Then** the three respond 200 with the same values and a single document remains; none carries the `Idempotent-Replayed` header
- **And** two `PUT`s with the same `Idempotency-Key` (and different bodies) both respond 200 with their own values, and neither carries `Idempotent-Replayed`: the key is ignored on this route
- **And** with the clock advanced between the saves, every replacing `PUT`, even with identical values, returns an `updatedAt` strictly later than the previous one

> Depends on D61.

### CA-RF45-08 — Simultaneous saves

- **Given** a user without a configuration
- **When** several `PUT`s with different bodies arrive at the same time, and again several with the same body
- **Then** all respond 200, a single document of the user exists, and its five values are those of one of the bodies sent, whole (never a mix of two)

> Depends on D67.

### CA-RF45-09 — Each user has their own

- **Given** a user with a saved configuration and a second user who has none
- **When** the second one calls `GET /contributions/settings`, then saves another one with `PUT`, then the first calls `GET` again
- **Then** the second one first receives the defaults of CA-RF45-01 (not the other's), the first one's configuration does not change, and two documents exist

> There is no id in the routes, so there is no «another user's resource» 404 here.

### CA-RF45-10 — The settings routes take no parameters

- **When** `GET /contributions/settings` is called with any query parameter (`month=2026-12`), and `PUT /contributions/settings` with a valid body and a query parameter (`month=2026-12`)
- **Then** both respond 400 `VALIDATION_ERROR` and the `PUT` saves nothing

> Depends on D61.

---

## RF-45 — Calculation

### CA-RF45-11 — Without a configuration the own income does not change (WBS criterion, CU-26 3a)

- **Given** the base data and no saved configuration
- **When** it calls `GET /contributions/summary?month=2026-12`
- **Then** it responds 200 with `period` `2026-12`, `active` `false`, `ownIncome` 3500000, `health`, `pension`, `arl`, `total` and `deducted` all 0, and `netOwnIncome` 3500000, with exactly the nine keys of the contract
- **And** the `contributionsettings` collection stays empty (calculating writes nothing)

### CA-RF45-12 — Activated, they are deducted according to the configuration (WBS criterion)

- **Given** the base data and the configuration of the worked example saved (2000000; 4; 4; 0.522)
- **When** it calls `GET /contributions/summary?month=2026-12`
- **Then** it responds `active` `true`, `ownIncome` 3500000, `health` 80000, `pension` 80000, `arl` 10440, `total` 170440, `deducted` 170440 and `netOwnIncome` 3329560

> Depends on D59, D60 and D63.

### CA-RF45-13 — Deactivated with values saved

- **Given** the base data and the configuration of the worked example saved with `active` `false`
- **When** it calls the summary of `2026-12`
- **Then** it responds as in CA-RF45-11 (`active` `false`, every contribution 0, `netOwnIncome` 3500000): the values saved do not deduct anything

> Depends on D60.

### CA-RF45-14 — Full precision, no rounding

- **Given** the base data and a configuration with base 1004000 and the three percentages in 0.01
- **When** it calls the summary
- **Then** `health`, `pension` and `arl` are 100.4 each (with `toBeCloseTo`), `total` 301.2, `deducted` 301.2 and `netOwnIncome` 3499698.8; nothing is rounded to the peso
- **And** with base 1423500, health 4, pension 4 and ARL 0.522 the concepts are 56940, 56940 and 7430.67, and `total` 121310.67

> Depends on D65.

### CA-RF45-15 — Concepts that are zero on their own

- **Given** the base data
- **When** the configuration is base 2000000 with health 4 and pension 0 and ARL 0; then with health 0, pension 0 and ARL 0.522; then base 0 with 4, 4 and 0.522
- **Then** the summaries give, respectively: `health` 80000 and `pension`, `arl` 0 with `netOwnIncome` 3420000; `arl` 10440 and the others 0 with `netOwnIncome` 3489560; and every contribution 0 with `netOwnIncome` 3500000 (`active` is still `true`)

> Depends on D60.

### CA-RF45-16 — High amounts

- **Given** a month with one income of 999999999999 and the configuration base 999999999999 with health 40, pension 40 and ARL 20
- **When** it calls the summary
- **Then** `health` and `pension` are 399999999999.6 each, `arl` 199999999999.8, `total` and `deducted` 999999999999 and `netOwnIncome` 0 (all compared with `toBeCloseTo(value, 2)`: the result may be 399999999999.60004)

> Depends on D65.

### CA-RF45-17 — The own income is the one of the reports

- **Given** in `2026-12` of the user: incomes of 3000000 (category «Salario») and 500000 (another income category), a received loan (`BORROWED_MONEY`) of 1000000, an expense of 800000, a card payment of 200000 and a debt payment of 100000; and an income of 9000000 in `2026-11` and another in `2027-01`
- **When** it calls the summary of `2026-12` with the configuration of the worked example
- **Then** `ownIncome` is 3500000 and equals the `income` of `GET /reports/period?month=2026-12`: the loan, the expense, the payments and the other months do not count, and the category does not matter
- **And** the deduction is the same 170440 as in CA-RF45-12: it comes from the base, not from the income
- **And** month boundaries: incomes dated `2026-12-01` and `2026-12-31` are counted in `2026-12`; incomes dated `2026-11-30` and `2027-01-01` are not (they belong to their own months); for `2028-02` an income dated `2028-02-29` is counted

> Depends on D62.

### CA-RF45-18 — A generated recurring income counts

- **Given** a recurring income «Salario» of 3500000 on day 15 registered before December 15, a clock on or after `2026-12-15`, the transaction created by `POST /recurring-incomes/generation` (not a manual income), no other income, and the worked example saved
- **When** it calls the summary of `2026-12`
- **Then** `ownIncome` is 3500000 and `netOwnIncome` 3329560

> Depends on D62.

### CA-RF45-19 — The deduction never exceeds the own income

- **Given** the worked example saved (`total` 170440) and a month with a single income of 100000
- **When** it calls the summary of that month
- **Then** `health` 80000, `pension` 80000, `arl` 10440 and `total` 170440 (what the configuration says), `deducted` 100000 and `netOwnIncome` 0
- **And** with an income of exactly 170440, `deducted` is 170440 and `netOwnIncome` 0; with 170441, `deducted` 170440 and `netOwnIncome` 1

> Depends on D63.

### CA-RF45-20 — A month without own income

- **Given** the worked example saved and a month with no transactions, or with only a received loan of 1000000
- **When** it calls the summary of that month (also a month in the future, such as `2030-01`)
- **Then** `ownIncome` 0, `health` 80000, `pension` 80000, `arl` 10440, `total` 170440, `deducted` 0 and `netOwnIncome` 0 (not negative)
- **And** without a configuration, all the contribution figures are 0 and `netOwnIncome` 0, and the `contributionsettings` collection stays empty

> Depends on D63.

### CA-RF45-21 — The month and the time zone

- **Given** the instant `2026-12-01T03:00:00Z`, incomes in `2026-11` and in `2026-12` and the worked example saved
- **When** it calls the summary without `month` and with `X-Time-Zone` `America/Bogota` (still November 30), and then without the header
- **Then** the first answers `period` `2026-11` with the November income, the second `period` `2026-12`; with `month=2026-12` the zone changes nothing
- **And** `period` is always `YYYY-MM`

> Depends on D61.

### CA-RF45-22 — Invalid query

- **When** the summary is called with `month` `2026-13`, `2026-1`, `2026-12-01`, `abc` or empty; with an unknown parameter (`period=2026-12`); or with `X-Time-Zone` `Marte/Olimpo` or empty (also when `month` is present)
- **Then** it responds 400 `VALIDATION_ERROR` and nothing changes

> Depends on D61.

### CA-RF45-23 — The configuration applies to every month

- **Given** incomes of 3500000 in `2026-01` and in `2026-12`, and no configuration
- **When** the worked example is saved and the summary of `2026-01` is queried, then the percentages are changed (health 5) and both months are queried again
- **Then** the first query already deducts 170440 in January (it is not limited to the month of the save), and after the change both months deduct with the new health (100000, `total` 190440); no other document is created
- **And** deactivating it makes every month go back to `deducted` 0

> Depends on D64.

### CA-RF45-24 — Each user is calculated alone

- **Given** two users with different incomes in the same month and different configurations
- **When** each calls its summary
- **Then** each one gets its own `ownIncome`, its own configuration and its own figures; one user's income or configuration never appears in the other's

### CA-RF45-25 — Calculating changes nothing

- **Given** the base data with in `2026-12` also one expense of 800000, a savings goal of 20 % for `2026-12` and a budget for the expense's category; and the answers (status and body) of `GET /reports/period?month=2026-12`, `/reports/categories?month=2026-12`, `/reports/comparison?type=balance`, `/reports/trend?from=2026-12&to=2026-12`, `GET /transactions`, `GET /savings/progress?month=2026-12`, `GET /savings/recommendations?month=2026-12`, `GET /budgets/summary?period=2026-12` and `GET /recurring-incomes`, all with an explicit month (or a fixed clock) so none depends on the current month
- **When** the worked example is saved and the summary is queried, and then those same calls are made again
- **Then** every call responds 200 before and after, and every answer is identical to the one before; the snapshot has content: `income` and `ownIncome` 3500000, `goalAmount` 700000, `expenses` 800000 and the balance of the reports, and the budget summary with its category. The month balance and the other consumers of the own income do not move and nothing is counted twice
- **And** the number of transactions is the same, and querying the summary does not change the document (`updatedAt` intact)

> Depends on D59. This criterion only detects regressions in the existing endpoints; the new figure is covered by CA-RF45-12, 17 and 19. If the developer chooses (b) or (c) of D59, this criterion and CA-RF45-12 are rewritten with the endpoints that change.

### CA-RF45-26 — The calculation as a pure function

- **Given** `calculateContributions(settings, ownIncome)`
- **When** it is called with: `active` `false` and the worked example's values and an `ownIncome` of 3500000; `active` `true` and the worked example; the data of CA-RF45-14; an `ownIncome` of 100000 and of 0 with the worked example; a base of 0; an `ownIncome` of 170440 and of 170441
- **Then** it returns `{ health, pension, arl, total, deducted, netOwnIncome }` with the same figures as the criteria above (`{ 0, 0, 0, 0, 0, 3500000 }` for the inactive one; `{ 80000, 80000, 10440, 170440, 170440, 3329560 }` for the worked example; the capped ones as in CA-RF45-19 and 20)
- **And** it does not modify the objects it receives and gives the same result when called twice
- **And** a negative or `NaN` `ownIncome` is out of the contract of the function: it is never called with it and no test fixes what it returns

> Depends on D63, D65 and D66.

---

## RF-45 — Access, account, model and documentation

### CA-RF45-27 — Without a session there is no access

- **When** any of the three routes is called without a token or with an invalid one
- **Then** it responds 401 `INVALID_SESSION` and nothing is created or changed

### CA-RF45-28 — Deleting the account (RF-04)

- **Given** configurations saved by two users
- **When** the first calls `DELETE /users/me`
- **Then** it responds 204, its configuration is deleted and the other user's stays intact

> Depends on D67.

### CA-RF45-29 — Model

- **Given** the configuration schema
- **When** it is inspected
- **Then** the collection is `contributionsettings`, `timestamps` is active, `userId` is a required `ObjectId` referencing `User` with a unique index (ADR-001), `active` defaults to `false` and base and percentages default to 0
- **And** the schema itself rejects a base below 0 and a percentage below 0 or above 100, and `IncomesModule` registers the model

> Depends on D60, D66 and D67.

### CA-RF45-30 — Documented routes

- **When** the three routes are consulted in Swagger
- **Then** they have tag, summary, detailed description (that the contributions are calculated on reading and deducted only in the summary, what each concept is and its formula, the cap and the month without income, that the configuration applies to every month including past ones, that nothing is rounded and the client rounds, the defaults without a saved configuration, that `PUT` replaces and needs no `Idempotency-Key`), session, `X-Time-Zone` on the summary, every field of the DTOs with description and example, and their success and error responses (400, 401, 500)
- **And** the general description in `src/common/swagger.ts` (checked in a Swagger spec like `incomes-swagger.spec.ts`, with accents ignored) mentions `/contributions/summary`, «ingreso propio neto» and that no other endpoint subtracts the contributions (D59), and the tag description of `contributions` exists
- **And** the `updatedAt` property of `ContributionSettings` is documented as `nullable` with an example

> Depends on D59 and D64.

---

## Package 7.2.4 — Tests of recurring incomes and contributions (additions)

WBS criterion: «The tests cover the month change and the deactivation». The audit of 2026-12-18 found both covered inside each module; the criteria below cover how the two modules combine (the matching one on the recurring-income side is CA-RF44-40, in `07-recurring-incomes.md`). The base data is that of the worked example: category «Salario», recurring income «Salario» of 3500000 on day 15 and the configuration of 2000000 with 4, 4 and 0.522 (a month with that income gives 80000, 80000, 10440, `total` 170440 and `netOwnIncome` 3329560). «Owed month» means a month with no own income yet: `ownIncome` 0, the concepts 80000, 80000 and 10440, `total` 170440, `deducted` 0 and `netOwnIncome` 0.

### Traceability — contributions inactive and month change (no new tests)

| Part of the WBS criterion | Criteria | Tests |
|---|---|---|
| Contributions inactive: never configured, inactive with values saved, deactivating returns every month to 0, reactivating, nothing else changes, pure function | CA-RF45-01, 04, 11, 13, 20, 23, 25, 26 | `contributions-settings.integration.spec.ts`, `contributions-summary.integration.spec.ts`, `contributions-existing-endpoints.integration.spec.ts`, `contributions.spec.ts` |
| Month change in the summary: default month by zone, month boundaries, leap day, month with no income, future months, retroactive configuration | CA-RF45-17, 20, 21, 23 | `contributions-summary.integration.spec.ts` (the year change of the default month is shared with `GET /reports/period`, CA-RF13-07) |
| Both modules together, one month | CA-RF45-18 | `contributions-summary.integration.spec.ts` |

### CA-RF45-31 — Month change with generated income and a configuration that arrives later

- **Given** the recurring income created on `2026-12-10`, December generated on `2026-12-15` and no configuration
- **When** the configuration is saved on `2027-01-10`, and the user generates on `2027-01-15`, again on `2027-01-20`, and on `2027-02-15`
- **Then** the summary of `2026-12` shows 3500000 with 0 contributions before the save and, after it, 170440 deducted (retroactive, D64)
- **And** after the save and before its generation, the summary of `2027-01` is an owed month; after the generation of `2027-01-15` it shows 3500000, 170440 deducted and a net of 3329560; the generation of `2027-01-20` creates nothing and changes no summary
- **And** on `2027-02-10` the summary of `2027-02` is an owed month and, after the generation of `2027-02-15`, it shows the full figures: a month never carries the previous month's amount

> Depends on D62 and D64.

### CA-RF45-32 — Deactivating and reactivating the recurring income, seen in the summary

- **Given** December generated on `2026-12-15` and the configuration saved
- **When** the recurring income is deactivated on `2026-12-20`, the user generates on `2027-01-15` and on `2027-02-15`, reactivates it on `2027-03-10` and generates on `2027-03-15`
- **Then** December keeps its figures (3500000, 170440, 3329560); `2027-01` and `2027-02` are owed months (never filled in); `2027-03` shows the full figures
- **And** if the configuration is then deactivated, `2027-03` has `deducted` 0 and `netOwnIncome` 3500000
- **And** the two switches are independent: a `PATCH` of the recurring income does not change the `updatedAt` of the configuration, and a `PUT` of the configuration does not change the `updatedAt` of the recurring income

> Depends on D48 and D64.

### CA-RF45-33 — A generated transaction that is edited or deleted updates the summary and is not regenerated

- **Given** December generated on `2026-12-15` and the configuration saved
- **When** the generated transaction's amount is edited to 2000000; then its type to `EXPENSE` (with an expense category)
- **Then** the summary of `2026-12` shows, respectively, `ownIncome` 2000000, `deducted` 170440 and `netOwnIncome` 1829560; and `ownIncome` 0, `deducted` 0 and `netOwnIncome` 0
- **And** if instead its date is moved to `2026-11-30`, the summary of `2026-11` shows 3500000 with 170440 deducted and `2026-12` is an owed month
- **And** if instead it is deleted, generating again on `2026-12-15` creates nothing (D47) and `2026-12` stays an owed month, while the generation of `2027-01-15` creates January normally, with the full figures

> Depends on D47 and D62.

### CA-RF45-34 — Year change and time zone: the zone that generates is the zone that summarizes

- **Given** a recurring income with `dayOfMonth` 1 created on `2026-11-20` (start month December), December generated on `2026-12-05`, and the configuration saved
- **When** at the instant `2027-01-01T03:00:00Z` the user generates and queries the summary without `month`, first with `X-Time-Zone` `America/Bogota` (still December 31) and then without the header (UTC)
- **Then** in Bogota the generation creates nothing and the summary has `period` `2026-12` with the full figures
- **And** without the header the generation creates the transaction dated `2027-01-01` and the summary has `period` `2027-01` with the full figures
- **And** a later summary in Bogota is still `2026-12`; two transactions exist in total (no month appears twice)

> Depends on D44 and the zone rule of CA-RF45-21.

### CA-RF45-35 — End-of-month dates and which month's summary counts them

- **Given** the configuration saved and (a) a recurring income with `dayOfMonth` 31 created on `2026-12-10` and generated on `2027-03-01`, and (b) another with `dayOfMonth` 31 created on `2028-01-01` and generated on `2028-03-01` (leap year)
- **When** the summaries of the months are queried
- **Then** (a) the transaction dated `2026-12-31` counts in `2026-12` (not in January), the one dated `2027-01-31` in `2027-01` and the one dated `2027-02-28` in `2027-02`, each with the full figures; `2027-03` is an owed month because March 31 has not arrived
- **And** (b) `2028-01-31` counts in `2028-01`, `2028-02-29` in `2028-02` (not in March) and `2028-03` is an owed month
- **And** in every case `ownIncome` equals the `income` of `GET /reports/period` for that month

> Depends on D44 and D62.

