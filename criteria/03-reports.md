# Acceptance criteria — 3 Reports and visualization

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, fields, enumerations, codes, the `X-Time-Zone` header and class and method names. The validation `message` values remain in Spanish and start with the field name in English (`from no puede ser posterior a to`); so do the recommendation texts and the system category names. The values of the comparison `type` parameter keep the lowercase style (`balance`, `income-expenses`, `category`).

Status: Approved (packages 3.1.1 and 3.1.2)

## Package 3.1.1 — Aggregation by period (TDD)

Covers RF-13, RF-14 and RF-20 (CU-07, "Query period report"): the numeric summary of a period. Planned service: `ReportsService.getByPeriod(period)`. Rules of ADR-014 (CLAUDE.md §5) and RNF-11 (full precision, rounding to the peso belongs to the frontend).

### Proposed contract (to be approved)

The RF and the Design Document do not fix the endpoint, so the tests will be written against this contract. If you change it, the criteria change.

- `GET /reports/period`, protected with the session.
- Query parameters, all optional: `month` (`YYYY-MM`) **or** the `from` + `to` pair (`YYYY-MM-DD`, both included). With neither, the current month is used (RF-13).
- Response 200:
  `{ from, to, income, expenses, cardPayments, debtPayments, borrowedMoney, balance, availableMoney }`
  - `availableMoney` = `balance + borrowedMoney` (loans and cash advances included). Added by package 6.1.2 (D1, approved on 2026-11-27, see `06-debts.md`); `balance` does not change.
  - `from` and `to`: the effective period, `YYYY-MM-DD`.
  - `income`: sum of the `INCOME` transactions with `flowType` `REGULAR` (own income).
  - `expenses`: sum of the `EXPENSE` `REGULAR` transactions (own spending).
  - `cardPayments`: sum of the `CARD_PAYMENT`, by the payment date.
  - `debtPayments`: sum of the `DEBT_PAYMENT`.
  - `borrowedMoney`: sum of the `BORROWED_MONEY` (loans and cash advances), reported separately.
  - `balance` = `income − expenses − cardPayments − debtPayments`: the money that actually came in or went out.
- The totals are calculated at query time (they are not stored): creating, editing or deleting a transaction is reflected immediately.
- Dates are stored at midnight UTC of the indicated day, so a `YYYY-MM-DD` day is compared as is (no time zone shift).

### Decisions I need from you before writing the tests

> Pending decision (1): **`borrowedMoney` and the balance.** ADR-014 lists what counts in the balance (regular transactions, card payments and debt payments) and does not mention loans or cash advances, which are "shown separately". I read it literally: `borrowedMoney` does **not** add to the balance. If you prefer that it does (it is available money), the balance becomes `… + borrowedMoney` and CA-RF20-05 and CA-RF20-06 change.

> Pending decision (2): **`expenses` versus `cardPayments` and `debtPayments`.** I propose separate fields so that "expenses" remains own spending (symmetric with "own income") and the balance can be explained by adding up the fields. The alternative is a single `expenses` that already includes payments and debt payments (balance = income − expenses). It changes CA-RF20-04 to CA-RF20-06.

> Pending decision (3): **scope of RF-15, RF-16 and RF-19.** The WBS defines 3.1.1 as "aggregation by date ranges" and 3.1.2 as aggregation by category. The comparison between periods (RF-15/RF-16, `ReportsService.comparePeriods`) and the trend (RF-19, `getTrend`) have no package of their own in 3.1. These criteria do not cover them; I propose treating them as a separate package, or as part of 3.1.2 if you prefer.

> Pending decision (4): **time zone of the "current month".** The server runs in UTC and the user is in Colombia (UTC−5): on October 31 at 8 p.m. in Bogotá it is already November 1 in UTC. The RF-13 criteria use a mid-month date, where there is no ambiguity. I will not write the month-change test until you decide whether "today" is calculated in UTC or in `America/Bogota`.

> Pending decision (5): **card purchases** (`creditpurchases`, module 5) do not affect the balance on the day of the purchase (ADR-014) and count in the spending by category (3.1.2), so they do not appear in this summary. It is noted in case some separate total must be shown later.

---

## RF-13 — Current month report by default

### CA-RF13-01 — Without parameters the current month is used

- **Given** that today is October 15, 2026 and the user has transactions from October 1 to 31 and from the previous month
- **When** they query `GET /reports/period` without parameters
- **Then** it responds 200 with `from` `2026-10-01` and `to` `2026-10-31`, and the totals count only the October transactions

### CA-RF13-02 — The current month without transactions is a zero report, not an error

- **Given** a user who has transactions in previous months but none in the current month
- **When** they query `GET /reports/period` without parameters
- **Then** it responds 200 with `income`, `expenses`, `cardPayments`, `debtPayments`, `borrowedMoney`, `balance` and `availableMoney` at `0` (CU-07, flow 3a)

> Modified by 6.1.2 (D1, 2026-11-27): `availableMoney` is added.

---

## RF-14 — Select another period

### CA-RF14-01 — A specific month

- **Given** a user with transactions in September and October 2026
- **When** they query `GET /reports/period?month=2026-09`
- **Then** it responds 200 with `from` `2026-09-01` and `to` `2026-09-30`, and the totals count only the September transactions

### CA-RF14-02 — The month's edges are included and the neighbors are not

- **Given** transactions of $1.000 on August 31, September 1, September 30 and October 1, 2026
- **When** they query `?month=2026-09`
- **Then** it counts only those of September 1 and 30 (total $2.000)

### CA-RF14-03 — February of a common year

- **Given** transactions of $1.000 on February 28 and March 1, 2026
- **When** they query `?month=2026-02`
- **Then** `to` is `2026-02-28` and it counts only the one of February 28

### CA-RF14-04 — February of a leap year

- **Given** transactions of $1.000 on February 29 and March 1, 2028
- **When** they query `?month=2028-02`
- **Then** `to` is `2028-02-29` and it counts only the one of February 29

### CA-RF14-05 — December is not mixed with January of the following year

- **Given** transactions of $1.000 on December 1 and December 31, 2026, and on January 1, 2027
- **When** they query `?month=2026-12`
- **Then** `from` is `2026-12-01`, `to` is `2026-12-31` and it counts only the two of December

### CA-RF14-06 — A range with `from` and `to`, both included

- **Given** transactions of $1.000 on October 9, 10, 15, 20 and 21, 2026
- **When** they query `?from=2026-10-10&to=2026-10-20`
- **Then** it responds with `from` `2026-10-10` and `to` `2026-10-20`, and counts those of the 10th, 15th and 20th (total $3.000)

### CA-RF14-07 — A single-day range

- **Given** transactions of $1.000 on October 14, 15 and 16, 2026
- **When** they query `?from=2026-10-15&to=2026-10-15`
- **Then** it counts only the one of the 15th

### CA-RF14-08 — A range that crosses months and years

- **Given** transactions of $1.000 on December 30, 2026, January 2, 2027 and February 15, 2027
- **When** they query `?from=2026-12-15&to=2027-01-15`
- **Then** it counts only the first two

### CA-RF14-09 — `from` later than `to`

- **Given** a query with `from=2026-10-20&to=2026-10-10`
- **When** it is sent
- **Then** it responds 400 with the message `desde no puede ser posterior a hasta`

### CA-RF14-10 — `month` with invalid format

- **Given** a query with `month` equal to `2026-13`, `2026-00`, `2026-9`, `octubre` or `2026-10-01`
- **When** it is sent
- **Then** it responds 400 with a message that starts with `month` (`mes debe tener el formato YYYY-MM con un mes del 01 al 12`) and calculates nothing

> Pending decision: the exact text of the message is not defined; the test will require that it start with `month`, like the other validation messages.

### CA-RF14-11 — Invalid range dates

- **Given** a query with `from=2026-02-30` (a day that does not exist), or with `from=20-10-2026` (wrong format)
- **When** it is sent
- **Then** it responds 400 with the same message as the transaction list (`desde debe ser una fecha real del calendario (YYYY-MM-DD)` or `desde debe tener el formato YYYY-MM-DD`), and the same for `to`

### CA-RF14-12 — `month` is not mixed with `from` or `to`

- **Given** a query with `month=2026-10` and also `from` or `to`
- **When** it is sent
- **Then** it responds 400 with a message that explains that one chooses a month or a range, not both

> Pending decision: confirm that mixing them is an error and not that one prevails over the other.

### CA-RF14-13 — `from` and `to` go together

- **Given** a query with only `from` or only `to`
- **When** it is sent
- **Then** it responds 400 with a message that asks to send both

> Pending decision: the transaction list does accept an open range; for the report I propose requiring both ends so that the summary always has a defined period.

### CA-RF14-14 — The report belongs only to the session's user

- **Given** transactions of another user in the same period
- **When** the user queries their report
- **Then** the totals include nothing from the other user

### CA-RF14-15 — Without a valid session

- **Given** a query without a session or with an invalid session
- **When** it is sent
- **Then** it responds 401

---

## RF-20 — Numeric summary of the period

All the cases use `?month=2026-10`.

### CA-RF20-01 — Income, expenses and balance

- **Given** regular income of $2.500.000 and $300.000, and regular expenses of $45.000, $80.000 and $1.254.700, all in October 2026
- **When** they query the report
- **Then** `income` is 2.800.000, `expenses` is 1.379.700, `balance` is 1.420.300 and `availableMoney` 1.420.300; `cardPayments`, `debtPayments` and `borrowedMoney` are 0

> Modified by 6.1.2 (D1, 2026-11-27): the response includes `availableMoney`.

### CA-RF20-02 — Negative balance

- **Given** a regular income of $100.000 and a regular expense of $350.000
- **When** they query the report
- **Then** `balance` is −250.000 (it is not truncated to zero)

### CA-RF20-03 — Only income or only expenses

- **Given** a period with a single regular income of $500.000 (and, in another case, with a single expense of $80.000)
- **When** they query the report
- **Then** the missing total is 0 and the balance is 500.000 (or −80.000)

### CA-RF20-04 — A card payment leaves the balance and is not an own expense

- **Given** a regular income of $3.000.000 and a `CARD_PAYMENT` of $119.802,13 dated in October
- **When** they query the report
- **Then** `cardPayments` is 119.802,13, `expenses` is 0 (the purchase's spending is not counted twice) and `balance` is 2.880.197,87

> Pending decision: it depends on decisions (1) and (2) above.

### CA-RF20-05 — A debt payment leaves the balance and is not an own expense

- **Given** a regular income of $3.000.000 and a `DEBT_PAYMENT` of $200.000 in October
- **When** they query the report
- **Then** `debtPayments` is 200.000, `expenses` is 0 and `balance` is 2.800.000

### CA-RF20-06 — Money received is not own income

- **Given** a regular income of $3.000.000 and a `BORROWED_MONEY` (loan) of $1.000.000 in October
- **When** they query the report
- **Then** `income` is 3.000.000 (it excludes the loan), `borrowedMoney` is 1.000.000 and `balance` is 3.000.000

> Pending decision: it depends on decision (1) above.

### CA-RF20-07 — The card payment counts in the month it is made, not in that of the purchase

- **Given** a `CARD_PAYMENT` of $100.000 dated November 5, 2026
- **When** they query `?month=2026-10` and then `?month=2026-11`
- **Then** `cardPayments` is 0 in October and 100.000 in November

### CA-RF20-08 — The totals do not depend on the category or the payment method

- **Given** transactions of different categories and methods (cash, debit, transfer) and card payments and debt payments without a category
- **When** they query the report
- **Then** all of them count in their totals

### CA-RF20-09 — Full precision, no rounding

- **Given** regular expenses of $100,10 and $200,20 in October
- **When** they query the report
- **Then** `expenses` is 300,30 (with the precision of the sum, without rounding to the peso; RNF-11)

### CA-RF20-10 — Period without transactions

- **Given** a user without transactions in the queried period, even if they have them in other months or have none at all
- **When** they query the report
- **Then** it responds 200 with all the totals at `0` and not an error (CU-07, flow 3a)

### CA-RF20-11 — Changes are reflected at query time

- **Given** a single expense of $45.000 in October, and the report queried with `expenses` at 45.000
- **When** the user, in this order, creates another expense of $5.000, edits the first one to $40.000 and deletes the second, and queries the report after each step
- **Then** `expenses` is 50.000, then 45.000 and finally 40.000, with no stored data that goes stale

### CA-RF20-12 — Stable shape of the response

- **Given** any valid query
- **When** it responds 200
- **Then** the body has exactly the properties `from`, `to`, `income`, `expenses`, `cardPayments`, `debtPayments`, `borrowedMoney`, `balance` and `availableMoney`; the dates are `YYYY-MM-DD` strings and the totals are numbers (the frontend Adapter depends on this shape)

> Modified by 6.1.2 (D1, 2026-11-27): `availableMoney` is added.

---

## Package 3.1.2 — Aggregation by category (TDD)

Covers RF-18 (the "by category" half: distribution of spending in a pie chart) and reuses the period selection of RF-13 and RF-14. Planned service: `ReportsService` (new aggregation-by-category method). Rules of ADR-014 (CLAUDE.md §5: "Spending by category") and RNF-11 (full precision, rounding belongs to the frontend).

### Proposed contract (to be approved)

The Specification and the Design Document do not fix the endpoint, so the tests will be written against this contract. If you change it, the criteria change.

- `GET /reports/categories`, protected with the session.
- Query parameters: the same as `GET /reports/period` (`month`, or the `from` + `to` pair, or neither = current month), with the same validations and the same error messages.
- Response 200:
  `{ from, to, total, categories: [{ categoryId, name, total, percentage }] }`
  - `from` and `to`: the effective period, `YYYY-MM-DD`.
  - `total`: the own spending of the period, the sum of the `EXPENSE` transactions with `flowType` `REGULAR`.
  - `categories`: one entry for each category with spending in the period (those that add up to 0 do not appear), sorted by `total` from highest to lowest and, in a tie, by `name` from A to Z.
  - Each entry: `categoryId` (text), current `name` of the category, `total` of that category and `percentage` = category `total` ÷ `total` × 100, with full precision (no rounding).
  - Without spending in the period: `total` 0 and `categories` empty.
- Not counted: income of any kind, the `CARD_PAYMENT` or the `DEBT_PAYMENT` (ADR-014: they are excluded so as not to count twice what was already spent).
- It is calculated at query time, like the period summary.

### Decisions I need from you before writing the tests

> Pending decision (1): **payment method.** RF-18 asks for the distribution "by category and by payment method", but the WBS titles this package only "aggregation by category". I propose that the distribution by payment method be a separate package (and that it depend on the cards module, because card purchases are `CREDIT_CARD`). These criteria do not cover it. If you prefer it in this package, I add it as a second endpoint or as one more array in the same response.

> Pending decision (2): **card purchases.** ADR-014 says that the `creditpurchases` purchases count by their category in the month of the purchase. That collection arrives with module 5, so for now this endpoint only adds up transactions, and then `total` equals the `expenses` of the period summary (CA-RF18-08). When the cards module exists, the criteria for that source are added (and CA-RF18-08 stops holding as is: `total` will also include card purchases). Tell me if you prefer it another way.

> Pending decision (3): **spending with a category that can no longer be found.** Deleting a category reassigns its transactions to "Otros" (RF-12), so it should not happen. If it happens (inconsistent data), I propose not losing the spending: it appears in an entry with `categoryId` `null` and `name` `Sin categoría`, so the sum of the entries is always the `total`. The alternative is to omit it (and the `total` would no longer add up).

> Pending decision (4): **expenses only.** RF-18 talks about the distribution of spending. Income by category is not requested, and I do not include it (YAGNI).

> Pending decision (5): the time zone of the "current month" follows decision (4) of package 3.1.1 (today it is taken in UTC).

---

## RF-13 and RF-14 — Period of the report by category

### CA-RF13-03 — Without parameters the current month is used

- **Given** that today is October 15, 2026 and the user has expenses from October 1 to 31 and from the previous month
- **When** they query `GET /reports/categories` without parameters
- **Then** it responds 200 with `from` `2026-10-01` and `to` `2026-10-31`, and only the October expenses count

### CA-RF14-16 — A specific month, with its edges included and the neighbors not

- **Given** expenses of $1.000 in the same category on August 31, September 1, September 30 and October 1, 2026
- **When** they query `?month=2026-09`
- **Then** it responds with `from` `2026-09-01` and `to` `2026-09-30`, `total` 2.000, and counts only those of September 1 and 30

### CA-RF14-17 — A range with `from` and `to`, both included

- **Given** expenses of $1.000 in the same category on October 9, 10, 15, 20 and 21, 2026
- **When** they query `?from=2026-10-10&to=2026-10-20`
- **Then** `total` is 3.000 and it counts those of the 10th, 15th and 20th; and with `from` equal to `to` (`2026-10-15`) it counts only the one of the 15th

### CA-RF14-18 — The same validations and the same messages as the period summary

- **Given** a query with `from` later than `to`, an invalid `month` (`2026-13`), a `from` with a day that does not exist (`2026-02-30`), only `from` or only `to`, or `month` together with `from` or `to`
- **When** it is sent
- **Then** it responds 400 with the same message that `GET /reports/period` gives for that case (CA-RF14-09 to CA-RF14-13), and does not query the database

### CA-RF14-19 — Without a valid session

- **Given** a query without a session or with an invalid session
- **When** it is sent
- **Then** it responds 401

---

## RF-18 — Distribution of spending by category

All the cases use `?month=2026-10`, unless stated otherwise.

### CA-RF18-01 — Total and percentage by category

- **Given** regular expenses in October 2026 of $600.000 in Alimentación, $300.000 in Transporte and $100.000 in Hogar
- **When** they query the report by category
- **Then** it responds 200 with `total` 1.000.000 and three entries: Alimentación with `total` 600.000 and `percentage` 60, Transporte with 300.000 and 30, and Hogar with 100.000 and 10; each with its `categoryId` and its `name`

### CA-RF18-02 — Several expenses of the same category are added up

- **Given** regular expenses of $45.000, $80.000 and $1.254.700 in Alimentación, and one of $20.000 in Salud
- **When** they query the report
- **Then** there is a single Alimentación entry with `total` 1.379.700 and one for Salud with 20.000

### CA-RF18-03 — Order: highest to lowest and, in a tie, by name

- **Given** expenses of $100.000 in Salud and in Hogar, $500.000 in Transporte and $50.000 in Alimentación
- **When** they query the report
- **Then** the entries come out in this order: Transporte, Hogar, Salud, Alimentación

### CA-RF18-04 — A single category is 100 %

- **Given** regular expenses only in Transporte, for $80.000
- **When** they query the report
- **Then** there is one entry with `total` 80.000 and `percentage` 100

### CA-RF18-05 — Categories without spending in the period do not appear

- **Given** a user with a personal category "Mascotas" and the general ones, and expenses in October only in Hogar; and in September an expense in Mascotas
- **When** they query `?month=2026-10`
- **Then** `categories` has only the Hogar entry

### CA-RF18-06 — Custom and general categories count the same

- **Given** expenses in the general category Alimentación and in the user's personal category "Mascotas"
- **When** they query the report
- **Then** both appear, each with its `categoryId` and its `name`

### CA-RF18-07 — Only own spending counts

- **Given** in October: a regular expense of $50.000 in Hogar, a regular income of $3.000.000, a `BORROWED_MONEY` (loan) of $1.000.000, a `CARD_PAYMENT` of $119.802,13 and a `DEBT_PAYMENT` of $200.000
- **When** they query the report
- **Then** `total` is 50.000 and the only entry is Hogar with 50.000 (income, money received, the card payment and the debt payment do not count: ADR-014)

### CA-RF18-08 — The total matches the summary's expenses and the sum of the entries

- **Given** expenses in several categories and the other transactions of the previous case
- **When** they query the report by category and the `GET /reports/period` summary of the same period
- **Then** `total` equals the summary's `expenses` and the sum of the `total` of the entries

> Modified by 3.1.5 (approved): with card purchases in the month this criterion changes; the text «CA-RF18-08 (modified)» of the package 3.1.5 section applies. Without purchases it remains true as is.

### CA-RF18-09 — Full precision, no rounding

- **Given** expenses of $100,10 and $200,20 in Alimentación; and, in another case, expenses of $100.000 in each of three categories
- **When** they query the report
- **Then** the Alimentación `total` is 300,30 (with the precision of the sum); and with the three equal categories, each `percentage` is 33,333… (without rounding) and the three add up to 100 (RNF-11)

### CA-RF18-10 — The name is the category's current one

- **Given** an expense in the personal category "Mascotas", and the report queried
- **When** the user renames the category to "Animales" and queries again
- **Then** the entry is called "Animales" and keeps the same `categoryId`

### CA-RF18-11 — An expense whose category cannot be found is not lost

- **Given** a regular expense of $30.000 whose `categoryId` matches no category, and another of $70.000 in Hogar
- **When** they query the report
- **Then** `total` is 100.000 and there is an entry with `categoryId` `null`, `name` `Sin categoría` and `total` 30.000, in addition to the Hogar one

> Pending decision: it depends on decision (3) above.

### CA-RF18-12 — A period without expenses is an empty report, not an error

- **Given** a user without expenses in the period (with other transactions, or with none), even if they have expenses in other months
- **When** they query the report
- **Then** it responds 200 with `total` 0 and `categories` `[]` (without dividing by zero)

### CA-RF18-13 — Only the session user's data counts

- **Given** expenses of another user in the same period and personal categories of that other user
- **When** the user queries their report
- **Then** `total` and the entries include nothing from the other user

### CA-RF18-14 — Changes are reflected at query time

- **Given** a single expense of $45.000 in Hogar in October, and the report queried with Hogar at 45.000
- **When** the user, in this order, creates an expense of $5.000 in Salud, changes the first one to the Transporte category and deletes the Salud one, and queries after each step
- **Then** the report shows: Hogar 45.000 and Salud 5.000; then Transporte 45.000 and Salud 5.000; and finally only Transporte 45.000, with no stored data that goes stale

### CA-RF18-15 — Stable shape of the response

- **Given** any valid query
- **When** it responds 200
- **Then** the body has exactly the properties `from`, `to`, `total` and `categories`; each entry has exactly `categoryId`, `name`, `total` and `percentage`; the dates are `YYYY-MM-DD` strings, `categoryId` is text (or `null`) and the totals and percentages are numbers (the frontend Adapter depends on this shape)

---

## Package 3.1.5 — Card purchases in the spending by category (TDD)

Status: **Approved** by the developer, with decisions F1, F2, F3 and F4 on option (R) (provisional package requested by the developer; the WBS does not number it).

Closes decision (2) of package 3.1.2 and decision E1 of `criteria/04-recommendations.md`: ADR-014 says that «card purchases (`creditpurchases`) count by their category in the month of purchase; `CARD_PAYMENT` and `DEBT_PAYMENT` are excluded so as not to count twice». Today `GET /reports/categories` and `GET /reports/comparison?type=category` only add up regular expenses from `transactions`. `GET /savings/recommendations` takes the spending by category from `GET /reports/categories` (E1), so it inherits the change (criteria CA-RF46-64 to 75 in `criteria/04-recommendations.md`).

### What changes and what does not

- **Changes:** the spending by category of a month = regular expenses from `transactions` **plus** the `PURCHASE` purchases from `creditpurchases` of that month, each one by its full `value`, in its `categoryId` and in the month of its `date`. It applies to `GET /reports/categories`, to `GET /reports/comparison?type=category` and, by inheritance, to `GET /savings/recommendations`.
- **Does not change (regression, tested):** `GET /reports/period` (income, expenses, cardPayments, debtPayments, borrowedMoney, balance, availableMoney), `GET /reports/comparison` with `type=balance` and `type=income-expenses`, `GET /reports/trend` and `GET /savings/progress`. A purchase is not a transaction: it does not affect the balance on the day of the purchase, the card payment does (ADR-014).
- **Out of scope:** the distribution by payment method (it remains a separate package, decision (1) of 3.1.2), the installment or the interest of the purchase as spending, and any new field in the responses (decision F3).
- **The amount is the full value.** A purchase of $1.254.700 in 12 installments at 29,21 % E.A. (installment $119.802,13) adds $1.254.700 in its category, in the month of its `date`: it does not add the installment or the interest, and it is not spread by month of each installment or by `firstPayment`.
- **Cash advances (`type` `CASH_ADVANCE`) do not count:** they are money received, not spending (ADR-014). A cash advance is stored with the general fallback expense category (see `criteria/05-cards.md`), so it must be excluded by its `type`, not by the category.

### Decisions I need from you before writing the tests

> Decision F1 — **month that only has card purchases in the comparison.** Today `periods` lists only the months with at least one transaction, and CA-RF16-07 says that the three types return the same months. With purchases, a purchase-only month has spending by category but no transaction. **Options:** (R) for `type=category`, a month with at least one `PURCHASE` purchase counts as a "month with transactions" (it appears with its `total` and its `categories`, and enters the effective range of open `from`/`to` and the 120-month cap); for `balance` and `income-expenses` the list does not change (there are no transactions, so that month does not appear, and the balance is still cash flow). CA-RF16-07 now says "the same months, except for the months with only purchases in `type=category`". (B) the purchase-only month counts in the three types: it would appear with `balance` 0 or `income` 0 and `expenses` 0; it changes the contract of `balance` and `income-expenses` and the list of months is again common to the three types. (C) it counts in none: the card spending of that month does not appear in the comparison and the comparison contradicts `GET /reports/categories?month=<month>`. The criteria below follow (R). It affects CA-RF15-17 to 19, CA-RF16-10 and 11, and modifies CA-RF16-07.

> Decision F2 — **`GET /reports/period` and the match with `expenses`.** CA-RF18-08 says that the `total` by category equals the summary's `expenses`; with purchases it no longer holds. **Options:** (R) the summary is not touched: no field is added (neither `comprasTarjeta` nor anything similar); the `total` by category becomes `expenses` + the value of the month's `PURCHASE` purchases (calculated from the purchases themselves), and the summary keeps its 9 fields and its meaning. (B) add a field to the summary (for example `comprasTarjeta`: sum of the period's purchases) so that the frontend can explain the difference; it widens the contract of `GET /reports/period`, on which the Adapter depends, and forces a change in CA-RF20-12 (stable shape). The criteria follow (R). It affects CA-RF18-08 (modified), CA-RF20-13 (regression) and CA-RF20-12 (no change).

> Decision F3 — **contract of the responses.** **Options:** (R) no response receives new fields: `GET /reports/categories`, `GET /reports/comparison` and `GET /savings/recommendations` keep exactly the properties of CA-RF18-15, CA-RF16-08 and CA-RF46-32; only the figures change. A category's entry does not distinguish which part came from card purchases. (B) add a breakdown to each category entry (for example `conTarjeta`); it is more informative, but it widens the contract in three endpoints and in the frontend Adapter, and it must be decided what it includes (gross purchases, without cash advances). The criteria follow (R). It affects CA-RF18-31, CA-RF16-18 and CA-RF46-32 (the latter without change).

> Decision F4 — **months of the trend.** That a month with only purchases does not appear in `GET /reports/comparison?type=balance` or in `GET /reports/trend` (nor extend its default range) is a consequence of F1 (R) and of the balance being cash flow. It is not a new decision, but it is noted because the frontend will see months with spending by category that do not appear in the balance series. If you prefer the opposite, it is option (B) of F1 and CA-RF19 is reopened.

### New criteria

All the purchase cases use the user's card «Visa» with `appliedEffectiveAnnualRate` 0,2921 and `installments` 12, unless they say otherwise; the amount that counts is always `value`. "Categories" are the general system ones (Hogar, Alimentación, Transporte, Salud, «Otros egresos» as fallback) and the user's personal ones. The cases use `?month=2026-10`, unless stated otherwise.

#### RF-18 — `GET /reports/categories` with purchases

##### CA-RF18-16 — A purchase adds to its category with its full value

- **Given** a `PURCHASE` purchase of Hogar of $1.254.700 in 12 installments at 29,21 % E.A. (installment $119.802,13) with `date` October 10, 2026 and `firstPayment` `2026-11`, and no other transaction
- **When** they query the report by category
- **Then** it responds 200 with `total` 1.254.700 and a single entry, Hogar, with `total` 1.254.700 and `percentage` 100; the installment of 119.802,13 or the interest does not appear

##### CA-RF18-17 — Direct spending and purchases of the same category are a single entry

- **Given** regular expenses of Alimentación of $45.000 and $80.000, a purchase of Alimentación of $75.000 and a regular expense of Transporte of $50.000, all in October 2026
- **When** they query the report
- **Then** `total` is 250.000 and there is a single Alimentación entry with `total` 200.000 (`percentage` 80) and one for Transporte with 50.000 (20); there are not two Alimentación entries

##### CA-RF18-18 — The order and the percentages consider both sources

- **Given** a regular expense of Hogar of $100.000, a purchase of Salud of $300.000 and a purchase of Transporte of $100.000
- **When** they query the report
- **Then** `total` is 500.000 and the entries come out in this order: Salud (300.000, 60), Hogar (100.000, 20) and Transporte (100.000, 20): highest `total` first and, in a tie, by `name` from A to Z, also when the category only has purchases

##### CA-RF18-19 — Several purchases, from several cards, are added up

- **Given** three purchases of Alimentación in October 2026: $40.000 and $60.000 with the card «Visa» and $100.000 with another card of the user
- **When** they query the report
- **Then** there is a single Alimentación entry with `total` 200.000

##### CA-RF18-20 — A month with only purchases responds with them

- **Given** a user without any transaction, with a purchase of Hogar of $300.000 and another of Salud of $100.000 in October 2026
- **When** they query the report
- **Then** it responds 200 with `total` 400.000 and the entries Hogar (300.000, 75) and Salud (100.000, 25); it neither responds empty nor gives an error

##### CA-RF18-21 — Cash advances do not count

- **Given** in October 2026 a cash advance of $500.000 (with its `BORROWED_MONEY` transaction and its `CASH_ADVANCE` purchase in the fallback category «Otros egresos») and a `PURCHASE` purchase of Hogar of $80.000
- **When** they query the report
- **Then** `total` is 80.000 and the only entry is Hogar («Otros egresos» with 500.000 does not appear: ADR-014, a cash advance is money received, not spending); and with the cash advance as the only transaction, `total` is 0 and `categories` is `[]`

##### CA-RF18-22 — The card payment and the debt payment still do not count, without counting twice

- **Given** a purchase of Hogar of $1.254.700 in October 2026 and, in the same month, a `CARD_PAYMENT` of $119.802,13, a `DEBT_PAYMENT` of $200.000, a regular income of $3.000.000 and a `BORROWED_MONEY` of $1.000.000
- **When** they query the October report and the November one (with a `CARD_PAYMENT` of $119.802,13 on November 5)
- **Then** October responds `total` 1.254.700 with the Hogar entry 1.254.700 (the payment, the debt payment, the income and the loan do not add) and November responds `total` 0 and `categories` `[]` (the installment paid in November is not spending by category: the purchase already counted in full in October)

##### CA-RF18-23 — The purchase counts in the month of its `date`, not in that of `firstPayment`

- **Given** a purchase of Hogar of $1.200.000 in 12 installments with `date` November 10, 2026 and `firstPayment` `2026-12`
- **When** they query the months `2026-10`, `2026-11`, `2026-12` and `2027-01`
- **Then** only `2026-11` brings spending (Hogar 1.200.000); the other three respond `total` 0 and `categories` `[]` (it is not spread by installment or by the month of the first payment)

##### CA-RF18-24 — A purchase whose category cannot be found is not lost

- **Given** a purchase of $30.000 whose `categoryId` matches no category and a regular expense of $70.000 in Hogar
- **When** they query the report
- **Then** `total` is 100.000 and there is an entry with `categoryId` `null`, `name` `Sin categoría` and `total` 30.000, in addition to the Hogar one (same as CA-RF18-11)

##### CA-RF18-25 — Spending without a category from both sources is a single entry

- **Given** a purchase of $20.000 and a regular expense of $10.000, each with a different category that cannot be found
- **When** they query the report
- **Then** there is a single `Sin categoría` entry with `total` 30.000 and general `total` 30.000

##### CA-RF18-26 — Another user's purchases do not count

- **Given** purchases of another user in the same month, in general categories (Hogar) and in personal categories of that other user, and an own purchase of Hogar of $50.000
- **When** the user queries their report
- **Then** `total` is 50.000 and the only entry is Hogar with 50.000; nothing from the other user's personal category

##### CA-RF18-27 — The month's edges with purchases

- **Given** purchases of $1.000 in Hogar on August 31, September 1, September 30 and October 1, 2026
- **When** they query `?month=2026-09`
- **Then** `from` is `2026-09-01`, `to` is `2026-09-30` and `total` is 2.000 (only those of September 1 and 30 count); and, with purchases of $1.000 on February 29 and March 1, 2028, `?month=2028-02` has `to` `2028-02-29` and `total` 1.000

##### CA-RF18-28 — A `from`/`to` range with purchases, both ends included

- **Given** purchases of $1.000 in Hogar on October 9, 10, 15, 20 and 21, 2026, and a regular expense of $1.000 on October 20
- **When** they query `?from=2026-10-10&to=2026-10-20`
- **Then** `total` is 4.000 (purchases of the 10th, 15th and 20th plus the expense of the 20th) and with `from` equal to `to` (`2026-10-15`) it counts only the one of the 15th

##### CA-RF13-13 — The default current month, with purchases, follows the time zone

- **Given** that in UTC it is November 1, 2026, 01:00 (in Bogotá it is October 31, 8:00 p.m.) and the user has a purchase of Hogar of $10.000 on October 20 and another of $20.000 on November 5
- **When** they query without `month` or range, with `X-Time-Zone: America/Bogota`, and then without the header
- **Then** with the header `from` is `2026-10-01` and `total` 10.000; without it (UTC) `from` is `2026-11-01` and `total` 20.000, as in CA-RF13-04 and CA-RF13-05 with transactions

##### CA-RF18-29 — Full precision with both sources

- **Given** a regular expense of Alimentación of $100,10 and a purchase of Alimentación of $200,20; and, in another case, $100.000 in each of three categories (one by purchase, one by expense and one with a purchase and an expense of $50.000)
- **When** they query the report
- **Then** Alimentación has `total` 300,30 (without rounding) and, in the second case, each `percentage` is 33,333… and the three add up to 100 (RNF-11)

##### CA-RF18-30 — Changes in purchases are reflected at query time

- **Given** a purchase of Hogar of $45.000 in October and the report queried with Hogar at 45.000
- **When** the user, in this order, registers a purchase of Salud of $5.000, changes the first one to the Transporte category, changes the value of the second one to $8.000 and deletes the Salud one (with `POST`, `PATCH` and `DELETE` of `/cards/:cardId/purchases`), and queries after each step
- **Then** the report shows: Hogar 45.000 and Salud 5.000; Transporte 45.000 and Salud 5.000; Transporte 45.000 and Salud 8.000; and finally only Transporte 45.000, with no stored data that goes stale

##### CA-RF18-31 — Stable shape of the response

- **Given** a query with purchases and transactions in the month
- **When** it responds 200
- **Then** the body has exactly `from`, `to`, `total` and `categories`, and each entry exactly `categoryId`, `name`, `total` and `percentage`, same as CA-RF18-15; neither `cardId`, `purchaseId`, `type` nor any field that distinguishes the source appears (decision F3)

##### CA-RF18-08 (modified) — The total is the sum of the entries and is `expenses` plus the month's purchases

> Approved change of a criterion: it replaces the text of CA-RF18-08.

- **Given** expenses in several categories and the other transactions of case CA-RF18-07, with and without `PURCHASE` purchases in the month (and a cash advance, which does not count)
- **When** they query the report by category and the `GET /reports/period` summary of the same period
- **Then** `total` equals the sum of the `total` of the entries and the summary's `expenses` **plus** the sum of the `value` of the month's `PURCHASE` purchases; without purchases that term is 0 and `total` is still equal to `expenses`; the summary does not include the purchases (decision F2)

> Changes in the existing tests: the CA-RF18-08 test in `src/reports/reports-categories.integration.spec.ts` has no purchases, so it still holds without changes; a new test with purchases (and a cash advance) that verifies the new equality must be **added**. The approved test is not rewritten.

#### RF-16 and RF-15 — `GET /reports/comparison` with purchases

The cases use the base data of `criteria/03-reports-comparison-trend.md` unless stated otherwise; the purchases that are added belong to the card «Visa».

##### CA-RF16-09 — `type=category` includes each month's purchases

- **Given** the base data and a purchase of Alimentación of $100.000 with `date` September 12, 2026, one of Hogar of $1.254.700 on October 20, 2026 and a cash advance of $500.000 on July 3, 2026 (with its `BORROWED_MONEY` transaction)
- **When** they query `?type=category`
- **Then** `2026-07` stays with `total` 1.000.000 and Hogar 1.000.000 (the cash advance does not count); `2026-09` becomes `total` 1.000.000 with Alimentación 700.000 (70), Transporte 300.000 (30); and `2026-10` becomes `total` 2.509.400 with Alimentación 1.254.700 (50) and Hogar 1.254.700 (50), in that order (tie: by name)

##### CA-RF16-10 — Each month's figures match `GET /reports/categories` of the month

- **Given** the data of the previous case
- **When** they query `?type=category` and then `GET /reports/categories?month=<month>` for each month
- **Then** the `total` and the entries (`categoryId`, `name`, `total`, `percentage`, in the same order) of each month are equal (like CA-RF15-13, now with purchases)

##### CA-RF15-17 — A month that only has purchases counts as a month with transactions in `type=category`

> It depends on decision F1 (R).

- **Given** the base data and, in addition, a purchase of Hogar of $200.000 on August 15, 2026 (August has no transactions)
- **When** they query `?type=category`
- **Then** `periods` has four elements, in this order: `2026-07`, `2026-08` (with `total` 200.000 and Hogar 200.000, `percentage` 100), `2026-09` and `2026-10`; `from` `2026-07` and `to` `2026-10`

##### CA-RF15-18 — Open ends include the months with only purchases

- **Given** the base data and a purchase of Hogar of $200.000 on June 15, 2026 and another of $300.000 on December 10, 2026 (months without transactions)
- **When** they query `?type=category`, and separately `?type=category&from=2026-09`
- **Then** the first responds `from` `2026-06` and `to` `2026-12`, with the five months with transactions (`2026-06`, `2026-07`, `2026-09`, `2026-10`, `2026-12`); the second responds `from` `2026-09` and `to` `2026-12` with `2026-09`, `2026-10` and `2026-12`

##### CA-RF15-19 — A user with only purchases: `category` lists them, the other types remain empty

- **Given** a user without any transaction and with a purchase of Hogar of $300.000 on October 10, 2026
- **When** they query the comparison without a range with `type=category`, `type=balance` and `type=income-expenses`
- **Then** `category` responds `from` and `to` `2026-10` and `periods` with that month (total 300.000, Hogar 100 %); `balance` and `income-expenses` respond `periods` `[]`, `from` `null` and `to` `null` (there are no transactions: F1)

##### CA-RF16-11 — An explicit range with purchase-only months

- **Given** a purchase of Hogar of $200.000 on August 15, 2026 (a month without transactions) and the base data
- **When** they query `?type=category&from=2026-08&to=2026-08`, and then `?type=category&from=2026-10&to=2026-10`
- **Then** the first responds a single period, `2026-08` (total 200.000); the second does not include August (only `2026-10`)

##### CA-RF15-20 — The 120-month cap considers the purchase-only months

- **Given** a purchase of Hogar of $1.000 on January 15, 2016 (a month without transactions) and the base data (first month with transactions `2026-07`)
- **When** they query `?type=category` without a range, and then `?type=balance` without a range
- **Then** the first responds 400 with a message that says that the range cannot span more than 120 months (from `2016-01` to `2026-10` there are 130 months); the second responds 200 with `2026-07` to `2026-10` (the purchase does not count in `balance`)

##### CA-RF16-12 — A month whose only transaction is a cash advance appears empty

- **Given** a month (`2026-11`) whose only transaction is a cash advance of $500.000 (its `BORROWED_MONEY` transaction and its `CASH_ADVANCE` purchase), and another month with a regular income
- **When** they query `?type=category`
- **Then** `2026-11` appears (through its transaction) with `total` 0 and `categories` `[]`, without the fallback category (like CA-RF16-04)

##### CA-RF16-13 — Another user's purchases do not create months or figures

- **Given** purchases of another user in the same months and in `2026-05` (a month in which user A has nothing), in general categories and personal categories of that other user
- **When** user A queries `?type=category`
- **Then** the figures include nothing from those purchases and `2026-05` does not appear

##### CA-RF16-14 — A purchase with a category that cannot be found goes to «Sin categoría» in the comparison

- **Given** a purchase of $30.000 whose `categoryId` matches no category and an expense of $70.000 in Hogar, in the same month
- **When** they query `?type=category`
- **Then** that month has `total` 100.000 and a `Sin categoría` entry with 30.000 (like CA-RF16-05)

##### CA-RF16-15 — The months are separated by calendar day also with purchases

- **Given** purchases of $1.000 in Hogar on August 31 and September 1, 2026, February 29 and March 1, 2028, and December 31, 2026 and January 1, 2027 (without transactions in those months)
- **When** they query `?type=category`
- **Then** each day falls in its month (`2026-08`, `2026-09`, `2026-12`, `2027-01`, `2028-02`, `2028-03`), with `total` 1.000 each

##### CA-RF16-16 — Changes in purchases are reflected at query time

- **Given** the base data and the `type=category` comparison queried
- **When** the user registers a purchase of Hogar of $200.000 on November 15, 2026 (a month without transactions), changes it to October 15 and then deletes it, and queries after each step
- **Then** `2026-11` appears (with `to` `2026-11`); then it disappears and `2026-10` adds 200.000 in Hogar; and finally everything goes back to the base data

##### CA-RF16-07 (modified) — Changing the type does not change the compared months, except the purchase-only months

> Approved change of a criterion: it adds the exception of decision F1 (R). Its approved test does not change (the base data has no purchases); the verification with purchases is a new test.

- **Given** the base data, with and without months that only have purchases
- **When** they query the three types with the same range
- **Then** `balance` and `income-expenses` always return the same `periods`, `from` and `to`; `category` returns the same ones and, in addition, the months that only have purchases

##### CA-RF16-17 — `balance` and `income-expenses` do not change with purchases present (regression)

- **Given** the base data plus purchases of $1.254.700 on October 20 and of $100.000 on September 12, and one of $200.000 on August 15, 2026
- **When** they query `?type=balance` and `?type=income-expenses`
- **Then** they respond exactly what CA-RF16-01 and CA-RF16-02 say (balance 2.000.000, 1.780.197,87 and 1.245.300; income 3.000.000, 3.000.000 and 2.500.000; expenses 1.000.000, 900.000 and 1.254.700), without the month `2026-08` and with `from` `2026-07` and `to` `2026-10`

##### CA-RF16-18 — Stable shape of the comparison

- **Given** any valid query with purchases
- **When** it responds 200
- **Then** the response has exactly the properties of CA-RF16-08, and each `category` element has exactly `period`, `total` and `categories` (each entry with `categoryId`, `name`, `total` and `percentage`); no new field (decision F3)

#### RF-19 and RF-20 — Regression: the trend and the period summary do not change

##### CA-RF19-18 — The trend does not change with purchases present

- **Given** the base data plus purchases of $1.254.700 on October 20, of $200.000 on August 15 and of $300.000 on December 10, 2026
- **When** they query `GET /reports/trend` without a range and with `from=2026-05&to=2026-11`
- **Then** it responds what CA-RF19-01 says (four points from `2026-07` to `2026-10`, with `2026-08` at 0, and `to` `2026-10`: the December purchase does not extend the series) and what CA-RF19-05 says (seven points, with 0 in August: the August purchase does not change its balance)

##### CA-RF20-13 — The period summary does not change with purchases present

> It depends on decision F2 (R).

- **Given** a regular income of $3.000.000 and a regular expense of $50.000 in October 2026, a purchase of Hogar of $1.254.700 on October 20 and, on November 5, a `CARD_PAYMENT` of $119.802,13
- **When** they query `GET /reports/period?month=2026-10` and `?month=2026-11`
- **Then** October responds `income` 3.000.000, `expenses` 50.000, `cardPayments` 0, `debtPayments` 0, `borrowedMoney` 0, `balance` 2.950.000 and `availableMoney` 2.950.000 (the purchase does not affect the balance on the day of the purchase) and November responds `cardPayments` 119.802,13 and `balance` −119.802,13 (the card payment affects it); both with exactly the nine properties of CA-RF20-12

#### Swagger documentation

The new test `src/reports/reports-swagger.spec.ts` (model: `src/savings/recommendations-swagger.spec.ts`) reviews the generated OpenAPI document, ignoring case and accents. `src/common/swagger.spec.ts` still requires a tag, summary, detailed description, error responses and `description` + `example` in every property of the DTOs of those endpoints.

##### CA-RF18-32 — The description of `GET /reports/categories` explains card purchases

- **Given** the generated OpenAPI documentation
- **When** `GET /reports/categories` is reviewed
- **Then** the description says that the spending by category includes credit card purchases by their full value (not the installment) in the month of their date, that cash advances do not count (they are money received), that card payments and debt payments do not count (ADR-014) and that, therefore, the `total` is no longer equal to the `expenses` of `GET /reports/period`; and the `description` of `total` and of `categories` in the response DTO mentions card purchases

##### CA-RF16-19 — The description of `GET /reports/comparison` explains the `category` type with purchases

- **Given** the generated OpenAPI documentation
- **When** `GET /reports/comparison` is reviewed
- **Then** the description says that `type=category` includes card purchases (not cash advances), that a month with only purchases appears only in `type=category` and that `balance` and `income-expenses` do not include them (cash flow rule); and the description of `categories` and `total` of the comparison DTO mentions it

##### CA-RF18-33 — The `reports` tag and the general description reflect it

- **Given** the generated OpenAPI documentation
- **When** the description of the `reports` tag (in `src/common/swagger.ts`) and the general description of the API are reviewed
- **Then** the one of `reports` says that the distribution by category and the `category` comparison include card purchases (not cash advances) and stops saying that it only counts regular expenses; and the general description (section of rules for the client) says that the spending by category adds up card purchases while the balance does not count them until the card payment

---

## Summary of changes over what was already approved (package 3.1.5)

- **Modified criteria (approved):** CA-RF18-08 (total = sum of the entries = `expenses` + the month's `PURCHASE` purchases), CA-RF16-07 (exception for the months with only purchases in `type=category`). In `criteria/04-recommendations.md`: CA-RF46-57 no longer holds (the card purchase now counts; see CA-RF46-64), the note of CA-RF46-47, the text of decision E1 and CA-RF46-61 (the description mentions card purchases).
- **Criteria with no change of text:** CA-RF18-07 (still true: only transactions), CA-RF20-12 (shape of the summary, decision F2 (R)), CA-RF15-13, CA-RF15-12 and CA-RF16-04/05 (they hold without purchases).
- **Existing tests that change:** `src/savings/recommendations-categories.integration.spec.ts`, the CA-RF46-57 test (today it asserts the opposite); `src/savings/recommendations-swagger.spec.ts` (new text required in the description). Those of `reportes-categories.integration.spec.ts` (CA-RF18-08 included) and `reportes-comparacion.integration.spec.ts` (CA-RF16-07 included) still hold without changes: their data has no purchases. Any change to an approved test needs the developer's approval.
