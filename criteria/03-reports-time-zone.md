# Acceptance criteria — 3 Reports: time zone of the "current month"

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, fields, enumerations, codes, the `X-Time-Zone` header and class and method names. The validation `message` values remain in Spanish and start with the field name in English (`from no puede ser posterior a to`); so do the recommendation texts and the system category names. The values of the comparison `type` parameter keep the lowercase style (`balance`, `income-expenses`, `category`).

Status: Draft

## Adjustment to RF-13 — The current month according to the user's location

Resolves pending decision (4) of package 3.1.1 (`criteria/03-reports.md`): Aequo is a web app used from anywhere, so "the current month" is the one where the user is, not the server's (which runs in UTC). Example of the problem: on October 31 at 8 p.m. in Bogotá it is already November 1 in UTC, and the "current month" report would come out as November, empty.

It only affects the **default current month** (a query without `month`, `from` or `to`). Transactions are stored with the day the user chose, at midnight UTC, so they do not change; and an explicit `month` or range are already calendar days, with no time zone.

It applies to the two endpoints that use "today" today: `GET /reports/period` (3.1.1) and `GET /reports/categories` (3.1.2). It is a change separate from 3.1.2: the 3.1.2 tests do not change (they use a mid-month midday UTC instant, which is the same day in any zone).

### Proposed contract (to be approved)

- Optional `X-Time-Zone` header with the IANA name of the user's time zone, for example `America/Bogota`. The browser knows it through `Intl.DateTimeFormat().resolvedOptions().timeZone`; the frontend Adapter can send it on every request.
- With the header, "today" is the date of that instant **in that zone** (with its daylight saving time, if it has one) and the current month is that date's month.
- Without the header, today's behavior is kept: "today" in UTC.
- A value that is not a valid IANA zone responds 400, even if the request carries `month` or a range (so a client error does not go unnoticed until the day it matters). The database is not queried.
- The response does not change: `from` and `to` already say which period was used.

### Decisions I need from you before writing the tests

> Pending decision (1): **header or query parameter.** I propose the header because the frontend sends it only once in its HTTP client and the modules that also need "today" (recurring income of the month, monthly savings goal, budget) can take advantage of it, without repeating a parameter in every DTO. The alternative is a `timeZone` parameter in the query of each endpoint. It changes the name in all the criteria, nothing else.

> Pending decision (2): **no zone, UTC.** I propose it so as not to break the current frontend or the existing tests. The alternative is to require the zone (400 if missing), stricter but it breaks anyone who does not send it.

> Pending decision (3): **message for the invalid zone.** I propose that it mention `X-Time-Zone` (for example, `X-Time-Zone debe ser un nombre de zona horaria IANA válido, como America/Bogota`). The test only requires that it mention it.

> Notice: it is a contract change visible to the frontend (`aequo-frontend`): its Adapter must send the header. That session must be notified when this is approved.

---

## CA-RF13 — Default current month according to the user's zone

All the cases are tested on `GET /reports/period` and on `GET /reports/categories` (the same period result in both).

### CA-RF13-04 — Zone behind UTC: it is still the previous month

- **Given** that in UTC it is November 1, 2026, 01:00 (in Bogotá it is October 31, 8:00 p.m.), and the user has transactions on October 20 and November 5
- **When** they query without `month` or range, with `X-Time-Zone: America/Bogota`
- **Then** it responds with `from` `2026-10-01` and `to` `2026-10-31`, and counts only the October 20 transaction

### CA-RF13-05 — The same query without a zone uses UTC

- **Given** the same instant and the same transactions as the previous case
- **When** they query without `month` or range and without the header
- **Then** it responds with `from` `2026-11-01` and `to` `2026-11-30`, and counts only the November 5 transaction

### CA-RF13-06 — Zone ahead of UTC: it is already the next month

- **Given** that in UTC it is October 31, 2026, 12:00 (in Auckland, with daylight saving time, it is already November 1, 1:00 a.m.), and the user has transactions on October 20 and November 5
- **When** they query without `month` or range, with `X-Time-Zone: Pacific/Auckland`
- **Then** it responds with `from` `2026-11-01` and `to` `2026-11-30`, and counts only the November 5 transaction

### CA-RF13-07 — The change of year also follows the zone

- **Given** that in UTC it is January 1, 2027, 02:00 (in Bogotá it is December 31, 2026, 9:00 p.m.)
- **When** they query without `month` or range, with `X-Time-Zone: America/Bogota`
- **Then** it responds with `from` `2026-12-01` and `to` `2026-12-31`

### CA-RF13-08 — With a `month` or a range, the zone changes nothing

- **Given** the instant of case CA-RF13-04 and transactions on October 20 and November 5
- **When** they query `?month=2026-11`, and separately `?from=2026-11-01&to=2026-11-30`, with `X-Time-Zone: America/Bogota` and without the header
- **Then** the four queries return the same period (`2026-11-01` to `2026-11-30`) and the same total, that of November 5

### CA-RF13-09 — An invalid zone responds 400

- **Given** an `X-Time-Zone` header with `Marte/Olympus`, `UTC+5` or `12345`
- **When** they query without parameters
- **Then** it responds 400 with a message that mentions `X-Time-Zone`, and does not query the database

### CA-RF13-10 — An invalid zone is also rejected if the request carries `month` or a range

- **Given** an `X-Time-Zone: Marte/Olympus` header
- **When** they query `?month=2026-10` (or `?from=2026-10-01&to=2026-10-31`)
- **Then** it responds 400 with the same message as the previous case, and does not query the database

### CA-RF13-11 — Valid IANA names are accepted

- **Given** an `X-Time-Zone` header with `America/Bogota`, `UTC`, `Europe/Madrid` or `America/Argentina/Buenos_Aires`
- **When** they query `?month=2026-10`
- **Then** it responds 200 with the period of October 2026

### CA-RF13-12 — The zone follows daylight saving time

- **Given** that in UTC it is April 1, 2026, 03:30 (in Madrid, in daylight saving time, UTC+2, it is already April 1, 5:30 a.m.; in New York, UTC−4, it is still March 31, 11:30 p.m.)
- **When** they query without `month` or range, with `X-Time-Zone: America/New_York` and, in another query, with `Europe/Madrid`
- **Then** with New York the period is March (`2026-03-01` to `2026-03-31`) and with Madrid it is April (`2026-04-01` to `2026-04-30`)
