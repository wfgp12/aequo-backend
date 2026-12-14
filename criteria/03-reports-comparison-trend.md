# Acceptance criteria — 3 Reports: comparison between periods and trend

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, fields, enumerations, codes, the `X-Time-Zone` header and class and method names. The validation `message` values remain in Spanish and start with the field name in English (`from no puede ser posterior a to`); so do the recommendation texts and the system category names. The values of the comparison `type` parameter keep the lowercase style (`balance`, `income-expenses`, `category`).

Status: Approved (2026-11-11). The implementation and the tests go in two packages: 3.1.3 (trend, RF-19) was merged (PR #40) and this is 3.1.4 (comparison, RF-15 and RF-16).

Covers RF-15 (compare across all the periods with transactions), RF-16 (choose the data type of the comparison) and RF-19 (month-by-month balance trend). Planned service: `ReportsService.comparePeriods(type)` and `ReportsService.getTrend(rango)` (CLAUDE.md §4). Rules of ADR-014 and RNF-11 (full precision; rounding belongs to the frontend). It will be consumed by 3.2.4 (trend chart) and 3.3.1 (dashboard with comparisons).

What already exists is reused: each month's totals are **the same** as those of `GET /reports/period` and `GET /reports/categories` for that month (the match is required, so as not to duplicate or contradict rules). A «month» is the calendar month of the stored day (dates are stored at midnight UTC of the chosen day, so there is no time zone shift).

## Proposed contract (to be approved)

The RF and the Design Document do not fix the endpoints; the tests will be written against this contract. Both routes require a session (`Authorization: Bearer`) and only see the data of the token's user. They are read-only (without `@Idempotente()`).

**Period parameters (on both routes, optional and independent):** `from` and `to` in `YYYY-MM` format (month, both included). Without `from` it starts at the user's first month with transactions; without `to` it ends at the last month with transactions. `month` and any other unknown parameter are not accepted (400). Maximum range of 120 months.

**`GET /reports/comparison?type=balance|income-expenses|category[&from=YYYY-MM][&to=YYYY-MM]`** — `type` is required. It responds `200`:

```json
{
  "type": "income-expenses",
  "from": "2026-07",
  "to": "2026-10",
  "periods": [
    { "period": "2026-07", "income": 3000000, "expenses": 1000000 },
    { "period": "2026-09", "income": 3000000, "expenses": 900000 }
  ]
}
```

- `periods`: **only the months with at least one transaction** (a transaction of any kind), from oldest to most recent. Months without transactions do not appear. The list of months is the same for the three types.
- By `type`, each element carries `period` and: `balance` (`balance`); `income` and `expenses` (`income-expenses`, with the meaning of `income` and `expenses` of `GET /reports/period`); or `total` and `categories` (`category`, with the same shape and the same order as `GET /reports/categories`: `categoryId`, `name`, `total`, `percentage`).
- `from` and `to`: the effective range (`YYYY-MM`): what was sent or, if omitted, the first/last month with transactions; `null` if omitted and the user has no transactions.

**`GET /reports/trend[?from=YYYY-MM][&to=YYYY-MM]`** — the month-by-month **balance** trend. It responds `200`:

```json
{
  "from": "2026-07",
  "to": "2026-10",
  "points": [
    { "period": "2026-07", "balance": 2000000 },
    { "period": "2026-08", "balance": 0 }
  ]
}
```

- `points`: **one point for each month of the range**, also the months without transactions (with `balance` 0), from oldest to most recent (for the frontend's timeline). If the range contains no transaction, `points` is `[]` (empty state).
- `balance` of each month = the `balance` of `GET /reports/period` for that month.

## Approved decisions (2026-11-11)

> Approved decision (1): **payment method (RF-16).** RF-16 lists it, but RF-18 (distribution of spending by payment method) was left as a separate package, and the real data depends on the cards module (card purchases are `CREDIT_CARD` and are not transactions; also a `CARD_PAYMENT` stores the method it was paid with, not that of the purchase). Proposal: `type=metodo-pago` **is left out** of this package and enters together with that of RF-18, sharing its aggregation. Meanwhile, the endpoint rejects the value like any unsupported type (CA-RF16-06). The frontend must be told that the 3.3.1 selector should show three types for now.

> Approved decision (2): **balance or savings (RF-19).** Proposal: the trend is only of the **balance**. The savings trend is already given by `GET /savings/cumulative` (real savings of each monthly goal, month by month, already implemented in 4.3.1), so it is not duplicated and a `medida` parameter is not added. Alternative: `medida=balance|ahorro` in `/reports/trend`.

> Approved decision (3): **routes and names.** `/reports/comparison` and `/reports/trend`, `type` with values `balance`, `income-expenses`, `category` (lowercase and exact) and the field names above. Changing them only changes the criteria.

> Approved decision (4): **months without transactions.** Proposal: the comparison omits them (RF-15: «the periods in which they have transactions»); the trend fills them with 0 (continuous timeline, «one point per month of the range»). A range without data in the trend returns `points: []` for the empty state.

> Approved decision (5): **open ends and «current month».** Proposal: `from`/`to` are independent and, if missing, they are taken from the first/last month with transactions; **the series is not extended to the current month**, so these endpoints do not need `X-Time-Zone` (it is neither used nor validated). Alternative: that without `to` the trend ends at the current month according to the zone (it would add trailing zeros).

> Approved decision (6): **range cap.** Proposal: 120 months (10 years) because of the filling of months in the trend; it also applies when the effective range (with open ends) exceeds it, and the message asks to send `from`. Alternative: no cap in the comparison.

> Approved decision (7): **cumulative balance.** Proposal: each point carries only the balance **of the month**, without a cumulative balance. If the front needs the cumulative line, a `cumulative` field is added (running sum; it must be decided whether it counts the months before `from`).

> Approved decision (8): **error messages.** It is proposed `desde debe tener el formato YYYY-MM con un mes del 01 al 12` (same for `to`), `desde no puede ser posterior a hasta`, `tipo debe ser uno de: balance, income-expenses, categoria` and `el rango no puede abarcar más de 120 meses`. The tests require that the message start with the parameter name (`from`, `to`, `type`, `el rango`) and, for the inverted range, the exact text of `GET /reports/period`.

## Base data of the examples

Unless a criterion says otherwise, user A with these transactions (dates within the month):

| Month | Transaction | Classification | Amount | Category |
|---|---|---|---|---|
| 2026-07 | Income | `REGULAR` | 3.000.000 | — |
| 2026-07 | Expense | `REGULAR` | 1.000.000 | Hogar |
| 2026-08 | (no transactions) | | | |
| 2026-09 | Income | `REGULAR` | 2.800.000 and 200.000 | — |
| 2026-09 | Expenses | `REGULAR` | 600.000 and 300.000 | Alimentación and Transporte |
| 2026-09 | Card payment | `CARD_PAYMENT` | 119.802,13 | — |
| 2026-09 | Debt payment | `DEBT_PAYMENT` | 200.000 | — |
| 2026-09 | Loan received | `BORROWED_MONEY` | 500.000 | — |
| 2026-10 | Income | `REGULAR` | 2.500.000 | — |
| 2026-10 | Expense | `REGULAR` | 1.254.700 | Alimentación |

Balance by month (ADR-014: `income − expenses − cardPayments − debtPayments`, the loan does not add): July 2.000.000; August 0; September 1.780.197,87 (3.000.000 − 900.000 − 119.802,13 − 200.000); October 1.245.300.

---

## RF-15 — Compare across all the periods with transactions

The cases use `type=balance` unless stated otherwise.

### CA-RF15-01 — Without parameters: all the months with transactions, from oldest to most recent

- **Given** the base data
- **When** they query `GET /reports/comparison?type=balance`
- **Then** it responds 200 with `from` `2026-07`, `to` `2026-10` and `periods` with three elements, in this order: `2026-07` with `balance` 2.000.000, `2026-09` with 1.780.197,87 and `2026-10` with 1.245.300; August (without transactions) does not appear

### CA-RF15-02 — User without transactions

- **Given** a user without any transaction
- **When** they query the comparison without a range
- **Then** it responds 200 with `periods` `[]`, `from` `null` and `to` `null` (not an error)

### CA-RF15-03 — A single month with transactions

- **Given** a user with transactions only in `2026-10`
- **When** they query the comparison without a range
- **Then** `periods` has a single element, `2026-10`, and `from` and `to` are `2026-10`

### CA-RF15-04 — A month with any kind of transaction counts as a month with transactions

- **Given** a user whose only transaction in `2026-11` is a `BORROWED_MONEY` loan of 500.000 (and another month with a regular income)
- **When** they query the comparison
- **Then** `2026-11` appears with `balance` 0 (the loan does not add to the balance); the same with a month whose only transaction is a `CARD_PAYMENT` of 100.000 (`balance` −100.000)

### CA-RF15-05 — A range with both ends included

- **Given** the base data
- **When** they query `?type=balance&from=2026-09&to=2026-10`
- **Then** `from` `2026-09`, `to` `2026-10` and `periods` with `2026-09` and `2026-10` (not July)

### CA-RF15-06 — An open end

- **Given** the base data
- **When** they query only `from=2026-09`, and in another query only `to=2026-09`
- **Then** the first returns September and October (effective `to` `2026-10`) and the second returns July and September (effective `from` `2026-07`)

### CA-RF15-07 — A range without transactions

- **Given** the base data
- **When** they query `?type=balance&from=2026-11&to=2026-12`
- **Then** it responds 200 with `periods` `[]`, `from` `2026-11` and `to` `2026-12` (what was sent)

### CA-RF15-08 — The months are separated by calendar day

- **Given** transactions of 1.000 on August 31 and September 1, 2026, February 29 and March 1, 2028, and December 31, 2026 and January 1, 2027 (regular income)
- **When** they query `?type=balance`
- **Then** each day falls in its month: `2026-08` and `2026-09`, `2028-02` and `2028-03`, `2026-12` and `2027-01`, each with `balance` 1.000 (leap February included)

### CA-RF15-09 — Range validation

- **Given** a query with `from=2026-10&to=2026-09`, with `from` `2026-13`, `2026-9`, `octubre` or `2026-10-01`, or with `to` with any of those invalid values
- **When** it is sent
- **Then** it responds 400: the inverted range with `desde no puede ser posterior a hasta` and the invalid formats with a message that starts with `from` (or `to`); it does not query the database

### CA-RF15-10 — A range that is too long

- **Given** a query with `from=2016-12&to=2026-12` (121 months)
- **When** it is sent
- **Then** it responds 400 with a message that says that the range cannot span more than 120 months; with `from=2017-01&to=2026-12` (120 months) it responds 200

### CA-RF15-11 — Unknown parameters

- **Given** a query with `month=2026-10`, `timeZone=UTC` or `foo=1` in addition to `type`
- **When** it is sent
- **Then** it responds 400 (they are not silently ignored)

### CA-RF15-12 — Only the session user's data counts

- **Given** transactions of another user in the same months and in `2026-05` (a month in which user A has nothing), with personal categories of that other user
- **When** user A queries the comparison (of any type)
- **Then** the figures include nothing from the other user and `2026-05` does not appear

### CA-RF15-13 — Each month's figures match the month's reports

- **Given** the base data
- **When** they query the `balance`, `income-expenses` and `category` comparison, and then `GET /reports/period?month=<month>` and `GET /reports/categories?month=<month>` for each month
- **Then** the `balance`, the `income` and the `expenses`, and the `total` and the entries of `categories` of each month are equal to those of those reports

### CA-RF15-14 — Full precision, no rounding

- **Given** regular expenses of 100,10 and 200,20 in `2026-10`, and an income of 1.000
- **When** they query the `income-expenses` comparison
- **Then** `expenses` of `2026-10` is 300,30 and `balance` (in the balance one) 699,70, without rounding to the peso (RNF-11)

### CA-RF15-15 — Changes are reflected at query time

- **Given** a single expense of 45.000 in `2026-10` and the comparison queried
- **When** the user creates an income of 10.000 in `2026-12`, and then deletes that income, and queries after each step
- **Then** `2026-12` appears with `balance` 10.000 after creating it and disappears after deleting it (with `to` back at `2026-10`), with no stored data that goes stale

### CA-RF15-16 — Without a valid session

- **Given** a query without a session, or with an invalid session
- **When** it is sent
- **Then** it responds 401

---

## RF-16 — Data type of the comparison

### CA-RF16-01 — `balance`

- **Given** the base data
- **When** they query `?type=balance`
- **Then** `type` is `balance` and each element has exactly `period` and `balance` (2.000.000, 1.780.197,87 and 1.245.300; the card payment and the debt payment subtract, the loan does not add: ADR-014)

### CA-RF16-02 — `income-expenses`

- **Given** the base data
- **When** they query `?type=income-expenses`
- **Then** each element has exactly `period`, `income` and `expenses`: `2026-07` 3.000.000 and 1.000.000; `2026-09` 3.000.000 (the loan is not own income) and 900.000 (the card payment and the debt payment are not own expense); `2026-10` 2.500.000 and 1.254.700

### CA-RF16-03 — `category`

- **Given** the base data
- **When** they query `?type=category`
- **Then** each element has exactly `period`, `total` and `categories`: `2026-07` with total 1.000.000 and Hogar 1.000.000 (`percentage` 100); `2026-09` with total 900.000, Alimentación 600.000 (`percentage` 66,666…) and Transporte 300.000 (33,333…), in that order; `2026-10` with total 1.254.700 and Alimentación 1.254.700 (100). Each entry carries `categoryId` and the current `name` (like `GET /reports/categories`); the card payment, the debt payment and the loan do not count

### CA-RF16-04 — `category` in a month with transactions but without expenses

- **Given** a month (`2026-11`) whose only transaction is a regular income of 100.000
- **When** they query `?type=category`
- **Then** `2026-11` appears with `total` 0 and `categories` `[]` (without dividing by zero)

### CA-RF16-05 — `category`: spending without a found category is not lost

- **Given** a regular expense of 30.000 whose `categoryId` matches no category and another of 70.000 in Hogar, in the same month
- **When** they query `?type=category`
- **Then** that month has `total` 100.000 and an entry with `categoryId` `null`, `name` `Sin categoría` and `total` 30.000, as in `GET /reports/categories`

### CA-RF16-06 — Missing or unsupported type

- **Given** a query without `type`, with an empty `type`, or with `gastos`, `BALANCE` or `metodo-pago`
- **When** it is sent
- **Then** it responds 400 with `tipo debe ser uno de: balance, income-expenses, categoria` and does not query the database

> Note (approved decision 1): `metodo-pago` is left out for now; when it enters, this criterion stops including it and those of that type are added.

### CA-RF16-07 — Changing the type does not change the compared months

- **Given** the base data
- **When** they query the three types with the same range
- **Then** the three return the same `periods` (`2026-07`, `2026-09`, `2026-10`) in the same order and the same `from` and `to`

> Modified by 3.1.5 (approved, F1 (R)): with months that only have card purchases, `type=category` includes them and the other two types do not; see «CA-RF16-07 (modified)» in `criteria/03-reports.md`. Without purchases it remains true as is.

### CA-RF16-08 — Stable shape of the response

- **Given** any valid query
- **When** it responds 200
- **Then** the body has exactly `type`, `from`, `to` and `periods`; `period`, `from` and `to` are `YYYY-MM` strings (or `null` the last two without transactions) and the amounts are numbers (the frontend Adapter depends on this shape)

---

## RF-19 — Balance trend over time

### CA-RF19-01 — One point per month of the range, with empty months at zero

- **Given** the base data
- **When** they query `GET /reports/trend`
- **Then** it responds 200 with `from` `2026-07`, `to` `2026-10` and four points, from oldest to most recent: `2026-07` 2.000.000, `2026-08` 0 (it appears even without transactions), `2026-09` 1.780.197,87 and `2026-10` 1.245.300

### CA-RF19-02 — A single month

- **Given** a user with transactions only in `2026-10`
- **When** they query the trend without a range
- **Then** `points` has a single point, `2026-10`, and `from` and `to` are `2026-10`

### CA-RF19-03 — A negative balance is not truncated

- **Given** a month with a regular income of 100.000 and a regular expense of 350.000
- **When** they query the trend
- **Then** that month's `balance` is −250.000

### CA-RF19-04 — The series crosses the change of year

- **Given** transactions in `2026-11` and `2027-02` and none in December or January
- **When** they query the trend
- **Then** there are four points: `2026-11`, `2026-12` (0), `2027-01` (0) and `2027-02`

### CA-RF19-05 — An explicit range wider than the data

- **Given** the base data
- **When** they query `?from=2026-05&to=2026-11`
- **Then** there are seven points from `2026-05` to `2026-11`, with 0 in May, June, August and November

### CA-RF19-06 — Open ends

- **Given** the base data
- **When** they query only `from=2026-09`, and in another query only `to=2026-08`
- **Then** the first returns `2026-09` and `2026-10` (effective `to` `2026-10`) and the second returns `2026-07` and `2026-08` (effective `from` `2026-07`)

### CA-RF19-07 — A range without transactions is an empty state, not an error

- **Given** the base data
- **When** they query `?from=2026-11&to=2026-12`, or `?from=2025-01&to=2025-06`
- **Then** it responds 200 with `points` `[]` (not six months at zero), `from` and `to` those sent

### CA-RF19-08 — User without transactions

- **Given** a user without any transaction
- **When** they query the trend without a range
- **Then** it responds 200 with `points` `[]`, `from` `null` and `to` `null`

### CA-RF19-09 — The current month is not added to the series

- **Given** that today is November 15, 2026 and the user's last transaction is from October
- **When** they query the trend without a range, with `X-Time-Zone: America/Bogota` and without the header
- **Then** in both cases the series ends at `2026-10` (`to` `2026-10`), without a November point

> Note: it depends on decision 5 (approved).

### CA-RF19-10 — Each month's balance matches the month's summary

- **Given** the base data
- **When** they query the trend and `GET /reports/period?month=<month>` for each month of the range
- **Then** the `balance` of each point equals the `balance` of that report (August included, 0), with the ADR-014 rules: the card payment and the debt payment subtract, the loan does not add, and September is 1.780.197,87

### CA-RF19-11 — The months are separated by calendar day

- **Given** income of 1.000 on August 31 and September 1, 2026, and February 29 and March 1, 2028
- **When** they query the trend of `from=2026-08&to=2026-09` and of `from=2028-02&to=2028-03`
- **Then** each day counts in its month: 1.000 in each of the four months

### CA-RF19-12 — Full precision, no rounding

- **Given** an income of 1.000 and regular expenses of 100,10 and 200,20 in the same month
- **When** they query the trend
- **Then** the `balance` is 699,70, without rounding to the peso (RNF-11)

### CA-RF19-13 — Range validation

- **Given** a query with `from` later than `to`, with a `from` or `to` with invalid format (`2026-13`, `2026-9`, `octubre`, `2026-10-01`), with a range of 121 months, or with an unknown parameter (`month`, `medida`, `foo`)
- **When** it is sent
- **Then** it responds 400 (the same messages as CA-RF15-09 and CA-RF15-10); `from=2017-01&to=2026-12` (120 months) responds 200

### CA-RF19-14 — Only the session user's data counts

- **Given** transactions of another user in the same months and in months in which user A has nothing
- **When** user A queries the trend
- **Then** the balances include nothing from the other user and the default range only spans user A's months

### CA-RF19-15 — Changes are reflected at query time

- **Given** a single income of 100.000 in `2026-10` and the trend queried (one point)
- **When** the user creates an expense of 30.000 in `2026-10`, edits it to 40.000 and creates an income of 5.000 in `2026-12`, and queries after each step
- **Then** October's balance is 70.000, then 60.000, and `2026-11` (0) and `2026-12` (5.000) appear, with no stored data that goes stale

### CA-RF19-16 — Without a valid session

- **Given** a query without a session, or with an invalid session
- **When** it is sent
- **Then** it responds 401

### CA-RF19-17 — Stable shape of the response

- **Given** any valid query
- **When** it responds 200
- **Then** the body has exactly `from`, `to` and `points`; each point has exactly `period` (`YYYY-MM`) and `balance` (number)

---

## Split into implementation packages (proposal)

Two packages, in this order (the WBS has no package for them: the number is assigned by the architect, for example 3.1.3 and 3.1.4):

1. **Trend (RF-19, CA-RF19-01..17).** It is the smallest and the frontend needs it first (3.2.4). It creates the shared pieces: the month-range DTO `from`/`to` `YYYY-MM` (validations and 120-month cap) and the monthly grouping of the balance.
2. **Comparison (RF-15 and RF-16, CA-RF15-01..16 and CA-RF16-01..08).** It reuses the previous one and adds the three types; it is consumed by 3.3.1. RF-15 and RF-16 go together because the endpoint makes no sense without `type`.

The `metodo-pago` type goes with the RF-18 package (decision 1).
