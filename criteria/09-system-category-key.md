# Acceptance criteria — 09 Stable key of system categories in reports and recommendations

Status: Approved (2026-12-16)

## Approved decisions

- **D1 — Input of `generateRecommendations`.** Each `spendingByCategory` item gains `systemKey: string | null`, required, so `data.systemKey` is always present.
- **D2 — Category of the user with the name of a system one.** CA-RF47-05 stays, with the data seeded directly: it is what stops the key from being derived from the name.
- **D3 — RF-47 and the Requirements Specification.** The work goes ahead under RF-47; the document is updated separately.

Issue backend #93. RF-47 (interface in Spanish and English according to the device): the client translates a system category from its `systemKey`, as it already does with `category.systemKey` in transactions. `name` still comes, in Spanish, as fallback.

Additive change: one new field, `systemKey`, in

- each element of `categories` of `GET /reports/categories`;
- each element of `periods[].categories` of `GET /reports/comparison?type=category`;
- the `data` of the `CATEGORY_SPIKE` recommendation of `GET /savings/recommendations`.

Its value is the `systemKey` stored in the category (`FOOD`, `TRANSPORT`, `HOME`, `HEALTH`, `SALARY`, `OTHER_EXPENSES`, `OTHER_INCOME`) or `null`. The field is always present: `null`, never omitted. No field is removed or renamed; figures, order, messages, errors and session rules do not change.

## RF-47 — Stable key of system categories

### CA-RF47-01 — The category report carries the key of system categories and `null` on the user's own

- **Given** in October 2026, a regular expense of $600.000 in the system category `Alimentación` (`systemKey` `FOOD`) and one of $400.000 in the user's own category `Mercado`
- **When** they query `GET /reports/categories?month=2026-10`
- **Then** it responds 200 with `total` 1.000.000 and, in this order, `Alimentación` (`systemKey` `FOOD`, `total` 600.000, `percentage` 60) and `Mercado` (`systemKey` `null`, 400.000, 40); each entry has exactly `categoryId`, `name`, `percentage`, `systemKey` and `total`

### CA-RF47-02 — A system category with only card purchases carries its key

- **Given** in October 2026, no expense and a card purchase of $80.000 in the system category `Transporte` (`systemKey` `TRANSPORT`)
- **When** they query `GET /reports/categories?month=2026-10`
- **Then** the only entry is `Transporte` with `systemKey` `TRANSPORT`, `total` 80.000 and `percentage` 100

### CA-RF47-03 — Expenses and card purchases of the same system category are one entry with one key

- **Given** in October 2026, a regular expense of $100.000 and a card purchase of $1.254.700 in 12 installments, both in `Alimentación` (`FOOD`)
- **When** they query `GET /reports/categories?month=2026-10`
- **Then** there is a single entry with `systemKey` `FOOD` and `total` 1.354.700 (the purchase counts by its full value, not the installment)

### CA-RF47-04 — The «Sin categoría» entry has no key

- **Given** in October 2026, a regular expense of $30.000 whose `categoryId` matches no category and another of $70.000 in `Hogar` (`HOME`)
- **When** they query `GET /reports/categories?month=2026-10`
- **Then** the entry `categoryId` `null`, `name` `Sin categoría` carries `systemKey` `null` (total 30.000) and `Hogar` carries `HOME`

### CA-RF47-05 — The key comes from the category, not from its name

- **Given** the system category `Alimentación` (`FOOD`) and a category of the user also named `Alimentación` (`systemKey` `null`), with expenses of $70.000 and $30.000 in October 2026. The API rejects that name with 409 (CA-RF10-03), so the data is seeded directly (data that predates the rule or was not created through the API)
- **When** they query `GET /reports/categories?month=2026-10`
- **Then** there are two entries with different `categoryId`: the one of 70.000 with `systemKey` `FOOD` and the one of 30.000 with `systemKey` `null`

### CA-RF47-06 — The category comparison carries the key in every month

- **Given** an expense of $100.000 in `Alimentación` (`FOOD`) in September 2026; in October, a card purchase of $80.000 in `Transporte` (`TRANSPORT`), an expense of $50.000 in the user's own `Mercado` and one of $30.000 with a `categoryId` that matches no category
- **When** they query `GET /reports/comparison?type=category`
- **Then** September carries `FOOD`; October carries, in this order, `TRANSPORT` (80.000), `null` (`Mercado`, 50.000) and `null` (`Sin categoría`, 30.000); each entry has exactly `categoryId`, `name`, `percentage`, `systemKey` and `total`, and each month the same `total` and entries as `GET /reports/categories` for that month

### CA-RF47-07 — The spike of a system category carries its key

- **Given** spending in `Alimentación` (`FOOD`) of $400.000 in October 2026 and $600.000 in November 2026
- **When** they query `GET /savings/recommendations?month=2026-11`
- **Then** the `CATEGORY_SPIKE` has `data` with exactly `categoryId`, `name` `Alimentación`, `systemKey` `FOOD`, `monthSpending` 600.000, `previousMonthSpending` 400.000, `increase` 200.000 and `increasePercentage` 50; its `message` is still `Tu gasto en Alimentación subió $200.000 (50 %) frente al mes anterior.`, and no other recommendation gets `systemKey`

### CA-RF47-08 — The spike of a user's own category carries `systemKey` `null`

- **Given** spending in the user's own category `Mercado` of $400.000 in October 2026 and $600.000 in November 2026
- **When** they query `GET /savings/recommendations?month=2026-11`
- **Then** the `data` of the `CATEGORY_SPIKE` carries `systemKey` `null` (present, not omitted)

### CA-RF47-09 — Swagger documents the new field

- **Given** the generated API document
- **When** the schemas and descriptions of the three routes are reviewed
- **Then** the category entry of the reports (shared by both routes) documents `systemKey` as nullable text with description and example, listing the seven keys and when it is `null`; the recommendations endpoint mentions `systemKey` among the `data` of `CATEGORY_SPIKE` and its `data` example includes it

## Earlier criteria that this change amends

Approving this file approves these amendments; the rest of each criterion stays as it is.

| Criterion | What changes |
|---|---|
| CA-RF18-15, CA-RF18-31, CA-RF16-18 | each category entry has exactly `categoryId`, `name`, `percentage`, `systemKey` and `total` |
| Response contracts of `03-reports.md` and `03-reports-comparison-trend.md`; decision F3 of 3.1.5 | the category entry gains `systemKey` (F3 ruled out new fields for 3.1.5 only) |
| Package 4.2.1, D1 and D2 (`04-recommendations.md`) | each `spendingByCategory` item of the input gains `systemKey: string \| null`, and the `data` of `CATEGORY_SPIKE` carries it |
| CA-RF46-17, CA-RF46-46 | the exact `data` of `CATEGORY_SPIKE` includes `systemKey` |
| CA-RF46-32 | the amounts in `data` are still numbers; `systemKey`, like `categoryId` and `name`, is not an amount (text or `null`) |
