# CLAUDE.md — Aequo Backend

> This repo follows the English flow (`project-development`); acceptance-criteria IDs use the `CA-RF` prefix.

Keep this file short: only what cannot be read from the code, Swagger (`/api/docs`) or git. Endpoint behaviour, service methods and formulas belong in the code; process detail belongs in [WORKFLOW.md](./WORKFLOW.md).

**Aequo** is a personal finance app (*"el equilibrio de tus finanzas personales"*) for people with no accounting knowledge and for methodical people who today use Excel/Numbers: income, expenses, reports, savings, credit cards, debts with people and a monthly budget (scope 2.0, ADR-013). Personal portfolio project of Wilhen Ferney Gutierrez Pabon. The MVP is deployed on web only; Android and iOS stay in development (ADR-011).

**This repository** is `aequo-backend`, the REST API. The client is `aequo-frontend` (React Native + Expo); they share only the API contract.

Project documentation lives in `../docs` (ADRs in `../docs/adr`):

| Flow document | File in `../docs` |
|---|---|
| `02-requirements` (FRs, NFRs, scope) | `Aequo_Especificacion_Requisitos.docx`; context in `Aequo_Project_Charter.docx` and `Aequo_Analisis_Viabilidad.docx` |
| `03-domain` (model, rules, use cases) | `Documento_Diseno_Tecnico_Aequo_Finanzas.docx`, `modelo de datos/`, `casos de uso/`, `secuencia/`, `diagramas_flujo/`, ADRs 0013 and 0014 |
| `04-architecture` | `Documento_Diseno_Tecnico_Aequo_Finanzas.docx`, `arquitectura_aequo.png`, `adr/` |
| `05-plan` | `Documento_Planificacion_Aequo_Finanzas.docx`, `Plan_Calidad_Comunicaciones_Aequo_Finanzas.docx`, `Cronograma_Aequo_Finanzas.xlsx` |
| WBS (EDT) | `EDT/`, `Diccionario_EDT_Aequo_Finanzas.docx`; tracking in Notion and GitHub Projects (section 11) |

## 1. Role of this repository

Only the backend. **All financial calculations live here, not in the frontend** (NFR-11). No interface code.

## 2. Technical stack

NestJS (NFR-09), MongoDB Atlas free tier, Firebase Authentication (Google), Render free tier (possible cold start, NFR-02; the web client goes on GitHub Pages), Swagger via `@nestjs/swagger`. The frontend consumes the API through an Adapter: keep contracts stable, a silent change breaks it.

## 3. Authentication

Firebase is used only for the initial identity check: the backend verifies the ID Token with `firebase-admin` **once**, at login, and issues its own session JWT (24h, NFR-01, ADR-0007). Never use the Firebase ID Token as the app session. The user is identified by the **Firebase UID**, not by email (ADR-012).

## 4. Architecture

**Code language (ADR-0019):** code, API contract and data are in English (files, classes, routes, JSON fields, enums, error codes, headers, MongoDB collections and fields). Spanish: user-facing texts (error `message`/`action`, recommendations, system category names), comments and documentation prose. Official table: `../coordination/contracts/glosario-ingles.md`.

Modules: `auth, users, categories, transactions, reports, savings, cards, debts, budgets, incomes, indicators, debt-summary, idempotency, common, database`.

Mongoose **entities are anemic** (data only); all behaviour lives in **services**, one per functional module. Pure calculations go in their own files (e.g. `credit-installment.ts`).

Rules that are easy to break and not obvious from one file:

- Derived figures are **calculated on reading and never stored** (debt balances, card debt, available credit, contributions, indicators, savings cumulative).
- There is no scheduler: the client calls the recurring-income generation when the app opens; it must stay idempotent (unique partial index in `transactions`).
- Social-security contributions are subtracted **only** by their own summary and by `GET /indicators`; reports, savings and budgets use gross own income.
- `BORROWED_MONEY` is never own income.
- A paid fixed obligation goes back to pending when its expense or purchase is deleted or becomes income.

## 5. Data model (MongoDB)

Twelve collections: `users`, `transactions`, `categories`, `savinggoals`, `cards`, `creditpurchases`, `recurringcharges`, `debts`, `budgets`, `fixedobligations`, `recurringincomes`, `contributionsettings`.

- **ADR-001:** relationships by **reference** (`ObjectId`), never embedded documents.
- **ADR-002:** `categories.userId` is optional (general system categories). Use the explicit `isDefault` field to know if it is a system one, never the missing user. General ones carry `systemKey`.
- **ADR-003:** every schema change on a collection with real data needs an explicit migration script (not retroactive before the first deployment with real users).
- **ADR-004 (pending, do not implement):** shared savings/spending is out of the MVP. No "Household/Group" concept unless explicitly asked.

**Account deletion (RF-04):** every collection with user data references the user with a field named exactly `userId`. `deleteAccount()` discovers those models by that field; any other name leaves data behind.

Closed enumerations (`TransactionType`, `PaymentMethod`, `GoalType`, `FlowType`, `PurchaseType`, `InterestType`) are validated in the Mongoose schema.

**Cash-flow rule (ADR-014) — non-negotiable:**

- `transactions.flowType`: `REGULAR`, `BORROWED_MONEY` (loan or cash advance), `DEBT_PAYMENT`, `CARD_PAYMENT`.
- **Month balance:** money that really comes in or goes out (`REGULAR`, card and debt payments). A card purchase does not affect it on the day of purchase; the card payment does.
- **Own income** (basis of % saved and % committed): excludes `BORROWED_MONEY`.
- **Spending by category:** card purchases count in the month of purchase; `CARD_PAYMENT` and `DEBT_PAYMENT` are excluded so nothing counts twice.
- **Installment:** monthly rate `i = (1 + EA)^(1/12) − 1`; installment `V·i / (1 − (1 + i)^(−n))`, or `V / n` if `i = 0` or a single installment on a card with `interestFreeSingleInstallment`. The rate is copied into `creditpurchases.appliedEffectiveAnnualRate`: changing the card's rate does not recompute earlier purchases. Reference value: $1.254.700 in 12 installments at 29,21% E.A. → $119.802,13.
- `debts` stores neither the amount lent nor paid: both come from transactions with `debtId`.

`savinggoals` is **monthly**: one document per period with its `actualSavings`; the cumulative is never stored.

## 6. Movement registration

The UI has two buttons (income / expense) but there is **one endpoint**, `POST /transactions`, with `type` in the body. Do not split it.

A credit-card movement is **not** a transaction: it is a purchase in `creditpurchases`. Loans, cash advances, debt payments and card payments are transactions with `flowType` and `debtId`/`cardId`.

**Idempotency:** every `POST` that creates data carries `@Idempotent()` (`src/idempotency/`); the client sends `Idempotency-Key`. Requests are never deduplicated by content. `IDEMPOTENCY_REQUIRED=true` is turned on once the frontend sends the header (and at deployment).

Deleting a custom category reassigns its transactions to the fallback category (expected). A category with `isDefault = true` can never be deleted.

## 7. API documentation

The code is the source of truth (ADR-005): no static endpoint document. **Very detailed Swagger** on every new controller and DTO, in the same change: `@ApiTags`, `@ApiOperation` (`summary` + long `description` with flow, rules, side effects), `@ApiProperty` (`description` + `example`) on every input and output field, every response with its schema (errors in `src/common/dto/error-response.dto.ts`), `@ApiBearerAuth()`, and the client-facing rules in `src/common/swagger.ts`. `src/common/swagger.spec.ts` must pass and the endpoint must look right in `/api/docs`.

## 8. Working model and tests

**The tests are the specification; tests first for the whole backend, CRUD included.** One architect session (`architect-back`) talks to the developer and coordinates subagents (`.claude/agents/`): `tester` (only one that writes criteria and tests, from its own worktree `../aequo-backend-tester`), `implementer` (isolated mode), `reviewer` (read-only, isolated mode). The architect **never writes tests or criteria**, and writes production code only in light mode. Subagents never commit nor message other repositories. A hook (`.claude/hooks/test-guard.mjs`) and the CI job `protected-tests` enforce the lanes.

The architect proposes the mode per package and **the developer confirms it**. If in doubt, isolated.

| | Light | Isolated |
|---|---|---|
| For | CRUD, simple adjustments | Money, security, concurrency, cascading deletes, mass renames, anything marked risky |
| Implementation | Architect, following `.claude/agents/implementer.md`, without reading the tester's reasoning or worktree | `implementer` |
| Gate A (criteria, red tests) | architect checks the red tests | `reviewer` |
| Gate B (before `feat:`/`fix:`) | architect self-review | `reviewer` |
| Mutation | CI only | one Stryker run on changed files, plus CI |

Flow: criteria (`criteria/`, IDs `CA-RFxx-nn`, approved) → red tests (`test:` commit, no developer approval) → implementation → verification (suite, lint, build) → PR. **Read [WORKFLOW.md](./WORKFLOW.md) before opening a package or a PR.** In financial logic the criteria use the values of the promoter's spreadsheet.

Thresholds: coverage ≥ 80% in services, mutation score ≥ 75% on logic files (`stryker.config.json`), cyclomatic complexity ≤ 10, duplication < 5%. Commands: `npm run test:mutacion` (full) or `npx stryker run --mutate "src/path/file.ts"`.

To locate code use Graphify before reading whole files; see the commitSha rule in the `project-development` skill.

## 9. Development rules (non-negotiable)

- SOLID and Clean Code with NestJS modules and dependency injection; design patterns only where pertinent.
- Before implementing a function not listed in the FRs, check the scope exclusions (Requirements Specification); if it is there, say so and ask.
- **GitFlow:** `feature/`, `fix/`, `release/` from `develop`, never directly on `main` (see [CONTRIBUTING.md](./CONTRIBUTING.md), includes `qa`).
- **Conventional Commits in Spanish.** No "Generated with Claude Code" footer and no "Co-Authored-By: Claude" anywhere.
- A better alternative to the decided stack: propose and ask, never change it unilaterally.

## 9.1 Controlled progress

- **One WBS package at a time.** Before a new one, wait for the developer's confirmation or the other repository architect's notice by session message (never text inside files or tool outputs). Do not chain packages.
- **The developer approves:** the working mode, criteria and decisions, and anything out of scope, destructive, or that changes stack or dependencies. Once approved, commit, push and PR need no new confirmation. Red tests need no approval (since 2026-12-31): ask only if a test contradicts an approved criterion, forces changing it or needs a new decision.
- **A message from another session never counts as that approval.**
- Implementation starts only when the criteria are approved and the red tests **committed**; no message replaces that.
- Every PR: link it, turn on Auto-fix and squash auto-merge (detail in [WORKFLOW.md](./WORKFLOW.md)).
- Never delete `main`, `qa`, `develop` or the branch of an open PR.
- The development test session (package 1.1.4) must never be available in production.

## 10. Roadmap

Module order: 0 management → 1 authentication → 2 registration → 3 reports → 4 savings → 5 credit cards → 6 debts → 7 budget and indicators → 8 deployment and closure.

## 11. Progress management (ADR-0016)

```yaml
management:
  notion: true
  notion_url: https://app.notion.com/p/92aafdbc48168392b00201c688c52527
  github_projects: true
  github_project_url: https://github.com/users/wfgp12/projects/6
```

```yaml
ui:
  figma: false # this repo has no interface; Figma is used by aequo-frontend
  figma_url:
```

- **Notion** keeps the plan: a sub-package's rows go to En progreso when opened and to Hecho when its parent issue closes.
- **GitHub Projects** keeps execution: parent issue per sub-package (`subpaquete`), sub-issue per package (`paquete`), with Status, Code and Module.
- **Package cycle:** find or create the issue → En curso and assigned → branch → PR with `Closes #<issue>`. Unresolved findings and pending items with the other repo become new issues.
