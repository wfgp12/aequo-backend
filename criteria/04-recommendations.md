# Acceptance criteria — 4. Savings: recommendations

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, fields, enumerations, codes, the `X-Time-Zone` header and class and method names. The validation `message` values remain in Spanish and start with the field name in English (`from no puede ser posterior a to`); the recommendation texts and the system category names do too. The values of the comparison `type` parameter keep the lowercase style (`balance`, `income-expenses`, `category`).

Status: Approved (2026-12-01)

## Package 4.2.1 — Implement static analysis logic (TDD) (RF-46)

### Scope

Only the **rules module** is included: a pure function that receives a month's figures and returns that month's list of savings recommendations. No database, no HTTP, no Nest services and no system time: it does not know which month it is or where the figures come from. **Not** included: the endpoint nor reading the figures from the collections (package 4.2.2), the visual component (4.2.3), the percentage of committed income nor the budget (module 7), nor alerts or notifications (they remain out of scope, ADR-0015).

Whoever calls the function (the 4.2.2 service) is responsible for passing correct figures according to ADR-014: `ownIncome` without `BORROWED_MONEY`, cash-flow `expenses` (regular + card payments + debt payments), and the spending by category with card purchases in their purchase month and without `CARD_PAYMENT` or `DEBT_PAYMENT`. Those rules are already covered in `criteria/04-savings.md` (CA of 4.3.1); they are not tested again here.

### Sources

- ADR-0015 (RF-46): the five rules, «if several categories are triggered, only the one with the largest increase in pesos is shown» and «if expenses exceed income, "goal at risk" is not additionally shown». The details (messages, edge cases) are set by these criteria.
- `criteria/04-savings.md`, package 4.3.1 (terms that already exist and are **not redefined**): `ownIncome`, `expenses`, `monthSavings = ownIncome − expenses` (may be negative), the goal's amount (`goalAmount`: `targetValue` if it is `FIXED_AMOUNT`; `ownIncome × targetValue ÷ 100` if it is `PERCENTAGE`) and `available = monthSavings − goalAmount`.
- RNF-11: amounts are calculated with full precision and only rounded when presented (here, only in the text of `message`).
- `CLAUDE.md` section 4: `SavingGoalsService.generateRecommendations()` appears in the design; this package delivers the logic as a pure function and 4.2.2 decides how the service uses it.

### Decisions approved by the developer (2026-12-01)

The developer approved D1 to D12 with the recommended option (R) in all of them, including the exact texts of D3: the tests compare the text of `message`. The alternatives remain as a record of what was discarded.

- **D1 — Naming contract and shape of the input.** R: file `src/savings/recommendations.ts`, which exports the function `generateRecommendations(entry)`, the closed enumeration `RecommendationCode` and the type `Recommendation`. The input is an object with:
  - `ownIncome: number`
  - `expenses: number`
  - `goalAmount: number | null` (the goal already converted to pesos; `null` if the month has no goal)
  - `spendingByCategory: Array<{ categoryId: string, name: string, monthSpending: number, previousMonthSpending: number }>`, one entry per category, with `0` when the category had no spending in one of the two months.

  `monthSavings` is **not** received: the function calculates it as `ownIncome − expenses`, so the input cannot contradict itself. Alternative: two separate lists (month and previous month), which forces cross-referencing them inside the function. It affects all the criteria.
- **D2 — Shape of each recommendation.** R: `{ code, message, data }` (exactly those three keys). `code` is a closed enumeration with these five values: `NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE`, `GOAL_MET`. `message` is Spanish text ready to display. `data` carries the figures **unrounded** so that the frontend can build its own text from `code`:
  - `NO_GOAL`: `{ monthSavings }`
  - `EXPENSES_EXCEED_INCOME`: `{ ownIncome, expenses, excess }` with `excess = expenses − ownIncome`
  - `GOAL_AT_RISK`: `{ goalAmount, monthSavings, missing }` with `missing = goalAmount − monthSavings`
  - `CATEGORY_SPIKE`: `{ categoryId, name, monthSpending, previousMonthSpending, increase, increasePercentage }` with `increase = monthSpending − previousMonthSpending` and `increasePercentage = increase ÷ previousMonthSpending × 100`
  - `GOAL_MET`: `{ goalAmount, monthSavings, surplus }` with `surplus = monthSavings − goalAmount`

  It affects CA-RF46-01 and all those that cite `data`.
- **D3 — Text of the messages and format of the figures.** R: the messages are fixed (those below); pesos are rounded to the integer (half up) and written with a thousands dot and the `$` sign attached (`$1.254.700`); the percentage is rounded to the integer and written with a space before the sign (`30 %`, as in ADR-0015). The figures in the messages are never negative (`excess`, `missing` and `increase` are used). Texts:
  - `NO_GOAL`: `No definiste una meta de ahorro para este mes. Define una para saber cuánto puedes gastar sin afectar tu ahorro.`
  - `EXPENSES_EXCEED_INCOME`: `Este mes tus egresos superan tu ingreso propio en $X.` (X = `excess`)
  - `GOAL_AT_RISK`: `Tu meta de ahorro está en riesgo: te faltan $X para cubrirla.` (X = `missing`)
  - `CATEGORY_SPIKE`: `Tu gasto en N subió $X (P %) frente al mes anterior.` (N = `name`, X = `increase`, P = `increasePercentage`)
  - `GOAL_MET`: `Tu meta de ahorro de $M ya está cubierta.` (M = `goalAmount`)

  If the developer changes the wording, only the texts quoted in the criteria change; the rest stays the same. It must also be decided whether the exact texts are tested (R: yes, it is what the user reads) or only `code` and `data`.
- **D4 — Order of the list.** R: always that of the ADR-0015 table: `NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE`, `GOAL_MET` (those that do not apply are omitted). It is fixed and documented; the frontend can reorder by `code`. Alternative: by urgency (`EXPENSES_EXCEED_INCOME` and `GOAL_AT_RISK` first). It affects CA-RF46-16 and 25 to 27.
- **D5 — «What remains» and the goal's limit.** R: «what remains after expenses» is `monthSavings` (`ownIncome − expenses`). `GOAL_AT_RISK` if `monthSavings < goalAmount` and `GOAL_MET` if `monthSavings ≥ goalAmount`: with exactly equal, the goal is met (it matches `available = 0` of 4.3.1). It affects CA-RF46-09 to 14.
- **D6 — Own income at zero with expenses.** ADR-0015 says that «you spend more than you earn» appears «when there is income», and also that with expenses greater than income "goal at risk" is not shown; with income 0 the two phrases contradict each other (no rule would speak about the goal). R: with `ownIncome` 0 there is no `EXPENSES_EXCEED_INCOME`, and the suppression of `GOAL_AT_RISK` only applies **when** `EXPENSES_EXCEED_INCOME` **is shown**; thus, with income 0 and a goal, the user does see that the goal is at risk. Alternative (literal reading): with expenses greater than income there is never `GOAL_AT_RISK`, even if the income is 0; then CA-RF46-07 would return an empty list. It affects CA-RF46-07 and 08.
- **D7 — Goal with amount 0.** A `PERCENTAGE` goal over an own income of 0 gives `goalAmount` 0 (the schema does not admit `targetValue` 0, but the converted amount can be 0). R: a goal with amount 0 has nothing to cover or define, so it does **not** generate `NO_GOAL`, `GOAL_AT_RISK` or `GOAL_MET`; the spending rules (`EXPENSES_EXCEED_INCOME`, `CATEGORY_SPIKE`) still apply. Alternative: treat it as a normal goal (met if `monthSavings ≥ 0`, at risk if negative), which would give «goal of $0 met» with income 0. It affects CA-RF46-15 and 16.
- **D8 — Category with no spending the previous month.** R: there is nothing to compare with (the relative increase would be a division by zero), so it is not triggered, whatever the month's spending. Alternative: treat any new spending as triggered (infinite increase). It affects CA-RF46-20.
- **D9 — The 30 % threshold is inclusive and exact.** R: a category is triggered if `monthSpending ≥ previousMonthSpending × 1,30` (30 % or more, as ADR-0015 says) and `previousMonthSpending > 0`; spending that rises or stays the same does not count, nor does one that falls. The limit must be resolved without floating-point errors in the values of the examples. It affects CA-RF46-18, 19 and 21.
- **D10 — Tie between categories.** If two triggered categories have exactly the same increase in pesos, R: the one that comes **first in the input list** wins (the function neither sorts nor compares names). Alternative: alphabetical order by `name`. The 4.2.2 service would have to pass the categories in a stable order so that the result does not change between queries. It affects CA-RF46-23.
- **D11 — Month with no movement.** R: there is no special case: `NO_GOAL` always appears when there is no goal (even if the month has not a single movement, because the recommendation is precisely to define one), and with a goal with an amount greater than 0 one of `GOAL_AT_RISK` or `GOAL_MET` always appears. The empty list only occurs when no rule applies (for example, a goal with amount 0 and no other warnings). Alternative: return an empty list when the month has no movement at all. It affects CA-RF46-04 and 11.
- **D12 — Trusted input and purity.** R: the function does not validate its input (non-negative figures and finite numbers are guaranteed by the service that calls it) and there are no criteria for invalid inputs; what is required is that it does not modify the input and always returns the same for the same input (CA-RF46-02). Alternative: that it throws an error with negative figures or `NaN`.

> Decision approved (no minimum amount, R): neither ADR-0015 nor the RFs set a minimum amount for a category to be triggered (spending of $100 that rises to $130 is +30 %). R: no minimum, as the rule is written. If the developer wants one, it must be defined and a criterion added.

### Context of the examples

Unless a criterion says otherwise, «the base month» is that of `criteria/04-savings.md` (4.3.1): `ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000. When a criterion says «with a goal of 250.000», it is `goalAmount` 250.000 (met, `surplus` 50.000). The category criteria use that base month with a goal of 250.000 and `spendingByCategory` only with the categories they mention, unless they say otherwise. «List» is the array the function returns; «exactly» means it carries no other recommendation.

---

## RF-46 — Recommendations about the month's savings

### Shape of the response

#### CA-RF46-01 — Each recommendation has a code, a message and data

- **Given** the base month with a goal of 250.000 and the `Mercado` category from 400.000 to 600.000
- **When** the list is generated
- **Then** it returns an array whose elements have exactly the keys `code`, `message` and `data`; `code` is one of the five values of the closed enumeration `RecommendationCode` (`NO_GOAL`, `EXPENSES_EXCEED_INCOME`, `GOAL_AT_RISK`, `CATEGORY_SPIKE`, `GOAL_MET`, and no other), `message` is a non-empty text and `data` an object with the figures of D2

#### CA-RF46-02 — It is pure: it does not change the input and always gives the same result

- **Given** a complete input (base month, goal of 250.000, `Mercado` from 400.000 to 600.000) with all its objects and arrays frozen
- **When** the list is generated twice, the second with the system clock set to another date
- **Then** it throws no error for trying to modify the input, both lists are identical in value and the input remains the same as at the start (the function receives no date or period and does not depend on the clock)

### Rule 1 — No goal

#### CA-RF46-03 — With no goal, defining one is recommended

- **Given** the base month with `goalAmount` `null` and no categories
- **When** the list is generated
- **Then** it returns exactly `[ { code: 'NO_GOAL', message: 'No definiste una goal de ahorro para este month. Define una para saber cuánto puedes gastar sin afectar tu ahorro.', data: { monthSavings: 300000 } } ]`

#### CA-RF46-04 — A month with no movement at all and no goal also recommends defining one

- **Given** `ownIncome` 0, `expenses` 0, `goalAmount` `null` and an empty `spendingByCategory`
- **When** the list is generated
- **Then** it returns exactly one `NO_GOAL` with `data.monthSavings` 0 (D11)

### Rule 2 — You spend more than you earn

#### CA-RF46-05 — Expenses exceed own income

- **Given** `ownIncome` 2.000.000, `expenses` 2.350.000,5, a goal of 100.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `EXPENSES_EXCEED_INCOME` with `data` `{ ownIncome: 2000000, expenses: 2350000.5, excess: 350000.5 }` and `message` `Este mes tus egresos superan tu ingreso propio en $350.001.`; there is no `GOAL_AT_RISK` even though `monthSavings` (−350.000,5) does not cover the goal

#### CA-RF46-06 — Expenses equal to own income are not «spending more»

- **Given** `ownIncome` 2.000.000, `expenses` 2.000.000, a goal of 100.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_AT_RISK` with `data` `{ goalAmount: 100000, monthSavings: 0, missing: 100000 }` and no `EXPENSES_EXCEED_INCOME`

#### CA-RF46-07 — With own income at zero there is no «you spend more», but the goal is at risk

- **Given** `ownIncome` 0, `expenses` 500.000, a goal of 100.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_AT_RISK` with `data` `{ goalAmount: 100000, monthSavings: -500000, missing: 600000 }` and `message` `Tu meta de ahorro está en riesgo: te faltan $600.000 para cubrirla.`; there is no `EXPENSES_EXCEED_INCOME` because there is no income (D6)

#### CA-RF46-08 — With own income at zero, expenses and no goal, only defining one is requested

- **Given** `ownIncome` 0, `expenses` 500.000, `goalAmount` `null` and no categories
- **When** the list is generated
- **Then** it returns exactly one `NO_GOAL` with `data.monthSavings` −500000 and no `EXPENSES_EXCEED_INCOME` (D6)

### Rule 3 — Goal at risk

#### CA-RF46-09 — What remains does not cover the goal

- **Given** the base month (`monthSavings` 300.000) with a goal of 600.000 (for example, 20 % of the own income of 3.000.000) and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_AT_RISK` with `data` `{ goalAmount: 600000, monthSavings: 300000, missing: 300000 }` and `message` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-10 — A single peso below the goal is already a risk

- **Given** the base month with a goal of 300.001 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_AT_RISK` with `missing` 1 and `message` `Tu meta de ahorro está en riesgo: te faltan $1 para cubrirla.`

#### CA-RF46-11 — A month with no movement and with a goal is also at risk

- **Given** `ownIncome` 0, `expenses` 0, a goal of 300.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_AT_RISK` with `data` `{ goalAmount: 300000, monthSavings: 0, missing: 300000 }` (D11)

### Rule 5 — Goal met

#### CA-RF46-12 — What remains exceeds the goal

- **Given** `ownIncome` 3.000.000, `expenses` 2.300.000 (`monthSavings` 700.000), a goal of 600.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_MET` with `data` `{ goalAmount: 600000, monthSavings: 700000, surplus: 100000 }` and `message` `Tu meta de ahorro de $600.000 ya está cubierta.`

#### CA-RF46-13 — What remains is exactly the goal: it is met

- **Given** the base month (`monthSavings` 300.000) with a goal of 300.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_MET` with `surplus` 0 and no `GOAL_AT_RISK` (D5)

#### CA-RF46-14 — With no expenses, the goal is met

- **Given** `ownIncome` 3.000.000, `expenses` 0, a goal of 600.000 and no categories
- **When** the list is generated
- **Then** it returns exactly one `GOAL_MET` with `surplus` 2.400.000 and no `EXPENSES_EXCEED_INCOME`

### Goal with amount 0

#### CA-RF46-15 — A goal with amount 0 generates no goal warnings

- **Given** the base month with `goalAmount` 0 and no categories, and in another case `ownIncome` 0, `expenses` 0 with `goalAmount` 0
- **When** the list is generated in each case
- **Then** both return the empty list `[]`: neither `NO_GOAL` (the goal exists), nor `GOAL_AT_RISK` nor `GOAL_MET` (D7)

#### CA-RF46-16 — With a goal with amount 0, the spending warnings still work

- **Given** `ownIncome` 1.000.000, `expenses` 1.200.000, `goalAmount` 0 and the `Mercado` category from 100.000 to 200.000
- **When** the list is generated
- **Then** it returns exactly, in this order, `EXPENSES_EXCEED_INCOME` (`excess` 200.000) and `CATEGORY_SPIKE` (`Mercado`), with no goal recommendation (D7)

### Rule 4 — Triggered category

#### CA-RF46-17 — A category that rises more than 30 % is warned about

- **Given** the base month with a goal of 250.000 and the `Mercado` category (`categoryId` `cat-mercado`) with `previousMonthSpending` 400.000 and `monthSpending` 600.000
- **When** the list is generated
- **Then** it returns exactly, in this order, a `CATEGORY_SPIKE` and a `GOAL_MET`; the first has `data` `{ categoryId: 'cat-mercado', name: 'Mercado', monthSpending: 600000, previousMonthSpending: 400000, increase: 200000, increasePercentage: 50 }` and `message` `Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.`

#### CA-RF46-18 — An increase of exactly 30 % already triggers

- **Given** the base month with a goal of 250.000 and a category with `previousMonthSpending` 200.000 and `monthSpending` 260.000
- **When** the list is generated
- **Then** it includes a `CATEGORY_SPIKE` with `increase` 60.000 and `increasePercentage` 30 (D9: «30 % or more»)

#### CA-RF46-19 — An increase one peso below 30 % does not trigger

- **Given** the base month with a goal of 250.000 and a category with `previousMonthSpending` 200.000 and `monthSpending` 259.999
- **When** the list is generated
- **Then** it returns exactly `[ GOAL_MET ]`, without `CATEGORY_SPIKE`

#### CA-RF46-20 — With no spending the previous month there is nothing to compare with

- **Given** the base month with a goal of 250.000 and a category with `previousMonthSpending` 0 and `monthSpending` 150.000
- **When** the list is generated
- **Then** it returns exactly `[ GOAL_MET ]`, without `CATEGORY_SPIKE` and without an error from dividing by zero (D8)

#### CA-RF46-21 — Spending that falls or stays the same does not trigger

- **Given** the base month with a goal of 250.000 and three categories: one with `previousMonthSpending` 400.000 and `monthSpending` 300.000, another with 400.000 and 400.000, and another with `previousMonthSpending` 100.000 and `monthSpending` 0
- **When** the list is generated
- **Then** it returns exactly `[ GOAL_MET ]`

#### CA-RF46-22 — If several are triggered, only the one with the largest increase in pesos is warned about

- **Given** the base month with a goal of 250.000 and four categories: `Transporte` from 50.000 to 200.000 (+150.000, 300 %), `Arriendo` from 1.000.000 to 1.300.000 (+300.000, 30 %), `Mercado` from 400.000 to 560.000 (+160.000, 40 %) and `Ocio` from 100.000 to 120.000 (+20.000, 20 %, not triggered)
- **When** the list is generated
- **Then** it returns exactly one `CATEGORY_SPIKE` (plus the `GOAL_MET`) and it is that of `Arriendo` (`increase` 300.000, `increasePercentage` 30), even though others have a higher percentage

#### CA-RF46-23 — With a tie in pesos, the first in the input wins

- **Given** the base month with a goal of 250.000 and two triggered categories with the same increase of 100.000: `Salud` from 300.000 to 400.000 (33,33 %) and `Mercado` from 100.000 to 200.000 (100 %)
- **When** the list is generated with `Salud` first and, in another call, with `Mercado` first
- **Then** the first call warns about `Salud` and the second warns about `Mercado`; in both there is a single `CATEGORY_SPIKE` (D10)

#### CA-RF46-24 — The message's percentage is rounded and that of `data` is not

- **Given** the base month with a goal of 250.000 and the `Mercado` category from 300.000 to 400.000
- **When** the list is generated
- **Then** the `CATEGORY_SPIKE` has `data.increase` 100.000, `data.increasePercentage` equal to 33,3333… (`toBeCloseTo(33.3333, 4)`) and `message` `Tu gasto en Mercado subió $100.000 (33 %) frente al mes anterior.`

### Several warnings at once and order

#### CA-RF46-25 — With no goal, spending more than you earn and with a triggered category

- **Given** `ownIncome` 1.000.000, `expenses` 1.200.000, `goalAmount` `null` and the `Mercado` category from 100.000 to 200.000
- **When** the list is generated
- **Then** it returns exactly three recommendations, in this order: `NO_GOAL` (`monthSavings` −200000), `EXPENSES_EXCEED_INCOME` (`excess` 200000) and `CATEGORY_SPIKE` (`Mercado`, `increase` 100000, `increasePercentage` 100) (D4)

#### CA-RF46-26 — Goal at risk and triggered category

- **Given** the base month with a goal of 600.000 and the `Mercado` category from 400.000 to 600.000
- **When** the list is generated
- **Then** it returns exactly, in this order, `GOAL_AT_RISK` (`missing` 300.000) and `CATEGORY_SPIKE` (`Mercado`)

#### CA-RF46-27 — Spending more than you earn with a goal: «goal at risk» is not added

- **Given** `ownIncome` 2.000.000, `expenses` 2.500.000, a goal of 400.000 and the `Ocio` category from 200.000 to 300.000
- **When** the list is generated
- **Then** it returns exactly, in this order, `EXPENSES_EXCEED_INCOME` (`excess` 500.000) and `CATEGORY_SPIKE` (`Ocio`, `increase` 100.000, `increasePercentage` 50); there is no `GOAL_AT_RISK` or `GOAL_MET`

### Unrounded figures and rounded messages (RNF-11)

#### CA-RF46-28 — `data` keeps the decimals and the message rounds them

- **Given** `ownIncome` 3.000.000,25, `expenses` 2.700.000, a goal of 600.000,5 and no categories
- **When** the list is generated
- **Then** the `GOAL_AT_RISK` has `data` `{ goalAmount: 600000.5, monthSavings: 300000.25, missing: 300000.25 }` (unrounded) and `message` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-29 — The pesos in the message carry a thousands dot

- **Given** the base month with a goal of 1.554.700 and no categories
- **When** the list is generated
- **Then** the `GOAL_AT_RISK` has `missing` 1.254.700 and `message` `Tu meta de ahorro está en riesgo: te faltan $1.254.700 para cubrirla.`


### Added in reinforcement (approved 2026-12-01)

> Added in reinforcement (approved 2026-12-01): the following two criteria were approved by the developer. They verify behaviors already set by D5/D6/D7 and ADR-0015 that no earlier criterion checked.

#### CA-RF46-30 — Among several triggered categories, the one with the largest increase wins even if it is not the first

- **Given** the base month with a goal of 250.000 and two triggered categories: `Arriendo` from 1.000.000 to 1.300.000 (+300.000, 30 %) and `Mercado` from 400.000 to 800.000 (+400.000, 100 %)
- **When** the list is generated with `Arriendo` first and, in another call, with `Mercado` first
- **Then** in both there is a single `CATEGORY_SPIKE` and it is that of `Mercado` (`increase` 400.000, `increasePercentage` 100): it is chosen by the largest increase in pesos, not by position in the input (ADR-0015)

#### CA-RF46-31 — Goal with amount 0 with negative month's savings generates no goal warning

- **Given** `ownIncome` 0, `expenses` 500.000, `goalAmount` 0 and no categories (`monthSavings` −500.000)
- **When** the list is generated
- **Then** it returns exactly the empty list `[]`: neither `GOAL_AT_RISK` (D7: a goal with amount 0 has nothing to cover, even though `monthSavings` is less than 0), nor `EXPENSES_EXCEED_INCOME` (D6: with own income 0 it does not apply), nor `NO_GOAL` (the goal exists)

---

## Package 4.2.2 — Savings recommendations endpoint (RF-46)

Status: Approved (2026-12-01)

### Scope

Only the `GET /savings/recommendations` **endpoint** is included: it reads the month's figures that already exist (transactions, goals and categories), hands them to the `generateRecommendations` function of 4.2.1 and responds with its result. The rules, the texts and the order of the list are **not tested again** here: they are those of CA-RF46-01 to 31. These criteria verify that the endpoint feeds them with the correct figures, applies the month and time-zone conventions of `GET /savings/progress`, isolates each user and is well documented. **Not** included: the visual component (4.2.3, frontend), the percentage of committed income nor the budget (module 7), nor alerts or notifications (ADR-0015).

### Sources

- ADR-0015 (RF-46): «calculated on query and not stored»; ADR-014 (cash flow and spending by category).
- `criteria/04-recommendations.md`, package 4.2.1 (D1 to D12): contract of the input and shape of each recommendation. The 4.2.1 criteria say that whoever calls the function passes `ownIncome` without `BORROWED_MONEY`, cash-flow `expenses` and the spending by category according to ADR-014; this package is that «whoever calls».
- `criteria/04-savings.md`, package 4.3.1 (CA-RF22-01 to 25): `GET /savings/progress`, whose figures (`ownIncome`, `expenses`, `monthSavings`, `goalAmount`) and conventions of month, time zone and errors are reused unchanged.
- `criteria/03-reports.md`, package 3.1.2 (CA-RF18): `GET /reports/categories`, where the spending by category comes from.
- `criteria/08-errors.md` (8.3.8): standard error format with `code` and `action`.

### Proposed contract (the frontend will consume it in 4.2.3)

`GET /savings/recommendations` — requires `Authorization: Bearer <accessToken>`; optional query `month=YYYY-MM`; without `month`, the current month according to the optional header `X-Time-Zone` (UTC if not sent). It does not accept `from`/`to` or other parameters. It only reads: it is not a `POST`, it carries no `@Idempotente()` or `Idempotency-Key`. It responds `200`:

```json
{
  "period": "2026-11",
  "recommendations": [
    {
      "code": "CATEGORY_SPIKE",
      "message": "Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.",
      "data": { "categoryId": "66a0b3c4d5e6f70012ab34cd", "name": "Mercado", "monthSpending": 600000, "previousMonthSpending": 400000, "increase": 200000, "increasePercentage": 50 }
    },
    {
      "code": "GOAL_MET",
      "message": "Tu meta de ahorro de $250.000 ya está cubierta.",
      "data": { "goalAmount": 250000, "monthSavings": 300000, "surplus": 50000 }
    }
  ]
}
```

`recommendations` is exactly the list returned by the 4.2.1 function with that month's figures (empty if no rule applies).

### Decisions approved by the developer (E1 to E6, 2026-12-01)

The developer approved E1 to E6 with the recommended option (R) in all of them. The alternatives remain as a record of what was discarded.

> Decision approved E1 — **card purchases in the spending by category.** ADR-014 and `CLAUDE.md` say that the purchases in `creditpurchases` count by their category in the purchase month, but today `GET /reports/categories` only adds up regular expenses from `transactions` (decision (2) of 3.1.2, which anticipated this change «when the cards module exists»). The 4.2.1 criteria assume that the service passes the card purchases. **Options:** (R) the rule uses **exactly the same figures** as `GET /reports/categories` (today without card purchases), so that the warning matches what the user sees in their reports; including card purchases is resolved in a separate package for both endpoints at once, and then CA-RF18-08 is corrected (`total` would no longer equal `expenses`). (B) include them already in this package: `creditpurchases` must be added up by purchase month and category **and** `GET /reports/categories` and the comparison by category must be changed so they do not contradict each other (or accept that the warning does not match the report); the package grows, the 3.1.2/3.2 criteria are reopened and it must be decided which date and which amount of the purchase count (total value, not installment). Cost of R: until that package, whoever spends with a card does not receive category warnings for that spending. It affects CA-RF46-47 and 57.
> Decision approved E2 — **the «Sin categoría» entry** (`categoryId` `null`) of the category report. **Options:** (R) it is excluded from the rule: the user cannot be told «your spending on Sin categoría rose», nor does it have a `categoryId` to send to the frontend. (B) it enters like any other, with `categoryId` `null` (it would break the D1 contract, which asks for a text `categoryId`). It affects CA-RF46-53.
> Decision approved E3 — **future month or with no movement or goal at all.** **Options:** (R) it responds `200` with the list the rules give (normally only `NO_GOAL`), the same as `GET /savings/progress` (CA-RF22-09), however distant the month is. (B) `404`, discarded: it is not a resource that «does not exist», it is a calculation. It affects CA-RF46-41 and 42.
> Decision approved E4 — **previous month.** R: it is the **calendar month before** the one queried (January → December of the previous year), not «the previous 30 days» nor the last month with data. With a previous month with no spending in a category, that category is not triggered (D8). It affects CA-RF46-49 to 52.
> Decision approved E5 — **order of the categories passed to the function** (in a tie of increase in pesos the first wins, D10). **Options:** (R) the order of `GET /reports/categories`: highest spending of the month first and, with the same spending, name in Spanish alphabetical order; categories with no spending in the queried month go after, also by name. It is stable and can be explained. (B) alphabetical by name only. It affects CA-RF46-55.
> Decision approved E6 — **what the response includes.** R: only `period` and `recommendations`; the base figures (income, expenses, goal) are already delivered by `GET /savings/progress` and repeating them would duplicate the contract. Alternative: also include a summary of figures. It affects CA-RF46-32.

### Base month of the examples

Unless a criterion says otherwise, «the base month» is `2026-11` of user A with the transactions of the 4.3.1 base month (`ownIncome` 3.000.000, `expenses` 2.700.000, `monthSavings` 300.000), where the rent of 1.200.000 is of the personal category `Arriendo` and the groceries of 600.000 are of the personal category `Mercado`. **October 2026 has no movements** unless stated otherwise (so no category is triggered). «With a goal of 250.000» is a `FIXED_AMOUNT` goal of 250.000 for the queried month. The category spending of a previous month is `REGULAR` expenses of that category. «Responds exactly» means `200` and that the list carries no other recommendation.

---

## RF-46 — Recommendations endpoint

### Contract, session and parameters

#### CA-RF46-32 — The response has exactly `period` and `recommendations`

- **Given** the base month with a goal of 250.000 and `Mercado` of 400.000 in October
- **When** the user queries `GET /savings/recommendations?month=2026-11`
- **Then** it responds `200` with exactly the keys `period` (`"2026-11"`) and `recommendations` (an array); each recommendation has exactly `code`, `message` and `data`, the amounts in `data` are numbers (not texts) and `userId`, `_id` and `__v` do not appear at any level (E6)

#### CA-RF46-33 — Without a valid session it responds 401

- **Given** a user without a session, with an invalid token or with an expired one
- **When** they query `GET /savings/recommendations`
- **Then** it responds `401` with the standard format (`code` `INVALID_SESSION`, `action` «Vuelve a iniciar sesión») and without anyone's data

#### CA-RF46-34 — Invalid parameters

- **Given** a user with a session
- **When** they query `GET /savings/recommendations` with `month=2026-13`, `month=noviembre`, `month=2026-1`, with `from=2026-11-01&to=2026-11-30`, with an unknown parameter, or with `X-Time-Zone: No/Existe` (also when a valid `month` is sent)
- **Then** it responds `400` with the standard format (`message` array, `code` `VALIDATION_ERROR`, `action` «Revisa los datos marcados») and calculates nothing

#### CA-RF46-35 — An explicit `month` calculates that month

- **Given** the base month with a goal of 250.000 and, in addition, a regular expense of 900.000 on December 1, 2026
- **When** they query `GET /savings/recommendations?month=2026-11`
- **Then** it responds exactly one `GOAL_MET` with `monthSavings` 300.000 and `period` `"2026-11"` (the December expense does not count; the month's endpoints, 1 and 30, do)

#### CA-RF46-36 — Without `month`, the current month according to the user's time zone

- **Given** that in UTC it is December 1, 2026 at 03:00 (in Bogotá it is still November 30, 10:00 p.m.), the base month, a fixed-amount goal of 300.000 for `2026-11` and another of 100.000 for `2026-12`
- **When** they query `GET /savings/recommendations` with `X-Time-Zone: America/Bogota`, and then without the header
- **Then** with the header `period` is `"2026-11"` and it responds exactly one `GOAL_MET` with `goalAmount` 300.000 and `surplus` 0; without the header (UTC) `period` is `"2026-12"` and it responds exactly one `GOAL_AT_RISK` with `goalAmount` 100.000 and `missing` 100.000; with an explicit `month=2026-12` and the Bogotá header, `period` is `"2026-12"` (the zone only decides the current month)

### The month's figures: own income, expenses and goal

#### CA-RF46-37 — Month with a goal met

- **Given** the base month with a goal of 250.000
- **When** they query `GET /savings/recommendations?month=2026-11`
- **Then** it responds exactly `[ GOAL_MET ]` with `data` `{ goalAmount: 250000, monthSavings: 300000, surplus: 50000 }` and `message` `Tu meta de ahorro de $250.000 ya está cubierta.`

#### CA-RF46-38 — Month with no goal

- **Given** the base month and no goal for `2026-11`
- **When** they query the month
- **Then** it responds exactly `[ NO_GOAL ]` with `data` `{ monthSavings: 300000 }` and the `message` of CA-RF46-03

#### CA-RF46-39 — The percentage goal is calculated on own income, without the money received

- **Given** the base month (includes a received loan of 500.000 as `BORROWED_MONEY`) and a `PERCENTAGE` goal of 20
- **When** they query the month
- **Then** it responds exactly one `GOAL_AT_RISK` with `data` `{ goalAmount: 600000, monthSavings: 300000, missing: 300000 }` (20 % of 3.000.000, not of 3.500.000) and `message` `Tu meta de ahorro está en riesgo: te faltan $300.000 para cubrirla.`

#### CA-RF46-40 — The goal of another month is not used

- **Given** the base month and a goal of 250.000 only for `2026-12`
- **When** they query `2026-11` and then `2026-12`
- **Then** `2026-11` responds exactly `[ NO_GOAL ]`; `2026-12` (with no movements) responds exactly one `GOAL_AT_RISK` with `goalAmount` 250.000 and `missing` 250.000

#### CA-RF46-41 — A goal with amount 0 is not «no goal» and the empty list is a `200`

- **Given** a `PERCENTAGE` goal of 20 for `2026-11` and no transaction that month (the goal's amount is 0)
- **When** they query `2026-11`
- **Then** it responds `200` with `recommendations` `[]`: neither `NO_GOAL` (the goal exists) nor a goal warning (D7); it is not a `404` (E3)

#### CA-RF46-42 — A future month or one with no movement or goal at all responds `200`

- **Given** that the user has no transactions or goal for `2031-05`
- **When** they query `2031-05`
- **Then** it responds `200` with `period` `"2031-05"` and exactly `[ NO_GOAL ]` with `data` `{ monthSavings: 0 }`; it is not a `404` (E3, D11)

#### CA-RF46-43 — The figures are those of `GET /savings/progress`

- **Given** the base month with a `PERCENTAGE` goal of 20
- **When** they query `GET /savings/progress?month=2026-11` and `GET /savings/recommendations?month=2026-11`
- **Then** `data.monthSavings` equals the progress's `monthSavings` and `data.goalAmount` equals `goal.goalAmount` (a single cash-flow rule and a single conversion of the goal to pesos, not duplicated)

#### CA-RF46-44 — Card payments and debt payments count as expenses; money received is not own income

- **Given** the month `2026-11` with a regular income of 1.000.000, a `CARD_PAYMENT` of 800.000, a `DEBT_PAYMENT` of 300.000, a received loan of 500.000 (`BORROWED_MONEY`) and no goal
- **When** they query the month
- **Then** it responds exactly, in this order, `NO_GOAL` (`monthSavings` −100.000) and `EXPENSES_EXCEED_INCOME` with `data` `{ ownIncome: 1000000, expenses: 1100000, excess: 100000 }` and `message` `Este mes tus egresos superan tu ingreso propio en $100.000.` (ADR-014: the loan does not add to own income nor cover the excess)

#### CA-RF46-45 — `data` keeps full precision and the `message` rounds it (RNF-11)

- **Given** a regular income of 1.254.700, a `CARD_PAYMENT` of 119.802,13 (the reference installment: $1.254.700 in 12 installments at 29,21 % E.A.) and a goal of 1.200.000 in `2026-11`
- **When** they query the month
- **Then** it responds exactly one `GOAL_AT_RISK` with `data.monthSavings` 1.134.897,87 and `data.missing` 65.102,13 (with `toBeCloseTo(…, 2)`; not rounded to the peso) and `message` `Tu meta de ahorro está en riesgo: te faltan $65.102 para cubrirla.`

### Spending by category and previous month

#### CA-RF46-46 — A category that rises 30 % or more compared with the previous month is warned about

- **Given** the base month with a goal of 250.000 and, in October 2026, a regular expense of `Mercado` of 400.000
- **When** they query `2026-11`
- **Then** it responds exactly, in this order, `CATEGORY_SPIKE` and `GOAL_MET`; the first has `data` `{ categoryId: <id de Mercado>, name: 'Mercado', monthSpending: 600000, previousMonthSpending: 400000, increase: 200000, increasePercentage: 50 }` and `message` `Tu gasto en Mercado subió $200.000 (50 %) frente al mes anterior.`

#### CA-RF46-47 — The spending by category is that of `GET /reports/categories` for each month

- **Given** the base month with a goal of 250.000 and `Mercado` of 400.000 in October; in addition, a `CARD_PAYMENT` of 900.000 in October and a `DEBT_PAYMENT` of 800.000 in November (with no category)
- **When** they query `GET /reports/categories` for `2026-10` and for `2026-11`, and then `GET /savings/recommendations?month=2026-11`
- **Then** `data.previousMonthSpending` (400.000) is the `total` of `Mercado` in the October report and `data.monthSpending` (600.000) that of November; card payments and debt payments are not spending by category (ADR-014) and do not change the result. (Card purchases depend on E1: see CA-RF46-57)

#### CA-RF46-48 — The 30 % threshold is exact in the endpoint

- **Given** the base month with a goal of 250.000 to which a regular expense of `Hogar` of 260.000 is added in November (with an additional regular income of the same amount, so that `monthSavings` stays at 300.000) and `Hogar` of 200.000 in October; and, in another case, the same with `Hogar` of 259.999 in November
- **When** they query `2026-11` in each case
- **Then** the first includes a `CATEGORY_SPIKE` with `increase` 60.000 and `increasePercentage` 30; the second responds exactly `[ GOAL_MET ]` (one peso below, it does not trigger)

#### CA-RF46-49 — Only the previous calendar month counts

- **Given** the base month with a goal of 250.000, `Mercado` of 1.000.000 in September 2026, no `Mercado` spending in October and 600.000 in November
- **When** they query `2026-11`
- **Then** it responds exactly `[ GOAL_MET ]`: with no spending in October there is nothing to compare with (D8, E4) and September is not used

#### CA-RF46-50 — In January the previous month is December of the previous year

- **Given** the `Mercado` category with 1.000.000 in November 2026, 400.000 in December 2026 and 600.000 in January 2027, with no goal
- **When** they query `GET /savings/recommendations?month=2027-01`
- **Then** it includes a `CATEGORY_SPIKE` of `Mercado` with `previousMonthSpending` 400.000, `monthSpending` 600.000 and `increasePercentage` 50 (E4)

#### CA-RF46-51 — End-of-month endpoints and leap-year February

- **Given** the `Mercado` category with expenses of 100.000 on February 1, 2028 and 300.000 on February 29, 2028 (400.000 in the month), and of 600.000 on March 31, 2028, with no goal
- **When** they query `GET /savings/recommendations?month=2028-03`
- **Then** it includes a `CATEGORY_SPIKE` of `Mercado` with `previousMonthSpending` 400.000 and `monthSpending` 600.000 (days 1 and 29 of February and 31 of March count in their month; the previous month of March is February even though February has no day 31)

#### CA-RF46-52 — A new category or one that stopped being spent on do not trigger

- **Given** the base month with a goal of 250.000, `Mercado` of 600.000 in November and no spending in October, and `Salud` with 300.000 in October and no spending in November
- **When** they query `2026-11`
- **Then** it responds exactly `[ GOAL_MET ]`, without error (D8: the new category has nothing to compare with; the one that fell to 0 does not rise)

#### CA-RF46-53 — The «Sin categoría» spending generates no category warning

- **Given** the base month with a goal of 250.000 and spending of a category that can no longer be found of 100.000 in October and 300.000 in November (the category report gathers it under `Sin categoría`), with an additional regular income of 300.000 in November so that `monthSavings` stays at 300.000
- **When** they query `2026-11`
- **Then** it responds exactly `[ GOAL_MET ]`: no `CATEGORY_SPIKE` with the name `Sin categoría` nor with `categoryId` `null` (E2)

#### CA-RF46-54 — If several are triggered, only the one with the largest increase in pesos is warned about

- **Given** the base month with a goal of 250.000, in October `Mercado` of 400.000 and `Arriendo` of 800.000 (November: `Mercado` 600.000, +200.000, 50 %; `Arriendo` 1.200.000, +400.000, 50 %)
- **When** they query `2026-11`
- **Then** there is a single `CATEGORY_SPIKE` and it is that of `Arriendo` (`increase` 400.000)

#### CA-RF46-55 — With a tie in pesos the result is stable: the one with the highest spending of the month wins, then the one whose name comes first

- **Given** the month `2026-11` with a goal of 250.000 and two categories with the same increase of 100.000: `Salud` from 300.000 to 400.000 and `Mercado` from 100.000 to 200.000; and, in another case, `Mercado` and `Alimentación` both from 100.000 to 200.000
- **When** they query the month several times in each case, creating the categories and the movements in a different order
- **Then** the first case always warns about `Salud` (highest spending of the month); the second always warns about `Alimentación` (same spending, name first in Spanish alphabetical order); it never depends on the creation order (E5, D10)

#### CA-RF46-56 — Several warnings at once come out in the order of 4.2.1

- **Given** `2026-11` with a regular income of 1.000.000, expenses of 1.200.000 of which `Mercado` is 200.000 (100.000 in October) and no goal
- **When** they query the month
- **Then** it responds exactly, in this order, `NO_GOAL`, `EXPENSES_EXCEED_INCOME` and `CATEGORY_SPIKE` (`Mercado`, `increase` 100.000, `increasePercentage` 100), as in CA-RF46-25 (D4)

#### CA-RF46-57 — Card purchases do not count in the spending by category (E1)

- **Given** the base month with a goal of 250.000, `Mercado` of 600.000 in October (equal to November's, so it does not rise) and, in November, a credit card purchase of `Mercado` of 500.000 registered in `creditpurchases`
- **When** they query `2026-11`
- **Then** it responds exactly `[ GOAL_MET ]`: the card purchase does not count in the spending by category, the same as in `GET /reports/categories` (nor in `expenses`, ADR-014); including it in both endpoints is left for a separate package

> **No longer in force since package 3.1.5** (approved): that package includes card purchases in the spending by category of both endpoints. It is replaced by CA-RF46-64; its test was rewritten with that ID.

#### CA-RF46-62 — In January exactly December of the previous year is read, not the current month nor another nearby one

> Added in reinforcement, pending approval. It complements CA-RF46-50, which uses 2027-01 and December 2026: with a clock in December 2026 an empty `month` (the current month) gave the same result.

- **Given** the `Mercado` category with 1.000.000 in November 2098, 400.000 in December 2098, 600.000 in January 2099 and 900.000 in the server's actual current month, with no goal
- **When** they query `GET /savings/recommendations?month=2099-01`
- **Then** it includes a `CATEGORY_SPIKE` of `Mercado` with `monthSpending` 600.000, `previousMonthSpending` 400.000 and `increasePercentage` 50 (only December of the previous year counts as the previous month)

#### CA-RF46-63 — The previous month of months with a single preceding digit is resolved correctly

> Added in reinforcement, pending approval.

- **Given** `Mercado` with 600.000 in the queried month, 400.000 in the previous calendar month and 1.000.000 in the month before that (case `2027-03`: February and January; case `2027-10`: September and August), with no goal
- **When** they query `GET /savings/recommendations?month=<month>`
- **Then** the `CATEGORY_SPIKE` of `Mercado` carries `monthSpending` 600.000 and `previousMonthSpending` 400.000 in both cases

### Other users' data and consistency

#### CA-RF46-58 — Another user's data never counts

- **Given** the base month of user A with a goal of 250.000, and user B with, in the same months, income of 9.000.000, expenses of 8.000.000 with a large increase in a category of theirs and in a general category («Otros») and a goal of 5.000.000
- **When** A queries `2026-11`
- **Then** the result is that of CA-RF46-37 (nothing from B); and a user C with no data receives exactly `[ NO_GOAL ]` with `monthSavings` 0

#### CA-RF46-59 — The result immediately reflects changes

- **Given** the base month with a `PERCENTAGE` goal of 20 (at risk, `missing` 300.000)
- **When** the user adjusts the goal to 5 with `PATCH /savings/goals/:id`, then records a regular expense of `Mercado` of 1.000.000 and queries after each change
- **Then** first it responds exactly `[ GOAL_MET ]` (`goalAmount` 150.000); then, with the new expense, `expenses` becomes 3.700.000 and `monthSavings` −700.000, and it responds exactly `[ EXPENSES_EXCEED_INCOME ]` with `excess` 700.000, without `GOAL_AT_RISK` or `GOAL_MET` (it is calculated on query; there are no stored values that go stale)

#### CA-RF46-60 — Querying modifies nothing nor requires `Idempotency-Key`

- **Given** the base month with a goal whose `actualSavings` is 150.000, and the variable `IDEMPOTENCY_REQUIRED=true`
- **When** they query the month several times, without `Idempotency-Key`
- **Then** it always responds `200` (the `GET` does not ask for the key), the goal keeps `actualSavings` 150.000 and its `updatedAt` does not change, and no document is created or edited in any collection (ADR-0015: it is calculated on query, without being stored)

### Swagger documentation

#### CA-RF46-61 — The route and its response are documented in detail

- **Given** the generated OpenAPI documentation
- **When** `GET /savings/recommendations` is reviewed
- **Then** it meets the following. The test `src/savings/recommendations-swagger.spec.ts` checks the `savings` tag, the 200, 400, 401 and 500 responses, the `month` parameter, the `X-Time-Zone` header (and no `Idempotency-Key`), that the description mentions `/savings/progress`, `/reports/categories`, ADR-014, the «30 %» threshold, the previous month, the empty list and each of the five `code` values, and that `period`, `recommendations`, `code`, `message` and `data` have a description and an example, with `code` documenting the five values of the enumeration.

`src/common/swagger.spec.ts` will fail if the new route or its response DTO lacks a tag (`savings`), summary, detailed description, error responses (400, 401, 500) and `description` + `example` on each property; it must also document the `X-Time-Zone` header and the `month` parameter. The endpoint description must explain: where the figures come from (the same as `GET /savings/progress` and `GET /reports/categories`, cash-flow rule of ADR-014), the previous calendar month, the five rules with their 30 % threshold, that only the category with the largest increase is warned about, that `meta en riesgo` is not added to `gastos superan ingresos`, the fixed order of the list, that `[]` is a valid response, and the meaning of the `data` figures of each `code` (the DTO documents the five values of `RecommendationCode` and an example of `data`). If the client must know new rules, they are also summarized in the general description of `src/common/swagger.ts`. It is not a test of this package, but meeting it is part of considering the package done.

---

## Review by package 3.1.5 — Card purchases in the spending by category (RF-46)

Status: **Approved** by the developer (decisions F1 to F4 with option (R)). It does not rewrite what was approved: it proposes what changes and adds new criteria (CA-RF46-64 to 75). The detail of the rule and decisions F1 to F4 are in `criteria/03-reports.md`, package 3.1.5 (in particular: the purchase counts by its full `value` in the month of its `date`; cash advances do not count; the contract of the responses does not change, F3).

### What was reviewed and how it stands

- **E1 (approved R):** «the rule uses exactly the same figures as `GET /reports/categories` … including card purchases is resolved in a separate package for both endpoints at once». That package is 3.1.5: the decision **does not change**, it is fulfilled. What stops being true is the phrase «today without card purchases» and the «cost of R» (whoever spent with a card did not receive warnings): with 3.1.5, that spending does produce warnings.
- **CA-RF46-47:** the assertions **do not change** (with base month, card payment and debt payment, no purchases). Its final parenthesis («card purchases depend on E1: see CA-RF46-57») now says «see CA-RF46-64 to 67».
- **CA-RF46-57 (replacement proposal, needs your approval):** today it requires that a card purchase of Mercado of 500.000 **not** count (it responds `[ GOAL_MET ]`). With 3.1.5 the purchase counts, so with that same data (Mercado 600.000 in October; 600.000 in expenses plus the 500.000 purchase in November) November's spending is 1.100.000, the increase 500.000 (83,33 %) and the response becomes `[ CATEGORY_SPIKE, GOAL_MET ]`. That is exactly CA-RF46-64, which **replaces** CA-RF46-57: CA-RF46-57 is no longer in force and its test in `src/savings/recommendations-categories.integration.spec.ts` is rewritten as that of CA-RF46-64.
- **CA-RF46-61 (Swagger):** it adds that the description of `GET /savings/recommendations` says that the spending by category includes card purchases (see CA-RF46-75). The test `src/savings/recommendations-swagger.spec.ts` is extended.
- **4.2.1 criteria (pure function), D1 to D12, CA-RF46-01 to 31, CA-RF46-32 to 56 and 58 to 63:** no change. The function already receives `spendingByCategory` without knowing where it comes from; `ownIncome`, `expenses`, `goalAmount` and `monthSavings` do **not** change (a purchase is not a transaction, ADR-014).
- **Note on CA-RF46-53 (E2):** «Sin categoría» remains excluded; now also when it comes from a purchase (CA-RF46-70).

### Base month and conventions

Those of package 4.2.2 (base month `2026-11` of user A; October with no movements; «with a goal of 250.000» = `FIXED_AMOUNT` goal). The purchases are from the user's «Visa» card, `PURCHASE` unless they say `CASH_ADVANCE`; the amount that counts is the `value` and the month that of its `date`. «Responds exactly» means `200` and that the list carries no other recommendation.

### New criteria

#### CA-RF46-64 — A category that rises 30 % or more through card purchases is warned about (replaces CA-RF46-57)

- **Given** the base month with a goal of 250.000, `Mercado` of 600.000 in regular expenses in October, and in November, besides its expenses of 600.000, a purchase of `Mercado` of 500.000 (in 12 installments, registered in `creditpurchases`)
- **When** they query `GET /savings/recommendations?month=2026-11`
- **Then** it responds exactly, in this order, `CATEGORY_SPIKE` and `GOAL_MET`; the first has `data` `{ categoryId: <id de Mercado>, name: 'Mercado', monthSpending: 1100000, previousMonthSpending: 600000, increase: 500000, increasePercentage: 83,33… }` (`toBeCloseTo(83.3333, 4)`) and `message` `Tu gasto en Mercado subió $500.000 (83 %) frente al mes anterior.`; the `GOAL_MET` continues with `monthSavings` 300.000 (the purchase does not affect the balance)

#### CA-RF46-65 — A category that only has card purchases is also compared

- **Given** the base month with a goal of 250.000 and the `Salud` category with a purchase of 100.000 in October and another of 150.000 in November, with no regular expenses of `Salud`
- **When** they query `2026-11`
- **Then** it responds exactly one `CATEGORY_SPIKE` of `Salud` (`previousMonthSpending` 100.000, `monthSpending` 150.000, `increase` 50.000, `increasePercentage` 50) and a `GOAL_MET` with `monthSavings` 300.000

#### CA-RF46-66 — The previous month also adds card purchases

- **Given** the base month with a goal of 250.000, a purchase of `Mercado` of 400.000 in October (with no regular expenses of `Mercado` that month) and the 600.000 of regular expenses of `Mercado` in November
- **When** they query `2026-11`
- **Then** the `CATEGORY_SPIKE` of `Mercado` carries `previousMonthSpending` 400.000, `monthSpending` 600.000, `increase` 200.000 and `increasePercentage` 50 (same as CA-RF46-46, with the previous month in purchases)

#### CA-RF46-67 — The spending by category is that of `GET /reports/categories` with purchases present

- **Given** the base month with a goal of 250.000, `Mercado` of 400.000 in regular expenses and a purchase of `Mercado` of 100.000 in October; in November a purchase of `Mercado` of 300.000, a `CARD_PAYMENT` of 900.000, a `DEBT_PAYMENT` of 800.000 and a cash advance of 700.000 (with its `BORROWED_MONEY` transaction)
- **When** they query `GET /reports/categories` for `2026-10` and for `2026-11`, and then `GET /savings/recommendations?month=2026-11`
- **Then** `data.previousMonthSpending` (500.000) is the `total` of `Mercado` in the October report and `data.monthSpending` (900.000) that of November; the card payment, the debt payment and the cash advance do not change the result (CA-RF46-47, now with purchases)

#### CA-RF46-68 — A cash advance generates no category warning

- **Given** the base month with a goal of 250.000, a cash advance of 300.000 in October and another of 900.000 in November (each with its `BORROWED_MONEY` transaction and its `CASH_ADVANCE` purchase in the fallback category «Otros egresos»)
- **When** they query `2026-11`
- **Then** it responds exactly `[ GOAL_MET ]`: no `CATEGORY_SPIKE` of «Otros egresos» (a cash advance is money received, not spending: ADR-014)

#### CA-RF46-69 — Purchases do not change own income, expenses or the goal

- **Given** the base month with a `PERCENTAGE` goal of 20 (at risk, `missing` 300.000) and a purchase of `Hogar` of 2.000.000 in November
- **When** they query `GET /savings/recommendations?month=2026-11` and `GET /savings/progress?month=2026-11`
- **Then** `recommendations` includes exactly one `GOAL_AT_RISK` with `data` `{ goalAmount: 600000, monthSavings: 300000, missing: 300000 }` and no `EXPENSES_EXCEED_INCOME`; the progress continues with `expenses` 2.700.000 and `monthSavings` 300.000 (purchases are not expenses until the card is paid)

#### CA-RF46-70 — A purchase whose category cannot be found generates no category warning

- **Given** the base month with a goal of 250.000 and purchases of 100.000 in October and 300.000 in November whose `categoryId` corresponds to no category (the category report gathers them under `Sin categoría`)
- **When** they query `2026-11`
- **Then** it responds exactly `[ GOAL_MET ]`: no `CATEGORY_SPIKE` with the name `Sin categoría` nor with `categoryId` `null` (E2)

#### CA-RF46-71 — Another user's purchases do not count

- **Given** the base month of user A with a goal of 250.000, and user B with purchases in October and November with a large increase in a category of theirs and in a general category (`Mercado`)
- **When** A queries `2026-11`
- **Then** it responds that of CA-RF46-37 (nothing from B)

#### CA-RF46-72 — The 30 % threshold is exact with spending from both sources

- **Given** the base month with a goal of 250.000 to which are added, in November, a regular expense of `Hogar` of 100.000 and a purchase of `Hogar` of 160.000 (with an additional regular income of 100.000 so that `monthSavings` stays at 300.000) and, in October, a purchase of `Hogar` of 200.000; and, in another case, the same with the November purchase of 159.999
- **When** they query `2026-11` in each case
- **Then** the first includes a `CATEGORY_SPIKE` of `Hogar` with `monthSpending` 260.000, `increase` 60.000 and `increasePercentage` 30; the second responds exactly `[ GOAL_MET ]` (like CA-RF46-48)

#### CA-RF46-73 — With a tie in pesos, the month's spending includes purchases (E5)

- **Given** the month `2026-11` with a goal of 250.000 and two categories with the same increase of 100.000: `Salud` with a purchase of 300.000 in October and another of 400.000 in November, and `Ocio` with regular expenses of 100.000 in October and 200.000 in November (with an additional regular income of 200.000 in November); and, in another case, `Ocio` and `Alimentación` both from 100.000 to 200.000, the first with purchases and the second with regular expenses
- **When** they query the month several times in each case, creating the categories and the movements in a different order
- **Then** the first case always warns about `Salud` (highest spending of the month, counting purchases); the second always warns about `Alimentación` (same spending, name first); it never depends on the creation order nor on the source of the spending

#### CA-RF46-74 — Registering or deleting a purchase is reflected immediately

- **Given** the base month with a goal of 250.000, `Mercado` of 600.000 in regular expenses in October and November (it responds `[ GOAL_MET ]`)
- **When** the user registers a purchase of `Mercado` of 500.000 in November with `POST /cards/:cardId/purchases` and queries, and then deletes it with `DELETE` and queries again
- **Then** after registering it, it responds `[ CATEGORY_SPIKE, GOAL_MET ]` (`Mercado` from 600.000 to 1.100.000) and after deleting it, it goes back to `[ GOAL_MET ]`, with no stored values that go stale

#### CA-RF46-75 — The documentation mentions card purchases

- **Given** the generated OpenAPI documentation
- **When** `GET /savings/recommendations` and the `savings` tag (in `src/common/swagger.ts`) are reviewed
- **Then** the endpoint's description says that the spending by category includes credit card purchases (by their full value, in the month of their date; cash advances do not count) because it uses the same figures as `GET /reports/categories`, and that purchases do not change `monthSavings`; and the description of the `savings` tag (which today says only «the spending by category of `/reports/categories`») picks it up. The test `src/savings/recommendations-swagger.spec.ts` checks it, ignoring case and accents (it extends CA-RF46-61)
