# Acceptance criteria — 5. Credit cards

Status: Approved (2026-11-12)

> Identifiers in English since 2026-12-08 (ADR-0019, `coordination/contracts/glosario-ingles.md`): routes, query parameters, fields, enumerations, the `X-Time-Zone` header and class and file names. `message` and `action` remain in Spanish; the validation `message` values start with the field name in English (`value debe ser mayor que cero`).

## Package 5.1.1 — Model the Card and RecurringCharge entities (RF-24, RF-29)

### Scope

**Only the two entities** are covered (Mongoose schemas): the credit card and the recurring charge associated with a card. The CRUD and the endpoints, the rate update (RF-25, package 5.1.2), the purchases (`CreditPurchase`, packages 5.2.x), the installment calculation and the projection (RF-27, RF-28), the monthly total per card (RF-30) and the card payment belong to later packages and are **not** covered here. The criteria describe what the model accepts, what it rejects with a validation error and the indexes it declares, so that they can be tested without endpoints (`validateSync()` on a model created with the schema and reading `schema.indexes()`, just like `src/savings/saving-goal.schema.spec.ts`; the repo has no in-memory database with real indexes, so uniqueness is verified through the declared index).

### Sources

- RF-24 (Requirements Specification): «register their credit cards stating name, effective annual interest rate and whether single-installment purchases are deferred without interest».
- RF-25: the rate of a card can be updated and the new rate applies only to later purchases. That belongs to package 5.1.2; here it only implies that the card's `effectiveAnnualRate` is the **current rate** (each purchase will copy its own into `appliedEffectiveAnnualRate`).
- RF-29: «register fixed monthly charges associated with a card, such as subscriptions, and activate or deactivate them».
- RF-30: the monthly total per card adds up the current installments and the **active** fixed charges; hence the `active` field.
- Logical model v2.0 (Technical Design Document): `cards` = `userId` (FK, index), `name: String`, `effectiveAnnualRate: Number`, `interestFreeSingleInstallment: Boolean`. `recurringcharges` = `userId` (FK, index), `cardId` (FK), `description: String`, `value: Number`, `active: Boolean`.
- ADR-014: amounts in Colombian pesos; the card's rate can change over time; the card is an **entity**, not free text, precisely to avoid the error of names written differently; with rate 0 the installment is `V/n`, so rate 0 is a valid case.
- `CLAUDE.md`: relations by `ObjectId` (ADR-001); the user field is named exactly `userId` (that is how `AuthService.deleteAccount()` finds it, RF-04); entities are anemic (only data, nothing calculated); closed enumerations are validated in the schema; the promoter's spreadsheet example uses E.A. 29,21 %.

### Name contract (approved)

- Entity `Card` and schema `CardSchema`, in `src/cards/card.schema.ts`; collection `cards`.
- Entity `RecurringCharge` and schema `RecurringChargeSchema`, in `src/cards/recurring-charge.schema.ts`; collection `recurringcharges`.
- Both schemas with `timestamps: true`. The models are registered with the class name (`Card`, `RecurringCharge`); `cardId` references `Card`.

### Decisions approved by the developer (2026-11-12)

The developer approved the recommended option in all eight decisions; the criteria below already reflect it.

1. **How `effectiveAnnualRate` is stored and its range** (CA-RF24-10 to CA-RF24-13). Recommended: **decimal fraction** (29,21 % is stored as `0,2921`), between 0 and 1 inclusive; 0 allowed. Why: the formula (`i = (1 + EA)^(1/12) − 1`) and the promoter's spreadsheet use the fraction, so the calculation does not divide by 100; and the cap of 1 (100 % E.A., far above any real card rate) rejects the classic error of sending `29,21` where `0,2921` was expected. Alternative: percentage from 0 to 100 like the savings goal (`20` = 20 %), with the conversion inside the calculation.
2. **Card `name`** (CA-RF24-07 to CA-RF24-09, CA-RF24-16). Recommended: required, with whitespace trimming, up to 50 characters, and **unique per user, case-insensitive** («Visa» and «visa» are the same card; ADR-014 exists to avoid names written differently). Alternative: allow repeated names.
3. **`interestFreeSingleInstallment`** (CA-RF24-14, CA-RF24-15). Recommended: optional with default value `false` (the normal case is that a single installment also charges interest; so creating a card does not require a datum that is almost always «no»). Alternative: required, to force the choice.
4. **Charge `value` and `description`** (CA-RF29-08 to CA-RF29-13). Recommended: `value` greater than 0, with no upper cap (a charge of zero charges nothing and makes no sense; `active` exists to stop charging it); `description` required, with whitespace trimming, up to 100 characters.
5. **`active`** (CA-RF29-14). Recommended: optional, `true` by default (a newly registered charge counts from the next month with no extra steps).
6. **Indexes** (CA-RF24-16, CA-RF29-16). Recommended: in `cards`, the unique index `(userId, name)` with a case-insensitive collation, which also serves to search by `userId`; in `recurringcharges`, one index by `userId` and another by `cardId` (listing the charges of a card adds up the monthly total, RF-30). No uniqueness constraint on the charges (two identical subscriptions on the same card are possible).
7. **Verify that `cardId` exists and belongs to the user** (CA-RF29-07). Recommended: **not** in the schema, which only requires an `ObjectId`; that check (404 if the card belongs to another user) belongs to the service of package 5.1.2.
8. **Fields the logical model does not include** (CA-RF24-02, CA-RF29-02). Recommended: do not add credit limit, cutoff date or charge day of the charge; no RF asks for them. If they are needed later, they are requested as a separate change (and with migration, ADR-003).

---

## RF-24 — Register credit cards

### Shape of the document

#### CA-RF24-01 — A valid card is accepted

- **Given** a valid `userId`
- **When** a card is created with `name` «Visa Bancolombia», `effectiveAnnualRate` 0,2921 and `interestFreeSingleInstallment` `true`
- **Then** the validation reports no errors and the document keeps those values (the rate exactly `0,2921`, unrounded)

#### CA-RF24-02 — The document stores only the model's fields

- **Given** the credit card schema
- **When** its fields are listed
- **Then** they are exactly `userId`, `name`, `effectiveAnnualRate` and `interestFreeSingleInstallment` (plus `_id`, `__v`, `createdAt` and `updatedAt`); there is **no** installment, interest, balance, monthly total or purchases field, because all of that is calculated (RNF-11) and the entity is anemic


#### CA-RF24-03 — The collection is named `cards` and records creation and modification dates

- **Given** the credit card schema
- **When** its options are read
- **Then** the collection is `cards` and `timestamps` is active

### Owner user

#### CA-RF24-04 — `userId` is a user reference (ObjectId), named exactly that

- **Given** the credit card schema
- **When** the `userId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `User` (ADR-001) and is named exactly `userId`, so that `AuthService.deleteAccount()` finds and deletes this collection on its own (RF-04)

#### CA-RF24-05 — Without `userId` the card is rejected

- **Given** a card with all other fields valid
- **When** it has no `userId` (absent or `null`)
- **Then** the validation fails with an error only on `userId` (there are no system cards: it always belongs to a user)

#### CA-RF24-06 — A `userId` that is not an id is rejected

- **Given** a card with the other fields valid
- **When** `userId` is the text `no-es-un-id`
- **Then** the validation fails with an error only on `userId`

### Name

#### CA-RF24-07 — Without a name it is rejected

- **Given** a card with the other fields valid
- **When** `name` is absent, is `null`, is an empty text or contains only spaces (`"   "`)
- **Then** the validation fails with an error only on `name`


#### CA-RF24-08 — The name is stored without extra spaces

- **Given** a card with the other fields valid
- **When** `name` is `"  Visa Bancolombia  "`
- **Then** the validation reports no errors and the stored name is `"Visa Bancolombia"`


#### CA-RF24-09 — Maximum length of the name

- **Given** a card with the other fields valid
- **When** `name` has 50 characters, and in another card it has 51
- **Then** the 50-character one passes the validation and the 51-character one fails with an error only on `name`


### Effective annual rate

#### CA-RF24-10 — Without a rate it is rejected

- **Given** a card with the other fields valid
- **When** it has no `effectiveAnnualRate` (absent or `null`)
- **Then** the validation fails with an error only on `effectiveAnnualRate` (without a rate no installment can be calculated; rate 0 is not «no rate», see CA-RF24-12)

#### CA-RF24-11 — A rate that is not a number is rejected

- **Given** a card with the other fields valid
- **When** `effectiveAnnualRate` is the text `alta`
- **Then** the validation fails with an error only on `effectiveAnnualRate`

#### CA-RF24-12 — Rate 0 is valid

- **Given** a card with the other fields valid
- **When** `effectiveAnnualRate` is 0
- **Then** the validation reports no errors and the stored rate is 0 (with rate 0 the installment is `V/n`, ADR-014)


#### CA-RF24-13 — Range of the rate

- **Given** a card with the other fields valid
- **When** `effectiveAnnualRate` is 0,0001, 0,2921 or 1, and in other cards it is −0,01, 1,0001 or 29,21
- **Then** the first three pass the validation; the others fail with an error only on `effectiveAnnualRate` (negative, greater than 100 % E.A., or a percentage sent where a fraction was expected)


### Interest-free single installment

#### CA-RF24-14 — `interestFreeSingleInstallment` is `false` if not given

- **Given** a card with valid `name` and `effectiveAnnualRate` and without `interestFreeSingleInstallment`
- **When** it is created
- **Then** the validation reports no errors and `interestFreeSingleInstallment` is `false`


#### CA-RF24-15 — `interestFreeSingleInstallment` accepts only boolean values

- **Given** a card with the other fields valid
- **When** `interestFreeSingleInstallment` is `true`, or `false`, and in another card it is the text `quizás`
- **Then** `true` and `false` pass the validation and are kept; `quizás` fails with an error only on `interestFreeSingleInstallment`

### Indexes

#### CA-RF24-16 — One card per user and name, case-insensitive

- **Given** the credit card schema
- **When** its indexes are read
- **Then** the only unique index is on `userId` and `name`, in that order, with a case-insensitive collation (`strength` 1 or 2); so a user cannot have two cards «Visa» and «visa», but two users can each have their own


---

## RF-29 — Fixed monthly charges of a card

### Shape of the document

#### CA-RF29-01 — A valid charge is accepted

- **Given** a valid `userId` and `cardId`
- **When** a charge is created with `description` «Netflix», `value` 38900 and `active` `true`
- **Then** the validation reports no errors and the document keeps those values

#### CA-RF29-02 — The document stores only the model's fields

- **Given** the recurring charge schema
- **When** its fields are listed
- **Then** they are exactly `userId`, `cardId`, `description`, `value` and `active` (plus `_id`, `__v`, `createdAt` and `updatedAt`); there is **no** charge day, accumulated total or installments field: the charge is the same value every month while it is active


#### CA-RF29-03 — The collection is named `recurringcharges` and records creation and modification dates

- **Given** the recurring charge schema
- **When** its options are read
- **Then** the collection is `recurringcharges` and `timestamps` is active

### User and card

#### CA-RF29-04 — `userId` is a user reference (ObjectId), named exactly that

- **Given** the recurring charge schema
- **When** the `userId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `User` and is named exactly `userId`, so that `AuthService.deleteAccount()` deletes this collection on its own (RF-04)

#### CA-RF29-05 — Without `userId`, or with one that is not an id, the charge is rejected

- **Given** a charge with the other fields valid
- **When** `userId` is absent, is `null`, or is the text `no-es-un-id`
- **Then** the validation fails with an error only on `userId`

#### CA-RF29-06 — `cardId` is a reference to the card (ObjectId)

- **Given** the recurring charge schema
- **When** the `cardId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `Card` (ADR-001: the charge does not embed the card)

#### CA-RF29-07 — Without `cardId`, or with one that is not an id, the charge is rejected

- **Given** a charge with the other fields valid
- **When** `cardId` is absent, is `null`, or is the text `no-es-un-id`
- **Then** the validation fails with an error only on `cardId` (a charge always belongs to a card; that the card exists and belongs to the user is verified by the service, not the schema)


### Description

#### CA-RF29-08 — Without a description it is rejected

- **Given** a charge with the other fields valid
- **When** `description` is absent, is `null`, is an empty text or contains only spaces
- **Then** the validation fails with an error only on `description`


#### CA-RF29-09 — The description is stored without extra spaces

- **Given** a charge with the other fields valid
- **When** `description` is `"  Netflix  "`
- **Then** the validation reports no errors and the stored description is `"Netflix"`


#### CA-RF29-10 — Maximum length of the description

- **Given** a charge with the other fields valid
- **When** `description` has 100 characters, and in another charge it has 101
- **Then** the 100-character one passes the validation and the 101-character one fails with an error only on `description`


### Value

#### CA-RF29-11 — Without a value, or with a value that is not a number, it is rejected

- **Given** a charge with the other fields valid
- **When** `value` is absent, is `null`, or is the text `barato`
- **Then** the validation fails with an error only on `value`

#### CA-RF29-12 — A zero or negative value is rejected

- **Given** a charge with the other fields valid
- **When** `value` is 0 or −38900
- **Then** the validation fails with an error only on `value` (to stop charging a charge it is deactivated, not set to zero)


#### CA-RF29-13 — A positive value is accepted, with no upper cap

- **Given** a charge with the other fields valid
- **When** `value` is 1, 38900, 1500000,5 or 999999999
- **Then** all pass the validation and keep their value unrounded


### Activate and deactivate

#### CA-RF29-14 — `active` is `true` if not given

- **Given** a charge with the other fields valid and without `active`
- **When** it is created
- **Then** the validation reports no errors and `active` is `true`


#### CA-RF29-15 — `active` accepts `true` and `false`, and rejects anything that is not boolean

- **Given** a charge with the other fields valid
- **When** `active` is `false`, or `true`, and in another charge it is the text `quizás`
- **Then** `false` and `true` pass the validation and are kept (so the charge can be deactivated and activated again, RF-29); `quizás` fails with an error only on `active`

### Indexes

#### CA-RF29-16 — There are indexes by user and by card

- **Given** the recurring charge schema
- **When** its indexes are read
- **Then** there is an index whose first key is `userId` (the logical model requires it) and another whose first key is `cardId` (to add up the active charges of a card in the monthly total, RF-30)


#### CA-RF29-17 — Two identical charges on the same card are legitimate

- **Given** the recurring charge schema
- **When** its indexes are read
- **Then** none is unique: the model does not prevent two charges with the same description and value on the same card

---

## Package 5.1.2 — Implement the CRUD of cards and fixed charges (backend) (RF-24, RF-25, RF-29, RF-33)

Status: Approved (2026-11-12)

### Scope

Covered are the endpoints to **create, list, get, edit and delete credit cards** and **fixed monthly charges** of the user, on the schemas already approved in 5.1.1. Editing the card includes changing its rate (RF-25) and editing the charge includes activating or deactivating it (RF-29). **Not** covered: card purchases (`CreditPurchase`, 5.2.x), the installment calculation (RF-27), the projection (RF-28), the monthly total per card (RF-30) or the registration of the card payment; the API of this package calculates nothing, it only stores and returns. That the payment of a card (a `CARD_PAYMENT` transaction with `cardId`) validates that the card exists belongs to the payment package, not this one. The shape of the document (types, ranges, unique index) is already covered by CA-RF24-01..16 and CA-RF29-01..17; here it is verified how the API exposes it.

### Sources

- RF-24: register cards with name, E.A. rate and whether the single installment is deferred without interest. RF-25: the rate can be updated and applies only to purchases registered **after** the change. RF-29: fixed charges of a card, activate or deactivate them. RF-33: edit and delete cards and fixed charges. None of them defines routes, filters, what can be edited or what happens to the charges or the payments when a card is deleted: what is undefined is in decisions D1 to D10, approved by the developer on 2026-11-12.
- EDT criterion for this package: «changing the rate of a card does not alter the installment of the purchases registered before the change». Purchases do not exist yet: here it is only verified that the rate change modifies **only** that card (CA-RF25-04); the test with real purchases arrives in 5.2.x (each purchase copies the rate into `appliedEffectiveAnnualRate`, ADR-014).
- Repo conventions (the same as `/savings/goals`, 4.1.2): `userId` always comes from the JWT; a nonexistent resource or one belonging to another user → `404` with the same message (never `403`); malformed id → `400`; strict `ValidationPipe` (undeclared field → `400`; `message` is an array with one text per problem that starts with the field name); the `POST` that creates data carries `@Idempotente()` and the `Idempotency-Key` header; `PATCH` and `DELETE` tolerate being repeated; errors with the schemas of `src/common/dto/error-respuesta.dto.ts`.

### Name contract (approved)

- Module `CardsModule` in `src/cards/cards.module.ts`. It must register (or import) the models `Card`, `RecurringCharge`, `Transaction` (to know whether a card has payments) and `IdempotencyKey`, with its class name as token (`getModelToken(<Clase>.name)`), so that the tests replace them with in-memory collections.
- Service `CardsService` in `src/cards/cards.service.ts` (the one in `CLAUDE.md`); the controllers and DTOs are named by the implementer. The tests use only the HTTP API.

### HTTP contract (approved) (it will be consumed by the frontend in 5.1.3)

All routes require `Authorization: Bearer <accessToken>`.

| Operation | Route | Body / query | Success |
|---|---|---|---|
| Create card | `POST /cards` | `{ name, effectiveAnnualRate, interestFreeSingleInstallment? }` | `201` + card |
| List cards | `GET /cards` | — | `200` + `{ items: [tarjeta…] }` |
| Get card | `GET /cards/:id` | — | `200` + card |
| Edit card | `PATCH /cards/:id` | `{ name?, effectiveAnnualRate?, interestFreeSingleInstallment? }`, at least one | `200` + card |
| Delete card | `DELETE /cards/:id` | — | `204` with no body (`409` if it has registered payments) |
| Create charge | `POST /cards/:cardId/charges` | `{ description, value, active? }` | `201` + charge |
| List charges | `GET /cards/:cardId/charges?active=true\|false` | optional filter | `200` + `{ items: [cargo…] }` |
| Get charge | `GET /cards/:cardId/charges/:id` | — | `200` + charge |
| Edit charge | `PATCH /cards/:cardId/charges/:id` | `{ description?, value?, active? }`, at least one | `200` + charge |
| Delete charge | `DELETE /cards/:cardId/charges/:id` | — | `204` with no body |

The **card** returned by all operations has exactly these fields (it does not include `userId`, `_id` or `__v`):

```json
{
  "id": "66a0b3c4d5e6f70012ab34cd",
  "name": "Visa Bancolombia",
  "effectiveAnnualRate": 0.2921,
  "interestFreeSingleInstallment": false,
  "createdAt": "2026-11-01T15:30:00.000Z",
  "updatedAt": "2026-11-01T15:30:00.000Z"
}
```

The **charge** has exactly these fields (it does not include `userId`, `_id` or `__v`; `cardId` is the card's id, as text):

```json
{
  "id": "66a0b3c4d5e6f70012ab34ce",
  "cardId": "66a0b3c4d5e6f70012ab34cd",
  "description": "Netflix",
  "value": 38900,
  "active": true,
  "createdAt": "2026-11-01T15:30:00.000Z",
  "updatedAt": "2026-11-01T15:30:00.000Z"
}
```

`effectiveAnnualRate` and `value` are unrounded numbers (RNF-11); `createdAt` and `updatedAt` are ISO 8601 in UTC. Fixed error messages: card `404` `Tarjeta no encontrada`; charge `404` `Cargo fijo no encontrado`; repeated-name `409` `Ya existe una tarjeta con ese nombre`; `409` when deleting with payments `No se puede eliminar una tarjeta que ya tiene pagos registrados`.

### Decisions approved by the developer (2026-11-12)

> Decision D1 approved — **routes.** Recommended: `/cards` and the charges **nested** under their card (`/cards/:cardId/charges`). Why: a charge does not exist without its card; the route already says which one it belongs to (there is no `cardId` in the body that can be forged or edited) and the check «the card is mine» stays in a single place. Alternative: `/recurring-charges` with `cardId` in the body (flatter, but it must be decided whether `cardId` can be edited and the ownership check must be repeated in every operation).

> Decision D2 approved — **what is edited with `PATCH`.** Recommended: on the card, `name`, `effectiveAnnualRate` and `interestFreeSingleInstallment`; on the charge, `description`, `value` and `active`. A charge **cannot** be moved to another card (`cardId` is not editable): for that it is deleted and another is created (a charge is just a recurring amount, with no history to lose). Alternative: allow moving between cards of the same user.

> Decision D3 approved — **activate and deactivate.** Recommended: it is a `PATCH` of `active` (`true`/`false`) on the charge's own route, with no separate route: it is idempotent by nature and the contract ends up with fewer routes. Alternative: `POST …/charges/:id/activar` and `/desactivar` (more explicit, but they are new routes that would have to be made idempotent).

> Decision D4 approved — **delete a card.** Recommended: (a) its **fixed charges are deleted in cascade** (active and inactive; without the card they mean nothing and have no history); (b) if there are transactions of the user with that `cardId` (card payments), it responds `409` and **deletes nothing** (not even the charges): deleting it would leave payments that count in the balance pointing to a nonexistent card, and ADR-014 requires that a `CARD_PAYMENT` has its card. It is the same logic of «do not delete what already has money registered» as for the goals (D8 of 4.1.2). To delete it, the user first deletes those payments. When purchases exist (5.2.x), that package extends the same rule (a card with purchases is not deleted either) and adds its criterion; here only the payments are covered. Alternatives: also delete the payments (destroys cash data), or leave `cardId` as `null` (breaks ADR-014).

> Decision D5 approved — **repeated name.** Recommended: `409` with `Ya existe una tarjeta con ese nombre`, both when creating and when renaming with `PATCH`. The real barrier is the unique index of CA-RF24-16; the service translates the duplicate-key error (no `500`, even with simultaneous requests).

> Decision D6 approved — **listings.** Recommended: `GET /cards` ordered by `name` ascending, case-insensitive; `GET …/charges` ordered by creation date ascending (the order in which the user added them), with optional filter `active=true|false`; **no pagination** (a user has a few cards and a few charges); an unknown query parameter or an `active` that is not `true`/`false` responds `400`. Alternative: charges ordered by description.

> Decision D7 approved — **uniform 404.** Recommended: a nonexistent card and a card of another user respond `404` with the same message (also on the charge routes); a charge that does not exist, belongs to another user or exists but **on a different card** than the one in the route responds `404` with the same charge message. Never `403`, and never `409` if the resource is someone else's (it would reveal that it exists).

> Decision D8 approved — **cap on cards per user.** Recommended: none (no RF asks for it; the unique index already prevents duplicates by mistake).

> Decision D9 approved — **how the name is compared in the `409`.** Recommended: whitespace at the ends is trimmed and case is not distinguished («Visa», « visa » and «VISA» are the same card), just like the index of CA-RF24-16. **Accents** are not specified: the index (`strength` 2) distinguishes them and the tests do not cover them; if the developer wants «Débito» and «Debito» to collide, as in the categories, the index (`strength` 1) and this criterion must be changed at the same time, with their own migration (ADR-003).

> Decision D10 approved — **change the rate (RF-25).** Recommended: there is no separate route; the rate is changed with the same `PATCH /cards/:id` (RF-33), with the same validation as when creating (from 0 to 1, fraction). **Note for 5.2.1 (resolved):** the developer decided that the purchase will also copy the `interestFreeSingleInstallment` flag when registered, just as it copies the rate into `appliedEffectiveAnnualRate`. It will be applied when modeling `CreditPurchase` in 5.2.1. In 5.1.2 editing that flag only changes the card (there are no purchases to touch).

---

### RF-24 — Register credit cards (API)

#### Create (`POST /cards`)

#### CA-RF24-17 — Create a card

- **Given** a user with a session and no cards
- **When** they send `POST /cards` with `{ "name": "Visa Bancolombia", "effectiveAnnualRate": 0.2921, "interestFreeSingleInstallment": true }`
- **Then** it responds `201` with the card in the contract's shape: those three values (the rate exactly `0,2921`), an `id` and the dates `createdAt` and `updatedAt`, without `userId`; and there is a single document in the database with the user's `userId`

#### CA-RF24-18 — Default values and valid limits

- **Given** a user with a session
- **When** they create a card without `interestFreeSingleInstallment`, another with `effectiveAnnualRate` 0, another with `effectiveAnnualRate` 1 and another with a 50-character name
- **Then** all four respond `201`; the first returns `interestFreeSingleInstallment` `false`; the others return rate 0, rate 1 and the full name

#### CA-RF24-19 — The name is stored without extra spaces

- **Given** a user with a session
- **When** they send `"name": "  Visa Bancolombia  "`
- **Then** it responds `201` with `name` `"Visa Bancolombia"` and the database stores the trimmed name

#### CA-RF24-20 — Required fields are missing

- **Given** a user with a session
- **When** they send the body without `name`, or without `effectiveAnnualRate`, or `{}`, or with either of the two as `null`
- **Then** it responds `400` with one text per missing field that starts with the field name, and nothing is stored (rate 0 is not «no rate»: CA-RF24-18)

#### CA-RF24-21 — Invalid name

- **Given** a user with a session
- **When** they send `name` empty, only spaces (`"   "`), 51 characters long, the number `123` or `true`
- **Then** it responds `400` with a text that starts with `name`, and nothing is stored

#### CA-RF24-22 — Rate out of range or not a number

- **Given** a user with a session
- **When** they send `effectiveAnnualRate` −0,01, 1,0001, 29,21 (a percentage where a fraction is expected), `"alta"` or the numeric text `"0.2921"`
- **Then** it responds `400` with a text that starts with `effectiveAnnualRate`, and nothing is stored (the JSON must send a number)

#### CA-RF24-23 — `interestFreeSingleInstallment` accepts only boolean values

- **Given** a user with a session
- **When** they send `interestFreeSingleInstallment` `"true"`, `1`, `"quizás"` or `null`
- **Then** it responds `400` with a text that starts with `interestFreeSingleInstallment`, and nothing is stored

#### CA-RF24-24 — Undeclared fields are rejected

- **Given** a user with a session
- **When** the body also includes `userId`, `id`, `createdAt`, `createdAt` or any other field
- **Then** it responds `400` with one text per extra field and nothing is stored (the card always belongs to the JWT's user)

#### CA-RF24-25 — Repeated name: 409

- **Given** a user with a card «Visa» with rate 0,2921
- **When** they send another card with name `Visa`, `visa`, `VISA` or `  Visa  `
- **Then** it responds `409` with `Ya existe una tarjeta con ese nombre` (decision D5) and the original card stays intact (same rate); the database still has a single document

#### CA-RF24-26 — Name uniqueness is per user

- **Given** user A with a card «Visa»
- **When** user B creates a card «Visa», and A creates a «Mastercard»
- **Then** both respond `201`

#### CA-RF24-27 — Two simultaneous requests with the same name: one wins, the other 409

- **Given** a user without a card «Visa»
- **When** they send two `POST` at the same time with different idempotency keys and the name `Visa`
- **Then** one responds `201` and the other `409` (never `500`), and a single document remains

#### CA-RF24-28 — Repeating the request with the same idempotency key does not create another card

- **Given** a user who sends `POST /cards` with header `Idempotency-Key` and gets `201`
- **When** they repeat the same request with the same key
- **Then** they receive the same `201` response (same `id`) with the header `Idempotent-Replayed: true`, there is no second document and no `409`

#### CA-RF24-29 — The same key with a different request is rejected

- **Given** an idempotency key already used with `{ "name": "Visa", "effectiveAnnualRate": 0.2921 }`
- **When** `{ "name": "Visa", "effectiveAnnualRate": 0.3 }` is sent with the same key
- **Then** it responds `422` and the card does not change

#### CA-RF24-30 — There is no cap on cards per user

- **Given** a user with 100 cards with different names
- **When** they create another with a new name
- **Then** it responds `201` (decision D8)

#### List (`GET /cards`)

#### CA-RF24-31 — It lists only the user's cards, by name, case-insensitive

- **Given** user A with the cards «visa», «Amex» and «banco» (created in that order) and user B with a card «Cencosud»
- **When** A queries `GET /cards`
- **Then** it responds `200` with `{ "items": [...] }` of exactly three cards in the contract's shape, in the order «Amex», «banco», «visa», without B's; no pagination (decision D6)

#### CA-RF24-32 — Without cards, the list is empty

- **Given** a user without cards
- **When** they query `GET /cards`
- **Then** it responds `200` with `{ "items": [] }` (not `404`)

#### CA-RF24-33 — Unknown query parameters are rejected

- **Given** a user with a session
- **When** they query `GET /cards?active=true` or `GET /cards?pagina=2`
- **Then** it responds `400` with `message` (array) that mentions the parameter

#### Get (`GET /cards/:id`)

#### CA-RF24-34 — Get a card of one's own

- **Given** a card of the user
- **When** they query `GET /cards/<id>`
- **Then** it responds `200` with exactly the card in the contract's shape

#### CA-RF24-35 — Nonexistent card or one of another user: 404, not 403

- **Given** a valid id that does not exist, and another id of a card of user B
- **When** user A queries each one
- **Then** both respond `404` with `Tarjeta no encontrada` (the same message), so that it is not revealed which ids exist (decision D7)

#### CA-RF24-36 — Malformed id: 400

- **Given** a user with a session
- **When** they send `GET`, `PATCH` or `DELETE` to `/cards/abc`
- **Then** all three respond `400` with `message` (array) that starts with `id`

#### Session and user data

#### CA-RF24-37 — Without a valid session, no card route is executed

- **Given** an existing card
- **When** each of the five `/cards` routes is called without the `Authorization` header, with an invalid token, or with an expired one
- **Then** all respond `401` and nothing is created, changed or deleted

#### CA-RF24-38 — When the account is deleted, its cards are deleted

- **Given** a user with cards and another user with cards
- **When** the first deletes their account (RF-04)
- **Then** no card with their `userId` remains and the other user's cards stay intact

---

### RF-25 — Update the rate of a card

The rate is changed with `PATCH /cards/:id` (decision D10). The validation is the one in CA-RF24-22.

#### CA-RF25-01 — Change the card's rate

- **Given** a card «Visa» with rate 0,2921 and `interestFreeSingleInstallment` `true`
- **When** they send `PATCH` with `{ "effectiveAnnualRate": 0.3150 }`
- **Then** it responds `200` with the full card: `effectiveAnnualRate` 0,315 and the rest the same (`id`, `name`, `interestFreeSingleInstallment`, `createdAt`); `updatedAt` is not earlier than before; the database reflects the change and there is no second document

#### CA-RF25-02 — The rate is stored unrounded and accepts the extremes

- **Given** a card of the user
- **When** they send `{ "effectiveAnnualRate": 0.29213 }`, then `{ "effectiveAnnualRate": 0 }` and then `{ "effectiveAnnualRate": 1 }`
- **Then** each request responds `200` with that exact rate (unrounded: RNF-11)

#### CA-RF25-03 — An invalid rate does not change the card

- **Given** a card with rate 0,2921
- **When** they send `{ "effectiveAnnualRate": -0.01 }`, `{ "effectiveAnnualRate": 1.0001 }`, `{ "effectiveAnnualRate": 29.21 }`, `{ "effectiveAnnualRate": "0.2921" }`, `{ "effectiveAnnualRate": "alta" }` or `{ "effectiveAnnualRate": null }`
- **Then** each responds `400` with a text that starts with `effectiveAnnualRate` and the card keeps the rate 0,2921

#### CA-RF25-04 — Changing the rate modifies only that card

- **Given** a card «Visa» with two fixed charges and a card payment (a `CARD_PAYMENT` transaction with its `cardId`), another card «Mastercard» of the same user with one charge, and a card of another user
- **When** the user changes the rate of «Visa»
- **Then** the charges of both cards, the payment, «Mastercard» and the other user's card stay exactly as they were (same documents, same modification dates): the rate change touches nothing else (the verification against real purchases arrives in 5.2.x)

#### CA-RF25-05 — Repeating the same change is harmless

- **Given** a card whose rate was already changed to 0,315
- **When** `{ "effectiveAnnualRate": 0.315 }` is sent again
- **Then** it responds `200` with the same card (`PATCH` tolerates being repeated, which is why it does not carry `Idempotency-Key`)

#### CA-RF25-06 — Changing the rate of someone else's or a nonexistent card: 404

- **Given** a card of user B and a valid id that does not exist
- **When** user A sends them `{ "effectiveAnnualRate": 0.3 }`
- **Then** both respond `404` with `Tarjeta no encontrada` and B's card does not change

---

### RF-29 — Fixed monthly charges of a card (API)

#### Create (`POST /cards/:cardId/charges`)

#### CA-RF29-18 — Create a fixed charge

- **Given** a card of the user
- **When** they send `POST /cards/<cardId>/charges` with `{ "description": "Netflix", "value": 38900 }`
- **Then** it responds `201` with the charge in the contract's shape: `cardId` the one from the route, `description` `Netflix`, `value` 38900, `active` `true`, an `id` and the dates, without `userId`; and there is a single document in the database with the user's `userId` and that `cardId`

#### CA-RF29-19 — Default values and limit values

- **Given** a card of the user
- **When** they create charges with `value` 1, 1500000,5 and 999999999, one with `active` `false` and one with a 100-character description
- **Then** all respond `201` and return the value unrounded; the one with `active` `false` returns it that way; the description is returned in full

#### CA-RF29-20 — The description is stored without extra spaces

- **Given** a card of the user
- **When** they send `"description": "  Netflix  "`
- **Then** it responds `201` with `description` `"Netflix"`

#### CA-RF29-21 — Required fields are missing

- **Given** a card of the user
- **When** they send the body without `description`, or without `value`, or `{}`, or with either one as `null`
- **Then** it responds `400` with one text per missing field that starts with the field name, and nothing is stored

#### CA-RF29-22 — Invalid description

- **Given** a card of the user
- **When** they send `description` empty, only spaces, 101 characters long or the number `123`
- **Then** it responds `400` with a text that starts with `description`, and nothing is stored

#### CA-RF29-23 — Value that is not a positive number

- **Given** a card of the user
- **When** they send `value` 0, −38900, `"barato"` or the numeric text `"38900"`
- **Then** it responds `400` with a text that starts with `value`, and nothing is stored (to stop charging a charge it is deactivated, not set to zero)

#### CA-RF29-24 — `active` accepts only boolean values

- **Given** a card of the user
- **When** they send `active` `"quizás"`, `"true"`, `1` or `null`
- **Then** it responds `400` with a text that starts with `active`, and nothing is stored

#### CA-RF29-25 — Undeclared fields are rejected

- **Given** a card of the user
- **When** the body also includes `userId`, `cardId`, `id`, `createdAt` or `createdAt`
- **Then** it responds `400` with one text per extra field and nothing is stored (the card comes from the route and the owner from the JWT)

#### CA-RF29-26 — Nonexistent card or one of another user: 404

- **Given** a valid card id that does not exist, and another of a card of user B
- **When** user A sends a `POST` with a valid body to `/cards/<id>/charges` of each
- **Then** both respond `404` with `Tarjeta no encontrada` and no charge is created

#### CA-RF29-27 — Two identical charges on the same card are legitimate

- **Given** a card of the user
- **When** they create `{ "description": "Netflix", "value": 38900 }` twice with different idempotency keys
- **Then** both respond `201` with different `id` and the database has both charges (it is not deduplicated by content)

#### CA-RF29-28 — Repeating the request with the same idempotency key does not create another charge

- **Given** a user who sends `POST /cards/<cardId>/charges` with `Idempotency-Key` and gets `201`
- **When** they repeat the same request with the same key
- **Then** they receive the same `201` response (same `id`) with `Idempotent-Replayed: true` and the database has a single charge

#### CA-RF29-29 — The same key with a different request is rejected

- **Given** a key already used with `{ "description": "Netflix", "value": 38900 }`
- **When** `{ "description": "Netflix", "value": 45000 }` is sent with the same key
- **Then** it responds `422` and the charge does not change

#### List and get

#### CA-RF29-30 — It lists only the charges of that card, in the order in which they were created

- **Given** user A with the card «Visa» with three charges (created at different times), the card «Mastercard» with one charge, and user B with another card with one charge
- **When** A queries `GET /cards/<id de Visa>/charges`
- **Then** it responds `200` with `{ "items": [...] }` of exactly the three charges of «Visa» in the contract's shape, from oldest to newest, without those of «Mastercard» or B's; no pagination (decision D6)

#### CA-RF29-31 — Filter by `active`

- **Given** a card with two active charges and one inactive
- **When** they query `?active=true`, then `?active=false` and then without a filter
- **Then** it returns respectively the two active ones, the inactive one and the three; and an `active=quizás` or an unknown parameter (`?value=1`) responds `400` with `message` (array)

#### CA-RF29-32 — Without charges, the list is empty; someone else's card, 404

- **Given** a card of user A without charges, and a card of user B with charges
- **When** A lists the charges of each
- **Then** their own responds `200` with `{ "items": [] }`; B's responds `404` with `Tarjeta no encontrada` (not an empty `200`)

#### CA-RF29-33 — Get a charge of one's own

- **Given** a charge of a card of the user
- **When** they query `GET /cards/<cardId>/charges/<id>`
- **Then** it responds `200` with exactly the charge in the contract's shape

#### CA-RF29-34 — Nonexistent charge, of another user or of another card: 404

- **Given** a valid charge id that does not exist, a charge of user B, and a charge of their own that belongs to «Mastercard»
- **When** user A queries (`GET`) each one under the route of their own card «Visa» (the third, which belongs to «Mastercard», also under the route of «Visa»)
- **Then** all three respond `404` with `Cargo fijo no encontrado` (the same message) and nothing changes (decision D7); if the card in the route is someone else's or does not exist, the message is `Tarjeta no encontrada`

#### CA-RF29-35 — Malformed ids on the charge routes: 400

- **Given** a user with a session
- **When** they use `abc` as `cardId` or as `id` on any of the five charge routes
- **Then** it responds `400` with `message` (array) that starts with `cardId` or with `id` as the case may be

#### Activate and deactivate

#### CA-RF29-36 — Deactivate and reactivate a charge

- **Given** an active charge
- **When** they send `PATCH` with `{ "active": false }` and then `{ "active": true }`
- **Then** each request responds `200` with that `active` and the rest of the charge the same (`id`, `description`, `value`, `cardId`); while it is inactive it still exists and appears in the list without a filter and in `?active=false`; it does not require sending other fields (decision D3)

#### Session and user data

#### CA-RF29-37 — Without a valid session, no charge route is executed

- **Given** an existing charge
- **When** each of the five charge routes is called without the `Authorization` header, with an invalid token, or with an expired one
- **Then** all respond `401` and nothing is created, changed or deleted

#### CA-RF29-38 — When the account is deleted, its charges are deleted

- **Given** a user with charges (active and inactive) and another user with charges
- **When** the first deletes their account (RF-04)
- **Then** no charge with their `userId` remains and the other user's charges stay intact

---

### RF-33 — Edit and delete cards and fixed charges

#### Edit card (`PATCH /cards/:id`)

#### CA-RF33-01 — Rename the card

- **Given** a card «Visa» of the user
- **When** they send `PATCH` with `{ "name": "  Visa Oro  " }`
- **Then** it responds `200` with `name` `"Visa Oro"` and the rest the same; the database reflects the change

#### CA-RF33-02 — Edit several fields at once

- **Given** a card with `interestFreeSingleInstallment` `false`
- **When** they send `{ "name": "Visa Oro", "effectiveAnnualRate": 0.31, "interestFreeSingleInstallment": true }`
- **Then** it responds `200` with the three new values

#### CA-RF33-03 — Empty body

- **Given** a card of the user
- **When** they send `PATCH` with `{}`
- **Then** it responds `400` and the card does not change (at least one field)

#### CA-RF33-04 — Invalid values in the edit

- **Given** a card of the user
- **When** they send `{ "name": "" }`, `{ "name": "   " }`, a 51-character name, `{ "name": null }`, `{ "interestFreeSingleInstallment": "sí" }` or `{ "interestFreeSingleInstallment": null }`
- **Then** each responds `400` with a text that starts with the invalid field and the card does not change

#### CA-RF33-05 — Non-editable fields are rejected

- **Given** a card of the user
- **When** the body includes `userId`, `id`, `createdAt` or `createdAt`, alone or next to a valid field
- **Then** it responds `400` with one text per extra field and the card does not change (not even the valid field that came along)

#### CA-RF33-06 — Rename to a name already used by another card: 409

- **Given** a user with cards «Visa» and «Mastercard»
- **When** they send to «Mastercard» `{ "name": "visa" }` (also `"Visa "`), alone or next to `{ "effectiveAnnualRate": 0.4 }`
- **Then** it responds `409` with `Ya existe una tarjeta con ese nombre` and neither of the two changes (not even the rate that came along)

#### CA-RF33-07 — Changing only the case of one's own name is not a conflict

- **Given** a card «Visa» of the user
- **When** they send `{ "name": "visa" }` and then `{ "name": "Visa" }`
- **Then** both respond `200` with the name sent

#### CA-RF33-08 — The name used by another user does not get in the way

- **Given** user A with «Mastercard» and user B with «Visa»
- **When** A renames their card to «Visa»
- **Then** it responds `200` and B's card does not change

#### CA-RF33-09 — Two simultaneous renames to the same name: one wins, the other 409

- **Given** a user with cards «Visa» and «Mastercard» and without «Amex»
- **When** they send two `PATCH` at the same time, one to each card, with `{ "name": "Amex" }`
- **Then** one responds `200` and the other `409` (never `500`), and a single card «Amex» remains

#### CA-RF33-10 — Edit the card of another user or a nonexistent one: 404

- **Given** a card of user B and a valid id that does not exist
- **When** user A sends them a `PATCH` with a valid body (for example `{ "name": "Nueva" }`)
- **Then** both respond `404` with `Tarjeta no encontrada` and B's card does not change

#### CA-RF33-11 — Repeating the same edit is harmless

- **Given** a card already renamed to «Visa Oro»
- **When** the same `PATCH` is sent again
- **Then** it responds `200` with the same card

#### Edit charge (`PATCH /cards/:cardId/charges/:id`)

#### CA-RF33-12 — Edit the description and value of a charge

- **Given** a charge «Netflix» of 38900
- **When** they send `{ "description": "  Netflix Premium  " }`, then `{ "value": 45900.5 }` and then both at once
- **Then** each request responds `200` with the full charge: the description without extra spaces and the value unrounded, the rest the same (`id`, `cardId`, `active`, `createdAt`)

#### CA-RF33-13 — Empty body and invalid values when editing a charge

- **Given** a charge of the user
- **When** they send `{}`, `{ "description": "" }`, a 101-character description, `{ "value": 0 }`, `{ "value": -5 }`, `{ "value": "38900" }`, `{ "value": null }` or `{ "active": "quizás" }`
- **Then** each responds `400` (with a text that starts with the invalid field, except `{}`) and the charge does not change

#### CA-RF33-14 — A charge cannot be moved to another card nor have its system fields changed

- **Given** a charge of the card «Visa» and another card «Mastercard» of the same user
- **When** they send `{ "cardId": "<id de Mastercard>" }`, or `userId`, `id`, `createdAt` or `createdAt`, alone or next to a valid field
- **Then** it responds `400` with one text per extra field and the charge does not change (decision D2)

#### CA-RF33-15 — Repeating the same edit of a charge is harmless

- **Given** a charge already edited to `{ "value": 45900 }`
- **When** the same `PATCH` is sent again
- **Then** it responds `200` with the same charge

#### Delete card (`DELETE /cards/:id`)

#### CA-RF33-16 — Delete a card without charges or payments

- **Given** a card of the user without charges or payments
- **When** they send `DELETE /cards/<id>`
- **Then** it responds `204` with no body, the document no longer exists and stops appearing in the list and in `GET /cards/<id>` (`404`)

#### CA-RF33-17 — Deleting again responds 404

- **Given** a card already deleted
- **When** the `DELETE` is repeated
- **Then** it responds `404` with `Tarjeta no encontrada`

#### CA-RF33-18 — When a card is deleted, its fixed charges are deleted

- **Given** a card «Visa» with three charges (two active and one inactive), another card «Mastercard» of the same user with one charge, and a card of another user with charges
- **When** the user deletes «Visa»
- **Then** it responds `204`, no charge with the `cardId` of «Visa» remains and the charges of «Mastercard» and of the other user stay intact (decision D4a)

#### CA-RF33-19 — A card with registered payments is not deleted

- **Given** a card «Visa» with one charge and a `CARD_PAYMENT` transaction of the user with its `cardId`
- **When** they send `DELETE /cards/<id>`
- **Then** it responds `409` with `No se puede eliminar una tarjeta que ya tiene pagos registrados`; the card, its charge and the payment still exist intact (decision D4b)

#### CA-RF33-20 — Payments of another card do not block

- **Given** a card «Visa» without payments and a card «Mastercard» of the same user with a payment
- **When** the user deletes «Visa»
- **Then** it responds `204` and the payment of «Mastercard» and its card stay intact

#### CA-RF33-21 — Without the payments, the card can be deleted

- **Given** a card that gave `409` because it has a payment
- **When** the payment is deleted (no transactions with its `cardId` remain) and the `DELETE` is repeated
- **Then** it responds `204`

#### CA-RF33-22 — Delete the card of another user or a nonexistent one: 404, never 409

- **Given** a card of user B with a payment (which would block its deletion) and a valid id that does not exist
- **When** user A sends `DELETE` to each
- **Then** both respond `404` with `Tarjeta no encontrada` (never `409`, which would reveal that it exists) and B's card and its charges still exist

#### CA-RF33-23 — After deleting a card its name can be reused

- **Given** a deleted card «Visa»
- **When** the user creates another card «Visa»
- **Then** it responds `201` (the unique index no longer collides)

#### Delete charge (`DELETE /cards/:cardId/charges/:id`)

#### CA-RF33-24 — Delete a charge of one's own

- **Given** a card with two charges
- **When** they send `DELETE` to one of them (active or inactive)
- **Then** it responds `204` with no body, that charge no longer exists nor appears in the list (`GET` of the charge gives `404`), and the card and the other charge stay intact

#### CA-RF33-25 — Deleting a charge again responds 404

- **Given** a charge already deleted
- **When** the `DELETE` is repeated
- **Then** it responds `404` with `Cargo fijo no encontrado`

#### CA-RF33-26 — Edit or delete the charge of another user or of another card: 404

- **Given** a charge of user B, and a charge of their own of «Mastercard» sent under the route of «Visa»
- **When** user A sends them a valid `PATCH` and a `DELETE`
- **Then** all requests respond `404` with `Cargo fijo no encontrado` and no charge changes or is deleted (see also CA-RF29-34)

### Swagger documentation

`src/common/swagger.spec.ts` discovers all the controllers and will fail if any of the ten routes or DTOs (input and output) of the package lacks a tag, summary, detailed description, error responses (400, 401, 404, 409, 422 and 500 as they apply) and `description` + `example` on every property; in addition, each `POST` that responds `201` must document the `Idempotency-Key` header. It is not a test of this package, but meeting it is part of considering the package finished. Criteria CA-RF24-17..38, CA-RF25-01..06, CA-RF29-18..38 and CA-RF33-01..26 set the error codes that must be documented.

---

## Package 5.2.1 — Model the CreditPurchase entity (RF-26, RF-28)

Status: Approved (2026-11-12)

### Scope

Covered is **only the entity** (Mongoose schema) `CreditPurchase`, collection `creditpurchases`, and its registration in `CardsModule`. A single entity stores the installment purchase (RF-26) and the cash advance (RF-28), which are distinguished by the `type` field. **Not** covered: the calculation of the installment and of the month of the last payment (RF-27, package 5.2.2), the service and the endpoints to register, list, edit and delete purchases and advances, and the money-received transaction that accompanies the advance (5.2.3), the projection, the monthly total and the balance (RF-30, RF-31; 5.3.x) nor the rule «a card with purchases is not deleted» (added by 5.2.3 on top of D4 of 5.1.2). That the card and the category exist and belong to the user is not verified by the schema either: the service of 5.2.3 will do it (decision D13). The criteria describe what the model accepts, what it rejects with a validation error and the indexes it declares, so that they can be tested without endpoints (`validateSync()` on a model created with the schema and reading `schema.indexes()`, just like `src/cards/card.schema.spec.ts`).

That the purchase **copies** the card's rate and flag when registered is done by the service of 5.2.3; here the schema only requires that both values are present and valid (CA-RF26-24 to CA-RF26-27). The test that editing the card afterwards does not change the purchases already registered arrives with 5.2.3.

### Sources

- RF-26 (Requirements Specification): «register a credit card purchase stating card, description, category, value, number of installments and month of the first payment».
- RF-28: «register a cash advance of a card, reflected as money received and as a purchase deferred in installments». The «money received» part is a transaction (5.2.3); the «purchase deferred in installments» part is this entity with `type` AVANCE.
- RF-25 and D10 of 5.1.2: the card's rate is the current one; each purchase copies its own, and the developer decided that it **also copies `interestFreeSingleInstallment`**.
- Logical model v2.0 (Technical Design Document, diagram in section 2.2): `creditpurchases` = `userId` (FK, index), `cardId` (FK, index), `categoryId` (FK), `type: PurchaseType`, `description: String`, `value: Number`, `installments: Number`, `date: Date` (index), `firstPayment: Date`, `appliedEffectiveAnnualRate: Number`. Enumeration `PurchaseType` = `PURCHASE`, `CASH_ADVANCE` (class diagram). The logical model does **not** include `interestFreeSingleInstallment` in this collection: it is added by the decision above (D11).
- Technical Design Document, section 2.2: «The rate of a card purchase is copied into `appliedEffectiveAnnualRate` when it is registered, so that a later change of the card's rate does not alter the installments already agreed»; amounts are in Colombian pesos and calculations use full precision (RNF-11); enumerations are validated in the schema against their closed set. CU-14 (purchase: card, installments, month of the first payment, copy of the current rate) and CU-15 (advance: value, installments and month of the first payment; the backend creates «the advance-type purchase» and an income classified as money received).
- ADR-001: relations by `ObjectId`, never embedded. ADR-014: a card purchase is not a transaction; it counts by its category in the **month of the purchase** (hence `date`); the installment uses `appliedEffectiveAnnualRate`; with rate 0 the installment is `V/n`.
- `CLAUDE.md`: the user field is named exactly `userId` (that is how `AuthService.deleteAccount()` finds it, RF-04); entities are anemic; closed enumerations are validated in the schema; promoter's spreadsheet example: $1.254.700 in 12 installments at E.A. 29,21 % → installment of $119.802,13 (context only: the calculation belongs to 5.2.2 and is not tested here).

### Name contract (approved)

- Entity `CreditPurchase` and schema `CreditPurchaseSchema`, in `src/cards/credit-purchase.schema.ts`; collection `creditpurchases`; `timestamps: true`; the model is registered with the class name (`CreditPurchase`) in `CardsModule`.
- Enumeration `PurchaseType` (`PURCHASE`, `CASH_ADVANCE`) in `src/cards/credit-purchase.enums.ts`, following `meta-ahorro.enums.ts` and `transaccion.enums.ts`. The tests use the texts `'PURCHASE'` and `'CASH_ADVANCE'`, they do not import the enumeration, so they do not depend on its file.
- Fields, with the logical model's names: `userId`, `cardId`, `categoryId`, `type`, `description`, `value`, `installments`, `date`, `firstPayment`, `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment` (decision D1) and, since 5.2.3, `transactionId` (optional; only advances carry it; see D12 of 5.2.3, approved on 2026-11-13).
- `cardId` references `Card`; `categoryId` references `Category`; `userId` references `User`.

### Decisions approved by the developer (2026-11-12)

The developer approved the recommended option in all 14 decisions; the criteria below already reflect it. None of these rules is defined in an RF or an ADR; each one cites its backing or says there is none.

1. **Field names** (all criteria). Recommended: those of the logical model: `installments` (not `installmentCount`), `date` (of the purchase), `firstPayment` (month of the first payment) and `type`. Source: logical model and class diagram. Alternative: longer names (`installmentCount`, `firstPaymentMonth`), which would force correcting the Technical Design Document.
2. **Files, class and enumeration** (name contract). Recommended: those of the contract above, next to the module's other entities. Source: repo convention (5.1.1); the file names are in no document.
3. **`type`** (CA-RF26-01, CA-RF28-01 to CA-RF28-04). Recommended: closed enumeration `PURCHASE` / `CASH_ADVANCE` (class diagram), optional with default value `PURCHASE` (the most frequent, CU-14; the advances service sets `CASH_ADVANCE`). `null` is rejected. Alternative: required, with no default value, to force whoever creates the document to choose it.
4. **`categoryId` also on the advance** (CA-RF26-08, CA-RF26-09, CA-RF28-05). Recommended: always required, advance included. Source: the logical model shows `categoryId` as an FK without the «optional» that `cardId` does carry in `transactions`. Note: RF-28 and CU-15 do not ask for a category for the advance (only value, installments and month of the first payment), so 5.2.3 will have to decide how it is filled (for example, with the fallback category «Otros»). Alternatives: required only on `PURCHASE` and `null` allowed on `CASH_ADVANCE` (schema with a cross rule) or always optional.
5. **`description`** (CA-RF26-10 to CA-RF26-12). Recommended: required (RF-26 lists it), with whitespace trimming, up to 200 characters, the same cap as the description of the transactions (the card expense is captured in the same form). No source for the cap; alternative: 100, like the fixed charge.
6. **`value`** (CA-RF26-13 to CA-RF26-15). Recommended: greater than 0, with no upper cap and with decimals (same as `amount` of the transactions and `value` of the charge). No explicit source for the range.
7. **`installments`** (CA-RF26-16 to CA-RF26-18). Recommended: integer between 1 and 60 inclusive. Source: RF-26 and the logical model only say «number of installments»; **there is no source for the cap**: 60 is the usual maximum of Colombian cards and avoids absurd projections (RF-31 projects up to the last installment). Alternatives: another cap (for example 36 or 120) or none (just integer ≥ 1).
8. **`date`** (CA-RF26-19, CA-RF26-20). Recommended: required, with no default value, stores the instant as it arrives, and accepts past, present and future dates (like RF-09 for movements). Source: the logical model marks it with an index and ADR-014 counts the purchase in the month of the purchase; RF-26 does not list it as user data, so 5.2.3 may default it to «today». Alternative: the schema gives it «now» by default.
9. **`firstPayment`** (CA-RF26-21 to CA-RF26-23). Recommended: required and normalized to **day 1 at 00:00 UTC of its month**, like the `period` of the savings goals; RF-26 and CU-14 speak of the «month of the first payment», not of a day. This way the month of the last payment (5.2.2) is a sum of months with no end-of-month problems (31 January + 1 month). The schema does **not** compare `firstPayment` with `date` (it can be the same month, the next one or, if the user transcribes a purchase already in progress, an earlier one). Alternatives: store the day as is, or require that it is not earlier than the month of the purchase.
10. **`appliedEffectiveAnnualRate`** (CA-RF26-24, CA-RF26-25). Recommended: required, fraction between 0 and 1 inclusive, 0 allowed; exactly the same rule as `effectiveAnnualRate` of the card (CA-RF24-10 to CA-RF24-13). Source: Technical Design 2.2 (it is copied when registering) and the decision to store it as a fraction (29,21 % = 0,2921).
11. **Copied `interestFreeSingleInstallment`** (CA-RF26-26, CA-RF26-27). Recommended: required and **without** a default value. Why: if the 5.2.3 service forgot to copy it, a default value `false` would silently produce an installment with interest where it should have been interest-free; with no default value the omission fails on save. Source: developer's decision (note of D10 in 5.1.2). The Technical Design Document (logical model) must be updated with this field. Alternative: optional with `false` by default, as on the card.
12. **Indexes** (CA-RF26-28, CA-RF26-29). Recommended: a compound index `{ userId: 1, date: -1 }` (expense by category of the month, like `transactions`) and one by `cardId` (projection and monthly total of a card, RF-30 and RF-31). Source: the logical model marks `userId`, `cardId` and `date` with an index; grouping them this way is a performance decision, with no source. No uniqueness constraint (two identical purchases are legitimate). Alternative: three simple indexes, just as the logical model draws them.
13. **Existence and owner of `cardId` and `categoryId`** (CA-RF26-07, CA-RF26-09). Recommended: the schema only requires an `ObjectId`; that the card and the category exist and belong to the user (404 otherwise, like CA-RF27-04 of the template) is checked by the service of 5.2.3. Same as D7 of 5.1.1.
14. **Fields the logical model does not include** (CA-RF26-02). Recommended: do not add installment, interest, balance, month of the last payment (all of that is calculated, RNF-11), paid status, nor a `transactionId` that links the advance with its money-received transaction; no RF asks for it. If 5.2.3 needs that link to edit or delete an advance, it is requested as a separate change (ADR-003). **Modified on 2026-11-13 (5.2.3, D12 option A):** the developer approved adding `transactionId` (see CA-RF28-25 and CA-RF26-02).

---

## RF-26 — Register credit card purchases

### Shape of the document

#### CA-RF26-01 — A valid purchase is accepted and keeps its values

- **Given** a valid `userId`, `cardId` and `categoryId`
- **When** a purchase is created with `description` «Televisor», `value` 1254700, `installments` 12, `date` 2026-11-10T15:00:00.000Z, `firstPayment` 2026-12-01T00:00:00.000Z, `appliedEffectiveAnnualRate` 0,2921 and `interestFreeSingleInstallment` `false`, without giving `type`
- **Then** the validation reports no errors and the document keeps those values (the rate exactly `0,2921`, the value unrounded) and `type` is `PURCHASE` (reference case from the promoter's spreadsheet: installment $119.802,13, which 5.2.2 calculates)

#### CA-RF26-02 — The document stores only the model's fields: nothing calculated

- **Given** the card purchase schema
- **When** its fields are listed
- **Then** they are exactly `userId`, `cardId`, `categoryId`, `type`, `description`, `value`, `installments`, `date`, `firstPayment`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment` and `transactionId` (plus `_id`, `__v`, `createdAt` and `updatedAt`); there is **no** installment, interest, balance, month-of-last-payment or paid-status field, because all of that is calculated (RNF-11) and the entity is anemic

> Modified on 2026-11-13 (5.2.3, D12 option A): `transactionId` was added to the list; previously the criterion forbade any associated-transaction field. Its test (`credit-purchase.schema.spec.ts`) changes in the same direction.

#### CA-RF26-03 — The collection is named `creditpurchases` and records creation and modification dates

- **Given** the card purchase schema
- **When** its options are read
- **Then** the collection is `creditpurchases` and `timestamps` is active

### User, card and category

#### CA-RF26-04 — `userId` is a user reference (ObjectId), named exactly that

- **Given** the card purchase schema
- **When** the `userId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `User` (ADR-001) and is named exactly `userId`, so that `AuthService.deleteAccount()` finds and deletes this collection on its own (RF-04)

#### CA-RF26-05 — Without `userId`, or with one that is not an id, the purchase is rejected

- **Given** a purchase with all other fields valid
- **When** `userId` is absent, is `null`, or is the text `no-es-un-id`
- **Then** the validation fails with an error only on `userId` (there are no system purchases: it always belongs to a user)

#### CA-RF26-06 — `cardId` is a reference to the card (ObjectId)

- **Given** the card purchase schema
- **When** the `cardId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `Card` (ADR-001: the purchase does not embed the card)

#### CA-RF26-07 — Without `cardId`, or with one that is not an id, the purchase is rejected

- **Given** a purchase with the other fields valid
- **When** `cardId` is absent, is `null`, or is the text `no-es-un-id`
- **Then** the validation fails with an error only on `cardId` (a purchase always belongs to a card; that the card exists and belongs to the user is verified by the service, not the schema)

#### CA-RF26-08 — `categoryId` is a reference to the category (ObjectId)

- **Given** the card purchase schema
- **When** the `categoryId` field is inspected
- **Then** it is of type `ObjectId` with a reference to `Category` (ADR-001)

#### CA-RF26-09 — Without `categoryId`, or with one that is not an id, the purchase is rejected

- **Given** a purchase with the other fields valid
- **When** `categoryId` is absent, is `null`, or is the text `no-es-un-id`
- **Then** the validation fails with an error only on `categoryId` (the purchase counts by its category in the month of the purchase, ADR-014; that the category exists and is visible to the user is verified by the service)

> Pending decision: D4 proposes that the category be required on the advance too, although RF-28 and CU-15 do not ask for it.

### Description

#### CA-RF26-10 — Without a description it is rejected

- **Given** a purchase with the other fields valid
- **When** `description` is absent, is `null`, is an empty text or contains only spaces (`"   "`)
- **Then** the validation fails with an error only on `description`

#### CA-RF26-11 — The description is stored without extra spaces

- **Given** a purchase with the other fields valid
- **When** `description` is `"  Televisor  "`
- **Then** the validation reports no errors and the stored description is `"Televisor"`

#### CA-RF26-12 — Maximum length of the description

- **Given** a purchase with the other fields valid
- **When** `description` has 200 characters, and in another purchase it has 201
- **Then** the 200-character one passes the validation and the 201-character one fails with an error only on `description`

> Pending decision: the cap of 200 characters is in no RF (D5).

### Value

#### CA-RF26-13 — Without a value, or with a value that is not a number, it is rejected

- **Given** a purchase with the other fields valid
- **When** `value` is absent, is `null`, or is the text `caro`
- **Then** the validation fails with an error only on `value`

#### CA-RF26-14 — A zero or negative value is rejected

- **Given** a purchase with the other fields valid
- **When** `value` is 0 or −1254700
- **Then** the validation fails with an error only on `value` (a purchase without value generates no installments)

#### CA-RF26-15 — A positive value is accepted, with no upper cap and unrounded

- **Given** a purchase with the other fields valid
- **When** `value` is 1, 1254700, 1500000,5 or 999999999
- **Then** all pass the validation and keep their value unrounded (RNF-11)

### Number of installments

#### CA-RF26-16 — Without a number of installments, or with one that is not a number, it is rejected

- **Given** a purchase with the other fields valid
- **When** `installments` is absent, is `null`, or is the text `doce`
- **Then** the validation fails with an error only on `installments`

#### CA-RF26-17 — An integer number of installments within the range is accepted

- **Given** a purchase with the other fields valid
- **When** `installments` is 1, 12 or 60
- **Then** all three pass the validation and keep their value (a single installment is valid: it is the case of the card with `interestFreeSingleInstallment`)

#### CA-RF26-18 — Installments of zero, negative, non-integer or above the maximum are rejected

- **Given** a purchase with the other fields valid
- **When** `installments` is 0, −1, 12,5 or 61
- **Then** each fails with an error only on `installments`

> Pending decision: the maximum of 60 installments is in no RF or ADR (D7).

### Dates

#### CA-RF26-19 — Without a purchase date, or with one that is not a date, it is rejected

- **Given** a purchase with the other fields valid
- **When** `date` is absent, is `null`, or is the text `ayer`
- **Then** the validation fails with an error only on `date`

#### CA-RF26-20 — The purchase date is stored as is and admits past, present and future

- **Given** a purchase with the other fields valid
- **When** `date` is 2026-11-10T15:00:00.000Z, 2020-01-31T23:59:59.000Z (past and end of month) or 2030-06-15T00:00:00.000Z (future)
- **Then** all three pass the validation and keep exactly that instant, without moving it to day 1 or to midnight (the purchase counts in the month of that date, ADR-014)

#### CA-RF26-21 — Without a month of the first payment, or with one that is not a date, it is rejected

- **Given** a purchase with the other fields valid
- **When** `firstPayment` is absent, is `null`, or is the text `pronto`
- **Then** the validation fails with an error only on `firstPayment`

#### CA-RF26-22 — The month of the first payment is stored as day 1 of its month at 00:00 UTC

- **Given** a purchase with the other fields valid
- **When** `firstPayment` is 2026-12-15T10:30:00.000Z, 2026-01-31T23:59:59.000Z, 2026-02-28T12:00:00.000Z, 2026-12-01T00:00:00.000Z or the text `2026-03-20`
- **Then** all pass the validation and are stored as 2026-12-01, 2026-01-01, 2026-02-01, 2026-12-01 and 2026-03-01, each at 00:00:00.000 UTC (the month of the last payment of 5.2.2 is obtained by adding months to a day 1, with no end-of-month problems)

#### CA-RF26-23 — The schema does not compare the month of the first payment with the purchase date

- **Given** a purchase with `date` 2026-11-10T15:00:00.000Z
- **When** `firstPayment` is November 2026 (the same month), December 2026 (the next) or October 2026 (earlier)
- **Then** all three pass the validation (decision D9: if the service wants to restrict it, 5.2.3 decides)

> Pending decision: no RF defines whether the first payment can be earlier than the month of the purchase (D9).

### Rate and flag copied from the card

#### CA-RF26-24 — Without an applied rate, or with one that is not a number, it is rejected

- **Given** a purchase with the other fields valid
- **When** `appliedEffectiveAnnualRate` is absent, is `null`, or is the text `alta`
- **Then** the validation fails with an error only on `appliedEffectiveAnnualRate` (without the copied rate the installment cannot be calculated; rate 0 is not «no rate»)

#### CA-RF26-25 — Range of the applied rate: from 0 to 1, both included

- **Given** a purchase with the other fields valid
- **When** `appliedEffectiveAnnualRate` is 0, 0,0001, 0,2921 or 1, and in other purchases it is −0,01, 1,0001 or 29,21
- **Then** the first four pass the validation and keep their value unrounded (with rate 0 the installment is `V/n`, ADR-014); the others fail with an error only on `appliedEffectiveAnnualRate` (negative, greater than 100 % E.A., or a percentage sent where a fraction was expected)

#### CA-RF26-26 — Without the copied `interestFreeSingleInstallment` flag, or with one that is not boolean, it is rejected

- **Given** a purchase with the other fields valid
- **When** `interestFreeSingleInstallment` is absent, is `null`, or is the text `quizás`
- **Then** the validation fails with an error only on `interestFreeSingleInstallment` (there is no default value: if the service does not copy the card's flag, the purchase is not saved instead of being miscalculated)

#### CA-RF26-27 — The flag accepts `true` and `false` and keeps them

- **Given** a purchase with the other fields valid
- **When** `interestFreeSingleInstallment` is `true`, or `false`
- **Then** both pass the validation and keep their value (`false` is not confused with «absent»)

### Indexes

#### CA-RF26-28 — There are indexes by user with date and by card

- **Given** the card purchase schema
- **When** its indexes are read
- **Then** there is an index whose first key is `userId` and includes `date` (the expense by category of a month queries the user's purchases by date, ADR-014) and another whose first key is `cardId` (the monthly total and the projection of a card add up its purchases, RF-30 and RF-31)

#### CA-RF26-29 — Two identical purchases are legitimate

- **Given** the card purchase schema
- **When** its indexes are read
- **Then** none is unique: the model does not prevent two purchases with the same description, value and date on the same card (it is not deduplicated by content)

### Module and account deletion

#### CA-RF26-30 — `CardsModule` registers the `CreditPurchase` model

- **Given** `CardsModule` compiled in a test (with the models replaced by in-memory collections)
- **When** the provider `getModelToken('CreditPurchase')` is requested
- **Then** it exists (the model name is the class name, like that of `Card` and `RecurringCharge`), so that the 5.2.3 service can inject it and `AuthService.deleteAccount()` discovers it among the registered models

#### CA-RF26-31 — When the account is deleted, its purchases are deleted

- **Given** a user with purchases (one `PURCHASE` and one `CASH_ADVANCE`) and another user with purchases
- **When** the first deletes their account (RF-04, `DELETE /users/me`)
- **Then** no purchase with their `userId` remains and the other user's purchases stay intact

---

## RF-28 — Register cash advances of a card

The advance is stored in the same collection as the purchase, with `type` `CASH_ADVANCE`; everything a purchase requires, an advance requires (CA-RF26-01 to CA-RF26-27). Its money-received transaction (classification `BORROWED_MONEY`, with `cardId`) is created by the 5.2.3 service and is not covered here.

#### CA-RF28-01 — A valid advance is accepted and keeps its type

- **Given** a valid `userId`, `cardId` and `categoryId`
- **When** a purchase is created with `type` `CASH_ADVANCE`, `description` «Avance en efectivo», `value` 500000, `installments` 6, `date` 2026-11-10T15:00:00.000Z, `firstPayment` 2026-12-01T00:00:00.000Z, `appliedEffectiveAnnualRate` 0,2921 and `interestFreeSingleInstallment` `false`
- **Then** the validation reports no errors and the document keeps `type` `CASH_ADVANCE` and the other values

#### CA-RF28-02 — The type is `PURCHASE` if not given

- **Given** a purchase with the other fields valid and without `type`
- **When** it is created
- **Then** the validation reports no errors and `type` is `PURCHASE`

#### CA-RF28-03 — The type accepts only `PURCHASE` and `CASH_ADVANCE`

- **Given** a purchase with the other fields valid
- **When** `type` is `PRESTAMO`, `avance` (in lowercase), an empty text, `null` or the number 1
- **Then** each fails with an error only on `type` (closed enumeration validated in the schema, like `GoalType` and `FlowType`)

#### CA-RF28-04 — The enumeration has exactly two values

- **Given** the card purchase schema
- **When** the allowed values of the `type` field are read
- **Then** they are exactly `PURCHASE` and `CASH_ADVANCE`

#### CA-RF28-05 — An advance requires the same data as a purchase

- **Given** a purchase with `type` `CASH_ADVANCE` and the other fields valid
- **When** it lacks `categoryId`, or `installments`, or `firstPayment`, or `appliedEffectiveAnnualRate`, or `interestFreeSingleInstallment` (each case separately)
- **Then** each fails with an error only on the missing field (the advance is a purchase deferred in installments and is projected just like it, RF-28)

> Pending decision: that the advance carries a required category is not stated by RF-28 or CU-15 (D4).

---

## Criteria index of package 5.2.1

- **RF-26:** CA-RF26-01 to CA-RF26-31. Shape of the document: 01 to 03; user, card and category: 04 to 09; description: 10 to 12; value: 13 to 15; installments: 16 to 18; dates: 19 to 23; copied rate and flag: 24 to 27; indexes: 28 and 29; module and account deletion: 30 and 31.
- **RF-28:** CA-RF28-01 to CA-RF28-05.
- **Total:** 36 criteria.

### Criteria with «Pending decision»

CA-RF26-09 and CA-RF28-05 (D4), CA-RF26-12 (D5), CA-RF26-18 (D7) and CA-RF26-23 (D9). The 14 decisions were approved on 2026-11-12.

---

## Package 5.2.2 — Calculate the installment of an installment purchase with effective annual rate, TDD (RF-27)

Status: Approved (2026-11-12)

### Scope

Covered is **only the calculation**, with no endpoints, no database and no Nest service: (1) the conversion of the effective annual rate to the equivalent monthly rate, (2) the fixed monthly installment of a purchase (installment purchase or advance, RF-26 and RF-28) and (3) the month of the last payment (RF-27: «the estimated value of each installment … and the month of the last payment»). It is the calculation that will be reused by the purchase registration (5.2.3, to show the installment before saving, CU-14 step 3) and by the projection and the card payment (5.3.1 and 5.3.2). **Not** covered: the CRUD of purchases and advances nor the preview over HTTP (5.2.3), the monthly total, the balance and the projection by month (RF-30 and RF-31, 5.3.1), the card payment (5.3.2), the total interest nor an installment schedule (decision D7) nor the check that the card or the category exist (done by the 5.2.3 service). Of the template's example, CA-RF27-03 (the rate change does not recalculate earlier purchases) is covered here only to the extent that corresponds to a pure function (CA-RF27-19: it uses the purchase's rate and no other); the test with saved purchases and edited cards arrives in 5.2.3, and CA-RF27-04 (404 for someone else's card) belongs to 5.2.3.

### Sources

- RF-27 (Requirements Specification): «view the estimated value of each installment of a card purchase, calculated with the card's equivalent monthly rate, and the month of the last payment». «The card's» is understood as the rate **copied into the purchase** (`appliedEffectiveAnnualRate`), not the card's current one: this is set by the Technical Design Document (section 2.2 and 4.3: «the current rate is copied into the purchase») and ADR-014; RF-25 confirms it (the new rate applies only to later purchases).
- ADR-014: «The monthly rate is calculated as (1 + EA)^(1/12) − 1 and the installment as V · i / (1 − (1 + i)^(−n)), or V / n when the rate is zero». Calculations use full precision and are rounded to the peso only when displayed. `CLAUDE.md` (section 5, «Installment of a purchase»): adds that the installment is `V / n` also when it is a **single installment** on a card with `interestFreeSingleInstallment`, and that the installment is **not stored**: it is calculated (RNF-11).
- Technical Design Document, CU-14: step 3 «the system calculates the installment with the equivalent monthly rate and shows the installment and the month of the last payment»; alternative 2a «a single installment on a card marked interest-free: the installment equals the value of the purchase». The services diagram lists `CardsService.calculateInstallment(compra)`.
- RNF-11 (Requirements Specification): calculations are done in the backend with full precision and rounded to the peso only when presenting.
- EDT Dictionary, 5.2.2: «Write the tests first with the reference cases from the promoter's spreadsheet and then implement the conversion of E.A. rate to monthly and the calculation of the fixed installment, including the interest-free single installment»; acceptance: «they match to the peso with the reference cases (for example, $1.254.700 in 12 installments at E.A. 29,21 % gives an installment of $119.802)».
- `CreditPurchase` schema (5.2.1, already in `develop`): `value` greater than 0; `installments` integer from 1 to 60 (D7, no source for the cap); `appliedEffectiveAnnualRate` fraction from 0 to 1 (0,2921 = 29,21 %); `interestFreeSingleInstallment` boolean, required and without a default value; `firstPayment` always day 1 at 00:00 UTC of its month. The month of the last payment is obtained by adding months to that day 1, with no end-of-month problems (CA-RF26-22).
- Repo convention for pure calendar functions (`src/reports/period.ts`, `src/reports/rango-months.ts`, `src/common/primer-dia-del-month.ts`): months and dates in UTC, arithmetic by month index, no dependency on the database.

### Reference values and how they were obtained

- **From the promoter's spreadsheet:** $1.254.700 in 12 installments at E.A. 29,21 % → installment of $119.802,13 (to 2 decimals; the EDT Dictionary cites it as $119.802 «to the peso»). It is the **only** value that comes from the spreadsheet: the documents do not include the Numbers spreadsheet or other cases.
- **Calculated by the tester** with the ADR-014 formula in double precision (Node) and, for 13 of the cases ($1.254.700 in 12, 24, 36 and 60 installments; $500.000 in 3 and 6; $100.000 in 2; $1 in 12; $0,01 in 3; $999.999.999 in 60 and in 12 with rate 1; $1.000.000 in 12 with rates 0,2 and 1; the rest, such as $1.254.700 in 6 installments, only with the formula), **checked with a second independent method**: a binary search for the installment that leaves the balance at zero after `n` payments (`balance = balance · (1 + i) − installment`); both agree with a relative difference smaller than 1e-14. The promoter's 12-installment case also matches the direct calculation `119.802,1331718775`. The 1 % monthly case matches the standard amortization table of a $1.000.000 loan over 12 months at 1 % monthly (installment $88.848,79). The monthly rate of 12 % E.A. (0,9489 %) and that of 100 % E.A. (5,9463 % = 2^(1/12) − 1) are known rate-conversion values.
- Table of installments with E.A. 29,21 % (i = 0,02158539913422497): $1.254.700 in 6, 12, 24, 36 and 60 installments → 225.196,278855, 119.802,133172, 67.534,721989, 50.487,483510 and 37.493,902150; $500.000 in 3 and 6 installments → 173.913,014933 and 89.741,085062.
- **Tolerance when verifying** (decision D8): the spreadsheet's value with 2 decimals (`toBeCloseTo(119802.13, 2)`, difference smaller than 0,005); the ones calculated by the tester with 6 decimals when the installment is smaller than 1.000.000 and with 4 when it is larger (the double-precision error grows with the magnitude). Never compared against a value rounded to the peso: the function **does not round**.

### Name contract (approved)

- File `src/cards/credit-installment.ts`, with exported **pure functions**, with no dependencies on Nest, Mongoose or the database (they may import types). The tests import from that file, which the implementer creates.
- `calculateMonthlyRate(effectiveAnnualRate: number): number` — equivalent monthly rate, `(1 + EA)^(1/12) − 1`.
- `calculateInstallment(compra: { value: number; installments: number; appliedEffectiveAnnualRate: number; interestFreeSingleInstallment: boolean }): number` — unrounded monthly installment. It receives an object with those four fields (the names of `CreditPurchase`); any other property of the object is ignored.
- `calculateLastPaymentMonth(firstPayment: Date, installments: number): Date` — day 1 at 00:00:00.000 UTC of the month of the last installment.
- The errors are `RangeError` with a message that starts with the field name (D4). The tests verify the class and that the message contains the field name, not the full text.

### Decisions approved by the developer (2026-11-12)

The developer approved the recommended option in all nine decisions; the criteria below already reflect it. None of these rules is defined in an RF or an ADR, except where cited; each one states its backing and its alternative.

1. **Where the calculation lives** (name contract; all criteria). Recommended: **pure functions in their own file** (`src/cards/credit-installment.ts`), with no dependency injection; easy to test without Nest or a database and reusable by 5.2.3, 5.3.1 and 5.3.2. Source: none sets the place. The services diagram of the Technical Design Document lists `CardsService.calculateInstallment(compra)` and the EDT Dictionary speaks of an «installment calculation service»: the recommendation **does not contradict** the design, but interprets it this way: when `CardsService` needs to expose `calculateInstallment(compra)` (5.2.3 or 5.3.1), it will do so by delegating to these functions; that method is not tested here. Alternative: a `CardsService` method (forces building the service with its models in each unit test and drags in dependencies the calculation does not need).
2. **Names and signature** (name contract). Recommended: the three functions above, in Spanish, with the same style as `resolvePeriod` and `monthsBetween`; `calculateLastPaymentMonth` separate from `calculateInstallment` (they have different inputs and 5.3.1 uses them separately). Alternatives: positional arguments `(value, installments, effectiveAnnualRate, interestFreeSingleInstallment)` (four parameters of the same look with a boolean at the end, easy to get wrong) or a single function that returns `{ installment, lastPaymentMonth }`.
3. **Shape of the input** (CA-RF27-19, CA-RF27-20). Recommended: an **object with the purchase's fields** (`value`, `installments`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`), not a Mongoose document nor the `CreditPurchase` class: this way it serves for an already saved purchase and for the CU-14 preview (the purchase does not exist yet and is assembled with the rate and flag the card has today, which are the ones that will be copied on saving). Alternative: receive only numbers.
4. **Invalid inputs** (CA-RF27-04, CA-RF27-21 to CA-RF27-25, CA-RF27-32, CA-RF27-33). Recommended: **throw `RangeError`** with the field name at the start of the message, without returning `NaN` or a default value, and without depending on `HttpException` (the function knows nothing about HTTP; 5.2.3 already responds `400` with the DTO before calling it). The same rules as the 5.2.1 schema are re-validated (finite value greater than 0, with no cap; installments integer from 1 to 60; rate from 0 to 1) and in addition `interestFreeSingleInstallment` is required to be a boolean: if it were missing, the calculation would silently include interest, the same risk for which the schema gives it no default value (D11 of 5.2.1). Numeric text (`"12"`) is also rejected: the function receives numbers. Why validate again: it is a public function reused by other packages and a `NaN` inside an amount of money propagates without warning. Alternatives: throw `BadRequestException` (responds `400` without translating, but couples the calculation to HTTP), return `NaN`, or not validate and trust the schema.
5. **A single installment with a rate greater than 0 and without the flag** (CA-RF27-10). Recommended: the formula is applied as is, which for `n = 1` gives `V · (1 + i)`: one month of interest (example: $80.000, E.A. 29,21 % → $81.726,83). Source: ADR-014 defines the exception only for «zero rate» and `CLAUDE.md` and CU-14 only for cards with `interestFreeSingleInstallment`; RF-24 exists precisely to distinguish the cards that defer the single installment without interest from those that do not. Alternative: always treat `n = 1` as `V / n` (it would make the flag unnecessary, against RF-24 and CU-14).
6. **Month of the last payment** (CA-RF27-26 to CA-RF27-31). Recommended: return a `Date` (the same type as `firstPayment`) on **day 1 at 00:00:00.000 UTC** of the month `firstPayment + (installments − 1)` months, with per-month arithmetic in UTC, regardless of the day and hour of `firstPayment` (the function tolerates an unnormalized date and uses its month in UTC), with correct year crossing, without modifying the received date; one installment → the same month. Source: CU-14 («month of the last payment») and the normalization to day 1 UTC of CA-RF26-22; the formula `firstPayment + (installments − 1)` is the one from the assignment, with no source of its own in the documents. Alternatives: return a `YYYY-MM` text like the reports, or require that `firstPayment` already comes normalized.
7. **What is returned** (all the installment ones). Recommended: only the installment, a number. The total interest (`installment · n − value`), the interest per month and the schedule are not calculated here: RF-27 asks for the installment and the month of the last payment, and the projection by month belongs to 5.3.1. Note: the template's example (CA-RF27-02) says «the interest is $0»; that is deduced from the installment (`80.000 · 1 − 80.000`) and tested as a property in CA-RF27-09 without adding functions. Alternative: also return the total interest.
8. **Precision and tolerance** (all the installment ones). Recommended: the function does not round (RNF-11); the tests use the tolerances of «Reference values» and expressly check that the result keeps decimals beyond the second (CA-RF27-06). The EDT Dictionary says «they match to the peso» ($119.802), but `CLAUDE.md` and the spreadsheet give $119.802,13: the more exact value is verified, which includes the other. Alternative: round the installment to the peso or to 2 decimals inside the calculation (against RNF-11, and the projection would accumulate the error).
9. **Positive rates close to zero** (CA-RF27-15). Recommended: no special threshold; the direct formula must give a finite result very close to `V / n` and, if the double-precision calculation of the monthly rate turns out to be exactly 0, `V / n` is applied. There is no source; it is just the consequence of the formula dividing by `i` at the limit.

---

## RF-27 — Calculate the installment and the month of the last payment of an installment purchase

### Equivalent monthly rate

#### CA-RF27-01 — The equivalent monthly rate of 29,21 % E.A.

- **Given** an effective annual rate of 0,2921 (29,21 %)
- **When** the equivalent monthly rate is calculated
- **Then** it is `(1 + 0,2921)^(1/12) − 1` = 0,02158539913422497 (verifiable with `toBeCloseTo(0.02158539913422497, 12)`), without multiplying it by 100 or dividing the annual rate by 12 (the monthly rate is **not** 0,2921 / 12 = 0,02434)

#### CA-RF27-02 — Other known conversions

- **Given** the effective annual rates 0, 0,12, 1 and `1,01^12 − 1` (the one equivalent to 1 % monthly)
- **When** the monthly rate of each is calculated
- **Then** they are 0 (exactly 0), 0,009488792934583046, 0,05946309435929531 (= 2^(1/12) − 1) and 0,01 (to 12 decimals)

#### CA-RF27-03 — Compounding the monthly rate 12 times returns the annual one

- **Given** the effective annual rates 0,0001, 0,05, 0,2921, 0,5 and 1
- **When** the monthly rate `i` of each is calculated
- **Then** `(1 + i)^12 − 1` equals the starting annual rate with a difference smaller than 1e-12, and `i` is always greater than 0 and smaller than the annual rate

#### CA-RF27-04 — An invalid annual rate is rejected

- **Given** an effective annual rate of −0,01, 1,0001, 29,21 (a percentage where a fraction is expected), `NaN`, `Infinity`, the text `"0.2921"`, `null` or `undefined`
- **When** the monthly rate is calculated
- **Then** it throws `RangeError` with a message that contains `effectiveAnnualRate` (decision D4); rate 0 and rate 1 are accepted

### Monthly installment: reference case and full precision

#### CA-RF27-05 — Reference case from the promoter's spreadsheet

- **Given** a purchase of $1.254.700 in 12 installments with applied rate 0,2921 and without interest-free single installment (`interestFreeSingleInstallment` `false`)
- **When** the installment is calculated
- **Then** it is $119.802,13 (`toBeCloseTo(119802.13, 2)`; the full value is 119.802,1331718775, which is verified with `toBeCloseTo(119802.1331718775, 6)`), with the monthly rate `(1 + 0,2921)^(1/12) − 1` and the formula `V · i / (1 − (1 + i)^(−n))`

#### CA-RF27-06 — The installment is returned with full precision, unrounded

- **Given** the reference case ($1.254.700, 12 installments, 0,2921) and the one of $500.000 in 6 installments with 0,2921 (installment 89.741,08506207)
- **When** the installments are calculated
- **Then** the returned values are **not** equal to their rounding to the peso or to 2 decimals (119.802,13 and 89.741,09), but to the full ones (`119802.1331718775` and `89741.08506207002`, to 6 decimals): rounding is done only when presenting (RNF-11)

#### CA-RF27-07 — More reference values with E.A. 29,21 %

- **Given** the applied rate 0,2921, without interest-free single installment, and the value and installments of each case
- **When** the installment is calculated
- **Then** the result is, to 6 decimals: $1.254.700 in 6 installments → 225.196,278855; in 24 installments → 67.534,721989; in 36 installments → 50.487,483510; in 60 installments → 37.493,902150; $500.000 in 6 installments → 89.741,085062; in 3 installments → 173.913,014933; $100.000 in 2 installments → 51.624,666866

#### CA-RF27-08 — Reference values with other rates

- **Given** a purchase of $1.000.000 in 12 installments, without interest-free single installment, and the applied rate of each case
- **When** the installment is calculated
- **Then** with `1,01^12 − 1` (1 % monthly) it is 88.848,788678 (the standard amortization table gives $88.848,79); with 0,2 it is 91.856,822998; with 1 (100 % E.A.) it is 118.926,188719; with 0,0001 it is 83.337,847084 (all to 6 decimals; the last one matches the zero-balance search)

### Monthly installment: zero rate, single installment and the flag

#### CA-RF27-09 — With rate 0 the installment is the value divided by the installments, with or without the flag

- **Given** a purchase with `appliedEffectiveAnnualRate` 0 and `interestFreeSingleInstallment` `false`, and the same with `true`
- **When** the installment of $1.200.000 in 12 installments, that of $1.254.700 in 12 installments and that of $80.000 in 1 installment are calculated
- **Then** the installments are 100.000, 104.558,333333 (to 6 decimals) and 80.000 in both cases (`V / n`, ADR-014); in all of them, `installment · installments` equals the value (the interest is $0)

#### CA-RF27-10 — An installment with the flag activated charges no interest

- **Given** a purchase with `interestFreeSingleInstallment` `true`, `installments` 1 and applied rate 0,2921, and another equal one with rate 1
- **When** the installment of $80.000 and that of $1.254.700 are calculated
- **Then** the installments are exactly 80.000 and 1.254.700, regardless of the rate (CU-14, alternative flow 2a); the interest (`installment · 1 − value`) is $0

#### CA-RF27-11 — An installment without the flag does charge one month of interest

- **Given** a purchase with `interestFreeSingleInstallment` `false`, `installments` 1 and applied rate 0,2921
- **When** the installment of $80.000 and that of $1.254.700 are calculated
- **Then** the installments are $81.726,831931 and $1.281.783,200294 (to 6 decimals; `V · (1 + 0,2921)^(1/12)`), greater than the value of the purchase (decision D5; with rate 0 it would be `V / n`, CA-RF27-09)

#### CA-RF27-12 — The flag does not remove the interest when there is more than one installment

- **Given** a purchase of $1.254.700 in 12 installments with applied rate 0,2921 and `interestFreeSingleInstallment` `true`, and another of $100.000 in 2 installments with the same rate and flag
- **When** the installments are calculated
- **Then** they are 119.802,133172 and 51.624,666866 (to 6 decimals), equal to those of the same purchases with the flag at `false` (the reference case does not change with the flag); and greater than `V / n`

### Monthly installment: size and range edges

#### CA-RF27-13 — The valid extremes of installments and rate are calculated

- **Given** a purchase of $1.000.000 with applied rate 0,2921 and without the flag
- **When** it is calculated with 1 installment, with 60 installments and, with rate 1 and 12 installments, and with rate 0 and 60 installments
- **Then** the four results are finite numbers greater than 0 and are worth, to 6 decimals: 1.021.585,399134 (one installment: `1.000.000 · (1 + 0,2921)^(1/12)`), 29.882,762533 (60 installments), 118.926,188719 (rate 1, 12 installments) and 16.666,666667 (rate 0, `1.000.000 / 60`)

> Note: the cap of 60 installments comes from D7 of 5.2.1 (approved on 2026-11-12; no source in the RFs or the ADRs).

#### CA-RF27-14 — Very small and very large values

- **Given** the applied rate 0,2921 and without the flag
- **When** the installment of $0,01 in 3 installments, of $1 in 12 installments, of $999.999.999 in 60 installments and of $999.999.999 in 12 installments with rate 1 is calculated
- **Then** the installments are 0,003478 (6 decimals), 0,095483 (6 decimals), 29.882.762,5028 (4 decimals) and 118.926.188,5997 (4 decimals); none is `NaN`, infinite or negative, and the installment grows in proportion to the value (the installment of $2.509.400 is double that of $1.254.700, with the same rate and installments)

#### CA-RF27-15 — A positive rate close to zero behaves like rate zero

- **Given** a purchase of $1.254.700 in 12 installments and, in each case, the applied rate 1e-16, 1e-15 and 1e-10
- **When** the installment is calculated
- **Then** the result is finite and within 0,0001 of `V / n` = 104.558,333333 (it is neither `NaN` nor infinite because of the division by a tiny monthly rate; decision D9)

### Monthly installment: properties that must always hold

#### CA-RF27-16 — The installments amortize the value exactly

- **Given** the purchases of $1.254.700 in 12 installments, $1.254.700 in 60 installments, $500.000 in 6 installments and $1.000.000 in 24 installments, all with applied rate 0,2921
- **When** the installment `c` is calculated and the balance is simulated (`balance = balance · (1 + i) − c`, with `i` the monthly rate of CA-RF27-01, over `n` payments, starting at the value of the purchase)
- **Then** the final balance is 0 with a difference smaller than 0,0001 (the fixed installment covers principal and interest)

#### CA-RF27-17 — The installment goes down as the installments increase and up as the rate increases

- **Given** a purchase of $1.254.700 with rate 0,2921
- **When** the installment is calculated with 1, 2, 3, 6, 12, 24, 36 and 60 installments, and with 12 installments and rates 0, 0,1, 0,2921 and 1
- **Then** the installments strictly go down as the number of installments goes up and strictly go up as the rate goes up; the total paid (`installment · n`) is greater than the value whenever the rate is greater than 0 and `n` greater than 1 (and grows with `n`), and equals the value with rate 0

#### CA-RF27-18 — The calculation neither changes nor stores anything

- **Given** a purchase (object) frozen with `Object.freeze`, with the four fields
- **When** the installment is calculated twice
- **Then** it throws no write error, both calls give exactly the same number and the object stays the same (pure function; the installment is not stored, RNF-11)

#### CA-RF27-19 — It uses the rate copied into the purchase, not another rate

- **Given** a purchase with `appliedEffectiveAnnualRate` 0,2921 that also carries other properties, among them `effectiveAnnualRate` 0,5 and `interestFreeSingleInstallment` `false` (as a purchase could arrive with its card attached)
- **When** the installment of $1.254.700 in 12 installments is calculated
- **Then** it is $119.802,13 (that of 0,2921, not that of 0,5): the calculation uses only `value`, `installments`, `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment`, so changing the card's rate does not recalculate earlier purchases (RF-25, ADR-014; the test with the real card arrives in 5.2.3)

#### CA-RF27-20 — It works for a purchase not yet saved and for an advance

- **Given** an object with only `value`, `installments`, `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment` (without `_id`, `cardId`, dates or `type`, as in the CU-14 preview), and another object that also has `type` `CASH_ADVANCE`
- **When** the installment of $500.000 in 6 installments with rate 0,2921 is calculated
- **Then** both give 89.741,085062 (to 6 decimals): the advance is calculated just like a purchase (RF-28)

### Monthly installment: invalid inputs

All throw `RangeError` with a message that contains the field name (decision D4) and return nothing.

#### CA-RF27-21 — Value that is not a number greater than 0

- **Given** a purchase with the other fields valid
- **When** `value` is 0, −1254700, `NaN`, `Infinity`, `-Infinity`, the text `"1254700"`, `null` or `undefined`
- **Then** it throws `RangeError` with `value` in the message; on the other hand `value` 0,01 is accepted

#### CA-RF27-22 — Number of installments out of range or not an integer

- **Given** a purchase with the other fields valid
- **When** `installments` is 0, −1, 12,5, 61, `NaN`, `Infinity`, the text `"12"`, `null` or `undefined`
- **Then** it throws `RangeError` with `installments` in the message; 1 and 60 are accepted

#### CA-RF27-23 — Applied rate out of range or not a number

- **Given** a purchase with the other fields valid
- **When** `appliedEffectiveAnnualRate` is −0,01, 1,0001, 29,21 (a percentage where a fraction is expected), `NaN`, `Infinity`, the text `"0.2921"`, `null` or `undefined`
- **Then** it throws `RangeError` with `appliedEffectiveAnnualRate` in the message; 0 and 1 are accepted

#### CA-RF27-24 — An absent flag or one that is not boolean is rejected

- **Given** a purchase with the other fields valid
- **When** `interestFreeSingleInstallment` is `undefined` (absent), `null`, the text `"true"` or the number 1
- **Then** it throws `RangeError` with `interestFreeSingleInstallment` in the message (`false` is not assumed: calculating with interest where it should have been interest-free would be a silent error, decision D4)

#### CA-RF27-25 — With several invalid fields it also fails

- **Given** a purchase with `value` −1, `installments` 0 and `appliedEffectiveAnnualRate` 29,21
- **When** the installment is calculated
- **Then** it throws `RangeError`; the message may mention any of the invalid fields (the order is not specified)

### Month of the last payment

#### CA-RF27-26 — The reference case: 12 installments end eleven months later

- **Given** a purchase with `firstPayment` 2026-12-01T00:00:00.000Z
- **When** the month of the last payment is calculated with 12 installments
- **Then** it is 2027-11-01T00:00:00.000Z (first payment + 11 months, with year crossing; CU-14)

#### CA-RF27-27 — One, two and three installments, with year crossing

- **Given** `firstPayment` 2026-12-01T00:00:00.000Z
- **When** it is calculated with 1, 2 and 3 installments
- **Then** the month of the last payment is 2026-12-01 (the same month), 2027-01-01 and 2027-02-01, each at 00:00:00.000 UTC

#### CA-RF27-28 — Sixty installments

- **Given** `firstPayment` 2026-01-01T00:00:00.000Z, and another purchase with 2026-12-01T00:00:00.000Z
- **When** it is calculated with 60 installments
- **Then** the month of the last payment is 2030-12-01T00:00:00.000Z and 2031-11-01T00:00:00.000Z (five years minus one month after the first)

#### CA-RF27-29 — The day and hour of the first payment do not change the month

- **Given** unnormalized `firstPayment`: 2026-01-31T23:59:59.000Z, 2026-12-31T23:59:59.999Z, 2028-02-29T12:00:00.000Z and 2027-01-01T00:00:00.000Z
- **When** it is calculated with 2, 1, 2 and 1 installment respectively
- **Then** the months of the last payment are 2026-02-01, 2026-12-01, 2028-03-01 and 2027-01-01 (each at 00:00:00.000 UTC): the UTC month of the date is used, with no jumps due to end of month («31 January + 1 month = 3 March» does not happen) or leap year

#### CA-RF27-30 — It always returns day 1 at 00:00 UTC and does not modify the received date

- **Given** a `firstPayment` 2026-03-15T10:30:00.000Z, frozen or copied before calling
- **When** it is calculated with 6 installments
- **Then** the result is 2026-08-01T00:00:00.000Z, it is a new `Date` (not the same object) and the received date keeps exactly its original value

#### CA-RF27-31 — The months function holds the same end to end

- **Given** any normalized `firstPayment` between January 2026 and December 2027 (for example, day 1 of each of those 24 months) and any number of installments between 1 and 60
- **When** the month of the last payment is calculated
- **Then** the number of months between `firstPayment` and the result is always `installments − 1` (counting calendar months: `years · 12 + month`)

#### CA-RF27-32 — Invalid installments in the month calculation

- **Given** a valid `firstPayment`
- **When** `installments` is 0, −1, 12,5, 61, `NaN`, `Infinity`, the text `"12"`, `null` or `undefined`
- **Then** it throws `RangeError` with `installments` in the message (the same rules as CA-RF27-22)

#### CA-RF27-33 — A first payment that is not a valid date is rejected

- **Given** 12 installments
- **When** `firstPayment` is an invalid date (`new Date('no es date')`), `null`, `undefined`, the text `"2026-12-01"` or the number 1796083200000
- **Then** it throws `RangeError` with `firstPayment` in the message (the function receives a `Date`, like the one the schema stores; decision D6)

---

## Criteria index of package 5.2.2

- **RF-27:** CA-RF27-01 to CA-RF27-33. Monthly rate: 01 to 04; reference installment and precision: 05 to 08; zero rate, single installment and flag: 09 to 12; size and range edges: 13 to 15; properties: 16 to 20; invalid installment inputs: 21 to 25; month of the last payment: 26 to 33.
- **Total:** 33 criteria.

### Criteria with «Pending decision»

None. Decisions D1 to D9 of this package were approved on 2026-11-12, including the cap of 60 installments of CA-RF27-13. The rules that depend on them are: D1 and D2 (the name contract of all the criteria), D3 (CA-RF27-19 and 20), D4 (CA-RF27-04 and 21 to 25, 32, 33), D5 (CA-RF27-11), D6 (CA-RF27-26 to 31), D7 (CA-RF27-09 and 10), D8 (CA-RF27-05 to 08) and D9 (CA-RF27-15).

---

## Package 5.2.3 — Implement the CRUD of purchases and advances (backend) (RF-26, RF-28; RF-27, RF-25 and RF-33 as they concern purchases)

Status: Approved (2026-11-13)

### Scope

Covered are the endpoints to **register, list, get, edit and delete installment purchases with a card** (RF-26, RF-33) and to **register, edit and delete cash advances** (RF-28), with the **money-received transaction** that accompanies each advance (ADR-014), on the `CreditPurchase` schema of 5.2.1 and the functions of `src/cards/credit-installment.ts` of 5.2.2. Each purchase and each advance that the API returns carries its **installment** and its **month of the last payment**, calculated when responding and never stored (RF-27, RNF-11). Also covered are the rule of 5.1.2 «a card with purchases is not deleted» (decision D17) and the `transactionId` field of `CreditPurchase` (decision D12). **The preview of the installment before saving (`GET /cards/:cardId/installment-preview`, CU-14 step 3) is not covered: the developer left it for package 5.2.4 (decision D3).**

**Not** covered: the projection of payments by month, the monthly total and the card balance (RF-30 and RF-31, 5.3.1), the registration of the card payment (RF-32, 5.3.2), the change of the reports so that they count purchases by their category (ADR-014; the 3.x reports today only read transactions) nor the screens (5.2.4). The shape of the document is already covered by CA-RF26-01..31 and CA-RF28-01..05 (5.2.1) and the calculation by CA-RF27-01..33 (5.2.2): here it is verified how the API uses them.

### Sources

- **RF-26:** register a purchase stating «card, description, category, value, number of installments and month of the first payment». **RF-27:** see the estimated installment and the month of the last payment. **RF-28:** cash advance «reflected as money received and as a purchase deferred in installments». **RF-33:** edit and delete «cards, card purchases and fixed charges». **RF-25:** the new rate applies only to later purchases. None defines routes, what is edited, what happens on deletion or how the advance is linked to its transaction: what is undefined is in decisions D1 to D19.
- **EDT Dictionary, 5.2.3:** «Develop the endpoints for card purchases and cash advances; the advance also generates an income classified as money received». Acceptance: «An advance appears as money received and not as the month's own income (ADR-014)» (CA-RF28-08). 5.2.4 (frontend) also asks for «show the estimated installment before saving» and «the month of the last payment»: that preview over HTTP is handled in 5.2.4 (D3).
- **Technical Design Document:** CU-14 (purchase: card, installments, month of the first payment, installment and month of the last payment before saving, «the backend saves the purchase with a copy of the current rate»; postcondition: the balance does not change until the payment is registered), CU-15 (advance: value, installments and month of the first payment; «the backend creates the advance-type purchase and an income classified as money received»; its installments enter the projection), CU-13 flow 3a (delete a card with pending purchases: confirmation; see the contradiction in D17). The «installment purchase» sequence draws the preview (`GET /cards/:id/installment-preview`, which is left for 5.2.4, D3) and `POST /credit-purchases` to save (see D1).
- **ADR-014 and `CLAUDE.md` (sections 5 and 6):** a card purchase is **not** a transaction and does not change the balance on the day of the purchase; the advance does generate an income transaction `BORROWED_MONEY` with `cardId` that is not own income; the purchase copies `appliedEffectiveAnnualRate` (and, by decision of 5.2.1, `interestFreeSingleInstallment`) when registered; the installment is calculated, not stored; every `POST` that creates data carries `@Idempotente()` and documents `Idempotency-Key`; a deleted category reassigns its movements to the fallback one; the user field is named `userId` (RF-04).
- **Conventions already approved** (5.1.2 and `coordination/contracts/cards.md`): `userId` comes from the JWT; a nonexistent resource or someone else's → `404` with the same message, never `403`; malformed id → `400`; undeclared field → `400`; validation `message` is an array with one text per problem that starts with the field name; `null` when editing → `400`; errors in Nest format `{ statusCode, message, error }`; responses without `userId`, `_id` or `__v`; `createdAt` and `updatedAt` in ISO UTC; `PATCH` and `DELETE` tolerate being repeated.
- **Code already in `develop`:** `TransactionsService` responds `409` if one tries to edit or delete from `/transactions` a transaction that is not `REGULAR` («la genera otro módulo»): the advance is managed only from the card. `CategoriesService.reassignToOthers()` only reassigns transactions (D18). The fallback expense category is the general one with `isFallback` `true` and type `EXPENSE` (in the seed, «Otros egresos»). `X-Time-Zone` (`src/common/zona-horaria.ts`) sets which day is «today» (UTC without the header). `GET /reports/period` already returns `borrowedMoney` from the `BORROWED_MONEY` transactions.

### Reference values

- **From the promoter's spreadsheet:** $1.254.700 in 12 installments at E.A. 29,21 % → installment $119.802,13 (`119802.1331718775`); with first payment in 2026-12, the last is 2027-11.
- **Calculated by the tester** with the ADR-014 formula in double precision (the same as in 5.2.2): $1.254.700 in 6 installments with 0,2921 → `225196.278855`; $500.000 in 6 with 0,2921 → `89741.085062`; $80.000 in 1 installment with 0,2921 and without the flag → `81726.831931` (with the flag, `80000`); $1.254.700 in 12 with rate 0,31 → `120662.170314`; $120.000 in 12 with rate 0 → `10000`. The tests compare the spreadsheet's with 2 decimals (`toBeCloseTo(119802.13, 2)`) and the others with 4.

### Test data (so as not to repeat it in each criterion)

- **Card «Visa»** of the user: `effectiveAnnualRate` 0,2921, `interestFreeSingleInstallment` `false`. **Categories:** «Hogar» (general, `EXPENSE`), «Salario» (general, `INCOME`) and «Otros egresos» (general, `EXPENSE`, `isFallback` `true`).
- **Base purchase:** `{ "description": "Televisor", "categoryId": <Hogar>, "value": 1254700, "installments": 12, "firstPayment": "2026-12", "date": "2026-11-10" }`. **Base advance:** `{ "value": 500000, "installments": 6, "firstPayment": "2026-12", "date": "2026-11-10" }`.

### Name contract (approved)

- `CardsModule` also registers (or imports) the `Category` model (to validate the category) and, already registered, `CreditPurchase`, `Transaction` (now it is also written to) and `IdempotencyKey`, with its class name as token (`getModelToken(<Clase>.name)`), so that the tests replace them with in-memory collections. `CategoriesModule` also registers `CreditPurchase` (D18).
- Service `CardsService` (the one in `CLAUDE.md`, which already lists `registerPurchase`, `calculateInstallment` and `projectPayments`); controllers and DTOs are named by the implementer. The tests use only the HTTP API, the in-memory collections and `src/cards/credit-installment.ts`, which already exists.

### HTTP contract (approved) (it will be consumed by the frontend in 5.2.4)

All routes require `Authorization: Bearer <accessToken>`.

| Operation | Route | Body / query | Success |
|---|---|---|---|
| Register purchase | `POST /cards/:cardId/purchases` | `{ description, categoryId, value, installments, firstPayment, date? }` | `201` + purchase |
| Register advance | `POST /cards/:cardId/cash-advances` | `{ value, installments, firstPayment, date?, description? }` | `201` + purchase of `type` `CASH_ADVANCE` |
| List | `GET /cards/:cardId/purchases?type=PURCHASE\|CASH_ADVANCE&month=YYYY-MM` | optional filters | `200` + `{ items: [compra…] }` |
| Get | `GET /cards/:cardId/purchases/:id` | — | `200` + purchase |
| Edit | `PATCH /cards/:cardId/purchases/:id` | `{ description?, categoryId?, value?, installments?, firstPayment?, date? }`, at least one (`categoryId` only on purchases) | `200` + purchase |
| Delete | `DELETE /cards/:cardId/purchases/:id` | — | `204` with no body |
| Delete card (change) | `DELETE /cards/:id` | — | `409` if it has purchases or advances |

`POST /cards/:cardId/purchases` and `POST …/cash-advances` carry `@Idempotente()`; `GET`, `PATCH` and `DELETE` do not. The **purchase** (and the advance, which has the same shape) returns exactly these fields (it does not include `userId`, `_id` or `__v`):

```json
{
  "id": "66a0b3c4d5e6f70012ab34cf",
  "cardId": "66a0b3c4d5e6f70012ab34cd",
  "categoryId": "665f1c2e9b1d4a0012ab34ce",
  "type": "PURCHASE",
  "description": "Televisor",
  "value": 1254700,
  "installments": 12,
  "date": "2026-11-10",
  "firstPayment": "2026-12",
  "lastPaymentMonth": "2027-11",
  "appliedEffectiveAnnualRate": 0.2921,
  "interestFreeSingleInstallment": false,
  "installment": 119802.1331718775,
  "createdAt": "2026-11-10T15:30:00.000Z",
  "updatedAt": "2026-11-10T15:30:00.000Z"
}
```

`value`, `appliedEffectiveAnnualRate` and `installment` are unrounded numbers (RNF-11); `date` is `YYYY-MM-DD` (stored at 00:00 UTC of that day, like the transactions); `firstPayment` and `lastPaymentMonth` are `YYYY-MM` (in the database the first is stored as day 1 at 00:00 UTC, CA-RF26-22); `installment` and `lastPaymentMonth` are calculated when responding and do not exist in the database. Fixed error messages: card `404` `Tarjeta no encontrada`; purchase `404` `Compra no encontrada`; category `404` `Categoría no encontrada`; `409` when deleting a card with purchases `No se puede eliminar una tarjeta que ya tiene compras registradas`.

### Decisions approved by the developer (2026-11-13)

The developer approved the recommended option in all decisions, **except D3 (the preview stays outside the package, for 5.2.4) and D12 (option A is confirmed)**. None of these rules is defined in an RF or an ADR, except where cited; each one states its backing and the discarded alternative. The criteria below already reflect them.

> Decision D1 — **routes.** Recommended: purchases **nested** under their card, `/cards/:cardId/purchases`, just like the charges (D1 of 5.1.2): a purchase does not exist without its card, the route already says which one it belongs to (there is no `cardId` in the body that can be forged or edited) and the check «the card is mine» stays in a single place. Source against: the sequence of the Technical Design Document draws `POST /credit-purchases` (flat, with the card in the body); it is a sketch with no defined body. Alternative: `/credit-purchases` with `cardId` in the body (allows listing the purchases of all cards, which no RF asks for; forces deciding whether `cardId` is edited).

> Decision D2 — **how an advance is registered.** Recommended: **its own creation route**, `POST /cards/:cardId/cash-advances`, and the other operations (list, get, edit, delete) on `/purchases`, where purchases and advances coexist and are distinguished by `type` (it is a single entity, 5.2.1). Why: the advance does not ask the client for a category or a required description (D9, D10), it also creates a transaction and it is a different action on the screen (CU-15 «Register advance»); with a single `POST /purchases` with `type`, the body would change shape depending on the type (conditional validation, confusing Swagger). The `CLAUDE.md` rule of «a single endpoint with `type`» is that of `POST /transactions` (the client sets the type with the button); here income and expense are not duplicated, two actions with different data are separated. Alternatives: `POST /purchases` with `type` in the body, or two complete resources (`/purchases` and `/cash-advances`, with their five routes each).

> Decision D3 — **installment preview: outside this package.** The developer decided (2026-11-13) to handle it in 5.2.4 (`GET /cards/:cardId/installment-preview?value&installments&firstPayment`, drawn in the installment purchase sequence and requested by CU-14 step 3). This package neither defines nor tests that route, its DTOs or its Swagger documentation; it only returns the `installment` and the `lastPaymentMonth` inside each purchase and advance (RF-27).

> Decision D4 — **input data and formats.** Recommended: purchase `{ description, categoryId, value, installments, firstPayment, date? }`; advance `{ value, installments, firstPayment, date?, description? }`. `cardId` comes from the route; **the client never sends** `type`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment` or `userId` (the server sets them or copies them from the card; sending them is `400`). `date` as `YYYY-MM-DD` (stored at 00:00 UTC, like the transactions: avoids time zone offsets); `firstPayment` as `YYYY-MM` or a real date `YYYY-MM-DD` from which the month is taken (the same validator and criterion as `period` of the savings goals, 4.1.2). The rules for each value are those of the 5.2.1 schema (description 1 to 200 with trimming, value > 0 with decimals, installments integer from 1 to 60). Alternative: accept ISO date with time (drags in the time zone problem).

> Decision D5 — **shape of the response.** Recommended: the one in the contract above: purchase fields with `date` as `YYYY-MM-DD`, `firstPayment` and `lastPaymentMonth` as `YYYY-MM`, plus `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment` (so the screen can explain the installment) and `installment` **unrounded**. The list and the detail return the same shape with the installment calculated with the rate of **each** purchase. It does not include the category summary (the screen already has the list) nor the id of the advance's transaction (that transaction is seen in `GET /transactions`). Source: RF-27 and the sequence (installment and month of the last payment in the response); the rest is a shape decision with no source. Alternative: include `category` as `GET /transactions` does, or return the installment only in the detail.

> Decision D6 — **default `date`.** Recommended: optional; without it, it is **today**, in the zone of the `X-Time-Zone` header (UTC without the header; invalid zone → `400`), like the current month of the reports. Source: 5.2.1 D8 left to this package to set «today» by default; RF-26 does not list the date as user data. Alternative: required, as in `POST /transactions` (the client always sends it).

> Decision D7 — **first payment earlier than the month of the purchase.** Recommended: **it is allowed** (the same month, the next or an earlier one), with no restriction. Source: 5.2.1 D9 left the decision to this package; no RF restricts it and the user may transcribe a purchase already in progress. Alternative: require that `firstPayment` is not earlier than the month of `date` (`400`).

> Decision D8 — **validation of a purchase's category.** Recommended: the category must exist and be general or the user's; if not, `404` with `Categoría no encontrada` (the same message for someone else's and nonexistent, never `403`; decision already made). If it exists and is visible but is an **income** one, `400` with a text that starts with `categoryId` (a purchase is an expense; like `POST /transactions`). No source for the `400` by type. Alternative: accept any visible category.

> Decision D9 — **category of the advance.** Recommended: the server sets it to the **general fallback expense category** (`isFallback` `true`, type `EXPENSE`; «Otros egresos» in the seed); the client does not send it (`400`) nor edit it. Source: 5.2.1 D4 left it required in the schema and asked to decide how it is filled; RF-28 and CU-15 only ask for value, installments and month of the first payment. Alternative: optional `categoryId` that, if omitted, is the fallback one.

> Decision D10 — **description of the advance.** Recommended: optional; without it, it is `Avance en efectivo` (the schema requires a description); with it, same rules as on the purchase (trimming, maximum 200, empty → `400`). No source. Alternative: required.

> Decision D11 — **the advance's transaction.** Recommended: a transaction of the user with `type` `INCOME`, `amount` = `value` of the advance, `date` = `date` of the advance, `paymentMethod` `CASH` (it is a cash advance), `flowType` `BORROWED_MONEY`, `cardId` = the card, `debtId` `null`, `categoryId` `null` (it is neither own income nor counts by category, like card payments) and the same description. Source: ADR-014, CU-15 and `transaction.schema.ts` (`categoryId` optional, `cardId` for advances). Alternative: `categoryId` the fallback income one.

> Decision D12 — **how the advance is linked to its transaction: option A approved (2026-11-13, ADR-003).** `CreditPurchase` gains the field `transactionId` (`ObjectId`, reference to `Transaction`, optional and with no default value): advances carry it and purchases do **not**. Without the link the advance cannot be edited or deleted (its transaction is not managed from `/transactions`, which responds `409`) and the card would be blocked forever by D17. The developer authorized modifying the approved criterion CA-RF26-02 of 5.2.1 and its test (CA-RF28-25, CA-RF28-26). As there are no real users yet it needs no migration (ADR-003 does not apply retroactively before the first deployment). Discarded: (B) using the same `_id` for both documents (implicit coupling) and (C) looking up the transaction by card, amount, date and description (fails with two identical advances).

> Decision D13 — **what is edited.** Recommended: on a purchase, `description`, `categoryId`, `value`, `installments`, `firstPayment` and `date`; on an advance, `description`, `value`, `installments`, `firstPayment` and `date` (its transaction follows `description`, `value` and `date`; `categoryId` on an advance is `400`). `cardId` is **not** edited (to move a purchase it is deleted and another is created), nor `type`, `appliedEffectiveAnnualRate` or `interestFreeSingleInstallment`: **editing a purchase never copies the card's rate or flag again** (ADR-014; the installment is recalculated with the purchase's rate). No source of its own except RF-33 (edit purchases) and ADR-014. Alternative: do not allow editing advances (only delete and create again).

> Decision D14 — **delete.** Recommended: physical deletion, `204`. Deleting an advance also deletes **its** money-received transaction (and only that one). Source: RF-33; the deletion of goals and charges is physical. Alternative: logical deletion (status «voided»), which would force adding a field that no RF asks for.

> Decision D15 — **atomicity between purchase and transaction.** Recommended: the criterion is observable (CA-RF28-17 and 23): if saving either of the two parts fails, **neither is left half-done**, it responds `500` (not a partial success) and the same request with the same `Idempotency-Key` can be retried (the key is released). The mechanism is chosen by the implementer: a MongoDB transaction (needs a replica set and cannot be tested with the in-memory collections) or compensation (undo the first if the second fails; a process crash between both steps is not covered). Source: none. Alternative: require a MongoDB transaction.

> Decision D16 — **listing.** Recommended: ordered by `date` descending and, for the same date, by creation descending (most recent first); optional filters `type` (`PURCHASE` or `CASH_ADVANCE`) and `month` (`YYYY-MM`, the month of the **purchase date**, as it counts in ADR-014); another parameter or invalid value → `400`; no pagination (like D6 of 5.1.2). Risk: a card accumulates purchases without limit (there is no «paid» status); if the developer prefers, cursor pagination like `GET /transactions`. No source.

> Decision D17 — **delete a card with purchases.** Recommended: `409` with `No se puede eliminar una tarjeta que ya tiene compras registradas` (advances included), deleting nothing (neither charges nor purchases), and with priority over the payments message: an advance has a transaction with the `cardId` and the payments check of 5.1.2 would show «pagos» without being so. It is the extension of D4 of 5.1.2 that that package left to this one; **no criterion of 5.1.2 changes** (CA-RF33-19 to 22 only create payments). **It contradicts CU-13 flow 3a**, which asks for confirmation and deleting with its projection; the developer already decided the `409` (the client's confirmation would be before deleting the purchases one by one). Alternative: `DELETE /cards/:id?confirmar=true` that deletes purchases, advances and their transactions in cascade.

> Decision D18 — **delete a category used by purchases.** Recommended: when a custom category is deleted, its **purchases** (in addition to its transactions) move to the general fallback expense category (RF-12, `CLAUDE.md` section 6); today `reassignToOthers()` only reassigns transactions and would leave purchases pointing to a nonexistent category. Alternative: `409` if the category has purchases.

> Decision D19 — **messages and order of the checks.** Recommended: `Tarjeta no encontrada`, `Compra no encontrada` (nonexistent, someone else's or of another card) and `Categoría no encontrada`. First the format of ids and body is validated (`400`), then the card (`404`), then the category (`404`/`400`) and only then it is saved. No source; it is the 5.1.2 convention.

---

### RF-26 — Register credit card purchases (API)

#### Register (`POST /cards/:cardId/purchases`)

#### CA-RF26-32 — Register the reference purchase from the promoter's spreadsheet

- **Given** the card «Visa» (E.A. 0,2921, without the flag) of the user and the category «Hogar»
- **When** they send `POST /cards/<visa>/purchases` with the base purchase ($1.254.700, 12 installments, first payment `2026-12`, date `2026-11-10`)
- **Then** it responds `201` with exactly the fields of the contract: `type` `PURCHASE`, `cardId` and `categoryId` as text, `value` 1254700, `installments` 12, `date` `"2026-11-10"`, `firstPayment` `"2026-12"`, `lastPaymentMonth` `"2027-11"`, `appliedEffectiveAnnualRate` 0,2921, `interestFreeSingleInstallment` `false`, `installment` 119802,13 (`toBeCloseTo(119802.13, 2)`) and the dates `createdAt` and `updatedAt`, without `userId`, `_id` or `__v`; in the database there is a single document with the user's `userId`, `firstPayment` 2026-12-01T00:00:00.000Z, `date` 2026-11-10T00:00:00.000Z and **without** `installment` or `lastPaymentMonth` fields (they are calculated, not stored)

#### CA-RF26-33 — A card purchase is not a transaction

- **Given** a user without transactions
- **When** they register the base purchase
- **Then** the transactions collection remains empty (ADR-014: the money leaves the pocket when the card is paid, not when buying)

#### CA-RF26-34 — The purchase copies the card's rate and flag

- **Given** a card with `effectiveAnnualRate` 0,31 and `interestFreeSingleInstallment` `true`
- **When** they register a purchase on it
- **Then** the response and the stored document carry `appliedEffectiveAnnualRate` 0,31 and `interestFreeSingleInstallment` `true` (the client does not send them; see CA-RF26-49)

#### CA-RF26-35 — Without `date`, the purchase is of today in the client's zone

- **Given** that on the server it is 02:00 UTC of 2026-11-11 and a card of the user
- **When** they register the base purchase without `date`, once without header, another with `X-Time-Zone: America/Bogota` (UTC−5: it is still day 10) and another with `X-Time-Zone: Zona/Invalida`
- **Then** the first two respond `201` with `date` `"2026-11-11"` and `"2026-11-10"` and are stored at 00:00 UTC of that day; the third responds `400` and stores nothing


#### CA-RF26-36 — The date admits past, future and end of month

- **Given** a card of the user
- **When** they register purchases with `date` `2020-01-31`, `2026-02-28` and `2030-06-15`
- **Then** all three respond `201`, return and store exactly that day (at 00:00 UTC), without moving it to day 1 (the purchase counts in the month of its date, ADR-014)

#### CA-RF26-37 — The month of the first payment is accepted as `YYYY-MM` or as a date and stored as day 1

- **Given** a card of the user
- **When** they send `firstPayment` `"2026-12"`, `"2026-12-15"`, `"2026-01-31"` or `"2026-02-28"`
- **Then** all four respond `201` with `firstPayment` `"2026-12"`, `"2026-12"`, `"2026-01"` and `"2026-02"`, and the database stores day 1 of that month at 00:00:00.000 UTC (the end-of-month day does not shift the month)

#### CA-RF26-38 — The first payment may fall before, in or after the month of the purchase

- **Given** a purchase with `date` `2026-11-10`
- **When** `firstPayment` is `"2026-10"`, `"2026-11"` or `"2026-12"`
- **Then** all three respond `201` (the user may transcribe a purchase already in progress)


#### CA-RF26-39 — Installments at both extremes: 1 and 60

- **Given** a card «Visa» (0,2921, without the flag) and `firstPayment` `"2026-12"`
- **When** they register a purchase of $1.254.700 in 1 installment and another in 60 installments
- **Then** they respond `201`; the first has `lastPaymentMonth` `"2026-12"` (the same month) and the second `"2031-11"`; both have a finite and positive `installment`

#### CA-RF26-40 — The value admits decimals and is stored unrounded

- **Given** a card of the user
- **When** they register purchases with `value` 100,5 and 0,01
- **Then** they respond `201` and return and store exactly 100,5 and 0,01

#### CA-RF26-41 — The description is trimmed and admits up to 200 characters

- **Given** a card of the user
- **When** they send `description` `"  Televisor  "` and another of exactly 200 characters
- **Then** both respond `201`; the first returns and stores `"Televisor"`; the second keeps its 200 characters

#### CA-RF26-42 — Required fields are missing

- **Given** a card of the user
- **When** they send the base purchase without `description`, or without `categoryId`, or without `value`, or without `installments`, or without `firstPayment` (each case separately), or `{}`
- **Then** each responds `400` with one text per missing field that starts with the field name, and nothing is stored (`date` is not required: CA-RF26-35)

#### CA-RF26-43 — Invalid description

- **Given** a card of the user
- **When** they send `description` empty, only spaces, 201 characters long, the number `123`, `true` or `null`
- **Then** each responds `400` with a text that starts with `description`, and nothing is stored

#### CA-RF26-44 — Invalid value

- **Given** a card of the user
- **When** they send `value` 0, −1, `"1000"` (numeric text), `"abc"` or `null`
- **Then** each responds `400` with a text that starts with `value`, and nothing is stored

#### CA-RF26-45 — Invalid installments

- **Given** a card of the user
- **When** they send `installments` 0, −1, 12,5, 61, `"12"` or `null`
- **Then** each responds `400` with a text that starts with `installments`, and nothing is stored (the cap of 60 is the one approved in 5.2.1, D7)

#### CA-RF26-46 — Invalid month of the first payment

- **Given** a card of the user
- **When** they send `firstPayment` `"pronto"`, `"2026-13"`, `"2026-02-30"`, `"2026-12-01T00:00:00.000Z"` (with time), the number `202612` or `null`
- **Then** each responds `400` with a text that starts with `firstPayment`, and nothing is stored

#### CA-RF26-47 — Invalid purchase date

- **Given** a card of the user
- **When** they send `date` `"ayer"`, `"10/11/2026"`, `"2026-02-30"`, `"2026-11-10T15:00:00.000Z"` (with time) or `null`
- **Then** each responds `400` with a text that starts with `date`, and nothing is stored

#### CA-RF26-48 — `categoryId` with an invalid format

- **Given** a card of the user
- **When** they send `categoryId` `"no-es-un-id"` or the number `5`
- **Then** it responds `400` with a text that starts with `categoryId` (different from the `404` of a valid category that does not exist, CA-RF26-51)

#### CA-RF26-49 — Undeclared fields are rejected

- **Given** a card of the user
- **When** the body also includes `userId`, `id`, `cardId`, `type` (also `"CASH_ADVANCE"`), `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`, `installment`, `lastPaymentMonth`, `createdAt` or any other field
- **Then** it responds `400` with one text per extra field and nothing is stored (the purchase belongs to the JWT's user and to the route's card, and the rate and the flag are copied by the server)

#### CA-RF26-50 — The route's card: malformed 400; nonexistent or of another user 404

- **Given** a card «Visa» of user B and a valid id that does not exist
- **When** user A registers a valid purchase on each, and on the route `/cards/no-es-un-id/purchases`
- **Then** the first two respond `404` with `Tarjeta no encontrada` (the same message, never `403`) and the third `400` with a text that starts with `cardId`; no purchase is stored

#### CA-RF26-51 — Nonexistent category or one of another user: 404

- **Given** a custom category of user B and a valid category id that does not exist
- **When** user A registers the base purchase with each
- **Then** both respond `404` with `Categoría no encontrada` (the same message, never `403`) and nothing is stored

#### CA-RF26-52 — The category may be general or one's own

- **Given** the general category «Hogar» and a custom expense category «Mascotas» of the user
- **When** they register a purchase with each
- **Then** both respond `201` with that `categoryId`

#### CA-RF26-53 — An income category is not valid for a purchase

- **Given** the general income category «Salario»
- **When** they register the base purchase with that `categoryId`
- **Then** it responds `400` with a text that starts with `categoryId` and nothing is stored (same as `POST /transactions`)


#### CA-RF26-54 — Repeating the request with the same idempotency key does not duplicate the purchase

- **Given** a user who registers the base purchase with header `Idempotency-Key` and gets `201`
- **When** they repeat the same request with the same key
- **Then** they receive the same response (same `id`) with `Idempotent-Replayed: true`, there is a single purchase in the database and no `409`

#### CA-RF26-55 — The same key with another request is rejected

- **Given** a key already used with the base purchase
- **When** the purchase with `value` 1000000 is sent with the same key
- **Then** it responds `422` and the original purchase does not change

#### CA-RF26-56 — Two identical purchases with different keys are legitimate

- **Given** a user with the base purchase already registered
- **When** they send the same purchase with another `Idempotency-Key` (or none)
- **Then** it responds `201` with another `id` and there are two purchases (it is not deduplicated by content)

#### CA-RF26-57 — All routes require a session

- **Given** a request without the `Authorization` header, or with an invalid or expired token
- **When** it calls each of the six new routes of the contract (`POST …/purchases`, `POST …/cash-advances`, `GET …/purchases`, `GET …/purchases/:id`, `PATCH …/purchases/:id`, `DELETE …/purchases/:id`) with valid ids
- **Then** all respond `401` and nothing is stored or changed

#### List (`GET /cards/:cardId/purchases`)

#### CA-RF26-58 — It lists only the purchases of that card and of the user, most recent first

- **Given** user A with three purchases on «Visa» (dates `2026-11-10`, `2026-11-25` and another `2026-11-10` created later), one purchase on «Mastercard» and purchases of user B on a card of theirs
- **When** A sends `GET /cards/<visa>/purchases`
- **Then** it responds `200` with `{ "items": [...] }` of exactly the three purchases of «Visa», in the order `2026-11-25`, the `2026-11-10` created later and the `2026-11-10` created earlier; each element has the contract's shape (without `userId`); and a card without purchases responds `{ "items": [] }`, not `404`


#### CA-RF26-59 — The list includes purchases and advances, and can be filtered by type

- **Given** a purchase and an advance on «Visa»
- **When** they send the list without a filter, with `type=PURCHASE` and with `type=CASH_ADVANCE`
- **Then** it returns both, only the purchase and only the advance, each with its `type`

#### CA-RF26-60 — The `month` filter uses the month of the purchase date, with month edges

- **Given** purchases on «Visa» with `date` `2026-10-31`, `2026-11-01`, `2026-11-30`, `2026-12-01` and `2028-02-29`
- **When** they send `month=2026-11` and, separately, `month=2028-02`
- **Then** the first returns only those of `2026-11-01` and `2026-11-30` and the second only the one of `2028-02-29` (the `firstPayment` does not count for the filter)


#### CA-RF26-61 — Invalid parameters in the list

- **Given** a card of the user
- **When** they send `type=LOAN`, `type=cash_advance`, `month=2026-13`, `month=2026-11-01` or an unknown parameter (`?foo=1`)
- **Then** each responds `400` with a text that starts with the invalid parameter

#### CA-RF26-62 — List the purchases of someone else's or a nonexistent card: 404

- **Given** a card of user B with purchases and a valid nonexistent id
- **When** user A lists the purchases of each
- **Then** both respond `404` with `Tarjeta no encontrada`

#### Get (`GET /cards/:cardId/purchases/:id`)

#### CA-RF26-63 — Get a purchase of one's own

- **Given** the base purchase registered on «Visa»
- **When** they send `GET /cards/<visa>/purchases/<id>`
- **Then** it responds `200` with the same purchase that the `POST` returned (including `installment` and `lastPaymentMonth`)

#### CA-RF26-64 — Nonexistent purchase, someone else's or on another card: 404; malformed id: 400

- **Given** a purchase of user B, a purchase of their own on «Mastercard» requested under the route of «Visa», a valid nonexistent id and `no-es-un-id`
- **When** user A queries them under the route of «Visa»
- **Then** the first three respond `404` with `Compra no encontrada` (the same message) and the fourth `400` with a text that starts with `id`

#### CA-RF26-65 — Deleting a category used by purchases reassigns them to the fallback one

- **Given** a custom expense category «Mascotas» of the user with a purchase, and the general fallback expense category
- **When** they delete «Mascotas» with `DELETE /categories/<id>`
- **Then** it responds `204` and the purchase still exists with `categoryId` equal to that of the fallback category (no purchase is left pointing to a nonexistent category)


---

### RF-27 — Installment and month of the last payment in the purchases API

#### CA-RF27-34 — The purchase returns its installment with full precision

- **Given** the registered reference purchase (card 0,2921, without the flag)
- **When** it is queried with `GET …/purchases/<id>`
- **Then** `installment` is within 6 decimals of `119802.1331718775` and is **not** the rounded value (`119802.13` nor `119802`): the backend calculates with full precision and only whoever presents rounds (RNF-11)

#### CA-RF27-35 — An interest-free installment only with the copied card flag

- **Given** a card «Débito» with `interestFreeSingleInstallment` `true` and another «Visa» with `false`, both with rate 0,2921
- **When** they register on each a purchase of $80.000 in 1 installment, and on «Débito» one of $80.000 in 2 installments
- **Then** `installment` is `80000` on «Débito» in 1 installment, `81726.8319` (4 decimals) on «Visa» in 1 installment, and on «Débito» in 2 installments the installment with interest (greater than 40.000: the flag only exempts the single installment)

#### CA-RF27-36 — Zero rate: the value divided by the installments

- **Given** a card with `effectiveAnnualRate` 0
- **When** they register a purchase of $120.000 in 12 installments
- **Then** `installment` is exactly `10000` and `appliedEffectiveAnnualRate` is `0`

#### CA-RF27-37 — The month of the last payment crosses years and is the same month with one installment

- **Given** a card of the user
- **When** they register purchases with `firstPayment` `"2026-12"` in 12 installments, `"2026-11"` in 24 installments and `"2026-01-31"` in 1 installment
- **Then** `lastPaymentMonth` is `"2027-11"`, `"2028-10"` and `"2026-01"`

#### CA-RF27-38 — Each purchase in the list carries its installment with its own rate

- **Given** «Visa» with the reference purchase at 0,2921 and, after raising the card's rate to 0,31, another identical purchase ($1.254.700 in 12 installments)
- **When** they list the purchases
- **Then** the first carries `installment` 119802,13 and `appliedEffectiveAnnualRate` 0,2921 and the second 120662,1703 (4 decimals) and 0,31

---

### RF-25 — The rate change does not recalculate earlier purchases (with real purchases)

#### CA-RF25-07 — Changing the card's rate does not alter the installment of earlier purchases

- **Given** the reference purchase registered with rate 0,2921 (installment 119.802,13)
- **When** the user changes the rate of «Visa» to 0,31 with `PATCH /cards/<visa>` and registers another identical purchase
- **Then** when querying the first it still has `appliedEffectiveAnnualRate` 0,2921 and `installment` 119802,13; the second carries 0,31 and 120662,17; and in the database the first keeps 0,2921

#### CA-RF25-08 — Changing the card's flag does not recalculate earlier purchases either

- **Given** «Visa» with `interestFreeSingleInstallment` `true` and a purchase of $80.000 in 1 installment (installment 80.000)
- **When** the user sets the flag to `false` and registers another purchase of $80.000 in 1 installment
- **Then** the first keeps `interestFreeSingleInstallment` `true` and `installment` 80000; the second carries `false` and `81726.8319`

#### CA-RF25-09 — Editing a purchase does not copy the card's rate again

- **Given** the reference purchase (0,2921) and the card whose rate was already changed to 0,31
- **When** they edit the purchase with `PATCH` and `{ "installments": 6 }`
- **Then** `appliedEffectiveAnnualRate` stays at 0,2921 and `installment` is that of 6 installments with that rate: 225196,2789 (4 decimals)

---

### RF-33 — Edit and delete purchases (API)

#### Edit (`PATCH /cards/:cardId/purchases/:id`)

#### CA-RF33-27 — Change the description of a purchase

- **Given** the registered base purchase
- **When** they send `PATCH` with `{ "description": "  Televisor 55 pulgadas  " }`
- **Then** it responds `200` with `description` `"Televisor 55 pulgadas"`, the rest the same and `updatedAt` not earlier than before; the database reflects the change

#### CA-RF33-28 — Changing several fields recalculates the installment and the month of the last payment

- **Given** the base purchase and the user's custom category «Mascotas»
- **When** they send `{ "value": 500000, "installments": 6, "firstPayment": "2027-01-20", "date": "2026-11-28", "categoryId": <Mascotas>, "description": "Cama" }`
- **Then** it responds `200` with those values, `firstPayment` `"2027-01"`, `lastPaymentMonth` `"2027-06"` and `installment` 89741,0851 (4 decimals: $500.000 in 6 installments with 0,2921); the database stores `firstPayment` 2027-01-01T00:00:00.000Z; `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`, `type` and `cardId` do not change

#### CA-RF33-29 — Empty body or with `null`

- **Given** the base purchase
- **When** they send `{}`, or `{ "description": null }`, `{ "value": null }`, `{ "installments": null }`, `{ "firstPayment": null }`, `{ "date": null }` or `{ "categoryId": null }`
- **Then** each responds `400` and the purchase does not change (at least one field, and a datum is not removed from a purchase)

#### CA-RF33-30 — Invalid values when editing

- **Given** the base purchase
- **When** they send `value` 0, `installments` 61, `installments` 12,5, `description` of 201 characters or only spaces, `firstPayment` `"pronto"`, `date` `"2026-02-30"` or `categoryId` `"no-es-un-id"`
- **Then** each responds `400` with a text that starts with the invalid field and the purchase does not change

#### CA-RF33-31 — Fields that are not edited are rejected

- **Given** the base purchase
- **When** they send `cardId` (also that of another card of their own), `type` (also `"CASH_ADVANCE"`), `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`, `userId`, `id`, `installment`, `lastPaymentMonth`, `createdAt` or any other field
- **Then** each responds `400` with one text per field and the purchase does not change (to move a purchase to another card it is deleted and another is created)

#### CA-RF33-32 — The category when editing: 404, 400 or valid

- **Given** the base purchase, a custom category of user B, a nonexistent category id, the income category «Salario» and the general expense category «Alimentación»
- **When** they edit `categoryId` with each
- **Then** the first two respond `404` with `Categoría no encontrada`, «Salario» responds `400` with a text that starts with `categoryId`, and «Alimentación» responds `200`; the purchase only changes in the last case


#### CA-RF33-33 — Edit someone else's purchase, one of another card or a nonexistent one: 404

- **Given** a purchase of user B, a purchase of their own on «Mastercard» sent under the route of «Visa», a valid nonexistent id and someone else's card in the route
- **When** user A sends them a valid `PATCH`
- **Then** the first three respond `404` with `Compra no encontrada`, the fourth with `Tarjeta no encontrada`, and no purchase changes; a malformed id in the route responds `400`

#### CA-RF33-34 — Repeating the same edit is harmless

- **Given** the base purchase
- **When** they send `{ "value": 900000 }` twice
- **Then** both respond `200` with the same result and there is only one purchase

#### Delete (`DELETE /cards/:cardId/purchases/:id`)

#### CA-RF33-35 — Delete a purchase

- **Given** two purchases on «Visa», an ordinary transaction of the user and a purchase on «Mastercard»
- **When** they delete the first with `DELETE`
- **Then** it responds `204` with no body; its `GET` responds `404`; the other purchase, the one on «Mastercard» and the ordinary transaction stay intact (the deletion is physical and final)

#### CA-RF33-36 — Delete again, or someone else's purchase, one of another card or a nonexistent one: 404

- **Given** a purchase already deleted, a purchase of user B, a purchase of «Mastercard» under the route of «Visa» and a nonexistent id
- **When** user A sends them `DELETE` under the route of «Visa»
- **Then** all respond `404` with `Compra no encontrada` and nothing is deleted; with a malformed id, `400`

#### Delete a card that has purchases (`DELETE /cards/:id`)

#### CA-RF33-37 — A card with purchases is not deleted

- **Given** «Visa» with a fixed charge and a purchase
- **When** the user sends `DELETE /cards/<visa>`
- **Then** it responds `409` with `No se puede eliminar una tarjeta que ya tiene compras registradas`; the card, its charge and its purchase still exist intact


#### CA-RF33-38 — A card with only an advance also gives the purchases 409

- **Given** «Visa» with an advance (which has its money-received transaction with the card's `cardId`) and without payments, and another card with a payment and a purchase
- **When** the user sends `DELETE` to each
- **Then** both respond `409` with the **purchases** message (not the payments one, even though there are transactions with its `cardId`) and nothing is deleted

#### CA-RF33-39 — Purchases of another card do not block; without the purchases, the card is deleted

- **Given** «Visa» without purchases, and «Mastercard» with a fixed charge and a purchase
- **When** the user deletes «Visa» and, after deleting the purchase of «Mastercard», also deletes «Mastercard»
- **Then** both respond `204`, and the charge of «Mastercard» is deleted in cascade

#### CA-RF33-40 — Delete someone else's card with purchases: 404, never 409

- **Given** a card of user B with purchases
- **When** user A sends `DELETE /cards/<id>`
- **Then** it responds `404` with `Tarjeta no encontrada` (a `409` would reveal that it exists) and the card and its purchases still exist

---

### RF-28 — Register cash advances (API)

#### Register (`POST /cards/:cardId/cash-advances`)

#### CA-RF28-06 — Register an advance

- **Given** the card «Visa» (0,2921, without the flag) of the user and the fallback expense category
- **When** they send `POST /cards/<visa>/cash-advances` with the base advance ($500.000 in 6 installments, first payment `2026-12`, date `2026-11-10`)
- **Then** it responds `201` with the purchase's shape: `type` `CASH_ADVANCE`, `description` `"Avance en efectivo"`, `categoryId` that of the fallback expense category, `value` 500000, `installments` 6, `date` `"2026-11-10"`, `firstPayment` `"2026-12"`, `lastPaymentMonth` `"2027-05"`, `appliedEffectiveAnnualRate` 0,2921, `interestFreeSingleInstallment` `false` and `installment` 89741,0851 (4 decimals); in the database there is one `CASH_ADVANCE` document of the user

#### CA-RF28-07 — The advance creates its money-received transaction

- **Given** a user without transactions
- **When** they register the base advance
- **Then** there is exactly one transaction, of the user, with `type` `INCOME`, `amount` 500000, `date` 2026-11-10T00:00:00.000Z, `paymentMethod` `CASH`, `flowType` `BORROWED_MONEY`, `cardId` that of «Visa», `debtId` `null`, `categoryId` `null` and the same description as the advance


#### CA-RF28-08 — An advance appears as money received and not as own income (EDT criterion)

- **Given** a user without movements and with the base advance registered in November 2026
- **When** they query `GET /reports/period?month=2026-11`
- **Then** `borrowedMoney` is 500000, `income` is 0 and `balance` is 0 (ADR-014: the advance is not own income and does not add to the balance)

#### CA-RF28-09 — The description of the advance

- **Given** a card of the user
- **When** they register advances with `description` `"  Para el arriendo  "`, one of 200 characters, and others with `description` empty, only spaces, 201 characters long, `123` or `null`
- **Then** the first two respond `201` (the first with `"Para el arriendo"` in the advance and in its transaction) and the rest `400` with a text that starts with `description`, without storing a purchase or a transaction


#### CA-RF28-10 — The category of the advance is set by the server

- **Given** the general fallback expense category and other categories (own, general, someone else's and income)
- **When** they register an advance without `categoryId`, and others sending `categoryId` with each of those categories
- **Then** the first responds `201` with `categoryId` of the fallback category; the rest respond `400` with a text that starts with `categoryId` and store nothing


#### CA-RF28-11 — Without `date`, the advance and its transaction are of today

- **Given** that on the server it is 02:00 UTC of 2026-11-11
- **When** they register the base advance without `date`, once without header and once with `X-Time-Zone: America/Bogota`
- **Then** the first stores `date` `2026-11-11` and the second `2026-11-10`, and the transaction of each carries the same date as its advance

#### CA-RF28-12 — Data missing or invalid: neither the advance nor the transaction is stored

- **Given** a card of the user
- **When** they send the base advance without `value`, without `installments` or without `firstPayment`, or with `value` 0, `installments` 0, 61 or 12,5, `firstPayment` `"pronto"` or `date` `"ayer"`
- **Then** each responds `400` with a text that starts with the field and no advance or transaction remains

#### CA-RF28-13 — Undeclared fields are rejected

- **Given** a card of the user
- **When** the body also includes `type`, `cardId`, `userId`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`, `paymentMethod`, `flowType` or any other field
- **Then** it responds `400` with one text per extra field and nothing is stored

#### CA-RF28-14 — The advance on someone else's or a nonexistent card: 404 and nothing is stored

- **Given** a card of user B and a valid nonexistent id
- **When** user A registers the base advance on each
- **Then** both respond `404` with `Tarjeta no encontrada` and no advance or transaction remains

#### CA-RF28-15 — Repeating with the same idempotency key duplicates neither the advance nor the transaction

- **Given** an advance registered with `Idempotency-Key` (`201`)
- **When** they repeat the same request with the same key
- **Then** they receive the same response with `Idempotent-Replayed: true` and there is a single advance and **a single** money-received transaction; the same key with another body responds `422` and nothing changes

#### CA-RF28-16 — Two identical advances with different keys are legitimate

- **Given** a registered advance
- **When** they send the same advance with another key
- **Then** it responds `201`, there are two advances and two transactions, each linked to its advance (deleting one does not delete the other's: CA-RF28-22)

#### CA-RF28-17 — If one of the two parts fails, neither is left half-done

- **Given** an environment in which saving the transaction fails (and, separately, one in which saving the advance fails)
- **When** they register the base advance
- **Then** it responds `500` and no purchase or transaction remains; when repeating the request with the same `Idempotency-Key` once the failure disappears, it is registered only once (the key was released)


#### CA-RF28-18 — The advance is managed from the card, not from `/transactions`

- **Given** a registered advance
- **When** the user lists `GET /transactions`, and sends `PATCH` and `DELETE` to `/transactions/<id de su transacción>`
- **Then** the list carries the transaction with `flowType` `BORROWED_MONEY`; the `PATCH` and the `DELETE` respond `409` and neither the transaction nor the advance changes; the advance appears in `GET /cards/<visa>/purchases` with `type` `CASH_ADVANCE`

#### CA-RF28-19 — A single interest-free installment also applies to the advance

- **Given** a card with `interestFreeSingleInstallment` `true` (0,2921)
- **When** they register an advance of $500.000 in 1 installment and another in 2 installments
- **Then** the first has `installment` 500000 and the second an installment greater than 250.000 (with interest)

#### Edit and delete an advance (`/cards/:cardId/purchases/:id`)

#### CA-RF28-20 — Editing the advance updates its money-received transaction

- **Given** the registered base advance, with its transaction, and another advance with its transaction
- **When** they edit the first with `{ "value": 600000, "date": "2026-11-20", "description": "Avance del 20" }`
- **Then** it responds `200` with those values and the new installment of $600.000 in 6 installments; its transaction changes to `amount` 600000, `date` 2026-11-20T00:00:00.000Z and the new description, it is still `BORROWED_MONEY` with the same `cardId`; there is still one transaction per advance and the other advance's does not change


#### CA-RF28-21 — Editing only the installments or the month of the first payment does not touch the transaction; `categoryId` is not edited on an advance

- **Given** the base advance with its transaction
- **When** they edit `{ "installments": 12, "firstPayment": "2027-02" }` and then `{ "categoryId": <Hogar> }`
- **Then** the first responds `200` with new `installment` and `lastPaymentMonth` (`"2028-01"`) and the transaction stays exactly the same; the second responds `400` with a text that starts with `categoryId` and nothing changes

#### CA-RF28-22 — Deleting the advance deletes its transaction, and only its own

- **Given** two identical advances (same value, date and description) on «Visa», each with its transaction, and an ordinary transaction and a card payment of the user
- **When** they delete one with `DELETE`
- **Then** it responds `204`; one advance and one money-received transaction remain (the other advance's), and the ordinary one and the payment stay intact; if they also delete the other, `GET /reports/period?month=2026-11` returns to `borrowedMoney` 0


#### CA-RF28-23 — Editing or deleting an advance leaves nothing half-done

- **Given** an advance with its transaction, and an environment in which saving one of the two changes fails
- **When** they edit `value` or delete the advance
- **Then** it responds `500` and the advance and its transaction stay exactly as they were

#### CA-RF28-24 — When the account is deleted, no advance, purchase or transaction of the user remains

- **Given** a user with a purchase and an advance (with its transaction) registered through the API, and another user with theirs
- **When** the first deletes their account (`DELETE /users/me`, RF-04)
- **Then** no purchase, advance or transaction with their `userId` remains and the other user's stay intact (no user field with another name is added)

#### CA-RF28-25 — The schema stores the link of the advance with its transaction (modifies CA-RF26-02 of 5.2.1)

- **Given** the `CreditPurchase` schema
- **When** the `transactionId` field is inspected and a purchase is created without it, with a valid id and with the text `no-es-un-id`
- **Then** it is of type `ObjectId` with a reference to `Transaction` (ADR-001), optional and **without a default value**; without it and with a valid id the validation reports no errors (and without it the document does not have the field); with `no-es-un-id` it fails with an error only on `transactionId`; the list of fields of CA-RF26-02 now includes `transactionId`

#### CA-RF28-26 — The advance stores the id of its transaction and the purchase does not have that field

- **Given** a user with a purchase and an advance registered through the API
- **When** the stored documents are read
- **Then** the advance's has `transactionId` equal to the `_id` of its money-received transaction (the only `BORROWED_MONEY` of that advance) and the purchase's has no `transactionId`

---

### Swagger documentation

`src/common/swagger.spec.ts` discovers all the controllers and will fail if any of the six routes of the package or of their DTOs (input, output and query) lacks a tag, summary, detailed description, error responses (400, 401, 404, 409, 422 and 500 as they apply) and `description` + `example` on every property; in addition, each `POST` that responds `201` (purchases and advances) must document the `Idempotency-Key` header. It is not a test of this package, but meeting it is part of considering the package finished. In addition, the following must be visible in `/api/docs`: the general description of the `cards` tag in `src/common/swagger.ts` (which today says that «la cuota, la proyección y el total del mes llegan con las compras») updated with the rules of purchases and advances: the purchase copies the card's rate and flag and editing the card does not recalculate it; `installment` and `lastPaymentMonth` are calculated when responding and are not stored; the purchase is not a transaction and the advance is (`BORROWED_MONEY`, it is not own income); and that a card with purchases responds `409` when deleted (the description of `DELETE /cards/:id`, which today says «cuando existan las compras…», must be corrected). Criteria CA-RF26-32..65, CA-RF27-34..38, CA-RF25-07..09, CA-RF33-27..40 and CA-RF28-06..24 and CA-RF28-26 set the error codes that must be documented.

---

## Criteria index of package 5.2.3

- **RF-26:** CA-RF26-32 to CA-RF26-65. Register: 32 to 57 (shape and cash flow: 32 to 34; date and first payment: 35 to 39; value and description: 40 and 41; missing and invalid data: 42 to 49; card and category: 50 to 53; idempotency: 54 to 56; session: 57); list: 58 to 62; get: 63 and 64; deleted category: 65.
- **RF-27:** CA-RF27-34 to CA-RF27-38 (installment and month of the last payment in the responses). The preview (formerly CA-RF27-39 to 42) left the package (D3).
- **RF-25:** CA-RF25-07 to CA-RF25-09.
- **RF-33:** CA-RF33-27 to CA-RF33-40. Edit purchases: 27 to 34; delete purchases and cards with purchases: 35 to 40.
- **RF-28:** CA-RF28-06 to CA-RF28-26. Register: 06 to 19; edit and delete: 20 to 23; account: 24; schema and link: 25 and 26.
- **Total:** 34 + 5 + 3 + 14 + 21 = 77 criteria.
- **Modifies 5.2.1:** CA-RF26-02 (the list of fields includes `transactionId`), the name contract of 5.2.1 and its decision 14, and the test `src/cards/credit-purchase.schema.spec.ts`.

### Criteria with «Pending decision»

None. On 2026-11-13 the developer approved decisions D1 to D19 (with D3 outside the package and D12 option A) and, with them, all the criteria of this section.

---

## Package 5.2.6 (provisional code) — Preview of the installment of a purchase or cash advance before saving (backend) (RF-27)

Status: Approved (2026-11-19)

### Scope

**A single read endpoint** is included, `GET /cards/:cardId/installment-preview?value&installments&firstPayment`, which responds with the **estimated installment** and the **month of the last payment** of a purchase (or cash advance) that the user has not saved yet, calculated with the card's **current rate and `interestFreeSingleInstallment` flag** (which are the ones `POST …/purchases` and `POST …/cash-advances` will copy when saving). The frontend requests it for its package 5.2.4 (summary before saving: «the estimated installment and the month of the last payment», WBS Dictionary) and, per RNF-11, the client cannot calculate the installment. The developer approved creating this package separately (2026-11-13; before, 5.2.3 D3 had left it for 5.2.4). It works equally for the summary of a **cash advance** (CU-15 step 3: «the system shows the estimated installment»): the card copies the same rate and flag in both.

**Not** included: saving anything (neither a purchase, nor a cash advance, nor a transaction), the installment schedule or the total interest (decision D7 of 5.2.2), the projection and the month total (5.3.1), the card payment (5.3.2) or changes to the purchase endpoints. The calculation already exists and is tested (CA-RF27-01..33, `src/cards/credit-installment.ts`); here what is verified is how the API exposes it.

### Sources

- **RF-27 and CU-14 step 3 (Technical Design Document):** «the system calculates the installment with the equivalent monthly rate and shows the installment and the month of the last payment» **before** saving; alternative flow 2a (a single installment on an interest-free card: installment equal to the value). **CU-15 step 3** (cash advance): «the system shows the estimated installment».
- **«Installment purchase» sequence (Technical Design Document):** the frontend calls `GET /cards/:id/installment-preview?value&installments`; the backend applies `i = (1 + EA)^(1/12) − 1` and `installment = V·i / (1 − (1 + i)^(−n))` and responds «estimated installment and month of the last payment»; then the user saves with a `POST` and the backend «reads the card's current rate» and saves the purchase with a copy of the rate. The sketch does not include `firstPayment` in the query, but without it the month of the last payment cannot be given (see D4).
- **WBS Dictionary, 5.2.4:** «show the estimated installment before saving»; acceptance «the summary before saving shows the estimated installment and the month of the last payment».
- **ADR-014 and `CLAUDE.md` (sections 5, 6 and 7):** installment formula (`V / n` with rate 0 or with a single installment on a card with `interestFreeSingleInstallment`); calculations live in the backend with full precision (RNF-11); only the `POST`s that **create data** carry `@Idempotente()` (this `GET` creates nothing); the Swagger documentation must be very detailed.
- **Criteria already approved that this package reuses:** 5.2.2 (calculation, reference values, CA-RF27-01..33) and 5.2.3 (purchase DTO: `value` greater than 0 with decimals, `installments` integer from 1 to 60, `firstPayment` `YYYY-MM` or real date `YYYY-MM-DD`; messages that start with the field name; `404 Tarjeta no encontrada` for a nonexistent or someone else's card, never `403`; `400` before `404`; undeclared field `400`; `message` array; Nest error format). Frontend contracts: `../coordination/contracts/purchases.md` and `contratos/cards.md`.
- **Code already in `develop`:** `calculateInstallment` and `calculateLastPaymentMonth` (`credit-installment.ts`), `CardsService.getOwned` (404 for someone else's or nonexistent card), `PurchasesController` (`cards/:cardId`), `CardIdParamDto`, `MonthOrCalendarDate`, `MAX_INSTALLMENTS`, global `ValidationPipe` with `whitelist`, `forbidNonWhitelisted` and `transform`. `PurchaseResponseDto` already fixes the names `installment`, `lastPaymentMonth` (`YYYY-MM`), `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment`.

### Reference values

They are those of 5.2.3 and 5.2.2: $1.254.700 in 12 installments with rate 0,2921 → `119802.1331718775` (promoter's spreadsheet: $119.802,13) and, with `firstPayment` `2026-12`, last payment `2027-11`; $80.000 in 1 installment with 0,2921 without the flag → `81726.8319`, with the flag → `80000`; $80.000 in 2 installments with 0,2921 → `41299.7335`; $1.254.700 in 12 with 0,31 → `120662.1703`; $120.000 in 12 with rate 0 → `10000`; $500.000 in 6 with 0,2921 → `89741.0851`; $0,01 in 3 installments with 0,2921 → `0.003478` (6 decimals); $999.999.999 in 60 with 0,2921 → `29882762.5028` (4 decimals). The tests compare those from the spreadsheet with 2 decimals (`toBeCloseTo(119802.13, 2)`) and the others with 4 (or 6 where indicated).

### Test data

Those of 5.2.3: **card «Visa»** of the user with `effectiveAnnualRate` 0,2921 and `interestFreeSingleInstallment` `false` (other cards are indicated in each criterion); a second user B with their own cards. **Base query:** `GET /cards/<visa>/installment-preview?value=1254700&installments=12&firstPayment=2026-12`.

### Name contract (approved)

- There are no code names that the tests import: it is tested only through HTTP, with the in-memory collections of the harness `test/cards/purchases-harness.ts` (which already registers cards, purchases, transactions, categories and idempotency). The implementer names the service, controller and DTO (see D1 and D11).

### HTTP contract (approved) (the frontend will consume it in 5.2.4)

Requires `Authorization: Bearer <accessToken>`.

| Operation | Route | Query | Success |
|---|---|---|---|
| Installment preview | `GET /cards/:cardId/installment-preview` | `value` (number > 0), `installments` (integer 1 to 60), `firstPayment` (`YYYY-MM` or `YYYY-MM-DD`), all three required | `200` + `{ installment, lastPaymentMonth, appliedEffectiveAnnualRate, interestFreeSingleInstallment }` |

Response (exactly these four fields; without `id`, `userId`, `_id` or `__v`):

```json
{
  "installment": 119802.1331718775,
  "lastPaymentMonth": "2027-11",
  "appliedEffectiveAnnualRate": 0.2921,
  "interestFreeSingleInstallment": false
}
```

`installment` is an **unrounded** number (RNF-11); `lastPaymentMonth` is `YYYY-MM`, the same as in the purchase; `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment` are the rate and the flag that the card has **today** and that would be copied when saving (to show «Tasa 29,21 % E.A.»). Errors: `400` (invalid query or `cardId`), `401` (no session), `404 Tarjeta no encontrada` (nonexistent or belonging to another user), Nest format `{ statusCode, message, error }` with `message` as an array in the `400`s. Without `Idempotency-Key` and without `X-Time-Zone`. It saves nothing.

### Decisions already made by the developer (not reopened)

- This package is created separately from 5.2.3 and 5.2.4 (approved 2026-11-13).
- The preview uses the card's **current rate and flag**, the ones that will be copied when saving.
- **No side effects.** All routes require a session (Bearer JWT).

### Decisions approved by the developer (2026-11-19)

The developer approved the recommended option in all 14 decisions, **except D10, which remains only with the criteria that it does not write and that it does not use a cache** (the criterion of «a single read of the card» was withdrawn). None of these rules is defined in an RF or an ADR, except where cited; each one states its backing and the discarded alternative. The criteria below already reflect them.

> Decision D1 — **route and where it lives.** Recommended: `GET /cards/:cardId/installment-preview`, in the `PurchasesController` (it already has the `cards/:cardId` prefix, its service already injects `CardsService` and checking «the card is mine» is a single call to `getOwned`); the calculation delegates to `calculateInstallment` and `calculateLastPaymentMonth`. Source: the sequence draws `GET /cards/:id/installment-preview`, 5.2.3 D3 and the `purchases.md` contract name it `GET /cards/:cardId/installment-preview`; the class where it lives is not fixed by any source and the tests do not see it. Alternative: `CardsController` with `CardsService.calculateInstallment(compra)` (the method listed in `CLAUDE.md`).

> Decision D2 — **names of the query parameters.** Recommended: `value`, `installments` and `firstPayment`, the same as in the body of `POST …/purchases`. Source: frontend proposal and the sequence (`?value&installments`); this way the frontend sends the same names in the preview and when saving. Alternative: `amount` / `installmentCount` (no source).

> Decision D3 — **format of the numeric text in the query.** A query always arrives as text, so it cannot apply the `POST` rule (which rejects `"1000"` as text in the JSON). Recommended: **only simple decimal text** is accepted: `value` with the form `^\d+(\.\d+)?$` and greater than 0 (`1254700`, `100.5`, `0.01`; dot as decimal separator), and `installments` with the form `^\d+$` between 1 and 60. These are rejected (`400`): empty text, `abc`, `1e3`, `0x10`, `1,5` (comma), spaces, the sign (`-5`, `+5`), `12.5` in `installments`, `Infinity`/`NaN` and a `value` that overflows to infinity. Source: none; it is the closest to the `POST` rules (finite value greater than 0, installments integer from 1 to 60). Alternative: permissive conversion with `Number()` (accepts `1e3`, `0x10`, ` 12 `, and converts `""` to 0 without warning).

> Decision D4 — **`firstPayment`.** Recommended: **required**, with the same rules as in the `POST` (`YYYY-MM` or a real date `YYYY-MM-DD` without time, of which only the month is taken), without restriction relative to the current date (D7 of 5.2.3), because without it the month of the last payment cannot be given. Source: the frontend proposal, CU-14 step 3 and the WBS Dictionary («the month of the last payment»); the sequence sketch (`?value&installments`) does not include it. Alternative: optional, and if missing `lastPaymentMonth` is omitted (the shape of the response would change; the frontend always has it at that step).

> Decision D5 — **shape of the response.** Recommended: `{ installment, lastPaymentMonth, appliedEffectiveAnnualRate, interestFreeSingleInstallment }`, with the same names and meaning as in the purchase response (`appliedEffectiveAnnualRate` is the rate that **would be applied** when saving): the frontend adapter reuses its mapping and the screen can show «Tasa 29,21 % E.A.» and warn «una cuota sin interés». It does not repeat `value`, `installments` or `firstPayment` nor include `id`. Source: names from `PurchaseResponseDto` and from the `purchases.md` contract; the frontend suggested, as optional, `effectiveAnnualRate` and `interestFreeSingleInstallment`. Alternatives: use `effectiveAnnualRate` (the name of the card's field; in a purchase preview it is confused with the already stored rate), return only `{ installment, lastPaymentMonth }`, or repeat the query in the response (useful to discard responses that arrive out of order given the ~400 ms wait of the frontend, although the client can cancel the previous request).

> Decision D6 — **undeclared parameters.** Recommended: any other parameter responds `400` with a text that starts with its name, especially `date`, `type`, `effectiveAnnualRate`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`, `userId`, `description` and `categoryId`. The client **never chooses** the rate or the flag: they are the card's (the preview is not for «simulating another rate»). Source: the already approved rule of 5.1.2/5.2.3 (undeclared field → `400`, strict `ValidationPipe`) and CA-RF26-49. Alternative: silently ignore them (the frontend would not find out that its parameter had no effect).

> Decision D7 — **order of checks and messages.** Recommended: a `401` without a session goes before everything; then format of `cardId` and of the query (`400`); then the card (`404 Tarjeta no encontrada`, fixed message the same for someone else's and nonexistent, never `403`). A card belonging to another user with an invalid query responds `400`: it does not reveal whether it exists. Source: D19 of 5.2.3 and 5.1.2. Alternative: `404` first (it would require reading the card before validating).

> Decision D8 — **headers.** Recommended: it does not require `Idempotency-Key` (it creates no data: `CLAUDE.md` section 6; not even with `IDEMPOTENCY_REQUIRED=true`) nor `X-Time-Zone` (there is no «today» to resolve); if they arrive, they are ignored without error and the response does not carry `Idempotent-Replayed`. Source: `CLAUDE.md` section 6 and the frontend's request. Alternative: reject an invalid `X-Time-Zone` with `400` (unnecessary: it is not used).

> Decision D9 — **a single route for purchase and cash advance.** Recommended: a single route (not `…/installment-preview-avance`), because the cash advance copies from the card the same rate and the same flag and is calculated the same as a purchase (RF-28, CA-RF27-20). Source: CU-15 step 3 and 5.2.2. Alternative: separate route for the cash advance (duplicates with no difference in behavior).

> Decision D10 — **performance: cheap, no writes and no cache (approved without the reads criterion).** The query will be requested with each change of value, installments or month (with a ~400 ms wait). Verifiable criteria: (a) **it does not write to any collection** and responds even if the writes fail (CA-RF27-49 and 52); (b) it **does not cache** the rate: changing the card's rate is reflected in the next query (CA-RF27-46). Source: the frontend's request; there is no numeric RNF for this endpoint. **Withdrawn by the developer:** the criterion «reads only the cards collection, once» (it was going to be CA-RF27-53); it remains as a code review practice, not as a test.

> Decision D11 — **DTO and reuse with the purchase.** Recommended (not verifiable through HTTP, but it fixes the messages and Swagger): a query class of its own, which **reuses** `CardIdParamDto`, the validator `MonthOrCalendarDate('firstPayment')`, the constant `MAX_INSTALLMENTS` and the messages of `CreatePurchaseDto`, and adds only the text rule of D3 (because the query arrives as text). `PickType(CreatePurchaseDto, ['value', 'installments', 'firstPayment'])` cannot be used as is: its rules (`IsNumber`, `IsInt`) reject the text that the query carries. The error messages start with the field name, as in the `POST`; the exact text for `value` and `installments` may vary. Alternative: `PickType` plus a text-to-number transformation with `Number()` (D3, alternative).

> Decision D12 — **numbering of the criteria.** The IDs `CA-RF27-39` to `CA-RF27-42` were reserved in a draft of 5.2.3 and left that package (D3 of 5.2.3; no test exists with those IDs). Recommended: reuse them here, continuing the numbering after CA-RF27-38. Alternative: start at `CA-RF27-43`.

> Decision D13 — **no upper limit for `value`.** Recommended: same as in the `POST` (greater than 0, no maximum); only what is not finite is rejected. Source: CA-RF26-44 and 5.2.2 (`calculateInstallment` has no limit). Alternative: a limit (no source).

> Decision D14 — **contract and Swagger.** Recommended: once approved, the architect leaves this contract in `../coordination/contracts/` for the frontend's conformance; the route's Swagger remains the source of truth once implemented (see «Swagger documentation»).

---

### RF-27 — Installment preview (API)

#### The response

#### CA-RF27-39 — The preview of the promoter's spreadsheet reference purchase

- **Given** the user's card «Visa» (E.A. 0,2921, without the flag)
- **When** they send `GET /cards/<visa>/installment-preview?value=1254700&installments=12&firstPayment=2026-12`
- **Then** it responds `200` with **exactly** `installment`, `lastPaymentMonth`, `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment`: `installment` 119802,13 (`toBeCloseTo(119802.13, 2)`), `lastPaymentMonth` `"2027-11"` (eleven months after the first payment, crossing the year), `appliedEffectiveAnnualRate` 0,2921 and `interestFreeSingleInstallment` `false`; without `id`, `userId`, `_id` or `__v`

#### CA-RF27-40 — The installment arrives with full precision, unrounded

- **Given** the card «Visa» (0,2921) and the base query
- **When** they query the preview
- **Then** `installment` is within `119802.1331718775` to 6 decimals (`toBeCloseTo(119802.1331718775, 6)`) and is **not** `119802.13` or `119802`: rounding is done by the client when presenting (RNF-11)

#### CA-RF27-41 — The month of the last payment crosses years and is the same month with one installment

- **Given** the card «Visa» and `value=1254700`
- **When** they query with `firstPayment=2026-12` and `installments=1`, with `2026-12` and `installments=60`, with `2026-11` and `installments=24`, with `2026-12-15` and `installments=12`, and with `2026-01-31` and `installments=1`
- **Then** `lastPaymentMonth` is `"2026-12"`, `"2031-11"`, `"2028-10"`, `"2027-11"` and `"2026-01"` (the day of the `firstPayment` does not shift the month; same as CA-RF26-37 and CA-RF27-37)

#### CA-RF27-42 — One installment without the flag charges one month of interest; with the flag, it does not

- **Given** a card «Visa» with `interestFreeSingleInstallment` `false` and another «Débito» with `true`, both with rate 0,2921
- **When** they query `value=80000&installments=1` on each, and `value=80000&installments=2` on «Débito»
- **Then** `installment` is `81726.8319` (4 decimals) on «Visa» at 1 installment, `80000` on «Débito» at 1 installment (with `interestFreeSingleInstallment` `true` in the response) and, on «Débito» at 2 installments, `41299.7335` (4 decimals): the flag only exempts the single installment (same as CA-RF27-35)

#### CA-RF27-43 — With a rate of zero the installment is the value divided by the installments

- **Given** a card with `effectiveAnnualRate` 0
- **When** they query `value=120000&installments=12&firstPayment=2026-12`, and `value=100.5&installments=1&firstPayment=2026-12`
- **Then** `installment` is exactly `10000` and `100.5`, and `appliedEffectiveAnnualRate` is `0` (same as CA-RF27-36)

#### CA-RF27-44 — Decimal, very small and very large values

- **Given** the card «Visa» (0,2921)
- **When** they query `value=0.01&installments=3` and `value=999999999&installments=60` (with `firstPayment=2026-12`)
- **Then** they respond `200` and the installments are `0.003478` (6 decimals) and `29882762.5028` (4 decimals); none is `NaN`, infinite or negative (same values as CA-RF27-14)

#### The card's rate and flag

#### CA-RF27-45 — The response carries the rate and the flag that the card has today

- **Given** a card with `effectiveAnnualRate` 0,31 and `interestFreeSingleInstallment` `true`
- **When** they query the preview
- **Then** `appliedEffectiveAnnualRate` is `0.31` and `interestFreeSingleInstallment` is `true` (so that the screen shows «Tasa 31 % E.A.»)

#### CA-RF27-46 — It uses the card's current rate, without cache, and does not touch earlier purchases

- **Given** the card «Visa» (0,2921) with the reference purchase already registered and the preview queried once (installment 119.802,13)
- **When** the user changes the rate to 0,31 with `PATCH /cards/<visa>` and queries the preview again for $1.254.700 in 12 installments
- **Then** `installment` is `120662.1703` (4 decimals) and `appliedEffectiveAnnualRate` `0.31`; and the purchase registered before keeps its `appliedEffectiveAnnualRate` 0,2921 and its `installment` (the preview modifies nothing, CA-RF25-07)

#### CA-RF27-47 — The preview matches what the purchase saves

- **Given** three cards: «Visa» (0,2921, `false`), «Débito» (0,2921, `true`) and «Cero» (rate 0)
- **When** on each they query the preview of the base purchase ($1.254.700, 12 installments, `2026-12`) and of $80.000 in 1 installment, and then register that same purchase with `POST …/purchases`
- **Then** `installment`, `lastPaymentMonth`, `appliedEffectiveAnnualRate` and `interestFreeSingleInstallment` of the preview are **identical** to those of the created purchase (what the user sees in the summary is what gets saved)

#### CA-RF27-48 — It also serves for the summary of a cash advance

- **Given** the card «Visa» (0,2921, without the flag)
- **When** they query the preview of $500.000 in 6 installments with `firstPayment=2026-12` and then register that same cash advance with `POST …/cash-advances`
- **Then** the preview and the created cash advance carry the same `installment` (89741,0851, 4 decimals), the same `lastPaymentMonth` (`"2027-05"`), the same `appliedEffectiveAnnualRate` and the same `interestFreeSingleInstallment` (CU-15 step 3)

#### No side effects

#### CA-RF27-49 — It saves nothing

- **Given** a user with the card «Visa», a purchase, a cash advance (with its transaction) and idempotency keys already saved
- **When** they query the preview several times, with different values
- **Then** the collections of purchases, transactions, cards (including the card's `updatedAt`) and idempotency remain **identical** to how they were (the preview is not a purchase or a transaction; the balance does not change, ADR-014)

#### CA-RF27-50 — It does not require `Idempotency-Key` or `X-Time-Zone` and ignores them

- **Given** the card «Visa»
- **When** they send the base query without any special header; with `IDEMPOTENCY_REQUIRED=true`; with an `Idempotency-Key` header; and with an `X-Time-Zone: Zona/Invalida`
- **Then** all four respond `200` with the same body, without an `Idempotent-Replayed` header, and no idempotency key is saved (D8)

#### CA-RF27-51 — Repeating the query gives the same response

- **Given** the card «Visa»
- **When** they send the same query twice
- **Then** both responses are identical and nothing changes in the database (the query can be repeated with each change of the form)

#### CA-RF27-52 — It responds even if the database rejects writes

- **Given** the card «Visa» and all the collections configured so that **every write fails**
- **When** they query the preview
- **Then** it responds `200` with the correct installment (the query writes to no collection; D10)

#### Query parameters

All the `400`s carry the Nest error format `{ statusCode, message, error }`, with `message` as an array and one text per problem that starts with the field name, and they neither calculate nor save anything.

#### CA-RF27-53 — Required parameters are missing

- **Given** the card «Visa»
- **When** they send the base query without `value`, or without `installments`, or without `firstPayment` (each case separately), or without any parameter
- **Then** each responds `400` with one text for each missing parameter that starts with its name (`value`, `installments`, `firstPayment`)

#### CA-RF27-54 — Invalid `value`

- **Given** the card «Visa»
- **When** they send `value` `0`, `0.0`, `-1`, `+5`, `abc`, empty text (`value=`), `1e3`, `0x10`, `1,5`, `Infinity`, `NaN` and a number of 400 digits (which overflows to infinity)
- **Then** each responds `400` with a text that starts with `value`; on the other hand `value` `1254700`, `100.5` and `0.01` are accepted (D3)

#### CA-RF27-55 — Invalid `installments`

- **Given** the card «Visa»
- **When** they send `installments` `0`, `-1`, `12.5`, `61`, `abc`, `12a`, empty text (`installments=`), `1e1` and `NaN`
- **Then** each responds `400` with a text that starts with `installments`; on the other hand `installments` `1` and `60` are accepted (the limit of 60 is the one approved in 5.2.1, D7)

#### CA-RF27-56 — Invalid `firstPayment`

- **Given** the card «Visa»
- **When** they send `firstPayment` `pronto`, `2026-13`, `2026-02-30`, `2026-12-01T00:00:00.000Z` (with time), `202612` and empty text (`firstPayment=`)
- **Then** each responds `400` with a text that starts with `firstPayment` (the same cases as CA-RF26-46)

#### CA-RF27-57 — `firstPayment` accepts a month or a real date, regardless of when it is

- **Given** the card «Visa» and 12 installments
- **When** they send `firstPayment` `2026-12`, `2026-12-15`, `2026-01-31`, `2026-02-28` and `2020-01` (long before today)
- **Then** all five respond `200`, with `lastPaymentMonth` `"2027-11"`, `"2027-11"`, `"2026-12"`, `"2027-01"` and `"2020-12"` (there is no restriction relative to the current date, D4)

#### CA-RF27-58 — A repeated parameter is rejected

- **Given** the card «Visa»
- **When** they send `?value=1000&value=2000&installments=12&firstPayment=2026-12`, and the same repeating `installments` and repeating `firstPayment`
- **Then** each responds `400` with a text that starts with the name of the repeated parameter («the first» or «the last» is not silently used)

#### CA-RF27-59 — Undeclared parameters are rejected: the client does not choose the rate

- **Given** the card «Visa» (0,2921)
- **When** the base query also includes `date`, `type`, `effectiveAnnualRate`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment`, `userId`, `description`, `categoryId` or `foo` (each one separately)
- **Then** each responds `400` with a text that starts with the name of the extra parameter (D6); for example, `?appliedEffectiveAnnualRate=0.5` neither changes the installment nor is ignored

#### CA-RF27-60 — Several invalid parameters: one text for each

- **Given** the card «Visa»
- **When** they send `value=0&installments=61&firstPayment=pronto`
- **Then** it responds `400` with one text that starts with `value`, another with `installments` and another with `firstPayment`

#### The card and the session

#### CA-RF27-61 — Another user's or nonexistent card: 404; malformed `cardId`: 400

- **Given** a card «Visa» of user B and a valid id that does not exist
- **When** user A sends the base query to each, and to `/cards/no-es-un-id/installment-preview`
- **Then** the first two respond `404` with `Tarjeta no encontrada` (the same message, never `403`, and without the other user's card `installment`, rate or flag) and the third `400` with a text that starts with `cardId`

#### CA-RF27-62 — The query is validated first and then the card

- **Given** the card «Visa» of user B
- **When** user A queries that card with `value=0` and, separately, with a valid query
- **Then** the first responds `400` (with a text that starts with `value`) and the second `404 Tarjeta no encontrada` (D7: an invalid query does not reveal whether the card exists)

#### CA-RF27-63 — Another user's card does not affect the user's installment

- **Given** user A with «Visa» (0,2921) and user B with a card also named «Visa» with rate 0,5
- **When** A and B query the preview of the base query on their own card
- **Then** A gets 119802,13 with `appliedEffectiveAnnualRate` 0,2921 and B gets the installment with 0,5 and `appliedEffectiveAnnualRate` 0,5 (each sees only their card; the user comes from the JWT)

#### CA-RF27-64 — The route requires a session

- **Given** a request without an `Authorization` header, or with an invalid or expired token
- **When** it queries `GET /cards/<visa>/installment-preview` with the base query, and also with another user's card and with invalid parameters
- **Then** all respond `401` (the session is checked before the parameters and the card) and nothing is calculated or saved

---

### Swagger documentation

`src/common/swagger.spec.ts` discovers all the controllers and will fail if the new route or its DTOs (query and response) do not have a tag (`cards`), summary, detailed description, error responses (`400`, `401`, `404` and `500` as they apply) and `description` + `example` on each property. Since this `GET` creates no data, it must **not** document `Idempotency-Key` or `X-Time-Zone`. The route's description must explain, so that another developer does not have to read the code: that it is a **preview without effects** (it does not save a purchase, cash advance or transaction); that it uses the card's **current** rate and flag, the ones that `POST …/purchases` or `POST …/cash-advances` will copy when saving, and that changing the card's rate afterwards does not recalculate purchases already saved; the formula (`i = (1 + EA)^(1/12) − 1`, `installment = V·i / (1 − (1 + i)^(−n))`, and `V / n` with rate 0 or one installment on a card with `interestFreeSingleInstallment`); that `installment` arrives **unrounded** (RNF-11) and `lastPaymentMonth` is `YYYY-MM`; the format of each parameter (`value` decimal with a dot, `installments` integer from 1 to 60, `firstPayment` `YYYY-MM` or `YYYY-MM-DD`), that all three are required and that any other parameter responds `400`; and that it works equally for the summary of a cash advance. The general description of the `cards` tag in `src/common/swagger.ts` must be updated to mention the preview. Criteria CA-RF27-53 to CA-RF27-64 fix the error codes that must be documented.

---

## Criteria index of package 5.2.6

- **RF-27:** CA-RF27-39 to CA-RF27-64. Response: 39 to 44 (reference, precision, month of the last payment, flag, zero rate, extremes); card's rate and flag: 45 to 48 (current, no cache, same as what the purchase and the cash advance save); no side effects and performance: 49 to 52; parameters: 53 to 60; card and session: 61 to 64.
- **Total:** 26 criteria. The criterion «reads only the card, once» was withdrawn (D10) and the following ones were renumbered without gaps.

### Criteria with «Pending decision»

None. On 2026-11-19 the developer approved decisions D1 to D14 (D10 without the reads criterion) and, with them, all the criteria of this section. Rules that depend on them: D1 (route of all the criteria), D2 (names of the query), D3 (CA-RF27-54 and 55), D4 (CA-RF27-39, 53, 56 and 57), D5 (shape of the response of all the criteria, especially 39 and 45), D6 (CA-RF27-59), D7 (CA-RF27-61, 62 and 64), D8 (CA-RF27-50), D9 (CA-RF27-48), D10 (CA-RF27-46, 49 and 52), D12 (the IDs) and D13 (CA-RF27-44 and 54).

---

## Package 5.3.1 — Month total and projection per card (RF-30, RF-31)

Status: Approved by the developer on 2026-11-19

### Scope

Included are the **calculation and reading** of what the user must pay for each card: (1) the **estimated month total** (RF-30), which is the sum of the **current installments** of their purchases and cash advances plus their **active fixed charges**; (2) the **outstanding balance after the month's payment** and (3) the **monthly projection** of the following months up to the last registered installment (RF-31). Each purchase contributes its own installment with **its** `appliedEffectiveAnnualRate` and **its** `interestFreeSingleInstallment`, using the already existing functions of `src/cards/credit-installment.ts` (`calculateInstallment`, `calculateLastPaymentMonth`); all unrounded (RNF-11): the client rounds when displaying. So that the frontend can show it (package 5.3.3), **a read endpoint** is also included, `GET /cards/:cardId/projection?month` (D1).

**Not** included: the card payment, its comparison with the estimated total and the «paid» field (RF-32, package 5.3.2: this package **does not consider any payment**, D8); saving anything (the query does not write); credit limit, cut-off day or payment day (the schema does not store them); late-payment interest or fees outside the fixed charges; the schedule of each purchase separately; the CRUD of purchases, cash advances and charges (already done in 5.1.2 and 5.2.3).

### Sources

- **RF-30 and RF-31 (Requirements Specification):** RF-30, «view for each card the estimated total to pay in the month, made up of the current installments and the active fixed charges». RF-31, «view the payment projection of each card for the following months, up to the last registered installment, together with the outstanding balance after the month's payment». RNF-11: financial calculations live in the backend with full precision and rounding is done only when presenting.
- **CU-17 (Technical Design Document):** the user opens a card; the system calculates the month total (current installments plus active fixed charges), shows the outstanding balance after the month's payment and shows the projection per month up to the last registered installment. Alternative flow 2a: «the card has no purchases or charges: the month total is zero». CU-14 and CU-15 (postcondition): the purchase and the cash advance «enter the card's projection».
- **Section 2.3 of the Technical Design Document and ADR-014 (`CLAUDE.md` section 5):** «Card projection: adds up per month the current installments of each purchase and the card's active recurring charges»; the installment is `V·i / (1 − (1 + i)^(−n))`, or `V / n` with zero rate or with a single installment on a card with `interestFreeSingleInstallment`; the rate is copied into the purchase (`appliedEffectiveAnnualRate`), so changing the card's does not recalculate earlier purchases; a card purchase does not affect the balance on the day of the purchase (this package does not touch the balance).
- **WBS Dictionary, 5.3.1:** «Projection service with its unit test suite»; acceptance: «the projection matches the promoter's spreadsheet for the same data». `CLAUDE.md` lists `CardsService.projectPayments(cardId)`.
- **Code already in `develop`:** `calculateInstallment` and `calculateLastPaymentMonth` (`credit-installment.ts`); schemas `CreditPurchase` (`firstPayment` always day 1 UTC, `installments` 1 to 60, `type` COMPRA or AVANCE) and `RecurringCharge` (`active`, `value` greater than 0, without start or end date); `CardsService.getOwned` (404 for someone else's or nonexistent card); `CardIdParamDto`; `CalendarMonth`; `@TimeZone()`, `ApiTimeZone` and the pattern of `GET /savings/progress` (optional `month` `YYYY-MM`, current month according to `X-Time-Zone`); strict global `ValidationPipe`.
- **Criteria already approved that this package reuses:** 5.2.2 (calculation and reference values), 5.2.3 (purchases: `firstPayment` and `date` without restriction relative to today, cash advances as installment purchases), 5.2.6 (pattern of a calculation `GET` without effects: Nest error format, `message` array with one text per problem that starts with the field name, `404 Tarjeta no encontrada` never `403`, `400` before `404`, without `Idempotency-Key`).

### Reference values and how they were obtained

- **From the promoter's spreadsheet:** only one: $1.254.700 in 12 installments with E.A. 29,21 % → installment of $119.802,13 (`119802.1331718775` unrounded). The Numbers spreadsheet is **not** in the repository or in `../docs`; the rest of the values do not come from it. What remains **to be confirmed with the spreadsheet** is in the final section.
- **Calculated by the tester with a calculation separate from the repo's code** (Python with 50-digit decimal arithmetic, without using `credit-installment.ts`): the installment with the ADR-014 formula and, as a second independent method, a binary search for the installment that leaves the balance at zero after `n` payments (`balance = balance · (1 + i) − installment`); they match to 30 decimals. The sums, totals and balances were calculated with those installments. Installments with E.A. 29,21 %: A = $1.254.700 in 12 → `119802.1331718775`; B = $500.000 in 6 → `89741.08506207`; C = $80.000 in 1 → `81726.83193074`; D = $240.000 in 3 → `83478.24716790`; E = $100.000 in 2 → `51624.66686647`; with E.A. 31 %: F = $1.254.700 in 12 → `120662.17031426`; with rate 0: G = $120.000 in 12 → `10000`; with the flag: $80.000 in 2 installments (the flag only exempts the single installment) → `41299.733493`; $500.000 in 3 installments → `173913.014933`. The values of A, B, C, F, G, $80.000 in 2 and $500.000 in 3 were already in the approved criteria of 5.2.2 and 5.2.6.
- **Tolerance when verifying:** the spreadsheet value with 2 decimals (`toBeCloseTo(119802.13, 2)`); all the others with 6 decimals (`toBeCloseTo(x, 6)`), because the sums reach a few million and double precision keeps more than 9 decimals at that magnitude. It is never compared against a value rounded to the peso: nothing is rounded.

### Test data

- **Cards of user A:** «Visa» (`effectiveAnnualRate` 0,2921, `interestFreeSingleInstallment` `false`), «Débito» (0,2921, `true`) and «Cero» (rate 0); a second user B with their own cards.
- **Purchases (in «Visa» unless another is stated):** A = purchase $1.254.700 in 12 installments, `firstPayment` 2026-12 (current 2026-12 to 2027-11); B = cash advance $500.000 in 6 installments, 2026-12 (2026-12 to 2027-05); C = purchase $80.000 in 1 installment, 2026-12 (only 2026-12); D = purchase $240.000 in 3 installments, 2027-02 (2027-02 to 2027-04, **future** relative to 2026-12); E = purchase $100.000 in 2 installments, 2026-09 (2026-09 and 2026-10, **finished** in 2026-12); F = purchase $1.254.700 in 12 installments with rate 0,31, 2026-12; G = purchase $120.000 in 12 installments with rate 0, 2026-12.
- **Fixed charges of «Visa»:** «Netflix» $40.000 active, «Seguro» $15.000 active and «Gimnasio» $60.000 **inactive**: the active ones add up to $55.000.
- **Base scenario** = «Visa» with A, B and C and the three charges. With it, month by month (the installments already include each purchase's rate; `total` = `installments` + 55.000; `outstandingBalance` = sum of the installments of the **later** months):

| Month | `installments` | `total` | `outstandingBalance` |
|---|---|---|---|
| 2026-12 (reference) | 291270.05016469 | 346270.05016469 | 1766528.890201 |
| 2027-01 | 209543.21823395 | 264543.21823395 | 1556985.671967 |
| 2027-02 | 209543.21823395 | 264543.21823395 | 1347442.453733 |
| 2027-03 | 209543.21823395 | 264543.21823395 | 1137899.235499 |
| 2027-04 | 209543.21823395 | 264543.21823395 | 928356.017265 |
| 2027-05 | 209543.21823395 | 264543.21823395 | 718812.799031 |
| 2027-06 | 119802.13317188 | 174802.13317188 | 599010.665859 |
| 2027-07 | 119802.13317188 | 174802.13317188 | 479208.532688 |
| 2027-08 | 119802.13317188 | 174802.13317188 | 359406.399516 |
| 2027-09 | 119802.13317188 | 174802.13317188 | 239604.266344 |
| 2027-10 | 119802.13317188 | 174802.13317188 | 119802.133172 |
| 2027-11 | 119802.13317188 | 174802.13317188 | 0 |

Arithmetic checks by the tester: the sum of all the installments of the scenario is `2057798.94036569` (12·A + 6·B + 1·C); the balance of 2026-12 is that sum minus the installment of 2026-12, `1766528.890201` (= 11·A + 5·B).

### Name contract (approved, D7)

- **Pure function** in `src/cards/card-projection.ts`, without Nest, Mongoose or database: `calculateProjection({ month, purchases, charges })`.
  - `month`: `YYYY-MM` text, the reference month.
  - `purchases`: array of objects with `value`, `installments`, `appliedEffectiveAnnualRate`, `interestFreeSingleInstallment` (those of `calculateInstallment`) and `firstPayment` (`Date`, day 1 UTC). Only those of **one** card; any other property is ignored.
  - `charges`: array of objects with `value` and `active`; the function discards the inactive ones.
  - Returns `{ month, installments, fixedCharges, total, outstandingBalance, projection }`, with `projection` = array of `{ month, installments, fixedCharges, total, outstandingBalance }` (the **following** months, in ascending order and without gaps). Without `cardId`: the service adds that.
  - Errors: `RangeError` with the field name at the start of the message (`month` malformed; an invalid purchase throws the error of `calculateInstallment` or `calculateLastPaymentMonth`), as in 5.2.2.
- **HTTP:** it is tested only through the API with the in-memory collections of the harness `test/cards/purchases-harness.ts` (it already registers cards, charges, purchases, transactions, categories and idempotency). The implementer names the service, the controller and the DTOs (D1); `CLAUDE.md` suggests `CardsService.projectPayments`.

### HTTP contract (approved, D1, D5, D6) (the frontend will consume it in 5.3.3)

Requires `Authorization: Bearer <accessToken>`.

| Operation | Route | Query | Success |
|---|---|---|---|
| Month total, balance and projection | `GET /cards/:cardId/projection` | optional `month`, `YYYY-MM` (without it, the current month according to `X-Time-Zone`, UTC if not sent) | `200` + the object below |

```json
{
  "cardId": "665f1c2a9b1e4a0012a3b4c5",
  "month": "2026-12",
  "installments": 291270.05016469,
  "fixedCharges": 55000,
  "total": 346270.05016469,
  "outstandingBalance": 1766528.890201,
  "projection": [
    { "month": "2027-01", "installments": 209543.21823395, "fixedCharges": 55000, "total": 264543.21823395, "outstandingBalance": 1556985.671967 }
  ]
}
```

The top-level fields are the **reference month** (RF-30 and the balance of RF-31); `projection` carries the **following** months (RF-31), one per month, without gaps, up to the last month with installments, each with the same shape as the top level (without `cardId`). All amounts are **unrounded** numbers; `month` is `YYYY-MM`. Without `id`, `userId`, `_id` or `__v`. Errors: `400` (invalid `month`, undeclared parameter, `cardId` or `X-Time-Zone`), `401` (no session), `404 Tarjeta no encontrada` (nonexistent or belonging to another user), Nest format `{ statusCode, message, error }` with `message` as an array in the `400`s. Without `Idempotency-Key`. It saves nothing.

### Decisions approved by the developer (2026-11-19)

The developer approved the recommended option in all 11 decisions (D2 = sum of the installments of the later months; D3 = the active charges repeat in each projected month). None of these rules is defined in an RF or an ADR, except where cited; each one states its backing and the discarded alternative. The criteria below already reflect them.

> Decision D1 — **scope: service and read endpoint.** Options: (A) only the service and the pure function, without a route; (B) service, pure function and `GET /cards/:cardId/projection?month`; (C) two routes, `…/total-month` and `…/projection`. **Recommended: B.** Source: the WBS has no other backend package that exposes the calculation (5.3.2 is the payment) and 5.3.3 (frontend) needs the numbers calculated by the backend (RNF-11); the same criterion was applied in 4.3.1 (P2) and 5.2.6. CU-17 brings the three things when opening a card, so a single call avoids two trips and two reads of the same purchases. The class that hosts the route (`CardsController` or its own controller) is not seen by any test; the suggested method is `CardsService.projectPayments`. With A, package 5.3.3 would be blocked.

> Decision D2 — **what «outstanding balance after the month's payment» is.** RF-31 does not define it. Options: (A) outstanding **principal**, amortized with each purchase's rate (what is owed to the bank without future interest); (B) **sum of the installments of the months after** the reference month (what will still come out of pocket for installments already registered, with their interest); (C) return both. **Recommended: B.** Reasons: it is exactly what is seen in the projection (the balance after month `M` is the sum of the installments of the following months, so the client can verify at a glance that it adds up and that the last month ends at 0); it needs no special cases with rate 0 or with `interestFreeSingleInstallment` (the installment is already `V / n` and the balance is `(n − k)·V / n`); it resembles RF-38, where the outstanding balance of a debt includes the interest; and it does not require an amortization calculation. Figures to decide, with reference purchase A after the first payment: (A) principal `1161981.067122` versus (B) `11·A = 1317823.464891`; in the base scenario at 2026-12, `1583032.681627` versus `1766528.890201`. **Rules that go with B:** the installments of **all** the purchases and cash advances not yet paid count, including those of a purchase whose `firstPayment` is later than the reference month (the debt already exists); a finished purchase contributes 0; it does **not** include fixed charges (they are not a debt: they are indefinite); and it does **not** deduct card payments (D8). This remains to be contrasted with the promoter's spreadsheet.

> Decision D3 — **fixed charges in the projection.** Options: (A) the active charges **repeat each month** of the projection, up to the last month with installments (they do not extend it); (B) the charges count only in the reference month and the projection carries only installments; (C) they repeat a fixed number of months (e.g. 12) even if no installments remain. **Recommended: A.** Source: the Technical Design Document (section 2.3) says the projection «adds up per month the current installments of each purchase and the card's active recurring charges», and RF-29 defines the charges as **monthly**; RF-31 asks to project «up to the last registered installment», not up to the last charge (the charges have no end), which is why they do not extend it: a card with only charges has an empty `projection`. **Known limit:** the charge does not store a start date, an end date or a history of activations; a charge active **today** applies to any queried month, also to past months (D4).

> Decision D4 — **what counts as a current installment in a month and which month can be queried.** Options for being current: (A) a purchase contributes its installment to month `M` if `firstPayment ≤ M ≤ lastPaymentMonth` (both ends included, comparing months, not days); (B) also the month of the purchase's `date`. For the reference month: (a) any month `YYYY-MM`, past, current or future; (b) only the current or future ones (past months `400`). **Recommended: A and (a).** Source: `firstPayment` and `lastPaymentMonth` are the data that RF-26 and RF-27 define for the installment; the purchase date only decides the month of the **spending by category** (ADR-014), not when it is paid. A purchase with a `firstPayment` later than the reference month does not contribute to the month total but does to the projection and the balance; one already finished contributes to nothing. A past month is accepted because 5.3.3 will show «the comparison with what was paid» for earlier months and because `GET /savings/progress` and the reports already accept any month; with the limitation of D3 for the charges.

> Decision D5 — **reference month and query validations.** Options: (A) optional `month` `YYYY-MM`; without it, the current month according to `X-Time-Zone` (UTC if not sent), with the same rules as `GET /savings/progress`; an invalid zone is always `400`, even with `month`; (B) required `month`; (C) a different name (`period`). **Recommended: A.** Source: it is the repo's convention (reports, savings) and the frontend already uses that header; CU-17 says «the month total» when opening the card, without asking for a month, so the normal case sends no parameters. Also: a repeated `month` and any undeclared parameter (`from`, `to`, `period`, `effectiveAnnualRate`, `userId`…) respond `400` with a text that starts with its name (rule of 5.1.2, 5.2.3 and 5.2.6); a `month` with another format (`2026-1`, `202612`, `2026-12-01`) is `400` with a text that starts with `month`. No limit relative to the current month.

> Decision D6 — **shape of the response and breakdown.** Options: (A) top level = reference month (`month`, `installments`, `fixedCharges`, `total`, `outstandingBalance`) plus `projection` with the **following** months of the same shape; (B) a nested object `currentMonth` and `projection` (same shape in both, a single DTO); (C) a single list `months` that includes the reference one; (D) additionally, a `details` per purchase or charge. **Recommended: A**, without `details`. Reasons: it separates `installments` and `fixedCharges` because RF-30 asks for a total «made up of» both; it follows the letter of RF-31 («following months»); `GET /cards/:id/purchases` and `…/charges` already list each purchase and each charge with its installment and its month of the last payment, so a breakdown per purchase would duplicate data that the client already has. Names: `installments` (sum of the current installments), `fixedCharges` (sum of the active charges), `total` (their sum), `outstandingBalance`. If B or C is chosen, only the paths of the fields in the tests change.

> Decision D7 — **pure function with a fixed name, in addition to the endpoint.** Options: (A) pure function `calculateProjection` in `src/cards/card-projection.ts` with the contract above, tested with hand-built inputs, plus tests through HTTP; (B) only tests through HTTP, without code names; (C) a service method that reads the database and calculates in the same place. **Recommended: A.** Source: the WBS asks for «projection service with its unit test suite» and that it match the spreadsheet; 5.2.2 used the same pattern (pure functions in `credit-installment.ts`, which `calculateProjection` reuses) and it allows measuring the logic with Stryker without mounting the application. The criteria mark their layer: **[function]**, **[HTTP]** or **[function + HTTP]**; the calculation ones are tested on the function and a representative subset also through HTTP (which proves that the service loads the card's purchases and charges correctly). With B the whole calculation matrix would have to be tested through HTTP (slower and longer to build).

> Decision D8 — **no payments, no effects, no cache and order of checks.** Recommended: (a) card payments (transactions with `cardId`, `CARD_PAYMENT`) are not considered: the estimated total and the balance come only from purchases, cash advances and charges; RF-32 (5.3.2) will add the comparison with what was paid, probably as new fields without changing the existing ones; (b) the query writes to no collection, does not cache and immediately reflects a change in purchases, cash advances, charges or card; (c) it does not require or use `Idempotency-Key` (it is a `GET`, `CLAUDE.md` section 6), even with `IDEMPOTENCY_REQUIRED=true`; (d) order: `401` without a session before everything; then the format of `cardId`, of `month` and of `X-Time-Zone` (`400`); then the card (`404 Tarjeta no encontrada`, fixed message, the same for someone else's and nonexistent, never `403`). A card belonging to another user with an invalid `month` responds `400` (it does not reveal whether it exists). Source: D7 and D10 of 5.2.6, `CLAUDE.md` sections 5 and 6. Alternative to (a): already deduct the payments from the balance (it anticipates 5.3.2 and forces deciding how a payment is assigned to a month).

> Decision D9 — **months without installments, no limit and no pagination.** Recommended: the projection is **contiguous**: from the month after the reference one to the furthest `lastPaymentMonth`, every month appears even if it has no installments (with only the active charges); if no installment remains after the reference month, `projection` is `[]`. There is no limit of months or pagination. Source: RF-31 («up to the last registered installment»); `firstPayment` has no restriction relative to today (D7 of 5.2.3) and installments go up to 60, so the list is long only if the user registers a very distant `firstPayment` or queries a very past `month` (CA-RF30-23). Alternatives: omit the months without installments (it breaks the frontend's monthly chart) or limit to 60 months (no source; it would cut the «up to the last installment» rule).

> Decision D10 — **numbering and contract with the frontend.** No `CA-RF30-nn` or `CA-RF31-nn` criteria exist; recommended to start at `01` for each RF. The criteria of the HTTP query (month, parameters, card, session, effects) are numbered within RF-30, because it is the query of the month total that RF-31 extends. Once approved, the architect leaves the contract in `../coordination/contracts/` for the frontend's conformance; the route's Swagger will be the source of truth once implemented.

> Decision D11 — **reference values to be confirmed with the spreadsheet.** See the final section. Recommended: approve the criteria with the values calculated here (independently verified) and, when the promoter delivers the spreadsheet, contrast at least the base scenario; if any value does not match, the criterion is corrected (with approval) before implementing, not the code.

---

### RF-30 — Estimated total to pay in the month (current installments and active fixed charges)

Unless otherwise stated, «query» is `GET /cards/<id>/projection?month=…` for the [HTTP] criteria and `calculateProjection({ month, purchases, charges })` for the [function] criteria; the data are those of «Test data».

#### The month total

#### CA-RF30-01 — The month total of the promoter's spreadsheet reference purchase [function + HTTP]

- **Given** the card «Visa» (0,2921) with only purchase A ($1.254.700 in 12 installments, `firstPayment` 2026-12), without charges
- **When** they query month `2026-12`
- **Then** `installments` is 119802,13 (`toBeCloseTo(119802.13, 2)`), `fixedCharges` is 0, `total` is 119802,13 and `month` is `"2026-12"`

#### CA-RF30-02 — The amounts arrive with full precision, unrounded [function + HTTP]

- **Given** the card and the query of CA-RF30-01
- **When** they query month `2026-12`
- **Then** `installments` and `total` are within `119802.1331718775` to 6 decimals (`toBeCloseTo(119802.1331718775, 6)`) and are **not** `119802.13` or `119802`: rounding is done by the client when presenting (RNF-11)

#### CA-RF30-03 — The installments of several purchases and cash advances are added up [function + HTTP]

- **Given** the base scenario: «Visa» with purchase A, cash advance B ($500.000 in 6 installments) and purchase C ($80.000 in 1 installment), all with `firstPayment` 2026-12, and the active charges of $55.000
- **When** they query month `2026-12`
- **Then** `installments` is `291270.05016469` (A `119802.1331718775` + B `89741.08506207` + C `81726.83193074`; 6 decimals), `fixedCharges` `55000` and `total` `346270.05016469`; the cash advance counts the same as a purchase (RF-28)

#### CA-RF30-04 — Each purchase uses its own rate: changing the card's rate does not recalculate the earlier ones [function + HTTP]

- **Given** «Visa» with purchase A registered with 0,2921; then the user changes the card's rate to 0,31 with `PATCH /cards/<visa>` and registers purchase F ($1.254.700 in 12 installments, `firstPayment` 2026-12), which copies 0,31 (for the function: A with `appliedEffectiveAnnualRate` 0,2921 and F with 0,31)
- **When** they query month `2026-12`
- **Then** `installments` is `240464.30348614` (A `119802.13317188` with 0,2921 + F `120662.17031426` with 0,31; 6 decimals): the earlier purchase keeps its rate (RF-25, ADR-014)

#### CA-RF30-05 — The single-installment interest-free flag is each purchase's own [function + HTTP]

- **Given** the card «Débito» (0,2921, `interestFreeSingleInstallment` `true`) with a purchase of $80.000 in 1 installment and another of $80.000 in 2 installments, both with `firstPayment` 2026-12; and the card «Visa» (without the flag) with a purchase of $80.000 in 1 installment with `firstPayment` 2026-12
- **When** they query month `2026-12` of each card, and of «Débito» again after changing its flag to `false` with `PATCH /cards/<débito>`
- **Then** «Débito» gives `installments` `121299.733493` (80000 of the single installment, without interest, plus `41299.733493` of the 2-installment one, which does carry interest: the flag only exempts the single installment) and «Visa» gives `81726.831931` (one month of interest); after changing the flag, «Débito» still gives `121299.733493` (each purchase keeps its own)

#### CA-RF30-06 — With a rate of zero, the installments are the value divided by the number of installments [function]

- **Given** the card «Cero» (rate 0) with purchase G ($120.000 in 12 installments, `firstPayment` 2026-12)
- **When** they query month `2026-12`
- **Then** `installments` is exactly `10000` and `total` `10000`

#### The fixed charges

#### CA-RF30-07 — Active fixed charges add up and inactive ones do not [function + HTTP]

- **Given** «Visa» with purchase A and the charges «Netflix» $40.000 and «Seguro» $15.000 (active) and «Gimnasio» $60.000 (inactive)
- **When** they query month `2026-12`
- **Then** `fixedCharges` is `55000` and `total` is `installments + 55000` (`174802.13317188`; 6 decimals): the inactive charge does not count; and when activating «Gimnasio» with `PATCH …/charges/<id>` `{ "active": true }`, the next query gives `fixedCharges` `115000`

#### CA-RF30-08 — A card with only fixed charges [function + HTTP]

- **Given** «Visa» without purchases, with the active charges «Netflix» and «Seguro»
- **When** they query month `2026-12`
- **Then** `installments` is `0`, `fixedCharges` `55000`, `total` `55000`, `outstandingBalance` `0` and `projection` `[]`

#### CA-RF30-09 — A card without purchases or active charges: the total is zero [function + HTTP]

- **Given** a newly created card, without purchases or charges; and another with only inactive charges (CU-17, flow 2a)
- **When** they query month `2026-12`
- **Then** both respond `200` with `installments` `0`, `fixedCharges` `0`, `total` `0`, `outstandingBalance` `0` and `projection` `[]` (it is not an error or `404`)

#### Which installment is current

#### CA-RF30-10 — Being current includes the month of the first payment and that of the last [function]

- **Given** «Visa» with only purchase A (`firstPayment` 2026-12, last payment 2027-11 after crossing the year)
- **When** they query months `2026-11`, `2026-12`, `2027-11` and `2027-12`
- **Then** `installments` is `0`, `119802.133172`, `119802.133172` and `0` (the installment counts from the month of the first payment to that of the last, both included)

#### CA-RF30-11 — A purchase with the first payment in a future month does not count yet [function]

- **Given** «Visa» with purchase A and purchase D ($240.000 in 3 installments, `firstPayment` 2027-02)
- **When** they query months `2026-12`, `2027-01` and `2027-02`
- **Then** `installments` is `119802.133172` in the first two (D does not count) and `203280.380340` in `2027-02` (A + D `83478.247168`)

#### CA-RF30-12 — A purchase already finished does not count [function]

- **Given** «Visa» with purchase E ($100.000 in 2 installments, `firstPayment` 2026-09, installments in 2026-09 and 2026-10) and purchase A
- **When** they query months `2026-10`, `2026-11` and `2026-12`
- **Then** `installments` is `51624.666866` (the second installment of E: in its last month it still counts), `0` and `119802.133172` (E no longer appears)

#### CA-RF30-13 — Being current is decided by the month of the first payment, not by the purchase date [function + HTTP]

- **Given** a purchase of $1.254.700 in 12 installments made on `2026-12-31` with `firstPayment` `2027-01`, and another equal one made on `2026-06-15` with `firstPayment` `2026-12` (in «Visa»)
- **When** they query months `2026-12` and `2027-01`
- **Then** the first does not count in `2026-12` and does in `2027-01`; the second counts in `2026-12` even though it was made six months earlier (the purchase date only decides its month of spending by category, ADR-014)

#### CA-RF30-14 — A past month can be queried [function]

- **Given** «Visa» with purchase E, purchase A and the active charges of $55.000
- **When** they query month `2026-10`
- **Then** `installments` is `51624.666866` (E; A has not started yet), `fixedCharges` `55000` and `total` `106624.666866` (the charges active today apply to every month: there is no charge history, D3)

#### Where the data come from

#### CA-RF30-15 — Only the purchases and charges of that card and that user count [HTTP]

- **Given** user A with «Visa» (purchase A and charges of $55.000) and «Débito» (a purchase of $80.000 in 1 installment with `firstPayment` 2026-12 and a charge of $20.000), and user B with a card also named «Visa» with the same purchase A and a charge of $9.000
- **When** A and B query month `2026-12` of their own «Visa»
- **Then** A gets `installments` `119802.133172` and `fixedCharges` `55000` (without what is in «Débito» or B's) and B gets `installments` `119802.133172` and `fixedCharges` `9000` (the user comes from the JWT)

#### CA-RF30-16 — Payments and money received from the card do not change the estimated total [HTTP]

- **Given** «Visa» with purchase A and a `CARD_PAYMENT` transaction of $300.000 with the `cardId` of «Visa» in 2026-12 (saved directly in the transactions collection) and cash advance B (with its `BORROWED_MONEY` transaction)
- **When** they query month `2026-12`
- **Then** `installments`, `total` and `outstandingBalance` are the same as without that payment transaction (this package does not consider payments: RF-32 is 5.3.2, D8)

#### CA-RF30-17 — A change in purchases, cash advances or charges is reflected in the next query [HTTP]

- **Given** the base scenario with the `2026-12` query already made (`total` `346270.05016469`)
- **When** the user deactivates «Netflix» with `PATCH`, deletes purchase C with `DELETE …/purchases/<id>` and changes B to 3 installments with `PATCH …/purchases/<id>`, and queries again
- **Then** `fixedCharges` is `15000`, and `installments` is that of A (`119802.133172`) plus that of B in 3 installments ($500.000, 0,2921: `173913.014933`), that is `293715.148105`; there is no cache

#### The query

#### CA-RF30-18 — The exact shape of the response [HTTP]

- **Given** the base scenario
- **When** they query `GET /cards/<visa>/projection?month=2026-12`
- **Then** it responds `200` with **exactly** the keys `cardId` (the card's id), `month`, `installments`, `fixedCharges`, `total`, `outstandingBalance` and `projection`; each element of `projection` carries exactly `month`, `installments`, `fixedCharges`, `total` and `outstandingBalance`; the amounts are numbers (not text) and `month` is `YYYY-MM`; without `id`, `userId`, `_id` or `__v` at any level

#### CA-RF30-19 — Without `month`, the current month in UTC is used [HTTP]

- **Given** the clock at `2026-12-15T12:00:00Z` and the base scenario
- **When** they query without `month` and without `X-Time-Zone`
- **Then** `month` is `"2026-12"` and the figures are those of month `2026-12` of the table

#### CA-RF30-20 — Without `month`, the current month depends on `X-Time-Zone` [HTTP]

- **Given** the clock at `2027-01-01T03:00:00Z` (in Bogotá it is still December 31) and, separately, at `2026-12-31T20:00:00Z` (in Tokyo it is already January 1)
- **When** they query without `month`: without a header and with `X-Time-Zone: America/Bogota` at the first instant, and without a header and with `X-Time-Zone: Asia/Tokyo` at the second
- **Then** `month` is `"2027-01"` and `"2026-12"` at the first instant, and `"2026-12"` and `"2027-01"` at the second (same month boundary as `GET /savings/progress`)

#### CA-RF30-21 — With `month`, the zone changes nothing; an invalid zone is always `400` [HTTP]

- **Given** the base scenario
- **When** they query `?month=2026-12` with `X-Time-Zone: Asia/Tokyo`, and with `X-Time-Zone: Zona/Invalida` (with `month` and without it)
- **Then** the first responds `200` with the same body as without a header; the two with an invalid zone respond `400` with a text that starts with `X-Time-Zone`

#### CA-RF30-22 — `month` with an invalid format [HTTP]

- **Given** «Visa»
- **When** they send `month` `2026-13`, `2026-00`, `2026-1`, `202612`, `2026-12-01`, `diciembre`, empty text (`month=`) and ` 2026-12` (with a space)
- **Then** each responds `400` in Nest format with `message` as an array and a text that starts with `month`, without calculating anything

#### CA-RF30-23 — A very past or very future `month` is valid [HTTP]

- **Given** the base scenario
- **When** they query `month=2020-01` and `month=2099-12`
- **Then** both respond `200`: in `2020-01`, `installments` `0`, `fixedCharges` `55000`, `outstandingBalance` `2057798.940366` (all the installments are yet to be paid) and `projection` of 94 elements, from `"2020-02"` to `"2027-11"` (no limit, D9); in `2099-12`, `installments` `0`, `total` `55000`, `outstandingBalance` `0` and `projection` `[]`

#### CA-RF30-24 — A repeated `month` is rejected [HTTP]

- **Given** «Visa»
- **When** they send `?month=2026-12&month=2027-01`
- **Then** it responds `400` with a text that starts with `month` («the first» or «the last» is not silently used)

#### CA-RF30-25 — Undeclared parameters are rejected [HTTP]

- **Given** «Visa»
- **When** they send `?month=2026-12` plus, each one separately, `from`, `to`, `period`, `effectiveAnnualRate`, `appliedEffectiveAnnualRate`, `userId`, `cardId` or `foo`
- **Then** each responds `400` with a text that mentions the name of the extra parameter (the strict `ValidationPipe` words it `property <name> should not exist`; the client does not choose rates or user)

#### CA-RF30-26 — Another user's or nonexistent card: 404; malformed `cardId`: 400 [HTTP]

- **Given** a card «Visa» of user B with purchases and charges, and a valid id that does not exist
- **When** user A queries each (with `month=2026-12`) and queries `/cards/no-es-un-id/projection`
- **Then** the first two respond `404` with `Tarjeta no encontrada` (the same message, never `403`, and without any figure of the other user's card) and the third `400` with a text that starts with `cardId`

#### CA-RF30-27 — The query is validated first and then the card [HTTP]

- **Given** the card «Visa» of user B
- **When** user A queries that card with `month=2026-13` and, separately, with `month=2026-12`
- **Then** the first responds `400` (text that starts with `month`) and the second `404 Tarjeta no encontrada` (an invalid query does not reveal whether the card exists, D8)

#### CA-RF30-28 — The route requires a session [HTTP]

- **Given** a request without an `Authorization` header, or with an invalid or expired token
- **When** it queries `GET /cards/<visa>/projection?month=2026-12`, and also with another user's card and with an invalid `month`
- **Then** all respond `401` (the session is checked before the query and the card) and nothing is calculated

#### CA-RF30-29 — The query saves nothing and does not use idempotency [HTTP]

- **Given** the base scenario, a transaction, idempotency keys already saved and the variable `IDEMPOTENCY_REQUIRED` enabled
- **When** they query several times, with and without `Idempotency-Key`
- **Then** all respond `200` without requiring `Idempotency-Key`, without the `Idempotent-Replayed` header and without saving any key; the collections of cards (including their `updatedAt`), purchases, charges, transactions and idempotency remain **identical** to how they were

#### CA-RF30-30 — Repeating the query gives the same response, and it responds even if the database rejects writes [HTTP]

- **Given** the base scenario and, in another run, all the collections configured so that **every write fails**
- **When** they send the same query twice
- **Then** both responses are identical and, with the writes failing, it also responds `200` with the same figures (the query only reads)

#### CA-RF30-31 — The function rejects invalid inputs and does not modify what it receives [function]

- **Given** a purchase with `installments` `0`, another with `value` `-1`, another with a `firstPayment` that is not a valid date and a query with `month` `2026-13`, `"2026-1"` and `202612` (number)
- **When** they call `calculateProjection` with each one
- **Then** it throws `RangeError` with a message that contains the field name (`installments`, `value`, `firstPayment` and `month`; the full text is not verified), without returning `NaN`; and with a valid input, neither `purchases` nor `charges` (nor their objects) are modified

---

### RF-31 — Payment projection for the following months and outstanding balance

#### The projection

#### CA-RF31-01 — The projection of the reference purchase [function + HTTP]

- **Given** «Visa» with only purchase A (`firstPayment` 2026-12), without charges
- **When** they query month `2026-12`
- **Then** `projection` has **11** elements, from `"2027-01"` to `"2027-11"` in ascending order (with the year crossing), each with `installments` 119802,13 (`toBeCloseTo(119802.13, 2)`), `fixedCharges` 0 and `total` equal to `installments`; the last month is that of A's last payment

#### CA-RF31-02 — The installments of the projection go down when each purchase ends [function + HTTP]

- **Given** the base scenario (C ends in 2026-12, B in 2027-05 and A in 2027-11)
- **When** they query month `2026-12`
- **Then** `projection` has 11 elements and, month by month, `installments` and `total` are those of the base scenario table: `209543.21823395` and `264543.21823395` from `2027-01` to `2027-05` (A + B; C no longer appears) and `119802.13317188` and `174802.13317188` from `2027-06` to `2027-11` (only A); 6 decimals

#### CA-RF31-03 — The active fixed charges repeat in each projected month [function]

- **Given** the base scenario and, separately, the same with «Netflix» and «Seguro» inactive
- **When** they query month `2026-12`
- **Then** `fixedCharges` is `55000` in the reference month and in **each** element of `projection` in the first case, and `0` in all of them in the second (D3)

#### CA-RF31-04 — The projection reaches the furthest last payment and the charges do not extend it [function]

- **Given** a card with purchase A (last payment 2027-11) and purchase D (last payment 2027-04), with active charges
- **When** they query month `2026-12`, and query a card with only active charges and no purchases
- **Then** the last element of `projection` is `"2027-11"` (the furthest `lastPaymentMonth` of all the purchases, not that of the last registered purchase) and there is no later month, even though the charges have no end; the card with only charges has `projection` `[]`

#### CA-RF31-05 — A reference month at the last payment or after: only charges and zero balance [function]

- **Given** the base scenario
- **When** they query months `2027-11` and `2027-12`
- **Then** in `2027-11`, `installments` is `119802.133172`, `outstandingBalance` `0` and `projection` `[]` (it is the last month with installments); in `2027-12`, `installments` `0`, `fixedCharges` `55000`, `total` `55000`, `outstandingBalance` `0` and `projection` `[]`

#### CA-RF31-06 — A reference month before the first payment: nothing is due yet, everything is yet to be paid [function]

- **Given** «Visa» with only purchase A (`firstPayment` 2026-12) and the active charges
- **When** they query month `2026-11`
- **Then** `installments` is `0`, `total` `55000`, `outstandingBalance` `1437625.598063` (the 12 installments of A) and `projection` has 12 elements, from `"2026-12"` to `"2027-11"`, with `installments` `119802.133172` in each one

#### CA-RF31-07 — The months without installments in between appear in the projection [function]

- **Given** «Visa» with only purchase D ($240.000 in 3 installments, `firstPayment` 2027-02) and the active charges of $55.000
- **When** they query month `2026-12`
- **Then** `installments` is `0` and `total` `55000`; `projection` has 4 elements: `"2027-01"` (`installments` `0`, `total` `55000`: a month without an installment that is **not** omitted) and `"2027-02"`, `"2027-03"`, `"2027-04"` (`installments` `83478.247168`, `total` `138478.247168`); the months are consecutive and without gaps (D9)

#### The outstanding balance

#### CA-RF31-08 — The balance after the month's payment is the sum of the installments of the following months [function + HTTP]

- **Given** the base scenario
- **When** they query month `2026-12`
- **Then** `outstandingBalance` is `1766528.890201` (6 decimals; `11·A + 5·B`) and is equal to the sum of the `installments` of all the elements of `projection`; it includes neither the fixed charges nor the installment of 2026-12 (D2)

#### CA-RF31-09 — The balance of each month of the projection goes down to zero [function + HTTP]

- **Given** the base scenario
- **When** they query month `2026-12`
- **Then** the `outstandingBalance` of the elements of `projection` is, from `2027-01` to `2027-11`: `1556985.671967`, `1347442.453733`, `1137899.235499`, `928356.017265`, `718812.799031`, `599010.665859`, `479208.532688`, `359406.399516`, `239604.266344`, `119802.133172` and `0` (6 decimals); and each balance is the previous one minus the `installments` of its month (the reference month's included)

#### CA-RF31-10 — The fixed charges are not part of the balance [function]

- **Given** «Visa» with only active charges of $55.000 and no purchases, and the base scenario
- **When** they query month `2026-12`
- **Then** in the card with only charges `outstandingBalance` is `0` and in the base scenario it is the same `1766528.890201` as without charges (it does not add `55000` for any month)

#### CA-RF31-11 — The balance includes the future purchases in full and does not count the finished ones [function]

- **Given** «Visa» with purchase A, purchase D (future, `firstPayment` 2027-02) and purchase E (finished in 2026-10)
- **When** they query months `2026-12` and `2027-02`
- **Then** `outstandingBalance` is `1568258.206394` in `2026-12` (`11·A` plus the 3 installments of D, `250434.741504`; E contributes 0) and `1245175.692883` in `2027-02` (`9·A` plus the 2 remaining installments of D, `166956.494336`)

#### CA-RF31-12 — The balance with rate zero and with a single interest-free installment [function]

- **Given** the card «Cero» with purchase G ($120.000 in 12 installments, 2026-12) and the card «Débito» (with the flag) with a purchase of $80.000 in 1 installment with `firstPayment` 2026-12
- **When** they query on «Cero» months `2026-12` and `2027-11`, and on «Débito» months `2026-11` and `2026-12`
- **Then** on «Cero» `outstandingBalance` is `110000` and `0`; on «Débito» `2026-11` gives `installments` `0`, `outstandingBalance` `80000` and `projection` with a single month, `2026-12`, with `installments` `80000`, and `2026-12` gives `outstandingBalance` `0` (there is no hidden interest)

#### CA-RF31-13 — The balance adds up purchases with different rates [function]

- **Given** «Visa» with purchase A (0,2921) and purchase F (0,31), both with `firstPayment` 2026-12
- **When** they query month `2026-12`
- **Then** `outstandingBalance` is `2645107.338348` (`11·A + 11·F`; each purchase with its rate)

#### Properties and consistency

#### CA-RF31-14 — The months are contiguous and the amounts are consistent [function + HTTP]

- **Given** the base scenario and the card of CA-RF31-07
- **When** they query month `2026-12`
- **Then** the first element of `projection` is the month after the reference one and each one is the month after the previous (with year crossing); at the top level and in each element, `total` is `installments + fixedCharges`, and no amount is negative, `NaN` or infinite

#### CA-RF31-15 — The next month of the projection matches querying that month [HTTP]

- **Given** the base scenario
- **When** they query `month=2026-12` and then `month=2027-01`
- **Then** the first element of `projection` of the first query is **equal** (`month`, `installments`, `fixedCharges`, `total` and `outstandingBalance`) to the top level of the second, and the `projection` of the second is that of the first without that first element

#### CA-RF31-16 — The projection and the balance arrive with full precision [function]

- **Given** the base scenario
- **When** they query month `2026-12`
- **Then** `outstandingBalance` and the amounts of `projection` keep decimals beyond the first two (`1766528.890201` and `209543.218234` are not integers nor equal `1766528.89` or `209543.22`): nothing is rounded (RNF-11)

---

### Swagger documentation

`src/common/swagger.spec.ts` discovers all the controllers and will fail if the new route or its DTOs (query and response) do not have a tag (`cards`), summary, detailed description, error responses (`400`, `401`, `404` and `500` as they apply) and `description` + `example` on each property. Since this `GET` creates no data, it must **not** document `Idempotency-Key`; it does document `X-Time-Zone` (`ApiTimeZone`) because it decides the current month when `month` is missing. The route's description must explain, so that another developer does not have to read the code: what the month total is (sum of the current installments of purchases and cash advances, each with its own rate, plus the active fixed charges); the **rule of being current** (`firstPayment ≤ month ≤ lastPaymentMonth`, ends included); what `outstandingBalance` is (sum of the installments of the later months, with interest; without fixed charges; it includes purchases with a future first payment) and that it is not the principal; that the active fixed charges repeat in each projected month, do not extend the projection and have no history (they also apply to past months); that `projection` starts at the month after the reference one, is contiguous and ends at the furthest last payment (`[]` if no installments remain); that a card without purchases or active charges gives everything at zero; that it does not consider card payments (they arrive with RF-32); that the amounts arrive **unrounded** (RNF-11); the installment formula; the format of `month` and that it is optional; and that any other parameter responds `400`. The general description of the `cards` tag in `src/common/swagger.ts`, which today says «Aún no hay proyección de pagos ni total del mes», must be updated to mention the route. Criteria CA-RF30-21 to CA-RF30-28 fix the error codes that must be documented.

---

## Criteria index of package 5.3.1

- **RF-30:** CA-RF30-01 to CA-RF30-31. Month total: 01 to 06 (spreadsheet reference, precision, several purchases and cash advances, each purchase's own rate, flag, zero rate); fixed charges: 07 to 09 (active and inactive, only charges, empty card); being current: 10 to 14 (ends, future, finished, purchase date, past month); data: 15 to 17 (of that card and that user, no payments, no cache); the query: 18 to 30 (shape, default month and zone, format of `month`, extremes, repeated, undeclared, 404 and 400, 401, no effects, repeatable); function: 31.
- **RF-31:** CA-RF31-01 to CA-RF31-16. Projection: 01 to 07 (reference, installments go down, repeated charges, furthest last payment, later, earlier, months without installments); balance: 08 to 13 (reference month, month by month, without charges, future and finished, zero rate and flag, mixed rates); consistency: 14 to 16.
- **Total:** 47 criteria (31 + 16). Layers: **function** (`calculateProjection`): RF30-01 to 14 and 31, RF31-01 to 14 and 16; **HTTP**: RF30-01 to 05, 07 to 09, 13 and 15 to 30, RF31-01, 02, 08, 09, 14 and 15.

### Criteria with «Pending decision»

None. On 2026-11-19 the developer approved decisions D1 to D11 and, with them, the 47 criteria of this section. Rules that depend on them: D1 (the route, of all the HTTP criteria), D2 (the balance: CA-RF31-08 to 13 and the values of the table), D3 (charges: CA-RF30-07, 08, 14 and CA-RF31-03, 04, 10), D4 (being current and past months: CA-RF30-10 to 14, CA-RF31-05, 06, 11), D5 (month: CA-RF30-19 to 25), D6 (shape: CA-RF30-18 and all those that read fields), D7 (the function and the layers), D8 (no payments, no effects, order of errors: CA-RF30-16, 17, 26 to 30), D9 (CA-RF30-23, CA-RF31-04, 07) and D11 (the values to be confirmed).

### Values to be confirmed with the promoter's spreadsheet

The spreadsheet is not available; the only value verified against it is $1.254.700 in 12 installments with E.A. 29,21 % → $119.802,13. Everything else was calculated with the formula of `CLAUDE.md` section 5 and verified with a second independent method (see «Reference values»), but these figures and rules **should be contrasted with the spreadsheet** before approving:

1. **Definition of «outstanding balance» (D2).** It is the main doubt: whether the spreadsheet subtracts principal (`1583032.68` in the base scenario at 2026-12) or adds up the installments that remain (`1766528.89`). It changes all the values of CA-RF31-08 to 13 and the base scenario table.
2. **Fixed charges in later months (D3).** Whether the spreadsheet repeats the charges in each month of the projection (and until when) or counts them only in the current month.
3. **Purchases with a future first payment in the balance (D2 and D4).** Whether the spreadsheet counts them in full in the balance from today (recommended) or only when they start being paid.
4. **Whether the reference month stays inside the projection list or apart (D6).** The spreadsheet may show a single series; only the shape of the response would change, not the numbers.
5. **The totals of the base scenario and of the combinations** (A + B + C; A with rate 0,31; A + D; etc.). The individual calculations are reliable; what is missing is for the spreadsheet to confirm the sums with the same purchases. It is advisable to contrast at least one card with two or three purchases of different terms and a fixed charge.

---

## Package 5.3.2 — Card payment registration (RF-32)

Status: Approved by the developer on 2026-11-20 (the promoter's spreadsheet values remain to be confirmed)

### Scope

Included is the **registration of a card payment** (RF-32, CU-18): an expense of the user associated with the card, saved as a **transaction** with `flowType` `CARD_PAYMENT` and `cardId` (ADR-014), and its **comparison with the estimated month total** (the one that `GET /cards/:cardId/projection`, 5.3.1, already calculates). So that the user can **correct** a mistaken payment and so that a card with payments can be deleted, **listing** the payments of a card and **deleting** one are also included (D4). The reports do not change code: they already count the `CARD_PAYMENT`s in the month's balance and exclude them from spending by category; here it is **verified through HTTP** that the payment registered from the card reaches them correctly (postcondition of CU-18, WBS criterion).

**Not** included: editing a payment (it is deleted and registered again, D4); deducting the payments from `outstandingBalance` or assigning a payment to a specific installment (D5); late-payment interest; credit limit, cut-off or payment day (the schema does not store them); debt payments (RF-37, package 6.x); the screens (5.3.3, frontend); changing the reports so that they count card purchases by their category (ADR-014; separate package); changing the calculation of the estimated total or of the projection (5.3.1: this package **reuses** that calculation and does not duplicate it).

### Sources

- **RF-32 (Requirements Specification):** «register the payment of a card as an expense associated with it and compare it with the estimated month total». RF-33 (edit and delete) names cards, purchases and charges, not payments.
- **CU-18 (Technical Design Document):** the user chooses «Registrar pago» on a card; the system proposes the estimated month total; the user confirms or adjusts the amount paid and the date; the backend saves «an expense classified as a card payment associated with it»; the system shows the difference between what was paid and what was estimated. Postcondition: «the payment affects the balance of the month in which it was made and does not appear in the report by category». Section 2.3 (month's balance): «a card purchase does not affect the balance on the day of the purchase; the card payment does».
- **WBS Dictionary, 5.3.2:** «Develop the registration of a card payment as an expense associated with it, which affects the balance of the month in which it is paid and not the report by category». Deliverable: «Card payment endpoint». Acceptance: «The payment is reflected in the balance of the month of the payment and is not counted twice in the report by category (ADR-014)». 5.3.3 (frontend) asks for «the comparison with what was paid» in the card view.
- **ADR-014 and `CLAUDE.md` (sections 5 and 6):** `transactions.flowType = CARD_PAYMENT` with `cardId`; the month's balance counts the card payments; spending by category excludes them; every `POST` that creates data carries `@Idempotente()` and documents `Idempotency-Key`; a card purchase is not a transaction; the user's field is called `userId` (RF-04); the calculation lives in the backend and is rounded only when presenting (RNF-11).
- **Code already in `develop`:** `Transaction` (`categoryId` optional and `null` by default, `paymentMethod` required among `CASH`, `DEBIT` and `TRANSFER`, `cardId` optional; the comment in `transaccion.enums.ts` says that a `CARD_PAYMENT` carries «el método con que se pagó»); `TransactionsService` responds `409` if a transaction that is not `REGULAR` is edited or deleted from `/transactions`; `ReportsService.addMovement` adds the `CARD_PAYMENT` to `cardPayments` and subtracts it from the `balance`, and spending by category only counts `REGULAR` (`GET /reports/categories`); `GET /savings/progress` already adds `cardPayments` to the expenses; `CardsService.eliminar` already responds `409 No se puede eliminar una tarjeta que ya tiene pagos registrados` (CA-RF33-19 to 22, today tested with payments seeded in the database: the route of this package is the one that was missing to really create and delete them); `CardsService.projectPayments` and `calculateProjection` (5.3.1); `MAX_AMOUNT` (999.999.999.999) and the validators `CalendarDate` and `CalendarMonth` of `src/common/validadores.ts`; `@TimeZone()` and `ApiTimeZone`; strict global `ValidationPipe`; the cash advance of 5.2.3 (its `BORROWED_MONEY` transaction also carries `cardId`: it is not a payment).
- **Criteria already approved that this package reuses:** 5.2.3 (pattern of a `POST` nested in the card with `date` by default according to `X-Time-Zone`, optional description with a default value, idempotency, `404` for another user's card without saving anything, order `401` → `400` → `404`), 5.3.1 (the estimated total and its contract) and 5.1.2 (CA-RF33-19 to 22).

### Reference values and how they were obtained

- **From the promoter's spreadsheet:** only the usual one: $1.254.700 in 12 installments with E.A. 29,21 % → installment of $119.802,13 (`119802.1331718775`). The spreadsheet is **not** in the repository or in `../docs`, and it is not known whether it has a «paid» or «difference» column: none of the values of this package comes from it. What remains to be confirmed is in the final section.
- **Calculated by the tester with a calculation separate from the repo's code** (Python with 50-digit decimal arithmetic, without using `credit-installment.ts`; the installments with the ADR-014 formula, as in 5.3.1): with E.A. 29,21 %, A = $1.254.700 in 12 → `119802.133171877499`; B = $500.000 in 6 → `89741.085062070011`; C = $80.000 in 1 → `81726.831930738000`; with rate 0, G = $120.000 in 12 → `10000`. Estimated total of the base scenario: 2026-12 = A + B + C + 55.000 = `346270.050164685510`; 2027-01 = A + B + 55.000 = `264543.218233947510`; 2027-06 = A + 55.000 = `174802.133171877499`; 2026-11 and 2099-12 = 55.000 (only the charges).
- **Differences** (`difference = paid − estimated`, see D3), calculated with those totals: paying 346.270 → `−0.050164685510`; paying 300.000 → `−46270.050164685510`; paying 300.000 and then 46.270,05 → `−0.000164685510`; paying 400.000 → `+53729.949835314490`; paying 100.000 in 2027-06 → `−74802.133171877499`; paying 50.000 in 2027-01 → `−214543.218233947510`; paying 40.000 in 2026-11 → `−15000`; paying 10.000 on the card «Cero» → exactly `0`.
- **Tolerance when verifying:** the amounts saved or returned as they are (the payment's `value`, the sum of whole payments) are compared exactly; the estimated total and the `difference` with 6 decimals (`toBeCloseTo(x, 6)`); never against a value rounded to the peso: nothing is rounded (RNF-11).

### Test data

- **Cards of user A:** «Visa» (0,2921) with the **base scenario of 5.3.1** (purchase A, cash advance B and purchase C, all with `firstPayment` 2026-12, and the active charges «Netflix» $40.000 and «Seguro» $15.000 plus «Gimnasio» $60.000 inactive); «Cero» (rate 0) with purchase G ($120.000 in 12 installments, `firstPayment` 2026-12: estimate for 2026-12 = `10000`); «Vacía» (without purchases or charges: estimate 0) and «Débito» (another card of the same user). User B has their own «Visa» with the same scenario.
- **General categories:** «Hogar» (`EXPENSE`), «Salario» (`INCOME`, `systemKey` `SALARY`) and «Otros egresos» (`EXPENSE`, fallback).
- **Base payment:** `{ "value": 300000, "date": "2026-12-05", "paymentMethod": "TRANSFER", "description": "Pago de diciembre" }`. Unless otherwise stated, the clock is at `2026-12-15T12:00:00Z`.

### Name contract (D11)

- **There is no new entity or new pure function.** The payment **is** a transaction (D1): `CardsModule` already registers `Transaction` and `IdempotencyKey` with the name of their class as the token (`getModelToken(Transaction.name)`), which is what the tests replace with in-memory collections. The payment's `id` is the `_id` of its transaction. The implementer names the service, the controller and the DTOs (`CLAUDE.md` already lists `CardsService.registerPayment(dto)`). The comparison calculation does **not** duplicate that of the projection: it uses `calculateProjection` / `projectPayments`.
- **HTTP:** it is tested only through the API with the harness `test/cards/purchases-harness.ts` (it already mounts cards, charges, purchases, transactions, categories, reports, idempotency and account deletion). The tester will add to that harness the shortcuts `createPayment`, `listPayments` and `deletePayment` (it is in `test/`, it is not production).

### HTTP contract (proposed, D1, D3, D4) (the frontend will consume it in 5.3.3)

All routes require `Authorization: Bearer <accessToken>`.

| Operation | Route | Body / query | Success |
|---|---|---|---|
| Register payment | `POST /cards/:cardId/payments` | `{ value, date?, paymentMethod?, description? }` | `201` + payment with its `comparison` |
| List payments | `GET /cards/:cardId/payments?month=YYYY-MM` | optional `month` | `200` + `{ items: [pago…] }` |
| Delete payment | `DELETE /cards/:cardId/payments/:id` | — | `204` with no body |
| Month total (additive change) | `GET /cards/:cardId/projection?month` | unchanged | `200` + that of 5.3.1 plus `paid` and `difference` at the top level |

`POST …/payments` carries `@Idempotente()` and documents `Idempotency-Key` and `X-Time-Zone`; `GET` and `DELETE` do not. The **payment** that the three routes return has exactly these fields (without `userId`, `_id`, `__v`, `type`, `amount` or `flowType`); the `POST` adds `comparison`:

```json
{
  "id": "66a0b3c4d5e6f70012ab3501",
  "cardId": "66a0b3c4d5e6f70012ab34cd",
  "value": 300000,
  "date": "2026-12-05",
  "paymentMethod": "TRANSFER",
  "description": "Pago de diciembre",
  "createdAt": "2026-12-15T12:00:00.000Z",
  "comparison": {
    "month": "2026-12",
    "estimated": 346270.05016468551,
    "paid": 300000,
    "difference": -46270.05016468551
  }
}
```

`GET /cards/:cardId/projection?month=2026-12` keeps all its fields and adds, **only at the top level** (the reference month; the `projection` rows do not change), `"paid": 300000` and `"difference": -46270.05016468551`. `value` and the amounts of `comparison` are unrounded numbers (RNF-11); `date` is `YYYY-MM-DD`; `month` is `YYYY-MM`. Fixed error messages: `404 Tarjeta no encontrada`; `404 Pago no encontrado`. Errors in Nest format `{ statusCode, message, error }` with `message` as an array in the `400`s.

### Proposed decisions (pending approval)

None of these rules is defined in an RF or an ADR, except where cited; each one states its backing and the discarded alternative. The criteria below reflect the **recommended option** of each. If the developer chooses another, only the criteria that each decision names change.

> Decision D1 — **route, what the payment is and its category.** Options: (A) own route `POST /cards/:cardId/payments`, with `@Idempotente()`; the payment **is** an `EXPENSE` transaction with `flowType` `CARD_PAYMENT`, `cardId` and **without a category** (`categoryId` `null`); (B) reuse `POST /transactions` adding `flowType` and `cardId` to the body; (C) own route with a separate `pagostarjeta` collection. **Recommended: A.** Reasons: `CLAUDE.md` section 6 mandates a single `POST /transactions` for the income or expense **button** (the client only sets `type`); the card payment is another action of the screen (CU-18 «Registrar pago» inside the card), with other data (the route's card, no category) and the same precedent as the cash advance (5.2.3 D2, `POST /cards/:cardId/cash-advances`). With B the category would have to be made optional only for certain classifications, `cardId` validated and `PATCH /transactions` allowed to change the `type` or the category of a payment (it breaks ADR-014). With C the balance and the reports would have to read two collections (ADR-014 and CU-18 say «transaction»). **On the category:** the schema does **not** require a category for a `CARD_PAYMENT` (`categoryId` is optional, `null` by default: «los pagos de tarjeta y abonos no cuentan por categoría») and the cash advance's transaction of 5.2.3 (D11) already goes with `categoryId` `null`; recommended to follow that precedent. Assigning it the fallback category (like the cash advance's **purchase**, which does need it) has no source and would leave a piece of data that only avoids, without guarantee, a future report counting it twice. Effect: `GET /transactions` shows the payment with `categoryId` and `category` as `null`.

> Decision D2 — **body and validations.** Recommended: `{ value, date?, paymentMethod?, description? }`. **`value`** (name used by the charges, purchases and cash advances of the same route; the transaction stores it as `amount`): number greater than 0, **with a maximum of 2 decimals** (it is money that really left, the same as `amount` in `POST /transactions`) and at most `MAX_AMOUNT` (999.999.999.999). Since the estimated total arrives unrounded, the client rounds the proposal when presenting it (RNF-11) and the user confirms or adjusts that value. **`date`:** optional, real `YYYY-MM-DD`, past or future (like a transaction); without it, it is **today** in the zone of `X-Time-Zone` (UTC without the header, `400` if invalid), as in 5.2.3 D6; it is saved at 00:00 UTC. **`paymentMethod`:** optional, one of `CASH`, `DEBIT`, `TRANSFER` (those of a transaction; `CREDIT_CARD` is not valid for paying a card), **default `TRANSFER`** (CU-18 asks only for value and date; paying a card is usually by transfer or PSE). **`description`:** optional, 1 to 200 characters with whitespace trimming; without it, it is `Pago de tarjeta` (like the cash advance, 5.2.3 D10). `type`, `amount`, `flowType`, `cardId`, `userId`, `categoryId`, `debtId` and any other field are `400`; `null` in an optional field too. Alternatives: `amount` instead of `value` (matches `/transactions`, but not the other card routes); required `paymentMethod` (it forces the client to ask something that CU-18 does not mention); accept decimals without limit (like a purchase's `value`: a real payment has no fractions of a cent). **To be confirmed:** the default value of `paymentMethod` and the 2 decimals.

> Decision D3 — **how it is «compared with the estimated month total».** Options: (A) the `POST` returns the `comparison` of the payment's month (`month`, `estimated`, `paid`, `difference`) **and** `GET /projection` adds `paid` and `difference` to the reference month (new fields, without changing the existing ones); (B) only the `POST`; (C) a separate `GET /cards/:cardId/payments/comparison?month`; (D) add `paid` and `difference` to **each** month of `projection`. **Recommended: A**, with these definitions: `estimated` = the `total` of the projection of that month (current installments + active fixed charges, unrounded: `projectPayments` is **reused**, not calculated again); `paid` = the sum of the `value` of **all** the `CARD_PAYMENT`s of **that** card and that user whose `date` falls in that month (with the new payment included in the `POST`; cash advances `BORROWED_MONEY`, ordinary transactions, debt payments and payments of other cards do not count); `difference = paid − estimated` (**negative**: remains to be paid; **positive**: overpaid; **0**: exact; it follows the order of CU-18 «the difference between what was paid and what was estimated»). **The comparison's month is that of the payment's `date`** (CU-18: «the balance of the month in which it was made»), not the current month. Reasons for A: CU-18 step 5 asks to show the difference when registering (a single call); 5.3.3 shows «the comparison with what was paid» in the card view, which already consumes `GET /projection` (a single call); the 5.3.1 contract (`coordination/contracts/projection.md`) already anticipates that payments arrive «as new fields, without changing these»; and it starts from a single calculation. **Caution:** adding two keys to the top level **modifies CA-RF30-18 (approved in 5.3.1: «exactly the keys…»)** and its test (`TOP_LEVEL_KEYS` in `projection-query.integration.spec.ts`): it needs explicit approval from the developer (see CA-RF32-34). Alternatives: B (the front would have to add up the payments or request them separately, against RNF-11); C (one more route and two trips in the view); D (all the future months would show a negative difference that is not an overdue debt, and it also changes the shape of the rows). With B, CA-RF32-29 to 34 are removed and with C they move to that route; in both cases no approved test is touched.

> Decision D4 — **which other operations are included.** Options: (A) list and delete from the card (`GET` and `DELETE …/payments`); a mistaken payment is corrected by deleting it and registering it again; `/transactions` keeps responding `409` to `PATCH` and `DELETE` of a payment; (B) the above plus `PATCH …/payments/:id`; (C) manage the payments from `/transactions` (remove the `409` for `CARD_PAYMENT`). **Recommended: A.** Reasons: without `DELETE` from the card, a card with a payment would be **impossible to delete** (the rule of 5.1.2, CA-RF33-19 to 21, requires deleting its payments first, and today `/transactions` forbids it: it is the same dead end that D12 of 5.2.3 closed for the cash advances); without listing, the client does not have the ids of the old payments (`GET /transactions` does not carry `cardId`). No RF asks for editing (RF-33 names cards, purchases and charges) and deleting and registering again gives the same result; with C, `PATCH /transactions` could change the `type` or the category of a payment. `GET` of a single payment is not added (nobody needs it). Alternative B: small cost (same validation and recalculating the comparison); it is added when the frontend asks for it. The listing: no pagination (like purchases and charges), most recent first (`date` descending and, with the same date, creation descending), optional `month` filter (`YYYY-MM`, the month of the `date`); without `month`, all the card's payments; another parameter or a repeated or invalid `month` is `400`.

> Decision D5 — **the payment does not deduct from the outstanding balance and is not blocked.** Recommended: (a) `outstandingBalance`, `installments`, `fixedCharges` and `total` of the projection do **not** change with payments (D8 of 5.3.1 and CA-RF30-16 are kept): the balance is the sum of the installments of the following months and a payment is not assigned to a specific installment; what was paid is compared in its month (`paid`, `difference`); (b) the value is not restricted: one can pay less or more than the estimate, in a month without an estimate (empty card) or with a past or future date; (c) it is not required either that the card has purchases. Source: RF-32 does not ask to limit; ADR-014 treats the payment as money going out. Alternative to (a): deduct the payments from the balance (it forces deciding how a payment is assigned to the months and to installments with different interest; no source in the promoter's spreadsheet).

> Decision D6 — **order of the checks and messages.** Recommended: `401` without a session before everything; then the format of `cardId`, of `id` and of the body or query and of `X-Time-Zone` (`400`); then the card (`404 Tarjeta no encontrada`, the same for someone else's and nonexistent, never `403`); then the payment (`404 Pago no encontrado`: nonexistent, another user's, another card's or a transaction that is not a `CARD_PAYMENT`) and only then is it saved or deleted. A card belonging to another user with an invalid body responds `400` (it does not reveal whether it exists). Source: D19 of 5.2.3 and D8 of 5.3.1.

> Decision D7 — **effects on deleting the card and the account.** Recommended: no code changes in the rule for deleting a card: with payments it responds `409` (CA-RF33-19) and, with purchases or cash advances, the purchases message takes priority (5.2.3 D17); after deleting its payments with `DELETE …/payments/:id` it can be deleted (CA-RF33-21, now end to end). Deleting purchases, cash advances or charges does not touch the payments, and the payments do not touch purchases or charges. Deleting the account deletes the user's payments (the transaction carries `userId`, RF-04); no user field with another name is added. Source: 5.1.2 D4, `CLAUDE.md` section 5.

> Decision D8 — **reports: no code changes, with tests through HTTP.** Recommended: `ReportsService` is not touched; criteria CA-RF32-48 to 54 verify through HTTP what the WBS requires: the payment counts in `cardPayments` and in the `balance` of the month of its `date` (UTC, like any transaction: a payment of 2026-12-31 belongs to December and one of 2027-01-01 to January), it does not add to `expenses` or appear in `GET /reports/categories`, and deleting it reverts everything. The card purchase, on the other hand, does not move the balance. `GET /savings/progress` already subtracts `cardPayments` from what was saved; it is not tested here (it belongs to 4.x). Alternative: not testing the reports in this package (it leaves the WBS criterion unverified).

> Decision D9 — **idempotency, time zone and atomicity.** Recommended: `POST …/payments` with `@Idempotente()` (same key and same request: same response with `Idempotent-Replayed: true` and a single transaction; another request with the same key `422`; if the first fails the key is released); two equal payments with different keys are legitimate (two partial payments of the same value; it is not deduplicated by content); with `IDEMPOTENCY_REQUIRED=true` the header is required. `X-Time-Zone` only decides the default `date`. The write is **a single one** (the transaction): there is nothing to compensate; if it fails, `500` and nothing remains. `GET` and `DELETE` neither use nor require `Idempotency-Key`. Source: `CLAUDE.md` section 6.

> Decision D10 — **shape of the response and precision.** Recommended: that of the contract above; the `POST` carries a nested `comparison` (the payment in the list does not carry it: the estimate depends on data that changes); unrounded amounts (RNF-11); without `userId`, `_id` or `__v`; `createdAt` in ISO UTC. Alternative: flatten `month`, `estimated`, `paid` and `difference` into the payment (it mixes the payment's data with the month's data).

> Decision D11 — **no pure function or new entity.** Recommended: `calculateComparison` and a schema are not added: the new logic is a filtered sum and a subtraction (`paid − total`) over what 5.3.1 already calculates, and it is tested entirely through HTTP (CA-RF32-01 to 54). Alternative: pure function `comparePayment({ estimated, pagos })` with its suite (it gives direct measurement with Stryker over the subtraction; the implementer can make it without any test naming it).

> Decision D12 — **numbering and contract with the frontend.** No `CA-RF32-nn` criteria exist; it starts at `01`. Once approved, the architect leaves the contract `pagos.md` in `../coordination/contracts/` for the frontend's conformance (5.3.3, which is in progress and consumes `projection.md`); the routes' Swagger will be the source of truth once implemented. **CA-RF32-34 modifies CA-RF30-18 (D3); it requires express approval.**

> Decision D13 — **values and rules to be confirmed with the spreadsheet.** See the final section. Recommended: approve the criteria with the values calculated here (independently verified) and contrast them with the spreadsheet when the promoter delivers it; if something does not match, the criterion is corrected (with approval) before implementing.

---

### RF-32 — Register a card payment and compare it with the estimated month total

#### Register (`POST /cards/:cardId/payments`)

#### CA-RF32-01 — Register the base payment and see its comparison with the estimated month total

- **Given** the card «Visa» with the base scenario (estimated total of 2026-12 = `346270.050165`) and without payments
- **When** they send `POST /cards/<visa>/payments` with the base payment ($300.000, `2026-12-05`, `TRANSFER`, «Pago de diciembre»)
- **Then** it responds `201` with **exactly** the fields `id`, `cardId` (that of «Visa»), `value` 300000, `date` `"2026-12-05"`, `paymentMethod` `"TRANSFER"`, `description` `"Pago de diciembre"`, `createdAt` (ISO UTC) and `comparison` with `month` `"2026-12"`, `estimated` `346270.050165`, `paid` 300000 and `difference` `−46270.050165` (6 decimals; negative: remains to be paid); without `userId`, `_id`, `__v`, `type`, `amount` or `flowType`

#### CA-RF32-02 — The payment is saved as a card payment transaction and touches nothing else

- **Given** the card «Visa» with the base scenario (a purchase, a cash advance with its transaction and charges)
- **When** they register the base payment
- **Then** there is exactly **one** new transaction, of the user, with `type` `EXPENSE`, `amount` 300000, `date` 2026-12-05T00:00:00.000Z, `paymentMethod` `TRANSFER`, `description` `"Pago de diciembre"`, `flowType` `CARD_PAYMENT`, `cardId` that of «Visa», `debtId` `null` and `categoryId` `null` (D1); its `_id` is the `id` of the response; and the card, the purchases, the cash advance and the charges remain exactly as they were (including the card's `updatedAt`)

#### CA-RF32-03 — Paying exactly the estimate leaves the difference at zero

- **Given** the card «Cero» (rate 0) with purchase G (estimate for 2026-12 = `10000`)
- **When** they register a payment of $10.000 with date `2026-12-05`
- **Then** `comparison` is `estimated` 10000, `paid` 10000 and `difference` exactly `0`

#### CA-RF32-04 — Several payments in the month are added up: one can pay in parts

- **Given** the card «Visa» with the base scenario and the base payment already registered ($300.000 on `2026-12-05`)
- **When** they register a second payment of $46.270,05 with date `2026-12-20`
- **Then** `comparison.paid` is `346270.05` (the sum of the two payments in the month), `estimated` `346270.050165` and `difference` `−0.000165` (6 decimals); there are two payment transactions

#### CA-RF32-05 — Overpaying is valid and the difference is positive

- **Given** the card «Visa» with the base scenario and without payments
- **When** they register a payment of $400.000 with date `2026-12-05`
- **Then** it responds `201` with `paid` 400000 and `difference` `53729.949835` (positive: overpaid; D5)

#### CA-RF32-06 — Paying the value rounded to the peso leaves a minimal difference, not zero

- **Given** the card «Visa» with the base scenario and without payments
- **When** they register a payment of $346.270 (the estimate rounded to the peso that the client would show) with date `2026-12-05`
- **Then** `difference` is `−0.050165` (6 decimals): the backend does not round the estimate, does not «adjust» the payment to the estimate and there is no error (RNF-11)

#### CA-RF32-07 — A month without an estimate: the payment is accepted and the difference is the whole payment

- **Given** the card «Vacía» (without purchases or charges)
- **When** they register a payment of $50.000 with date `2026-12-05`
- **Then** it responds `201` with `comparison`: `estimated` 0, `paid` 50000 and `difference` 50000 (D5)

#### CA-RF32-08 — The comparison is that of the month of the payment's date, not of the current month

- **Given** the clock at `2026-12-15T12:00:00Z` and the card «Visa» with the base scenario, with the base payment already registered (December)
- **When** they register a payment of $100.000 with date `2027-06-15`
- **Then** `comparison` is `month` `"2027-06"`, `estimated` `174802.133172` (A + the charges of $55.000), `paid` 100000 (only that payment: the December one does not count) and `difference` `−74802.133172`

#### CA-RF32-09 — The month is decided by the day of the date, also at the ends of the month

- **Given** the card «Visa» with the base scenario and without payments
- **When** they register, in this order, payments of $1.000 with date `2026-11-30`, of $2.000 with `2026-12-01`, of $3.000 with `2026-12-31` and of $4.000 with `2027-01-01`
- **Then** the `comparison.month` and the `paid` of each response are `2026-11` and 1000, `2026-12` and 2000, `2026-12` and 5000 (2.000 + 3.000) and `2027-01` and 4000 (no shift due to time zone: the date is the one sent)

#### CA-RF32-10 — Only the payments of that card, that user and that month count as paid

- **Given** the card «Visa» with the base scenario, and in the database: a payment of «Débito» (another card of the same user) of $700.000 on `2026-12-08`; a payment of «Visa» of $40.000 on `2026-11-30` and another of $50.000 on `2027-01-01`; a cash advance of «Visa» with date `2026-12-10` (`BORROWED_MONEY` transaction with the `cardId` of «Visa», $500.000); an ordinary expense of $20.000 on `2026-12-12`; a payment toward a debt of $30.000 on `2026-12-15` (without `cardId`); and a payment of $90.000 of user B on B's «Visa» on `2026-12-05`
- **When** user A registers the base payment (on «Visa», `2026-12-05`)
- **Then** `comparison.paid` is exactly 300000 and `difference` `−46270.050165`: nothing else is added

#### CA-RF32-11 — Without `date`, the payment is today's in the client's zone

- **Given** that on the server it is 02:00 UTC on 2026-12-01 (in Bogotá it is still November 30)
- **When** they register a payment of $1.000 without `date`, once without a header and once with `X-Time-Zone: America/Bogota`
- **Then** the first saves `date` `"2026-12-01"` (and `comparison.month` `"2026-12"`) and the second `"2026-11-30"` (and `"2026-11"`)

#### CA-RF32-12 — The date can be past or future; it must be a real date

- **Given** a card of the user
- **When** they register payments with `date` `2020-01-15`, `2099-12-31` and `2028-02-29` (leap year)
- **Then** all three respond `201` and save those dates at 00:00 UTC

#### CA-RF32-13 — Invalid date

- **Given** a card of the user
- **When** they send the base payment with `date` `"ayer"`, `"2026-13-01"`, `"2026-02-30"`, `"2027-02-29"`, `"2026/12/05"`, `"2026-12-5"`, `"2026-12-05T10:00:00Z"`, `20261205`, `null` or empty text
- **Then** each responds `400` with `message` as an array and a text that starts with `date`, and no transaction is saved

#### CA-RF32-14 — The value is required and greater than zero

- **Given** a card of the user
- **When** they send the base payment without `value`, and with `value` `0`, `-1`, `-0.01`, `"300000"` (text), `null`, `true`, `[]` and `{}`
- **Then** each responds `400` with a text that starts with `value` and nothing is saved

#### CA-RF32-15 — The value admits up to two decimals

- **Given** a card of the user
- **When** they send payments with `value` `300000.5`, `0.01` and `1234.56`, and others with `0.001` and `100.555`
- **Then** the first three respond `201` and save the exact value in the response and in the transaction (`amount`); the last two respond `400` with a text that starts with `value` and save nothing (D2)

#### CA-RF32-16 — The value has a limit

- **Given** a card of the user
- **When** they send payments with `value` `999999999999` and `1000000000000`
- **Then** the first responds `201` and the second `400` with a text that starts with `value` (the same `MAX_AMOUNT` as the transactions)

#### CA-RF32-17 — The payment method

- **Given** a card of the user
- **When** they send the base payment without `paymentMethod`, and with `paymentMethod` `CASH`, `DEBIT` and `TRANSFER`, and others with `CREDIT_CARD`, `PSE`, `transferencia`, empty text, `5` and `null`
- **Then** without `paymentMethod` it responds `201` with `"TRANSFER"` (in the response and in the transaction); the three valid ones respond `201` with the method sent; the others respond `400` with a text that starts with `paymentMethod` and save nothing (a card is not paid with another credit card)

#### CA-RF32-18 — The payment's description

- **Given** a card of the user
- **When** they register payments without `description`, with `"  Pago de diciembre  "` and with one of 200 characters, and others with empty `description`, only spaces, of 201 characters, `123` or `null`
- **Then** the first responds `201` with `"Pago de tarjeta"` (in the response and in the transaction); the second with `"Pago de diciembre"` (trimmed); the third with the 200 characters; the others respond `400` with a text that starts with `description` and save nothing

#### CA-RF32-19 — Undeclared fields and empty body

- **Given** a card of the user
- **When** they send the base payment with in addition `type`, `amount`, `flowType`, `cardId`, `userId`, `categoryId`, `debtId`, `comparison` or `foo` (each one separately), and also a body `{}`
- **Then** each responds `400` with a text that mentions the extra field (the strict `ValidationPipe`: `property <name> should not exist`) and the empty body with a text that starts with `value`; nothing is saved (the client does not choose the type, the classification or the card)

#### CA-RF32-20 — Another user's or nonexistent card: 404; malformed `cardId`: 400

- **Given** the «Visa» of user B and a valid id that does not exist
- **When** user A sends the base payment to each, and to `/cards/no-es-un-id/payments`
- **Then** the first two respond `404` with `Tarjeta no encontrada` (the same message, never `403`) and no transaction remains; the third `400` with a text that starts with `cardId`

#### CA-RF32-21 — The body is validated first and then the card

- **Given** the «Visa» of user B
- **When** user A sends to that card a payment with `value` `0` and, separately, the base payment
- **Then** the first responds `400` (text that starts with `value`) and the second `404 Tarjeta no encontrada`: an invalid body does not reveal whether the card exists (D6)

#### CA-RF32-22 — The route requires a session

- **Given** a request without an `Authorization` header, or with an invalid or expired token
- **When** it sends the base payment to `POST /cards/<visa>/payments`, and also to another user's card or with an invalid body
- **Then** all respond `401` (the session is checked before the body and the card) and nothing is saved

#### CA-RF32-23 — Repeating with the same idempotency key does not duplicate the payment

- **Given** a payment registered with `Idempotency-Key` and `201`
- **When** they repeat the same request with the same key
- **Then** they receive the same response (same `id`) with `Idempotent-Replayed: true` and there is **a single** payment transaction (no `409`)

#### CA-RF32-24 — The same key with another request is rejected

- **Given** a key already used with the base payment
- **When** a payment with `value` 1000 is sent with the same key
- **Then** it responds `422` and nothing changes (there is still a single transaction, the original)

#### CA-RF32-25 — Two equal payments with different keys are legitimate

- **Given** the base payment already registered
- **When** they send the same payment with another `Idempotency-Key` (or without any)
- **Then** it responds `201` with another `id`, there are two transactions and `comparison.paid` is 600000 (it is not deduplicated by content: they are two partial payments)

#### CA-RF32-26 — If saving fails, nothing remains and the key is released

- **Given** an environment in which saving the transaction fails
- **When** they send the base payment with an `Idempotency-Key`
- **Then** it responds `500` and no transaction remains; when repeating the same request with the same key once the failure disappears, it is registered only once (`201`)

#### CA-RF32-27 — With `IDEMPOTENCY_REQUIRED` enabled, the header is required

- **Given** the variable `IDEMPOTENCY_REQUIRED=true` and a card of the user
- **When** they send the base payment without `Idempotency-Key`, and another with a key
- **Then** the first responds `400` and saves nothing; the second responds `201`

#### CA-RF32-28 — An invalid time zone is always rejected

- **Given** a card of the user
- **When** they send the base payment (with `date`) and another without `date`, both with `X-Time-Zone: Zona/Invalida`
- **Then** both respond `400` with a text that starts with `X-Time-Zone` and save nothing

#### Compare with the month total (`GET /cards/:cardId/projection`)

This part **adds** fields to the top level of the response of 5.3.1 (D3); the `projection` rows do not change.

#### CA-RF32-29 — The projection shows what was paid and the difference, and matches that of the `POST`

- **Given** the card «Visa» with the base scenario and the base payment registered through the API
- **When** they query the projection of `month=2026-12`
- **Then** the top level carries `paid` 300000 and `difference` `−46270.050165` (6 decimals), and those two values are equal (`toBeCloseTo`, 9 decimals) to `comparison.paid` and `comparison.difference` of the `POST` response; `total` is `346270.050165`: it is the `estimated` of `comparison`

#### CA-RF32-30 — Without payments, `paid` is 0 and the difference is the whole total

- **Given** the card «Visa» with the base scenario and without payments
- **When** they query `month=2026-12` and `month=2099-12`
- **Then** in the first `paid` is 0 and `difference` `−346270.050165`; in the second `paid` 0 and `difference` `−55000` (`total` 55.000, only the active charges, D3 of 5.3.1); in no case is the field missing or `null`

#### CA-RF32-31 — Only the payments of the queried month count

- **Given** the card «Visa» with the base scenario and payments registered of $40.000 on `2026-11-30`, of $100.000 on `2026-12-01`, of $200.000 on `2026-12-31` and of $50.000 on `2027-01-01`
- **When** they query `month=2026-11`, `month=2026-12` and `month=2027-01`
- **Then** `paid` is 40000, 300000 and 50000, and `difference` `−15000` (total 55.000), `−46270.050165` and `−214543.218234` (total `264543.218234`)

#### CA-RF32-32 — The money received from a cash advance and the payments of another card do not count as paid

- **Given** the card «Visa» with the base scenario (with cash advance B registered through `POST …/cash-advances`: its `BORROWED_MONEY` transaction carries the `cardId` of «Visa»), a payment of $700.000 of «Débito» in 2026-12 and no payment of «Visa»
- **When** they query the projection of «Visa» with `month=2026-12`, and with `month=2026-11` (the month of the cash advance's date)
- **Then** in both `paid` is 0; `difference` is `−346270.050165` in December and `−55000` in November (minus that month's estimate)

#### CA-RF32-33 — The payments do not change the estimated total, the balance or the projection rows

- **Given** the card «Visa» with the base scenario and the projection of `month=2026-12` already queried
- **When** they register the base payment and query again
- **Then** `installments`, `fixedCharges`, `total` and `outstandingBalance` (`1766528.890201`) of the top level and **all** the elements of `projection` are identical to those from before, and each row of `projection` keeps exactly its five keys (`month`, `installments`, `fixedCharges`, `total`, `outstandingBalance`): the payment is not deducted from the balance (D5)

#### CA-RF32-34 — The shape of the projection's top level grows with `paid` and `difference` (modifies CA-RF30-18)

- **Given** the base scenario
- **When** they query `GET /cards/<visa>/projection?month=2026-12`
- **Then** the top level carries **exactly** the keys `cardId`, `month`, `installments`, `fixedCharges`, `total`, `outstandingBalance`, `paid`, `difference` and `projection` (before, without `paid` or `difference`); `paid` and `difference` are numbers

> Modifies an already approved criterion: CA-RF30-18 (5.3.1) says «exactly the keys…» and its test compares the top level with seven keys. With the recommended option of D3 that test must go to nine keys; **it requires the express approval of the developer** (like that of CA-RF26-02 in 5.2.3). With another option of D3 this criterion and CA-RF32-29 to 33 change route or are removed and no approved test is touched.

#### List (`GET /cards/:cardId/payments`)

#### CA-RF32-35 — The list of payments: shape and order

- **Given** «Visa» with three payments created through the API: $1.000 on `2026-11-30`, $2.000 on `2026-12-05` and $3.000 on `2026-12-05` (the latter created afterwards)
- **When** they send `GET /cards/<visa>/payments`
- **Then** it responds `200` with `{ items }` of three payments in this order: $3.000, $2.000 and $1.000 (date descending and, with the same date, the one created afterwards first); each with **exactly** `id`, `cardId`, `value`, `date`, `paymentMethod`, `description` and `createdAt` (without `comparison`, `userId`, `_id` or `__v`)

#### CA-RF32-36 — Only the payments of that card

- **Given** «Visa» with a payment from the API, and in the database: a payment of «Débito» of the same user, a payment of user B, the cash advance of «Visa» (`BORROWED_MONEY` transaction with its `cardId`), an ordinary expense and a payment toward a debt
- **When** they list the payments of «Visa»
- **Then** `items` carries **only** the payment of «Visa»

#### CA-RF32-37 — Filter by month and invalid query

- **Given** «Visa» with payments on `2026-11-30`, `2026-12-05` and `2027-01-01`
- **When** they list with `?month=2026-12`, with `?month=2026-13`, `?month=2026-1`, `?month=` and `?month=2026-12&month=2027-01`, and with `?month=2026-12&foo=1`
- **Then** the first responds `200` with only the one of `2026-12-05`; those with an invalid format, the repeated one and the undeclared parameter respond `400` with a text that starts with `month` (the first four) or with `foo` (the last one)

#### CA-RF32-38 — Without payments: empty list

- **Given** a card of the user without payments
- **When** they list its payments
- **Then** it responds `200` with `{ "items": [] }` (it is not `404`)

#### CA-RF32-39 — The list requires a session and a card of one's own

- **Given** the «Visa» of user B and a valid id that does not exist
- **When** user A lists the payments of each, lists `/cards/no-es-un-id/payments`, lists B's with `month=2026-13`, and a request without a session lists those of A's card
- **Then** `404 Tarjeta no encontrada` (both, never `403`, without any data of B's), `400` (text that starts with `cardId`), `400` (text that starts with `month`: the invalid query goes before the card) and `401`

#### CA-RF32-40 — Listing saves nothing and does not use idempotency

- **Given** «Visa» with payments and `IDEMPOTENCY_REQUIRED=true`
- **When** they list several times, with and without `Idempotency-Key`
- **Then** all respond `200` with the same body, without `Idempotent-Replayed`, without saving any key, and the collections of transactions, cards, purchases and charges remain identical

#### Delete (`DELETE /cards/:cardId/payments/:id`)

#### CA-RF32-41 — Deleting a payment deletes its transaction and only its own

- **Given** «Visa» with two payments identical to the base payment (same value, date and description, with different keys: `paid` of `month=2026-12` = 600000), cash advance B (with its received-money transaction) and an ordinary expense
- **When** they delete one of the payments with `DELETE`, and then repeat the same `DELETE`
- **Then** the first responds `204` with no body; one payment remains (the other), the cash advance with its transaction and the ordinary expense intact; the projection of `month=2026-12` goes from `paid` 600000 to 300000; repeating the `DELETE` responds `404 Pago no encontrado`

#### CA-RF32-42 — Only a payment of one's own on that card is deleted: 404 in the other cases

- **Given** «Visa» and «Débito» of user A with one payment each; the «Visa» of user B with a payment; the cash advance of «Visa» (its `BORROWED_MONEY` transaction) and an ordinary expense of A
- **When** A sends `DELETE /cards/<visa>/payments/<id>` with: a valid id that does not exist, the id of B's payment, the id of «Débito»'s payment, the id of the cash advance's transaction and the id of the ordinary expense
- **Then** all respond `404` with `Pago no encontrado` and no transaction changes (only payments of the route's card are deleted)

#### CA-RF32-43 — Another user's card, malformed ids and session when deleting

- **Given** the «Visa» of user B with a payment, and a valid card id that does not exist
- **When** user A sends `DELETE` with B's card and the id of its payment, with the nonexistent card, with `cardId` `no-es-un-id` or with `id` `no-es-un-id` (on a card of one's own), and a request without a session
- **Then** `404 Tarjeta no encontrada` (the first two: B's payment still exists), `400` with a text that starts with `cardId` and another with `id`, and `401`; the `400` and the `401` go before any lookup

#### The payments among the other transactions and the card's other rules

#### CA-RF32-44 — The payment appears in `GET /transactions` and is managed only from the card

- **Given** the base payment registered through the API
- **When** the user lists `GET /transactions`, and sends `PATCH` (with `{ "amount": 1 }`) and `DELETE` to `/transactions/<id del pago>`
- **Then** the listing carries the payment with `type` `EXPENSE`, `amount` 300000, `date` `"2026-12-05"`, `flowType` `CARD_PAYMENT`, `paymentMethod` `TRANSFER`, `categoryId` `null` and `category` `null`; the `PATCH` and the `DELETE` respond `409` and the payment does not change

#### CA-RF32-45 — A card with payments is not deleted until they are deleted from the card

- **Given** a card «Débito» without purchases with a payment registered through the API
- **When** they send `DELETE /cards/<débito>`, delete the payment with `DELETE …/payments/<id>` and repeat the card's `DELETE`; and, separately, they try it with a card that has a payment and a purchase
- **Then** the first responds `409` with `No se puede eliminar una tarjeta que ya tiene pagos registrados` and deletes nothing; after deleting the payment, `204`; with a payment and a purchase it responds `409` with `No se puede eliminar una tarjeta que ya tiene compras registradas` (priority of the purchases, 5.2.3 D17)

#### CA-RF32-46 — When deleting the account no payment of the user remains

- **Given** a user with a payment registered through the API and another user with theirs
- **When** the first deletes their account (`DELETE /users/me`, RF-04)
- **Then** no transaction with their `userId` remains and the other user's payment stays intact

#### CA-RF32-47 — Deleting purchases, cash advances or charges does not touch the payments

- **Given** «Visa» with purchase C, cash advance B (registered through the API) and a fixed charge, and the base payment registered
- **When** they delete purchase C, cash advance B and the fixed charge with their `DELETE`s
- **Then** the payment still exists with the same data, `GET …/payments` still lists it and the comparison of `month=2026-12` keeps `paid` 300000 (only the estimate changes, because the installments and the charges changed)

#### Effect on the reports (`/reportes`)

The queries use the report endpoints that already exist; the payment is always registered with `POST …/payments`.

#### CA-RF32-48 — The payment affects the balance of the payment's month (WBS criterion)

- **Given** a user without other movements and the base payment registered on `2026-12-05`
- **When** they query `GET /reports/period?month=2026-12`, `?month=2026-11` and `?month=2027-01`
- **Then** in `2026-12`: `cardPayments` 300000, `expenses` 0, `income` 0, `borrowedMoney` 0 and `balance` −300000; in `2026-11` and `2027-01` everything is 0 (the payment belongs to the month in which it was made)

#### CA-RF32-49 — The payment combines with the other movements of the month

- **Given** an income of $2.000.000 in «Salario» on `2026-12-01`, an ordinary expense of $50.000 in «Hogar» on `2026-12-10` and the base payment ($300.000, `2026-12-05`)
- **When** they query `GET /reports/period?month=2026-12`
- **Then** `income` 2000000, `expenses` 50000, `cardPayments` 300000 and `balance` 1650000 (2.000.000 − 50.000 − 300.000)

#### CA-RF32-50 — The payment does not appear in spending by category (WBS criterion)

- **Given** the base payment and, in another run, in addition the ordinary expense of $50.000 in «Hogar» of `2026-12-10`
- **When** they query `GET /reports/categories?month=2026-12` in each run
- **Then** with only the payment: `total` 0 and `categories` `[]`; with the expense: `total` 50000 and a single category, «Hogar», of 50000 and 100 %: the payment is not counted by category or in «Sin categoría» (it is not counted twice, ADR-014)

#### CA-RF32-51 — In the reports the payment's month is that of its date

- **Given** payments of $1.000 on `2026-12-31` and of $2.000 on `2027-01-01`
- **When** they query `GET /reports/period?month=2026-12` and `?month=2027-01`
- **Then** `cardPayments` and `balance` are 1000 and −1000 in `2026-12`, and 2000 and −2000 in `2027-01`

#### CA-RF32-52 — The balance trend and comparison include the payment

- **Given** the base payment registered on `2026-12-05` and no other movement
- **When** they query `GET /reports/trend?from=2026-12&to=2026-12`, `GET /reports/comparison?type=balance` and `…?type=income-expenses`
- **Then** the trend carries the point `2026-12` with `balance` −300000; the balance comparison carries `2026-12` with `balance` −300000; the income and expenses one carries `2026-12` with `income` 0 and `expenses` 0 (the payment is not own spending)

#### CA-RF32-53 — The card purchase does not move the balance; its payment does

- **Given** «Visa» with the reference purchase registered through the API (A: $1.254.700 in 12 installments, `date` `2026-11-10`, `firstPayment` `2026-12`) and no other movements
- **When** they query `GET /reports/period?month=2026-11`; then register a payment of $119.802,13 on `2026-12-05` and query `?month=2026-11` and `?month=2026-12`
- **Then** `2026-11` stays with `balance` 0 and `expenses` 0 before and after the payment (the purchase does not affect the balance on the day of the purchase) and `2026-12` stays with `cardPayments` 119802.13 and `balance` −119802.13 (the card payment affects it, ADR-014)

#### CA-RF32-54 — Deleting the payment reverts the balance

- **Given** the base payment and the income and the expense of CA-RF32-49
- **When** they delete the payment with `DELETE …/payments/<id>` and query `GET /reports/period?month=2026-12`
- **Then** `cardPayments` is 0 and `balance` 1950000 (2.000.000 − 50.000)

---

### Swagger documentation

`src/common/swagger.spec.ts` discovers all the controllers and will fail if any of the three new routes or their DTOs (input, output and query) do not have a tag (`cards`), summary, detailed description, error responses (`400`, `401`, `404`, `409`, `422` and `500` as they apply) and `description` + `example` on each property (including the two new ones of the projection, `paid` and `difference`); in addition, `POST …/payments`, which responds `201`, must document the `Idempotency-Key` header, and documents `X-Time-Zone` (`ApiTimeZone`) because it decides the default `date`. `GET …/payments` and `DELETE …/payments/:id` do **not** document `Idempotency-Key`. The description of `POST …/payments` must explain, so that another developer does not have to read the code: that the payment is an expense saved as a `CARD_PAYMENT` transaction without a category; that it affects the balance of the month of its `date` and **not** spending by category (ADR-014); that a card purchase is not a payment nor does it move the balance; the meaning of `comparison` (`estimated` = estimated month total, `paid` = sum of that card's payments in the month, `difference = paid − estimated`: negative means remaining, positive means overpaid) and that the month is that of the `date`; that one can pay less or more and in parts; that it does not deduct from `outstandingBalance`; the allowed values of `paymentMethod` (and its default value) and why not `CREDIT_CARD`; the maximum of 2 decimals and the limit of `value`; the default `date` and `X-Time-Zone`; that a mistaken payment is deleted and registered again; idempotency and the order of the checks. The following must be updated: the description of `GET /cards/:cardId/projection` (today it says «No considera pagos de la tarjeta… llegan con RF-32») to explain `paid` and `difference` and that `installments`, `total` and `outstandingBalance` still do not consider them; the schema `ProjectionResponseDto` (two new properties, only at the top level); the description of `DELETE /cards/:id` («para eliminarla primero hay que eliminar esos pagos»: now with `DELETE …/payments/:id`); and the general description of the `cards` tag in `src/common/swagger.ts` to mention the payments, their comparison and that a payment is only edited or deleted from the card (in `/transactions` it responds `409`). An error schema for `404 Pago no encontrado` must exist in `src/common/dto/error-respuesta.dto.ts`. Criteria CA-RF32-13 to 22 and 39 to 43 fix the error codes that must be documented.

---

## Criteria index of package 5.3.2

- **RF-32:** CA-RF32-01 to CA-RF32-54. Register: 01 to 28 (shape and comparison: 01; saved transaction: 02; comparison and sums: 03 to 10; date: 11 to 13; value: 14 to 16; method and description: 17 and 18; undeclared fields: 19; card and order: 20 and 21; session: 22; idempotency: 23 to 27; zone: 28); compare in the projection: 29 to 34; list: 35 to 40; delete: 41 to 43; transactions and card rules: 44 to 47; reports: 48 to 54.
- **Total:** 54 criteria, all **[HTTP]** (D11). It modifies an already approved criterion: CA-RF30-18 (through CA-RF32-34).

### Criteria with «Pending decision»

None of the criteria uses the mark, because each rule not defined by an RF or ADR is a decision above (D1 to D13) that the developer must approve. Rules that depend on them: D1 (the route of all the criteria and the `null` category: CA-RF32-02, 44), D2 (body and validations: CA-RF32-11 to 19, 28), D3 (comparison: CA-RF32-01, 03 to 10, 29 to 34), D4 (list, delete, no editing: CA-RF32-35 to 45), D5 (CA-RF32-05 to 07, 33), D6 (CA-RF32-20 to 22, 39, 42, 43), D7 (CA-RF32-45 to 47), D8 (CA-RF32-48 to 54), D9 (CA-RF32-23 to 28), D10 (shapes), D11 (layers) and D13 (the values to be confirmed).

### Values and rules to be confirmed with the promoter's spreadsheet

The spreadsheet is not available; the only value verified against it is $1.254.700 in 12 installments with E.A. 29,21 % → $119.802,13. The figures of this package come from the formula of `CLAUDE.md` section 5 and from subtracting the payment from the estimated total of 5.3.1; they **should be contrasted with the spreadsheet** before approving:

1. **What is compared with what was paid (D3).** The estimated month total (current installments + active fixed charges) versus the sum of the month's payments, or only the installments. RF-32 says «the estimated month total», which is that of RF-30 (with charges).
2. **Sign and name of the difference (D3).** `paid − estimated` (negative = remains to be paid) versus «outstanding = estimated − paid». It changes the sign of all the values of CA-RF32-01 to 10 and 29 to 31.
3. **Whether a payment of one month can cover installments of other months or deduct from the balance (D5).** Today it does not: it is compared only with the month of its date and the balance does not change.
4. **Decimals and rounding of the payment (D2).** 2 decimals for the amount paid; the estimate arrives unrounded (the difference of paying $346.270 against the estimate of CA-RF32-06 is `−0.050165`). If the spreadsheet rounds the estimate to the peso before comparing, the difference would be 0 in that case.
5. **Default payment method (D2).** `TRANSFER`: no source; if the frontend prefers to ask for it, it becomes required and only CA-RF32-17 changes.
6. **Fixed charges in months other than the current one (D3 of 5.3.1).** The `estimated` of a past or future month uses today's active charges (there is no history): this package inherits it.

---

## Package 5.3.6 (provisional code) — Per-purchase detail in the card's projection (RF-30, RF-31)

Status: Approved by the developer on 2026-11-20 (the promoter's spreadsheet values remain to be confirmed). Decisions D1 to D8 approved as they are (D1 = A, top level only).

### Scope

Included is **a new field, `details`, at the top level** of `GET /cards/:cardId/projection`: the list of the purchases and cash advances that have a **current installment in the reference month** (`month`), with the installment number that corresponds to them that month («cuota 2/6») and the value of that installment. The frontend asked for it for its «Cuotas pendientes» screen, without calculating anything in the client (RNF-11). It is an **additive** change: no existing field changes in value or meaning. The `projection` rows (following months) do **not** carry `details` (D1, recommended, at the frontend's request).

**Not** included: a detail of the fixed charges (D7; they remain only the sum `fixedCharges`); the category, the purchase date, the original value, the rate or the month of the last payment of each purchase (D2; for that there are `GET …/purchases` and `GET …/purchases/:id`); the detail of the following months inside the projection (D1; the client queries `?month=<ese month>`); pagination or filters of the detail; changing the way of paying, the balance or the projection.

### Sources

- **RF-30 and RF-31 (Requirements Specification):** the month total is «made up of the current installments» and the projection reaches «up to the last registered installment». Neither asks for a per-purchase breakdown: `details` **has no backing in an RF**; it arises from the frontend's request («Cuotas pendientes» screen) and from the developer's approval of this separate package. That is why it goes as a decision (D1 to D8).
- **5.3.1, D6 (approved):** it recommended «without `details`» because `GET …/purchases` already lists each purchase with its `installment` and its `lastPaymentMonth`. This package **changes that decision**: the client would have to deduce each purchase's installment number by comparing dates and adding up, and RNF-11 asks that the calculation live in the backend. It is recorded so that the developer approves it expressly (D8).
- **Criteria already approved that are reused:** 5.3.1 (being current `firstPayment ≤ month ≤ lastPaymentMonth`, CA-RF30-10 to 14; installment with each purchase's rate and flag, CA-RF30-03 to 06; default month and zone, CA-RF30-19 to 21; errors and access, CA-RF30-22 to 30; balance and projection, CA-RF31-01 to 16), 5.2.3 (purchases and cash advances: trimmed description, up to 200 characters, the cash advance's default `Avance en efectivo`; the purchase listing orders `date` descending and then creation descending, CA-RF26-58) and 5.3.2 (`paid` and `difference`).
- **Code already in `develop`:** `calculateInstallment` and `calculateLastPaymentMonth` (`credit-installment.ts`); `calculateProjection` (`card-projection.ts`, **not modified**); `ProjectionResponseDto`; the schema `CreditPurchase` (`type` `PURCHASE` | `CASH_ADVANCE`).
- **Contracts:** `../coordination/contracts/projection.md` and `pagos.md` (the projection contract goes from 9 to 10 keys at the top level; the architect updates it once approved).

### Reference values

They are those of 5.3.1 («Reference values and how they were obtained» and `test/cards/projection-scenario.ts`): A = $1.254.700 in 12 installments `119802.1331718775` (the promoter's spreadsheet one, `119802,13`), B = cash advance $500.000 in 6 installments `89741.08506207`, C = $80.000 in 1 installment `81726.83193074`, D = $240.000 in 3 installments `83478.2471679`, E = $100.000 in 2 installments `51624.66686647`, F = like A with rate 0,31 `120662.17031426`, G = $120.000 in 12 installments with rate 0 `10000`; $80.000 in 2 installments `41299.73349318`. **There are no new values**: the detail's `installment` is the installment that the projection already calculates, and `installmentNumber` is the number of months between the first payment and the queried month, plus one (month arithmetic, no external source). Tolerance: the spreadsheet installment with `toBeCloseTo(119802.13, 2)`; the others with `toBeCloseTo(x, 6)`. What remains to be confirmed with the spreadsheet is in the final section.

### Test data

Those of 5.3.1 («Test data»): «Visa» (0,2921), «Débito» (with the flag), «Cero» (rate 0), user B, purchases A to G and the charges of «Visa» ($55.000 active). **Base scenario** = «Visa» with A, B (cash advance) and C, all with `date` 2026-11-10 and `firstPayment` 2026-12, created in that order (A, B, C), and the three charges. In the harness seeding the description of A and C is `Compra` and that of B `Avance en efectivo`. When it says «through the API», the purchase is created with `POST …/purchases` or `POST …/cash-advances`.

### HTTP contract (proposed) (the frontend will consume it in its «Cuotas pendientes» screen)

`GET /cards/:cardId/projection?month=2026-12`, the same as before. The top level adds one key:

```json
{
  "cardId": "665f1c2a9b1e4a0012a3b4c5",
  "month": "2026-12",
  "installments": 291270.05016469,
  "fixedCharges": 55000,
  "total": 346270.05016469,
  "outstandingBalance": 1766528.890201,
  "paid": 0,
  "difference": -346270.05016469,
  "details": [
    { "purchaseId": "665f1c2a9b1e4a0012a3b4d1", "description": "Compra", "type": "PURCHASE", "installmentNumber": 1, "totalInstallments": 1, "installment": 81726.83193074 },
    { "purchaseId": "665f1c2a9b1e4a0012a3b4d2", "description": "Avance en efectivo", "type": "CASH_ADVANCE", "installmentNumber": 1, "totalInstallments": 6, "installment": 89741.08506207 },
    { "purchaseId": "665f1c2a9b1e4a0012a3b4d3", "description": "Compra", "type": "PURCHASE", "installmentNumber": 1, "totalInstallments": 12, "installment": 119802.1331718775 }
  ],
  "projection": [ { "month": "2027-01", "installments": 209543.21823395, "fixedCharges": 55000, "total": 264543.21823395, "outstandingBalance": 1556985.671967 } ]
}
```

`purchaseId` is the `id` of the purchase or cash advance (the same that `POST …/purchases`, `POST …/cash-advances` and the listings return), not that of the cash advance's transaction. `type` is `PURCHASE` or `CASH_ADVANCE`. `installmentNumber` is the installment of **that month** (1 to `totalInstallments`); `totalInstallments` is the number of installments of the purchase; `installment` is the value of that installment, **unrounded**, with the rate and the `interestFreeSingleInstallment` flag **of that purchase**. The `projection` rows keep their five keys.

### Proposed decisions (the developer approves each one)

> Decision D1 — **where `details` goes.** Options: (A) only at the top level (the reference month); to see another month the client queries `?month=<ese month>`; (B) also inside each row of `projection`, with the same shape; (C) a separate route, `GET …/projection/details?month`, without touching the current response. **Recommended: A.** Reasons: it is what the frontend says it needs (its screen shows the reference month) and B would make the response grow up to about 60 months times the number of purchases without use; with A the `projection` rows do not change (five keys) and of the approved criteria only those of exact top-level keys change. C touches no approved criterion but forces two calls and one more route to document. With B, criterion CA-RF31-18 would require the six keys in the rows and CA-RF32-33 («each row keeps exactly its five keys») and the rows' key check in CA-RF30-18 also change; the sum of CA-RF31-36 is verified per row.
>
> Decision D2 — **shape of the element.** Options: (A) `{ purchaseId, description, type, installmentNumber, totalInstallments, installment }`, and nothing else; (B) additionally `categoryId`, `date`, `value`, `appliedEffectiveAnnualRate`, `lastPaymentMonth`. **Recommended: A.** It is the shape the frontend confirmed and it does not need the rest; the rest is already in `GET …/purchases`. Name `installmentNumber` (the installment of that month) and `totalInstallments`. `purchaseId` is the purchase's id (also for a cash advance), so that the client can open `GET …/purchases/:id`.
>
> Decision D3 — **which purchases are included.** Options: (A) only those with a current installment in the reference month (`firstPayment ≤ month ≤ lastPaymentMonth`, ends included, comparing months; the same rule as CA-RF30-10 to 13); (B) also those that have not started yet, with `installmentNumber` 0. **Recommended: A.** It is what the frontend asks for, it makes the sum of `details` exactly `installments` (CA-RF31-36) and the future purchases are already in `outstandingBalance`. A purchase with a later `firstPayment` does not appear; a finished one neither.
>
> Decision D4 — **order.** Options: (A) the same as the purchase listing: purchase `date` descending, then creation date descending and, finally, `id` descending; (B) the highest installment first; (C) by description. **Recommended: A.** It is a stable order, already known to the client and requested by the frontend («from the most recent to the oldest»); B reorders when the month changes and C has no source.
>
> Decision D5 — **where it is calculated.** Options: (A) a new pure function `calculateInstallmentDetails({ month, purchases })` in `src/cards/installment-details.ts`, which reuses `calculateInstallment` and `calculateLastPaymentMonth`, with unit tests and tests through HTTP (like D7 of 5.3.1); `calculateProjection` and its tests do not change; (B) only tests through HTTP, without code names; (C) add `details` to the result of `calculateProjection`. **Recommended: A.** It allows measuring the new logic (being current, installment number, order) with Stryker without mounting the application and leaves intact the current tests of `calculateProjection`, which would pass purchases without `id` or `description`. With B the whole matrix would have to be tested through HTTP; with C the contract of an already approved function changes. The criteria mark their layer: **[function]**, **[HTTP]** or **[function + HTTP]**.
>
> Decision D6 — **description and type.** Recommended: `description` is that of the purchase as stored (trimmed, up to 200 characters, not shortened; that of a cash advance without a description is `Avance en efectivo`) and is never empty; `type` is that of the purchase (`PURCHASE` or `CASH_ADVANCE`). No source of its own: what was approved in 5.2.3 is reused. Alternative: shorten the description to a presentation limit (the client decides, not the backend).
>
> Decision D7 — **the fixed charges are not elements of `details`.** Options: (A) they do not appear: `fixedCharges` remains only the sum; (B) they appear as elements of another `type` (`CARGO`) without an installment. **Recommended: A.** The frontend does not ask for it, a charge has no installment number and mixing them would change the meaning of `type` and `installments`; RF-29 already has its list (`GET …/charges`).
>
> Decision D8 — **compatibility with what was already approved.** Recommended: additive change; the top-level keys go from 9 to 10 (`details`). **It modifies already approved criteria and tests** (see «Approved criteria that change») and replaces the recommendation «without `details`» of D6 of 5.3.1; it requires the express approval of the developer. Alternative: C of D1 (separate route), which touches no approved test.

---

### RF-31 — Per-purchase detail of the month's installments

Unless otherwise stated, «query» is `GET /cards/<id>/projection?month=…` for the [HTTP] criteria and `calculateInstallmentDetails({ month, purchases })` for the [function] ones; the data are those of «Test data».

#### The shape

#### CA-RF31-17 — The shape of each element of the detail [HTTP]

- **Given** the base scenario
- **When** they query `month=2026-12`
- **Then** `details` is an array and each element carries **exactly** the keys `purchaseId`, `description`, `type`, `installmentNumber`, `totalInstallments` and `installment`; `purchaseId`, `description` and `type` are text, the other three are numbers; `purchaseId` is the `id` of the purchase (or cash advance) in «Visa»; without `categoryId`, `date`, `value`, `appliedEffectiveAnnualRate`, `lastPaymentMonth`, `userId`, `id`, `_id` or `__v`

#### CA-RF31-18 — The top level goes to ten keys and the projection rows do not change (modifies CA-RF30-18 and CA-RF32-34) [HTTP]

- **Given** the base scenario
- **When** they query `month=2026-12`
- **Then** the top level carries **exactly** the keys `cardId`, `month`, `installments`, `fixedCharges`, `total`, `outstandingBalance`, `paid`, `difference`, `details` and `projection` (before, nine, without `details`); each element of `projection` keeps **exactly** its five keys (`month`, `installments`, `fixedCharges`, `total`, `outstandingBalance`), without `details`

> Modifies already approved criteria: CA-RF30-18 (5.3.1) and CA-RF32-34 (5.3.2) say «exactly the keys…» of the top level; their tests today compare nine keys and must go to ten. **It requires the express approval of the developer.** With option B of D1 the rows would also go to six keys (it also affects CA-RF32-33).

#### The reference case and precision

#### CA-RF31-19 — The promoter's spreadsheet reference purchase: installment 1 of 12 [function + HTTP]

- **Given** «Visa» (0,2921) with only purchase A ($1.254.700 in 12 installments, `firstPayment` 2026-12), without charges
- **When** they query `month=2026-12`
- **Then** `details` has **one** element: `type` `PURCHASE`, `installmentNumber` 1, `totalInstallments` 12 and `installment` 119802,13 (`toBeCloseTo(119802.13, 2)`); its `installment` is equal to the month's `installments`

#### CA-RF31-20 — The detail's installment arrives with full precision [function + HTTP]

- **Given** the card and the query of CA-RF31-19
- **When** they query `month=2026-12`
- **Then** `installment` is within `119802.1331718775` to 6 decimals (`toBeCloseTo(119802.1331718775, 6)`) and is **not** `119802.13` or `119802`: rounding is done by the client (RNF-11)

#### Which purchases appear and with what installment

#### CA-RF31-21 — The base scenario: one installment per purchase or cash advance, in the reference month [function + HTTP]

- **Given** the base scenario (A, B and C created in that order, all with the same `date`)
- **When** they query `month=2026-12`
- **Then** `details` carries **three** elements, in this order: C (`PURCHASE`, 1/1, `81726.83193074`), B (`CASH_ADVANCE`, 1/6, `89741.08506207`, description `Avance en efectivo`) and A (`PURCHASE`, 1/12, `119802.1331718775`); the three `purchaseId`s are those of those purchases and are distinct; the installments are verified with 6 decimals; the cash advance counts the same as a purchase (RF-28)

#### CA-RF31-22 — The installment number advances one month at a time, crosses the year and reaches the last one [function + HTTP]

- **Given** the base scenario
- **When** they query each month from `2026-12` to `2027-11`
- **Then** the elements of `details` (order of CA-RF31-33) are: `2026-12`: C 1/1, B 1/6, A 1/12; `2027-01`: B 2/6, A 2/12 (year crossing); `2027-02`: B 3/6, A 3/12; `2027-03`: B 4/6, A 4/12; `2027-04`: B 5/6, A 5/12; `2027-05`: B 6/6 (its **last** month still appears), A 6/12; `2027-06` to `2027-11`: only A, with `installmentNumber` 7, 8, 9, 10, 11 and 12 (the month of the last payment, 12/12); each purchase's `installment` is the same in all its months (`totalInstallments` does not change)

#### CA-RF31-23 — Before the first payment and after the last, there are no elements [function + HTTP]

- **Given** «Visa» with only purchase A (`firstPayment` 2026-12, last payment 2027-11) and the active charges of $55.000
- **When** they query `month=2026-11` and `month=2027-12`
- **Then** in both `details` is `[]` (empty array, not `null` or absent), `installments` is 0 and `fixedCharges` 55000; the `outstandingBalance` of `2026-11` is still that of CA-RF31-06 (`1437625.598063`)

#### CA-RF31-24 — A future purchase does not appear yet and a finished one no longer does [function]

- **Given** «Visa» with purchase D ($240.000 in 3 installments, `firstPayment` 2027-02), purchase E ($100.000 in 2 installments, `firstPayment` 2026-09) and purchase A
- **When** they query months `2026-09`, `2026-10`, `2026-11`, `2026-12`, `2027-02` and `2027-04`
- **Then** in `2026-09` only E (1/2, `51624.66686647`); in `2026-10` only E (2/2); in `2026-11` none; in `2026-12` only A (1/12; D has not started yet and E has already finished); in `2027-02`, D (1/3, `83478.2471679`) and A (3/12); in `2027-04`, D (3/3) and A (5/12)

#### CA-RF31-25 — The month of the first payment counts, not the purchase date [function + HTTP]

- **Given** «Visa» with a purchase H1 of $1.254.700 in 12 installments made on `2026-12-31` with `firstPayment` `2027-01`, and another equal H2 made on `2026-06-15` with `firstPayment` `2026-12`
- **When** they query `month=2026-12` and `month=2027-01`
- **Then** in `2026-12` the detail carries only H2 (1/12), even though it was made six months earlier; in `2027-01` it carries H1 (1/12) and H2 (2/12), in that order (H1 has the most recent `date`)

#### CA-RF31-26 — A single installment and the `interestFreeSingleInstallment` flag [function + HTTP]

- **Given** «Débito» (0,2921, with the flag) with a purchase of $80.000 in 1 installment and another of $80.000 in 2 installments, both with `firstPayment` 2026-12; and «Visa» (without the flag) with a purchase of $80.000 in 1 installment with `firstPayment` 2026-12
- **When** they query `month=2026-12` of each card, and of «Débito» again after changing its flag to `false` with `PATCH /cards/<débito>`
- **Then** on «Débito» the 1-installment purchase is 1/1 with `installment` exactly `80000` (without interest) and the 2-installment one is 1/2 with `41299.73349318` (the flag only exempts the single installment); on «Visa» the 1-installment one is 1/1 with `81726.83193074` (one month of interest); after changing the flag, the installments of «Débito» do not change (each purchase keeps its own)

#### CA-RF31-27 — With a rate of zero, the installment is the value divided by the installments [function]

- **Given** «Cero» (rate 0) with purchase G ($120.000 in 12 installments, `firstPayment` 2026-12)
- **When** they query `month=2026-12` and `month=2027-11`
- **Then** the element is 1/12 and 12/12 and its `installment` is exactly `10000` in both

#### CA-RF31-28 — Each purchase shows its own rate: changing the card's rate does not recalculate the earlier ones [function + HTTP]

- **Given** «Visa» with purchase A (0,2921) registered through the API; then the user changes the card's rate to 0,31 with `PATCH /cards/<visa>` and registers purchase F ($1.254.700 in 12 installments, `firstPayment` 2026-12), which copies 0,31 (for the function: A with `appliedEffectiveAnnualRate` 0,2921 and F with 0,31)
- **When** they query `month=2026-12`, and again after changing the card's rate to 0,40
- **Then** the detail carries F (`120662.17031426`) and A (`119802.1331718775`), each with its installment (6 decimals), both times; their sum is `installments` (`240464.30348614`)

#### CA-RF31-29 — Two identical purchases are two elements [function + HTTP]

- **Given** «Visa» with two equal purchases (same value, installments, `date`, `firstPayment` and description) created through the API with different idempotency keys
- **When** they query `month=2026-12`
- **Then** `details` carries **two** elements with different `purchaseId`s and the same `installment`, without grouping or discarding (it is not deduplicated by content); the sum of their installments is `installments`

#### CA-RF31-30 — The fixed charges do not appear in the detail [function + HTTP]

- **Given** the base scenario (with the charges «Netflix», «Seguro» and «Gimnasio»); and «Visa» with only the active charges, without purchases
- **When** they query `month=2026-12`
- **Then** in the base scenario `details` has three elements (C, B, A) and none is a charge (no `description` is «Netflix», «Seguro» or «Gimnasio»), with `fixedCharges` 55000; in the card with only charges, `details` is `[]` and `fixedCharges` 55000

#### CA-RF31-31 — A card without purchases has an empty detail [function + HTTP]

- **Given** a newly created card, without purchases or charges
- **When** they query `month=2026-12`
- **Then** it responds `200` with `details` `[]` (not `null` or absent) and the rest at zero (`installments` 0, `total` 0, `outstandingBalance` 0, `projection` `[]`)

#### CA-RF31-32 — Only the purchases of that card and that user count [HTTP]

- **Given** user A with «Visa» (purchase A) and «Débito» (a purchase of $80.000 in 1 installment with `firstPayment` 2026-12), and user B with a card also named «Visa» with the same purchase A
- **When** A and B query `month=2026-12` of their own «Visa»
- **Then** A's detail carries a single element (A's purchase A, 1/12) and B's a single one (B's), with different `purchaseId`s; neither includes the purchase of «Débito» or the other user's (the user comes from the JWT)

#### The order

#### CA-RF31-33 — The most recent first [function + HTTP]

- **Given** (a) the base scenario (same `date`, created in the order A, B, C) and (b) «Visa» with A of `date` 2026-11-10 (created first), cash advance B of `date` 2026-11-25 (created second) and C of `date` 2026-10-01 (created last), all with `firstPayment` 2026-12
- **When** they query `month=2026-12`
- **Then** in (a) the order is C, B, A (with the same `date`, the one created afterwards first); in (b) it is B, A, C (the most recent `date` first, even if it was created before another); repeating the query gives the same order, and it is the same order as `GET …/purchases` (CA-RF26-58)

#### CA-RF31-34 — With the same date and the same creation, the greater `id` first [function]

- **Given** two purchases current in the month with the same `date` and the same `createdAt` and the `id`s `"665f1c2a9b1e4a0012a3b4d1"` and `"665f1c2a9b1e4a0012a3b4d2"`, passed to the function in both possible orders
- **When** they call `calculateInstallmentDetails`
- **Then** the first element is the one with `id` `…4d2` in both cases (the result does not depend on the input order)

#### CA-RF31-35 — The description and the type are those of the purchase [HTTP]

- **Given** «Visa» with a purchase created through the API with `description` `"  Televisor 55  "`, another with a description of 200 characters, a cash advance without `description` and a cash advance with `description` `"Para el arriendo"`, all with `firstPayment` 2026-12
- **When** they query `month=2026-12`
- **Then** the descriptions are `"Televisor 55"` (trimmed), the full 200 characters (not shortened), `"Avance en efectivo"` and `"Para el arriendo"`; the `type`s are `PURCHASE`, `PURCHASE`, `CASH_ADVANCE` and `CASH_ADVANCE`; no description arrives empty

#### Consistency with the totals

#### CA-RF31-36 — The sum of the detail's installments is `installments`, month by month [function + HTTP]

- **Given** the base scenario
- **When** they query each month from `2026-12` to `2027-11`
- **Then** the sum of the `installment`s of `details` is equal to `installments` of that month in the base scenario table (6 decimals) and the number of elements is 3 in `2026-12`, 2 from `2027-01` to `2027-05` and 1 from `2027-06` to `2027-11`; thus, the detail of `?month=2027-01` is the breakdown of the first row of `projection` of `?month=2026-12` (same `installments`)

#### CA-RF31-37 — A very past or very future month is valid and has no detail [HTTP]

- **Given** the base scenario
- **When** they query `month=2020-01` and `month=2099-12`
- **Then** both respond `200` with `details` `[]`; the other values are those of CA-RF30-23

#### CA-RF31-38 — The detail is that of the queried month, or of the current month if `month` is missing [HTTP]

- **Given** the base scenario and the clock at `2026-12-15T12:00:00Z`; and, separately, the clock at `2027-01-01T03:00:00Z` (in Bogotá it is still December 31)
- **When** they query `month=2027-01`; and without `month` and without a header; and without `month` with `X-Time-Zone: America/Bogota` at the second instant
- **Then** the first carries the detail of `2027-01` (B 2/6 and A 2/12); the second, that of `2026-12` (three elements); the third, that of `2026-12` (same month boundary as CA-RF30-19 and 20)

#### CA-RF31-39 — Adding the detail does not change any other value [HTTP]

- **Given** the base scenario
- **When** they query `month=2026-12`
- **Then** `installments` `291270.05016469`, `fixedCharges` `55000`, `total` `346270.05016469`, `outstandingBalance` `1766528.890201`, `paid` `0`, `difference` `−346270.05016469` and the 11 elements of `projection` are those of the base scenario table (6 decimals), as before this package

#### Changes in the purchases

#### CA-RF31-40 — Editing a purchase or a cash advance is reflected in the next query [HTTP]

- **Given** the base scenario, with the `2026-12` query already made
- **When** the user changes B to 3 installments with `PATCH …/purchases/<id>`, changes A's description to `"Televisor 55 pulgadas"` and moves C's `firstPayment` to `2027-01`, and queries `month=2026-12` and `month=2027-01`
- **Then** in `2026-12` the detail carries B (`CASH_ADVANCE`, 1/3, `173913.01493311`) and A (1/12, new description), without C; in `2027-01` it carries C (1/1), B (2/3) and A (2/12); there is no cache

#### CA-RF31-41 — Deleting a purchase or a cash advance removes it from the detail [HTTP]

- **Given** the base scenario
- **When** the user deletes C with `DELETE …/purchases/<id>` and cash advance B, and queries `month=2026-12`
- **Then** `details` carries only A (1/12) and `installments` is that of A (`119802.1331718775`)

#### CA-RF31-42 — The payments and the money received from the cash advance do not change the detail [HTTP]

- **Given** the base scenario with cash advance B created through the API (with its `BORROWED_MONEY` transaction), a `CARD_PAYMENT` transaction of $300.000 of «Visa» in 2026-12 and an ordinary expense
- **When** they query `month=2026-12`
- **Then** `details` is identical to that of CA-RF31-21 (three elements: the cash advance's transaction is not one more element and the payment does not modify it); `paid` is 300000 and `difference` `−46270.050165`

#### Access and errors (unchanged)

#### CA-RF31-43 — The route's access and error rules remain the same and do not reveal other users' purchases [HTTP]

- **Given** «Visa» of user B with current purchases, and a valid id that does not exist
- **When** user A queries B's card (with `month=2026-12`), the nonexistent id, `month=2026-13` and `/cards/no-es-un-id/projection`, and someone queries without a session
- **Then** they respond `404 Tarjeta no encontrada` (never `403`), `404`, `400` (text that starts with `month`), `400` (text that starts with `cardId`) and `401`; no error response carries `details` or data of B's purchases; the query still saves nothing (CA-RF30-29)

#### The pure function

#### CA-RF31-44 — The function rejects invalid inputs and does not modify what it receives [function]

- **Given** a purchase with `installments` `0`, another with `value` `-1`, another with a `firstPayment` that is not a valid date and a query with `month` `2026-13`, `"2026-1"` and `202612` (number); and a valid call with purchases in any order
- **When** they call `calculateInstallmentDetails` with each one
- **Then** the invalid ones throw `RangeError` with a message that contains the field name (`installments`, `value`, `firstPayment` and `month`; the full text is not verified), without returning `NaN`; with a valid input, `purchases` (nor their objects) are left unmodified and an empty list of purchases returns `[]`

### Swagger documentation

`src/common/swagger.spec.ts` will fail if `ProjectionResponseDto` or the new DTO of the detail element (the implementer names it) have a property without `description` and `example`: `details` (array, with the element's type) and the six of the element (`purchaseId`, `description`, `type`, `installmentNumber`, `totalInstallments`, `installment`; `type` with its two possible values). The description of `GET /cards/:cardId/projection` must explain: what `details` carries (one entry per purchase or cash advance with a current installment in the reference month, each with its installment number and its unrounded installment, with its own rate and its own flag); the rule of being current (`firstPayment ≤ month ≤ lastPaymentMonth`, ends included; those that have not started yet and the finished ones do not appear); that the sum of the `installment`s of `details` is `installments`; that the fixed charges do not appear (they are `fixedCharges`); the order (purchase date descending, then creation); that `purchaseId` is the id of the purchase or cash advance (that of `GET …/purchases/:id`); that the `projection` rows do **not** carry detail and that for another month's one `?month=` is queried; and that a card without current purchases returns `[]`. The general description of the `cards` tag in `src/common/swagger.ts` must mention it.

---

## Criteria index of package 5.3.6

- **RF-31:** CA-RF31-17 to CA-RF31-44 (28 criteria). Shape: 17 and 18 (element; top level of ten keys and rows unchanged); reference and precision: 19 and 20; content and installment: 21 to 32 (base scenario, installment number month by month, before and after, future and finished, being current by first payment, single installment and flag, zero rate, each purchase's rate, equal purchases, charges excluded, empty card, of that card and user); order and text: 33 to 35; consistency: 36 to 39 (sum equal to `installments`, extreme months, month and zone, rest unchanged); changes in the purchases: 40 to 42 (edit, delete, payments and cash advance); access: 43; function: 44.
- **Layers:** **function** (`calculateInstallmentDetails`): 19 to 31, 33, 34, 36 and 44; **HTTP**: 17 to 23, 25, 26, 28 to 33, 35 to 43.

### Approved criteria that change

Only two, both because of the new top-level key (9 to 10 keys; D8). The affected tests (**the tester adjusts them after approval**, without changing what they verify except the list of keys):

- **CA-RF30-18** (5.3.1), tested in `src/cards/projection-query.integration.spec.ts` with the constant `TOP_LEVEL_KEYS` (today with nine keys): `details` is added. The rows' keys (`MONTH_KEYS`) do not change.
- **CA-RF32-34** (5.3.2), tested in `src/cards/payments-projection.integration.spec.ts` with `TOP_LEVEL_KEYS_WITH_PAYMENTS` (in `test/cards/payments-scenario.ts`): `details` is added.
- **CA-RF32-33** (five keys in each row) and the `projection` criteria of 5.3.1 **do not change** with option A of D1 (with B, the rows' keys change in CA-RF30-18, CA-RF32-33 and CA-RF32-34).
- Decision D6 of 5.3.1 («without `details`») is replaced by D1 to D3 of this package.

### Criteria with «Pending decision»

None uses the mark: each rule without backing in an RF or ADR is a decision above (D1 to D8). They depend on them: D1 (CA-RF31-17, 18, 36, 38), D2 (17, 21), D3 (22 to 25, 36, 37), D4 (33, 34), D5 (the layers, 19 to 34, 36, 44), D6 (35), D7 (30) and D8 (18).

### Values and rules to be confirmed with the promoter's spreadsheet

The spreadsheet is not available; the only contrasted value is $1.254.700 in 12 installments with E.A. 29,21 % → $119.802,13. This package introduces no new financial calculations; what should be confirmed:

1. **Which installment is shown (D3).** That the month's installment number is «queried month − month of the first payment + 1» (the spreadsheet might number from another month).
2. **That each purchase's installment in the detail is the spreadsheet's** (with that purchase's rate), the same as in 5.3.1 (CA-RF30-03 to 06).

---

## Correction of 5.3.2 — A saved payment does not respond with an error (RF-32)

Status: Approved by the developer on 2026-11-28 (option A in all the decisions)

### The failure

`POST /cards/:cardId/payments` saves the payment and then calculates the `comparison`. If that calculation fails, it responds with an error; since the idempotency key of a failed request is released, the retry with the same `Idempotency-Key` registers the payment again.

### Decisions approved by the developer (2026-11-28)

> Approved decision: **D1 — what it responds if the comparison fails.** (A) **Recommended:** `201` with the payment and `comparison: null` (the property is always present). It applies to any failure after saving. (B) Delete the payment and respond with an error: discarded, because if the deletion also fails, the retry duplicates again. Consequence of A: the contract with the frontend changes (`comparison` can be `null`).

> Approved decision: **D2 — the repetition does not recalculate.** With the same key the saved response is returned, with `comparison: null`, even if the failure has already passed (that is how idempotency works today). The comparison is queried with `GET /cards/:cardId/projection?month=` for the payment's month.

> Approved decision: **D3 — logging the failure.** The original error stays in the server log with Nest's `Logger` at `error` level; the response carries nothing of it.

Data: those of package 5.3.2 («Visa» card with the base scenario and the **base payment**).

### CA-RF32-55 — If the comparison fails, the payment is confirmed with `comparison: null`

- **Given** the card «Visa» with the base scenario and a failure in one of the reads that only the comparison needs (once the purchases, another the charges and another the month's payments), with an internal text in the error
- **When** they send the base payment
- **Then** it responds `201` with the payment fields of CA-RF32-01 and `comparison` `null`, without anything of the error text; there is exactly one payment transaction, and the error stays in the log at `error` level

> Decisions D1 and D3.

### CA-RF32-56 — The retry does not duplicate, and the comparison is seen afterwards

- **Given** a base payment sent with `Idempotency-Key` that responded `201` with `comparison` `null`
- **When** the failure disappears, they repeat the same request with the same key and then query `GET /cards/<visa>/projection?month=2026-12`
- **Then** the repetition responds `201` with the same body (same `id`, `comparison` `null`) and `Idempotent-Replayed: true`; there is still a single payment transaction; and the projection carries `paid` 300000 and `difference` `−46270.050165` (6 decimals)

> Decisions D1 and D2.

### CA-RF32-57 — A failure before saving is still an error

- **Given** that the read of the card fails, before saving anything
- **When** they send the base payment with an `Idempotency-Key`, and repeat it when the failure disappears
- **Then** the first responds `500` and leaves no transaction; the second responds `201`, without `Idempotent-Replayed`, and there is a single one

The failure when saving is already covered by CA-RF32-26, which does not change.

### CA-RF32-58 — Swagger documents that `comparison` can be `null`

- **Given** the Swagger document
- **When** `POST /cards/:cardId/payments` and the schema of its `201` response are reviewed
- **Then** `comparison` is still required and is marked `nullable`; and the endpoint's description explains that it arrives `null` if the payment was saved but the comparison could not be calculated, that it must not be registered again and that it is queried with `GET /cards/:cardId/projection?month=`

> Decisions D1 and D2.

### Criteria index of the correction

- **RF-32:** CA-RF32-55 to CA-RF32-58. Total: 4 criteria. CA-RF32-01 to 54 do not change.
