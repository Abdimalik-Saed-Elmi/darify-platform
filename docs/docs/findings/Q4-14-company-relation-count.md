# Q4-14: Company-relation count against the R5-0 threshold

**Date:** 2026-11-06 (brief 6, overnight run). Read-only count; no code was changed.
**Rules applied:** `docs/questions/PHASE-0-questions-round-5.md` R5-0. The text was committed in `d27972e`; the only later change (`932a8c9`) is to the timestamp lines, so the threshold and rules are as pre-registered.
**Threshold:** flip if **R ≤ 12 and Q + 2·W ≤ 60**; port if R > 12 or Q + 2·W > 60; exactly at the threshold, flip.

## Result

| | Count |
|---|---|
| **R** | **6** |
| **Q** | **8** |
| **W** | **14** (reading the relation field, which the R5-0 example and rationale support; see edge case E1) |
| **Q + 2·W** | **8 + 28 = 36** |

**36 ≤ 60 and R = 6 ≤ 12, so the branch selected is "flip".**

One edge case changes the branch. If W also counts every downstream use of the related rows (`b.name`, `doc.url` and so on, read through local variables), W = 37 and Q + 2·W = 82, which selects **port**. The flip holds while W ≤ 26. Both readings are set out under E1. The rule text, its example, its two cost sentences and the brief's own method all support the relation-field reading, so **flip** is the result reported.

---

## Inputs

- **Core models.** The register lives in `src/architecture/area-register.ts`. `areas.ts`, named in R5-0, holds only the area list and the read rules. Its `core` entries on `spike/architecture-test` `dfd3459` are Building, Unit, UnitType, Facility, Ownership and Document. R5-0 adds Property, Address, Person and UnitEvent, for **10 core models**.
- **Schemas parsed** (a script reads every `model` block and finds fields of type `Company`/`Company?` and the `Company` lists that point at core models):
  - baseline `archtest/prisma/schema.prisma` (`dfd3459`; its `prisma/`, `src/` and `scripts/` are identical to `bb33179` outside `src/architecture`);
  - `spike/p0-step3-property-r4` and `spike/p0-step4-address-r4` (`5f4fd17`; the `steps34` worktree HEAD, clean). Note that the worktree is on branch `spike/p0-step4-address`, which points at the same commit;
  - `spike/p0-step5-person`, `spike/p0-step6-ownership` and `spike/p0-step7-unit-history` (`9696ac6`; the `steps57` worktree, clean).
- **Q source:** `C:\dev\sukaan-wt\archtest\src` and `scripts`, excluding `src/architecture`, which is the test added on top of `bb33179`.
- **W source:** `C:\dev\sukaan property\Frontend` (sukaan-web `main`, `09a6374`, clean working tree, tracked files only, so `node_modules` and `.next` are excluded). Also the workspace outside the API repo, and `C:\dev\sukaan-wt\live-web` for comparison only.

## R: core models declaring a Company relation

| Core model | Declares a relation to Company? | Field | Back-relation on Company |
|---|---|---|---|
| Building | yes | `company Company @relation("CompanyBuildings", …)` | `buildings Building[] @relation("CompanyBuildings")` |
| Unit | yes | `company` | `units Unit[]` |
| UnitType | yes | `company` | `unitTypes UnitType[]` |
| Facility | yes | `company` | `facilities Facility[]` |
| Ownership | yes | `company` | `ownerships Ownership[]` |
| Document | yes | `company` | `documents Document[]` |
| Property (step 3) | **no**: `companyId String @db.ObjectId`, no `@relation` | n/a | none |
| Address (step 4) | **no**: `companyId String @db.ObjectId`, no `@relation` | n/a | none |
| Person (step 5) | **no**: `companyId String @db.ObjectId` (plus `isCompanySelf Boolean`), no `@relation` | n/a | none |
| UnitEvent (step 7) | **no**: `companyId String @db.ObjectId`, no `@relation` | n/a | none |

**R = 6.** The earlier agents' claim checks out: the four new core models store a plain ObjectId with no relation, and `Company` gained no new list on any step branch. Every step branch leaves the six baseline relations unchanged.

## Q: API traversal sites

**Method.** A TypeScript-AST walker (`typescript` from `archtest/node_modules`) finds every call `<any receiver>.<delegate>.<method>(…)`, 2,074 of them. Here `<delegate>` is a Prisma model delegate and `<method>` is a Prisma query or write method. That covers `prisma.x`, `tx.x` in `$transaction`, `db.x` and so on. The walker then follows the argument object with a model context. Operator keys (`where`, `include`, `select`, `_count`, `data`, `orderBy`, `AND/OR/NOT`, `some/every/none/is/isNot`, `connect/create/update/upsert/…`) keep the context. A relation key moves the context to the target model, so nested includes from other models that reach a core model and then its `company` are found and counted at the call site. Scalar fields are not followed. Identifiers, shorthand properties, spreads, `as`/`satisfies`, conditionals and arrays resolve to same-file variable initialisers. A site is any call whose arguments use a core model's `company` field, or one of the six Company back-relation lists.

**Cross-check, not grep alone.** Every object key named `company`, `buildings`, `units`, `documents`, `ownerships`, `facilities` or `unitTypes` in `src/` and `scripts/` was listed from the AST (114 keys). Each was assigned to the Prisma call it sits in, or marked as being in none. Every key inside a call that is not a hit is on a non-core context: `User.company`, `PlatformPayment.company`, `Invoice.company`, `Building.units`, `Unit.ownerships`, `User.ownerships` and so on. Every key outside any call is either a response or literal object (`res.json({ company: … })`, email variables, seed config) or a select/where constant on a non-Company model, such as `User.ownerships` in `OwnerController`, `Unit.documents` in `UnitCompanyController` and `Unit.ownerships` in `manager-scope.ts`. So no `company` key, and no core back-relation key, can reach a traversal through a variable or import that the walker missed. There are no `aggregateRaw`/`findRaw`/`$lookup` calls. The only `$runCommandRaw` (`src/prisma/purge-company-data.ts:76`) deletes `RentPayment` with no join.

| # | Site (file:line of the Prisma call) | Model called | Relation(s) traversed | How |
|---|---|---|---|---|
| 1 | `src/controller/global/billing/MembershipController.ts:29` | Company | Company.buildings, Company.units | `select: { _count: { select: { buildings: { where }, units: { where } } } }` |
| 2 | `src/controller/global/company/CompanyController.ts:244` | Document (`tx.document.create`, in `$transaction`) | Document.company | `data: { company: { connect: { id } } }` |
| 3 | `src/controller/global/company/CompanyController.ts:416` | Company | Company.buildings (→ `units` nested), Company.documents, Company.units | `include` with `where`/`select` |
| 4 | `src/controller/global/company/CompanyController.ts:449` | Company | Company.buildings (→ `units`), Company.documents, Company.units | `include` |
| 5 | `src/controller/global/company/CompanyController.ts:620` | Company | Company.buildings, Company.units, Company.documents | `include` |
| 6 | `src/controller/global/company/CompanyController.ts:665` | Company | Company.buildings (→ staffAssignments, units) | `include` |
| 7 | `src/controller/global/reports/ReportsController.ts:12` | Company | Company.buildings, Company.units | `include` with `where`/`select` |
| 8 | `src/controller/global/reports/ReportsController.ts:94` | Company | Company.buildings | `include` with `where`/`select` |

**Q = 8.** No core-side `include: { company }`, `select: { company }`, `where: { company: … }` or `orderBy: { company }` exists anywhere. Core code filters by the scalar `companyId`. All eight sites are in `src/controller/global/` (the super-admin, platform-side controllers). Seven read Company's back-lists; one write connects `Document.company`.

**Sensitivity.** The same walker on the step branch tips also finds 8 sites: the same calls, with line shifts in `steps34`.

## W: sites outside the API that read traversal-shaped data

**Endpoints whose response carries a traversal shape** (base `/api/v1/global`):

| Q site | Endpoint | Shape in the response | Web caller |
|---|---|---|---|
| 1 | `GET /companies/billing` | `data[]._count.{buildings,units}`, `buildingCount`, `unitCount` | **none** in sukaan-web |
| 2 | `POST /company/setup` | none: `company` is the plain `tx.company.create` result, no core list | `new/page.tsx:413` reads no core list |
| 3 | `GET /company/get` | `data[].buildings[].units[]`, `data[].documents[]`, `data[].units[]` | `_components/List.tsx:13` (rows rendered by `_components/Column.tsx`) |
| 4 | `GET /company/get-by-id/:id` | `data.buildings[].units[]`, `data.documents[]`, `data.units[]` | `(pages)/[id]/page.tsx:243`; `(pages)/[id]/edit/page.tsx:156` reads none of these fields |
| 5 | `GET /company/report/:id` | only derived counts (`totalBuildings`, `totalUnits`, `totalDocuments`) | **none** |
| 6 | `GET /company/branches/:id` | `data.buildings`/`branches` built from `company.buildings` | **none** |
| 7, 8 | none: `getCompaniesReport` and `getPerformanceReport` are **not routed** (no route imports `ReportsController`) | n/a | The web calls `/reports/companies` and `/reports/performance`, but `reportsRoutes.ts`, which answers 501, is not mounted either, so the web gets a 404 and reads nothing |

Paths below are relative to `Frontend/app/dashboard/global/(pages)/companies/`.

**W sites (each line that reads a Company→core relation field from one of these responses):**

| # | Site | Endpoint | Field read |
|---|---|---|---|
| 1 | `_components/List.tsx:25` | `GET /company/get` | `c.units` (`.length`) |
| 2 | `_components/List.tsx:26` | `GET /company/get` | `c.buildings`, and `b.units` within it |
| 3 | `_components/List.tsx:30` | `GET /company/get` | `c.buildings?.length` (after `c.branches`, which is never in the response) |
| 4 | `_components/Column.tsx:209` | `GET /company/get` | `company.buildings?.length` |
| 5 | `_components/Column.tsx:226` | `GET /company/get` | `company.units?.length` |
| 6 | `_components/Column.tsx:227` | `GET /company/get` | `company.buildings`, and `b.units` within it |
| 7 | `(pages)/[id]/page.tsx:110` | `GET /company/get-by-id/:id` | `company.buildings` (`isArray`, `.length`) |
| 8 | `(pages)/[id]/page.tsx:115` | `GET /company/get-by-id/:id` | `company.units` |
| 9 | `(pages)/[id]/page.tsx:116` | `GET /company/get-by-id/:id` | `company.buildings` (`isArray`) |
| 10 | `(pages)/[id]/page.tsx:117` | `GET /company/get-by-id/:id` | `company.buildings.reduce` |
| 11 | `(pages)/[id]/page.tsx:124` | `GET /company/get-by-id/:id` | `company.buildings` (`isArray`, `.length`) |
| 12 | `(pages)/[id]/page.tsx:125` | `GET /company/get-by-id/:id` | `company.buildings` (returned to the page) |
| 13 | `(pages)/[id]/page.tsx:290` | `GET /company/get-by-id/:id` | `company.documents?.length` |
| 14 | `(pages)/[id]/page.tsx:292` | `GET /company/get-by-id/:id` | `company.documents` |

**W = 14** under this reading.

**Outside sukaan-web.** The docs repo (`C:\dev\sukaan property` outside `Backend/` and `Frontend/`) holds only Markdown and PDFs, no scripts. Frontend's `scripts/` (deploy, PWA icons, toast migration) and its Next `app/api/*` routes (auth, notifications, proxy-image, ticket PDF) read no core list from Company. They read `user.company` (User→Company, which is not a core relation). sukaan-web has no Prisma, MongoDB or Mongoose dependency. No web code reads `.company` from any core record (`unit.company`, `building.company`, …), which matches Q: the API never returns that shape. `Backend/copyData.js` touches the DB but is in the API repo, so it is outside W, and it does generic collection copies with no relation traversal.

**live-web.** `C:\dev\sukaan-wt\live-web` is `fr-skyproperty` at `79e1274`. The five relevant files (`List.tsx`, `Column.tsx`, `[id]/page.tsx`, `[id]/edit/page.tsx`, `DocumentsSlider.tsx`) are identical to sukaan-web `main` apart from CRLF line endings, and the endpoint callers are the same. It does not change W.

---

## Edge cases

**E1. What counts as a W "location": this is the one that can change the branch.**
- **(a) Relation-field reading.** A site is a line that reads a Company→core relation field (`.buildings`, `.units`, `.documents`; `_count.*` has no caller) from the response. **W = 14 → Q + 2·W = 36 → flip.**
- **(b) Taint reading, same files.** Add every line that reads the rows those fields carried, through local variables. That is `[id]/page.tsx` lines 118, 302, 303, 304, 451, 455, 458, 460, 469, 472, 475, 482, 487, 501, 524, 525, 530, 535, 538, 539, 543, 545 and 691: `b.units`, `b.name`, `b.city/country`, `b.isActive`, sorting, mapping and showing `doc.*`, and passing `sortedDocs` on, for +23. **W = 37 → 82 → port.**
- **(c) Taint across components.** Add `_components/DocumentsSlider.tsx` (lines 36, 38, 43, 45, 53, 54, 63, 64, 75, 81, 87, 109, 110, 139, 161, 169, 171, 172, 173, 183, 189, 233, 242, 249 and 266), for +25. This is a shared component that admin building, lease, tenant and unit views also feed from other endpoints. **W = 62 → 132 → port.**
- **Which reading the rule supports.** R5-0's definition says "read data shaped by such a traversal", which on its own could stretch to (b). Three things in the text tie a site to the read of the relation field:
  - its only example, `unit.company.name`, is one location that crosses the relation;
  - its cost sentence says "each one needs the shim to rebuild it";
  - its weighting reason says "each one is a frozen response the shim must rebuild and test".

  The shim rebuilds the relation field, and downstream reads of the rows don't add rebuild work. The brief's own method ("find web code that reads `.company` (or a renamed field) from those responses … the field read") is (a). **The text supports (a), so the result is flip.** Under (b) or (c) it would be port. Nothing pre-registered says the count should follow variables.
- **Smaller variants of (a)**, for completeness, all select flip:
  - counting line 118 (`b.units` on its own line): 15 → 38;
  - also counting the type declarations that name the fields (`Column.tsx:48–50`, `[id]/page.tsx:81–83`): 21 → 50;
  - counting one site per reading function or expression: 9 → 26;
  - counting one site per (endpoint, relation field) shape: 5 or 6 → about 20.

**E2. Dead API code in Q.** `ReportsController.ts:12` and `:94` are not routed anywhere. R5-0 counts source locations in `src/` with no reachability condition, so they are counted (Q = 8). Excluding them gives Q = 6 and 6 + 28 = 34, still flip.

**E3. Company-side traversals.** All seven read-side sites start from `prisma.company`, which is platform code reading Company's lists of core rows. R5-0 explicitly counts the back-relation side. Under a flip, those lists disappear (core holds an opaque `companyId`), so these are the queries to rewrite. They count.

**E4. Nested relations under a Company include.** `Company.buildings → Building.units`, and `staffAssignments` at site 6, are counted once, at the call site, as R5-0 says.

**E5. Writes.** Site 2 (`tx.document.create` with `company: { connect }` in a `$transaction`) is a nested `data` connect, which R5-0 lists. It counts. Other core creates set the scalar `companyId` and do not count.

**E6. `_count`.** Site 1 traverses only through `_count.select.{buildings,units}`. R5-0 lists `_count`, so it counts. Its endpoint has no web caller, so W = 0 for it.

**E7. Responses that carry the shape but whose reader ignores it.** `[id]/edit/page.tsx` fetches `get-by-id` and never reads `buildings`, `units` or `documents`, so it adds 0 to W. `/company/report/:id` returns only numbers derived from the traversal (`totalUnits`, …) and has no web caller, so it adds 0 either way.

**E8. `branches` fallbacks.** The web reads `company.branches` first (`List.tsx:30`, `Column.tsx:209`, `[id]/page.tsx:109,127`). Neither `get` nor `get-by-id` returns `branches`, so those reads are always undefined and fall through to `.buildings`. The lines that also read `.buildings` are counted; lines 109 and 127, which read only `branches`, are not.

**E9. Aviation remnants.** `prisma.ticket` and `prisma.ticketPayment` in `SystemFeePaymentController` name models absent from the schema, and their `company` keys hang off `flight`, which is not core. They are not counted.

**E10. Register file name.** R5-0 points at `areas.ts`, but the model-to-area register is `area-register.ts` in the same directory and commit. That register was used.

## What could not be determined

- **Runtime-only shapes.** The count is static. A response assembled dynamically (computed keys, cross-file helpers returning include objects) would escape the walker. The AST key cross-check found no such case for these relation names, but runtime reflection was not tested.
- **Consumers outside the workspace.** Anything outside `C:\dev`, such as mobile apps, external integrations, or BI tools reading MongoDB, is unknown. None is referenced in the workspace.
- **The other web worktrees** (`tier1-web`, `tier2-web`) were not examined. The brief named only `live-web`.
- **Whether the web's `/reports/companies` and `/reports/performance` calls are meant to be revived** against the dead `ReportsController`. If they were wired up, sites 7 and 8 would gain web readers, which this count does not include.

---

## Ledger verification (brief 6)

**By:** the ledger agent, 2026-11-06, finished at 22:41 EAT. This was a read-only check. No code was changed, no database was touched, and the count's walker was not reused.

### Pre-registration check

`git show d27972e` (22:11:30) contains R5-0 with the same R, Q and W definitions, the same threshold and the same "Why 60". Between `d27972e` and the working copy, only the two timestamp lines changed (`932a8c9`). R5-0's rules stand as pre-registered. Two points to note:
- The original text said "Written at 22:15", but the commit is at 22:11:30. That was corrected in `932a8c9`, and the correction has no effect on the rules.
- **The count's E1 cites "the brief's own method" ("find web code that reads `.company` (or a renamed field) from those responses … the field read"). That text appears in no committed document.** It is not in `BRIEF-6.md` at `d27972e` (section B says only "Anything outside the API repo that depends on those relations being declared — Prisma includes in the web app especially"), and `git log -S` finds it only in the finding itself (`0552662`). It must have come from the orchestrator's dispatch to the counting agent. Nothing shows it was written before the count, and its author also wrote the threshold. **I give it no weight.** The verdict below does not depend on it.

### R (recounted from the schema and the register)

I parsed `model` blocks with awk and recorded each field typed `Company`/`Company?`, on `archtest` (`dfd3459`), `steps34` (`5f4fd17`) and `steps57` (`9696ac6`). The register (`src/architecture/area-register.ts:36-41`) has six `core` entries, plus the four new models R5-0 names.
- **Six core models declare the relation:** Building, Unit, UnitType, Facility, Ownership and Document. Company's matching lists are `buildings`, `units`, `unitTypes`, `facilities`, `ownerships` and `documents`.
- **Four do not:** Property, Address (steps34), Person and UnitEvent (steps57) each store a bare `companyId String @db.ObjectId`. Company gains no list on any step branch.

**R = 6. This agrees with the original count.**

### Q (recounted by a different method)

**Method.** I did not use an AST. I combined two independent sweeps, each run on archtest, steps34 and steps57:

- **Company side.** A paren-balancing extractor read the full argument of every `<recv>.company.<method>(` call in `src/` and `scripts/` (84 calls, excluding `src/architecture`). It flagged any argument containing a key named after one of the six back-lists, and listed every variable passed as `include`/`select`/`where`/`data`/`orderBy` or spread. Each variable was then resolved by hand: `PROFILE_SELECT`, `COMPANY_SELECT_FOR_PDF`, `companyData`, `prismaPayload` (`COMPANY_UPDATE_PRISMA_KEYS`), `updateData` and `createCompanyWhere`. None carries a back-list.
- **Key sweep.** I grepped every `company:` key (72) and every key named after a back-list (97) anywhere in `src/` and `scripts/`, then assigned each key to its model context by reading the code. This catches nested reaches into Company from other models, and core-side `company` traversals.
  - Every `company:` key inside a Prisma call sits on a non-core model: User, PlatformPayment, Invoice, FinancialPayment, OwnerInvoice, OwnerInvoicePayment, CompanyMembership, PromoCodeUsage, or the aviation `flight`. The one exception is `CompanyController.ts:258`, which is inside the `tx.document.create` at `:244`.
  - Every back-list key outside the Company calls sits on Building, Unit or User contexts, or in a non-Prisma object.
  - There are no quoted-key forms and no raw aggregation.

**The sites, which are the same eight:**
- `MembershipController.ts:29`
- `CompanyController.ts:244`, `:416`, `:449`, `:620` and `:665` (`:668` on steps34)
- `ReportsController.ts:12` and `:94` (`:16` and `:101` on steps34)

All paths are under `src/controller/global/`. The steps57 string `"data: { ownerships: { create: { unitId } } }"` (`src/areas/core/ownership-single-writer.test.ts:82`) is a test fixture string, not a call.

**Q = 8. This agrees with the original count.** I also confirmed E2: `ReportsController` is imported by no route (`/global/reports` mounts `report/Report.Routes.ts`, which serves only `platform-summary` and `companies-financials`).

### W (recounted)

**Endpoint → web caller.** I confirmed this from `routes/global/index.ts:45-56,76` and `git grep` over tracked Frontend files.
- Only `GET /company/get` (`List.tsx:13`) and `GET /company/get-by-id/:id` (`[id]/page.tsx:243`, `[id]/edit/page.tsx:156`) have web callers that receive a Company→core list.
- `POST /company/setup` returns `{company, superAdmin}` with no core list. The Document it connects is not returned.
- `/companies/billing`, `/company/report/:id` and `/company/branches/:id` have no web caller.

**Reading (i): the line reads the Company→core relation field itself.**

| File | Lines | Count |
|---|---|---|
| `List.tsx` | 25, 26, 30 | 3 |
| `Column.tsx` | 209, 226, 227 | 3 |
| `[id]/page.tsx` | 110, 115, 116, 117, 124, 125, 290, 292 | 8 |

**W(i) = 14, so Q + 2·W = 36. This agrees with the original count.**

`[id]/page.tsx:118` (`b.units`) reads Building.units, which is a core→core relation. It is excluded for that reason. Including it gives 15, and the total becomes 38.

**Reading (ii): every read of data that arrived through the traversal.**
- **Same files.** The original's 23 lines in `[id]/page.tsx` (118, 302 to 304, 451 to 487, 501 to 545, 691) are all correct. **The original missed the reads of values derived from the lists:**
  - `[id]/page.tsx:287, 288, 291, 393, 394, 395, 499` (`buildingCount`, `unitCount`, `buildings`, the metric cards, the docs badge);
  - `List.tsx:84, 85, 105, 106, 179, 181, 182` (`totalBuildings`/`totalUnits` and their display);
  - `Column.tsx:216, 233` (`{branchCount}`, `{unitCount}`).

  That is +16 over the original's (b). **W(ii) = 14 + 39 = 53, so Q + 2·W = 114.**
- **Across components.** `[id]/page.tsx:691` passes `sortedDocs` to **`DocumentPreviewDialog.tsx`**, not straight to DocumentsSlider. The original's (c) skips this hop.
  - `DocumentPreviewDialog.tsx`: 22 and 41 (+2).
  - `DocumentsSlider.tsx`: 36, 38, 43, 45, 49, 53, 54, 60, 63, 64, 75, 81, 87, 108, 109, 110, 116, 134, 139, 161, 169, 171, 172, 173, 183, 189, 220, 228, 230, 233, 242, 249, 253 and 266 (+34; the original listed 25 of these).

  **W = 89, so Q + 2·W = 186.**

**Reading by frozen response**, which is what the R5-0 weighting reason names (see the verdict):

| Unit counted | W | Q + 2·W |
|---|---|---|
| Endpoints whose shape a web screen reads (`get`, `get-by-id`) | 2 | 12 |
| (endpoint, Company→core field) shapes: `get` × {buildings, units}, `get-by-id` × {buildings, units, documents} | 5 | 18 |

### Differences from the original count

None of these changes R, Q or W(i). They change the size of the (ii) figures and the evidence.

1. **E1(b) is understated:** 37 should be **53**. The 16 derived-value reads listed above were missed (`[id]/page.tsx:287-499`, `List.tsx:84-182`, `Column.tsx:216, 233`).
2. **E1(c) misses the `DocumentPreviewDialog.tsx:22, 41` hop** and undercounts DocumentsSlider (25 lines vs 34). The figure is 62 → **89**.
3. **E1's "brief's own method" quote is in no committed or pre-count document** (see above). It should be removed as evidence.
4. **"steps34 … clean" is no longer true:** an untracked `C:\dev\sukaan-wt\steps34\s57.prisma` is present. It is probably a counting artefact. It doesn't affect any number, but it is a write into a worktree that should have been read-only.
5. **A stale clone of the live web repo** sits outside both named workspaces: `C:\dev\property-management-system\fr-skyproperty` (aksitsinc/fr-skyproperty `main`, `c87e30c`, 2026-06-06). It is an ancestor of live-web `79e1274`. Its `Column.tsx`, `[id]/page.tsx` and `DocumentsSlider.tsx` differ from sukaan-web. It is not a deployed consumer, so it is not counted.
6. **Not a count difference, but a cost the count hides.** The golden master doesn't exercise `GET /company/get` or `GET /company/get-by-id/:id`. `scripts/golden-master/scenario.ts` on `spike/golden-master-harness` imports no global company controller. Under flip, the "test" half of each W is new work, not a re-run.

### Missed dependents (task 5)

None that change W:
- `sukaan-web` (Frontend), `tier1-web` and `tier2-web`: the company screens are unchanged from `09a6374`.
- `live-web`: the six relevant files are identical to sukaan-web, ignoring CR.
- No web repo has a Prisma, MongoDB or Mongoose dependency. The two "Prisma" hits are comments in the seat components.
- The docs repo has no scripts.
- `gm-scratch/hooks/extra-writes.js` uses only `client.company.findFirstOrThrow` with a scalar `where`.
- `Backend/` is the API repo itself.
- The golden-master scripts (harness branch, inside the API repo, so outside W) contain no traversal.
- `C:\dev\property-management-system\server-skyproperty` is an old copy of the API, outside the workspace, and is not a consumer.

### Verdict on the reading

The R5-0 text, as committed in `d27972e`:

> "**W:** the number of distinct source locations **outside the API repo** … that read data shaped by such a traversal. For example, the web app reading `unit.company.name` from a response the API built with `include: { company }`. Under ADR-018 the API must keep returning that shape, so each one needs the shim to rebuild it."
> "W counts double, because each one is a frozen response the shim must rebuild and test."

**The adversarial case for (ii).**
- The words "read data shaped by such a traversal" literally reach `b.name`, because `b` came out of the traversal.
- The example `unit.company.name` itself reads a scalar on the related row, not just the relation field.
- "Distinct source locations" invites a line count, not a response count.
- Reading (i) is a line count too. Picking "the relation field" as the point to stop is a choice the text does not state, and the agent that made it already knew which side of 60 each choice fell on.
- The one piece of support that sounds most decisive (the "brief's method" quote) is unverifiable and comes from the threshold's author.

**Why I still find (i) better supported, and (ii) not supported.**
1. **"Shaped by" names the shape.** What the traversal creates is the nesting (`company.buildings[]`). A line like `b.name` reads the same building row whether it arrived by `include` or by a separate query. Its correctness depends on the row, not on the shape. A line like `company.buildings` depends on the shape.
2. **The pre-registered weighting reason defines what a W stands for:** "each one is a frozen response the shim must rebuild and test". Under (ii), the 39 extra lines add **zero** responses to rebuild and zero tests. They are the same two responses (`get`, `get-by-id`), which are compared whole under ADR-016/ADR-018. If (ii) were applied faithfully to that reason, W would claim 53 rebuilds, about 50 hours at the "Why 60" rate, for two endpoints. The rationale contradicts (ii). It would even support a count narrower than (i): 2 to 5.
3. **The human's own pre-count framing** (`BRIEF-6.md` section B, item 3) is "anything outside the API repo that **depends on those relations being declared** — Prisma includes in the web app especially". Web code doesn't depend on the declaration at all, only on the response shape. This points narrow, not broad.
4. **The example is neutral:** `unit.company.name` is a relation-field read and a downstream read in one expression. It does not show that a later `c.name` on a stored variable counts.

**Is the narrow reading a justification chosen after the fact?** Partly, in the sense that the line-level relation-field rule was articulated after the numbers were known, and its strongest cited support is unverifiable. But the reading the pre-registered rationale actually supports (per frozen response, W = 2 to 5) selects the same branch by a wider margin. Every reading consistent with the pre-registered reason selects flip:
- per endpoint: 12;
- per shape: 18;
- (i): 36;
- (i) plus line 118: 38;
- (i) plus type declarations: 50.

Only the per-line taint reading, which the reason contradicts, selects port. The flip result therefore doesn't rest on the contested choice.

**This is a definition ambiguity, not a calibration problem.** It should be logged as a round-5 question in the R5-0 shape, with default (i) and the alternative (ii). If the human picks (ii), the flip branch is redone as port under the R5-0 rule.

### Result

| | Original | Verified |
|---|---|---|
| R | 6 | **6** |
| Q | 8 | **8** |
| W (i), relation-field read | 14 | **14** (15 if `[id]/page.tsx:118` is counted) |
| Q + 2·W (i) | 36 | **36** |
| W (ii), same files | 37 | **53**: Q + 2·W = 114 |
| W (ii), across components | 62 | **89**: Q + 2·W = 186 |
| W, per frozen response or shape | n/a | **2 / 5**: Q + 2·W = 12 / 18 |

**Branch selected by the verified numbers under the reading the text supports: FLIP** (R = 6 ≤ 12; Q + 2·W = 36 ≤ 60, with a margin of 12 weighted W sites before it tips). Under reading (ii) the same numbers would select PORT. In my judgement (ii) is not what R5-0 means.
