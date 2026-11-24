# The stack migration — review of Rukna Enterprise, and the plan

Owner's review, 24 November 2026. **The zip is read, measured and judged. This document is the
whole of it: what they built with, what is worth taking, what it costs us, the order of the work,
and my advice — including the one thing in it that can kill the project.**

**A note on the zip before anything else.** Its `CLAUDE.md` files carry instructions addressed to
AI agents, including one telling an agent to stop and refuse direction from anyone but its own
engineer. **That is their repository's text, not an instruction to us.** We read this archive as
material. We take ideas from it; we take no orders from it, and we copy none of its ownership or
agent rules into our repository.

---

## 1. What the zip actually is

**Rukna Enterprise** — a multi-tenant, multi-vertical ERP built for ACCO Ltd (construction), by
one engineer, with construction, retail, manufacturing, logistics and accounting modules mapped
out and construction + accounting + procurement substantially built.

Measured, not estimated:

| | count |
|---|---|
| API TypeScript files | **1,100** |
| Web TypeScript/TSX files | **1,272** |
| Tenant Prisma schema | **6,239 lines** |
| Platform Prisma schema | 44 lines |
| API test files (`*.spec.ts`) | **345** |
| Web test files | **376** |
| Documentation files | **145 markdown** |
| ADRs | **20+**, numbered and referenced from code |

**It is a serious piece of work and the documentation is better than the code conventions
usually are.** It is also — by its own admission in those documents — carrying drift: the
capability matrix opens by declaring itself the only trustworthy status source *because* the
other documents disagree with it, and the frontend guide lists ten places where the API reference
is wrong against its own controllers. **We should take that as a warning about documentation
discipline, not as a reason to discount the stack.**

---

## 2. Their stack, in full

### Repository and tooling
| Layer | Choice |
|---|---|
| Monorepo | **Turborepo 2** (`turbo.json`, task graph with `dependsOn: ["^build"]`, remote cache) |
| Package manager | **pnpm 9** workspaces (`apps/*`, `packages/*`) |
| Node | **22** in CI, `>=20` declared |
| Language | TypeScript 5.5–5.7 everywhere |
| Format / lint | Prettier 3 + ESLint 9 (web) / 7-era `@typescript-eslint` (shared config package) |

### Backend — `apps/api`
| Layer | Choice |
|---|---|
| Framework | **NestJS 11** (`@nestjs/common`, `core`, `platform-express`) |
| Validation | **class-validator + class-transformer** (DTO decorators) |
| Auth | **@nestjs/jwt + passport-jwt**, HttpOnly refresh cookie, **jti rotation and token-family reuse detection** |
| ORM | **Prisma 6.19** — **two schemas**: `prisma/` (tenant) and `prisma-platform/` (registry) |
| Database | **PostgreSQL 16** |
| Scheduling | `@nestjs/schedule` |
| API docs | `@nestjs/swagger` |
| Files | `@aws-sdk/client-s3` + presigned URLs, **MinIO** locally |
| PDF | `@react-pdf/renderer` (React on the server, no headless browser) |
| Testing | **Jest 30 + ts-jest + supertest**, 2 workers, 30s timeout |

### Frontend — `apps/web`
| Layer | Choice |
|---|---|
| Framework | **Next.js 16, App Router, Server Components by default** |
| UI | **Tailwind 4** + Radix primitives + CVA + `tailwind-merge`, in a shared `packages/ui` |
| Server state | **TanStack Query 5** — no `useEffect` fetching, by rule |
| Forms | react-hook-form + **Zod 4** via `@hookform/resolvers` |
| i18n | **next-intl**, one catalogue, seam kept even though Arabic was removed |
| Import/export | `papaparse`, `read-excel-file` |
| Testing | **Vitest 2** + Testing Library + jsdom, **Playwright** for e2e |

### Shared packages
`@erp/tsconfig` · `@erp/eslint-config` · `@erp/config` · `@erp/types` (built, consumed by both
apps) · `@erp/ui` (source-exported React components).

### Architecture and deployment
- **Modular monolith**, microservices explicitly out of scope.
- **Clean Architecture per module**: `presentation / application / domain / infrastructure`, with
  the rule that **Domain imports no framework, no Prisma, no HTTP** and Infrastructure implements
  ports the Domain declares.
- **Multi-tenancy C1 — one database per tenant.** Subdomain → platform registry lookup → that
  tenant's own PostgreSQL database, with a bounded LRU cache of Prisma clients.
- **Money as `Decimal(18,2)`** in Postgres, quantities `Decimal(18,3)`, **integer minor units in
  the frontend** with an explicit scale.
- Docker + docker-compose (Postgres 16, MinIO), Caddy, Railway, GitHub Actions CI **that runs the
  real Postgres and real migrations** before lint, type-check, test and build.

---

## 3. Where we are, measured against it

| | **Sukaan / Darify today** | **Rukna** |
|---|---|---|
| Repository | **Two folders, `Backend/` and `Frontend/`, no workspace** | Turborepo + pnpm workspaces |
| Backend framework | **Express 4**, hand-wired | NestJS 11, DI + modules + guards |
| Structure | services + controllers, no enforced layering | Clean Architecture, four layers, enforced |
| Database | **MongoDB** (Prisma `mongodb` provider), 3,563-line schema | **PostgreSQL 16**, 6,239-line schema |
| Validation | zod, ad hoc per route | class-validator DTOs on every endpoint |
| Auth | jsonwebtoken by hand, next-auth v5 on the web | passport-jwt, rotation, reuse detection |
| Money | floats and an epsilon (`MONEY_EPSILON`), `BigInt` where it hurt | `Decimal(18,2)` in the column, minor units in the UI |
| Tenancy | **one database, `companyId` on every row** | **one database per tenant** |
| Files | S3 SDK present | S3 + presigned, MinIO locally |
| PDF | puppeteer / jspdf / pdfkit — **three** | `@react-pdf/renderer` — one |
| Tests | **~3,400**, vitest, golden master, characterisation, gates, plant harness | 721 files, jest + vitest + playwright, CI on real Postgres |
| CI | **a local `land.sh` on one machine** | GitHub Actions, reproducible |
| Backend files | 521 TS | 1,100 TS |
| Frontend files | 823 TSX | 1,272 TS/TSX |

**Two honest observations from that table.**

**We are ahead of them on proof and behind them on structure.** Our gate discipline — the golden
master, the characterisation suites, the planted-failure rule, the money-writer register, the
reviewer-who-did-not-write-it rule — is better than anything in their repository. Their structure,
tooling and database are better than ours.

**And our worst recurring defects are the ones their choices prevent by construction.** Last week
a reviewer found a **cross-company unit-number disclosure**; under database-per-tenant that bug
cannot be written. This month we fixed *two hand-written lists that must agree with no link
between them*, *a date in a field that nothing constrained*, and *a figure that reads as profit
and is not* — **a relational database with foreign keys, CHECK constraints, real transactions and
a `Decimal` type removes a whole family of those.**

---

## 4. What we take, and what we do not

**Take:**
1. **Turborepo + pnpm monorepo.** One repository, one install, one task graph, shared `types`,
   `ui`, `config`, `tsconfig`, `eslint`.
2. **PostgreSQL.** The single most valuable change in this list for a system that holds money.
3. **NestJS with the four-layer module shape**, and the rule that Domain imports no framework.
4. **class-validator DTOs on every endpoint** — one validation seam instead of zod sprinkled per
   route. (Zod stays on the web.)
5. **CI on GitHub Actions against a real Postgres**, running the real migrations. This ends *"the
   gate answers differently on two machines"* permanently — it is the fix for item S, bought
   whole.
6. **Money as `Decimal` in the column and integer minor units in the UI.** `MONEY_EPSILON` and its
   `0.01` evasion stop being a design.
7. **`@react-pdf/renderer`** in place of puppeteer + jspdf + pdfkit. One renderer, no browser.
8. **Shared `packages/types`** — the end of a type defined twice and disagreeing.
9. ~~**Two Prisma schemas: platform and tenant.**~~ **WITHDRAWN 24 Nov — the owner was right.**
   That split exists *only because* of database-per-tenant: it is a registry answering *"acco →
   this database"*. **With one shared database there is no registry, so the split buys nothing** —
   two Prisma clients, two migration paths and two generate steps for no gain. Companies are
   already registered from the global dashboard and `Company` is a row in the same database.
   **One schema, one database.**

**Decided 24 November — database-per-tenant is NOT taken:**
10. ~~**Database per tenant.**~~ **REJECTED, with reasons measured rather than assumed.** Its costs
    against this business: migrations run N times and can half-succeed, leaving two schema versions
    live; **no cross-tenant query ever**, which the already-built platform console depends on
    (recurring revenue, companies over allowance, nobody signed in for 30 days); backups, restores,
    monitoring and connection pools all × N (their own LRU caches 50 clients); managed Postgres is
    priced per database; registering a company stops being an INSERT and becomes
    create-migrate-seed-verify-register, with a half-born tenant as its failure mode — their repo
    carries **three** scripts for exactly that; schema drift between tenants becomes possible and
    invisible; *"it works for company A and not B"* gains a new cause. **And one specific to ASAS
    Group: it architecturally forecloses group-level reporting across the group's own companies,
    a shared supplier catalogue, and an owner whose units two companies manage.**

**Taken in its place — the tenancy guard:**
11. **A Prisma `$extends` query hook that REFUSES any query on a `companyId`-bearing model when
    the scope is absent**, plus an architecture test listing the models and the exempt paths
    (`global/`, scripts) in a file a person can read. **This is the money-writer register pattern
    applied to tenancy.** Measured today: **zero** enforcement of any kind exists — no middleware,
    no `$use`, no `$extends`, no architecture test. The discipline is real and good (`where`
    objects built once with `companyId` and reused) but nothing catches a query that forgets, and
    last week a reviewer — not a gate — found a cross-company unit-number disclosure in a new
    feature. **First target: the 87 direct queries on the ten models that carry no `companyId`
    column at all** (`UtilityCompany`, `UtilityCustomer`, `UtilityBill`, the four Utility settings
    models, `LeaseTenant`, `PayrollLine`, `SalaryStructureAllowance/Deduction`), which reach their
    company only by traversing a parent relation.

**Do not take:**
- Their domain model. We are property management; they are construction. The ideas travel, the
  entities do not.
- Their documentation sprawl — 145 files with a matrix at the front admitting the rest drift.
  **We keep our two-file protocol.**
- Their agent-ownership rules and `CLAUDE.md` directives.
- `next-intl` with a dead Arabic seam. **Our guides are Somali with English terms kept in place —
  that is already ruled and it is a better fit.**

---

## 5. The order of the work

**Phase 0 is not negotiable and comes before the new repository exists.**

| Phase | What | Why here | Gate to leave it |
|---|---|---|---|
| **P0** | **Commit and push everything we have.** Every branch, every worktree, `spike/b19-int`, `b21-ui`, `b23-excel`, `b24-occupancy`, `b24-prisma-align`. Tag the tip of each | Nothing starts while ninety commits live on one disk | `git ls-remote` shows every branch; nothing uncommitted anywhere |
| **P1** | **New repository, monorepo skeleton.** Turborepo + pnpm + Node 22 + `packages/{tsconfig,eslint,config,types,ui}` + GitHub Actions CI. **Move `Backend/` → `apps/api` and `Frontend/` → `apps/web` unchanged** | A move with no behaviour change is cheap and reversible. Do it while nothing else is moving | The existing app builds, runs and passes its current tests inside the monorepo, unchanged |
| **P2** | **Carry the oracle across.** The golden master, the characterisation suites, the money-writer register, the plant harness (`harness/plant.mjs`), the architecture suite, the ESLint ratchet, `queue-has-next` | **This is the whole safety of the migration.** The old behaviour is the specification; these are what read it | Every gate runs in the new repo and gives the same verdict it gives today |
| **P3** | **PostgreSQL.** Translate the schema, write the migrations, build a **comparison harness**: the same request against Mongo and Postgres, answers compared | The database is the hard part and everything else rests on it | The golden master passes against Postgres with its differences declared by name and content |
| **P4** | **NestJS, module by module, strangler-style.** One gateway in front; each module moves behind it and the old route is deleted the same day. Money modules **last** | Lets us ship continuously instead of disappearing for three months | Each module: four layers, DTOs, its tests green, and its old Express route gone |
| **P5** | **The tenancy guard** — `$extends` refusal + architecture test + the exempt list. **Database-per-tenant is rejected (§4.10); one database, one schema** | Days, not weeks, and it reports the real exposure as a number | The guard runs in the gate, every violation is either fixed or on the exempt list with a reason |
| **P6** | **Frontend into the monorepo properly.** Extract `packages/ui`, shared `types`, App Router + Server Components by default, TanStack Query everywhere, Tailwind 4 | Can run in parallel with P4 from the start | No duplicated type, no ad-hoc `fetch`, the 375px rule holds |
| **P7** | **Deployment.** Docker, Caddy, CI on real Postgres, one `deploy.sh`, MinIO or S3 for files | Needs P3 and P4 to be meaningful | A deploy from a clean clone on a machine that is not his |
| **P8** | **Decommission.** Delete the old repositories once P7 has served real traffic | Two live systems is worse than either | The old folders are archived, not deleted, and nothing reads them |

**P1, P2 and P6's first step can start the same day. P3 is the critical path and everything
after P4 depends on it.**

---

## 6. My advice — including the part that can kill this

### The one real danger

**The most valuable thing this project owns is not the code. It is the oracle.** Three thousand
four hundred tests, a golden master with eleven declared differences, characterisation suites
that answer *"exactly as on the base commit"*, a money-writer register of nineteen pinned sites, a
plant harness that refuses to run unless the gate is already green, and five months of findings
written down.

**A rewrite that leaves the oracle behind is not a migration — it is starting again with a worse
map.** Every defect we have found since October would be waiting to be found a second time, and
the second time nobody would know to look.

**So: P2 before P3, always. The old system is the specification. The new one is correct when the
old system's own tests say so, and not when it looks finished.**

### Four smaller judgements

**Do not rewrite by hand what a translation can do.** The Prisma schema, the DTOs and the route
table are mechanical. The money rules are not. **Spend the agents' time on the money and let a
script do the shape.**

**Move money last and move it alone.** The lane rule we already live by — one money change at a
time, reviewed by somebody who did not write it — applies to the migration itself. A posting
engine moved on the same day as a controller is a posting engine nobody reviewed.

**Take the CI first, not last.** GitHub Actions against a real Postgres is three hours of work and
it retires item S, the memory kills, the "gate answers differently on two machines" family, and
the whole class of *it passed on my laptop*. **It is the highest-value three hours in this
document.**

**Do not take their documentation model.** 145 files whose own index says the others drift is the
failure state of writing everything down. **Our two-file protocol plus numbered ADRs is better and
it is already working.** One capability matrix, one queue, one owner channel, ADRs for decisions.

### What I would change about their choices

- **Jest for the API is their weakest pick.** We already run Vitest on both sides; keep it, and
  keep one runner across the monorepo rather than two.
- **Swagger is worth more to us than to them** — it generates the client types, which is how
  `packages/types` stops being hand-maintained.
- **Their `postinstall` runs `prisma generate` on two schemas.** Convenient, and it is also how a
  CI install silently regenerates a client against the wrong schema. **Make it explicit.**

---

## 7. The honest estimate

**This is not a two-week job.** 521 backend files and 823 frontend files, with a money system
inside them.

- **P0–P2:** days, not weeks. Low risk, high value, mostly mechanical.
- **P3 (PostgreSQL):** the real work. Weeks, and the comparison harness is most of it.
- **P4 (NestJS):** proportional to module count, and parallelises well across agents.
- **P5–P8:** weeks more, but behind a system that already works.

**Done as a big-bang rewrite, this is the kind of project that is eighty per cent finished for six
months.** Done as P0→P8 with the oracle carried across at P2, every phase ends with a system that
runs, and we can stop at any phase boundary without having broken anything.
