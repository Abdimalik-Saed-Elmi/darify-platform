> **Note 2026-11-07 (ADR-049):** "The build waits for `phase-0/boundaries`" no longer waits on a deploy; the branch is cut in Brief 11 section 4 and the split is built in section 5. §3.3's "a data migration on production data" concerns the seed only until real data is imported (ADR-049).

# Kernel split: design and proof

**Date:** 2026-11-07 (Brief 8, section J). **Decided by:** round 5, R5-B-6 ("the kernel split is decided, not optional"). **Phase 1 task:** P1-L, which this turns from "decide" into "perform".
**Proof branch:** `sukaan-api` `spike/b8-j-kernel-proof`, from `spike/three-lines-base` `9043585`. Worktree `C:\dev\sukaan-wt\b8-j`. Tip and gates are in §7.
**Status:** design and proof only. **The build waits for `phase-0/boundaries`.** Nothing here is merged.

```
kernel   → nothing                    machinery with no business meaning
core     → kernel                     the things being managed
platform → kernel + core              who manages them
modules  → kernel + core + platform   (and books, stock and hr, as now)
```

## 0. The result in five lines

1. **29 of the 33 dependencies become legal, and the proof adds no exemption for them.** That is the Prisma client (9), the logger (6), company context (6), the Spaces client (2) and the audit writer (6). 23 of them need only a map line. The audit writer's 6 also need one verbatim move: `createAuditLog` goes out of a controller into `src/lib/audit-log-writer.ts`.
2. **4 of the 33 are not machinery, and the kernel cannot make them legal:** 3 reads of the `User` model and 1 of `Company`. Steps 5 and 7 have since added 2 more `User` reads, so there are **6 core → platform code reads on this base**. All are about owner identity, apart from one currency lookup.
3. **The schema has 3 core → User links, not 2.** `Ownership.owner` and `Document.uploadedBy` are the two that round 5 counted. Step 5 added the third, **`Person.userId`**, which the brief's count does not include.
4. **The 10 `companyId` fields on core models need no exemption list.** The 6 the brief names, plus Property, Address, Person and UnitEvent from steps 3–7, are covered by one rule, the tenancy key (§4). Without that rule they would be 10 opaque-reference entries.
5. **Both failure modes the flip proved are re-proved under the kernel rules**, as permanent negative tests and as fresh edits on the real tree (§6). The golden master is **31/31 identical** to the base, and the architecture test (new form) passes **65/65**.

So, in the brief's words: **the 33 dependencies do not all become legal. 29 do, with zero exemptions. The 4 that remain, plus 2 newer reads and 3 schema links, are listed by key in §5.** They are recorded as 9 named residue entries on the shrink-only lists, and each one names the move that removes it. That is 9 named entries, not round 5's 41 exemptions. Every one of them traces back to one cause: a login (`User`) standing where a `Person` should be, apart from one currency read (`Company`).

---

## 1. What the split is for

`platform` holds two unrelated things today:
- **who manages**: Company, User, settings, subscriptions, entitlements;
- **the machinery every area uses**: the Prisma client, the logger, the error types, company context, the audit writer and the storage client.

Core needs the machinery, which is why core reads platform, and why "platform reads nothing" had to be invented to keep the graph acyclic (round 4 Q4-14, round 5 R5-B-6). If the machinery moves to its own bottom layer, the layering is true without exemptions:
- platform may read core, which is the Q4-14 case;
- core reads only the kernel.

## 2. The kernel: the exact file list

### 2.1 Files (from `spike/three-lines-base` `9043585`)

Every file below was checked. It imports nothing outside this list, and it touches no model except `AuditLog`. "Importers" counts the files under `src/` and `scripts/` that import it.

| File | What it is | Importers | Brief's list |
|---|---|---|---|
| `src/lib/prisma.ts` | the Prisma client | 249 | prisma client |
| `src/lib/prisma-client-options.ts` | shared client options, `FROZEN_RESPONSE_OMIT` (ADR-018 shim part 1) | 1 | (prisma client) |
| `src/lib/logger.ts`, `src/utils/logger.ts` | the two loggers (`chalk` only) | 6, 114 | logger |
| `src/utils/errors.ts`, `src/utils/errorHandler.ts` | error types and the Express error handler | 1, 0 | error types |
| `src/utils/company-context.ts` | `getCompanyIdOrRespond`: the request's Company id | 60 | company context |
| `src/lib/audit-logger.ts` | the `AuditLogger` class (writes `AuditLog`) | 3 | audit writer |
| **`src/lib/audit-log-writer.ts`** (new) | `createAuditLog`, moved **unchanged** out of `src/controller/global/audit/AuditLogController.ts`, which re-exports it | 8 | audit writer |
| `src/lib/digitalocean-spaces.ts` | the Spaces client | 8 | storage client |
| `src/lib/file-validation.ts`, `src/lib/sanitize.ts`, `src/lib/config.ts`, `src/lib/env-validation.ts` | upload checks, HTML sanitising, config and env checks | 0, 12, 2, 0 | (machinery) |
| `src/utils/money.ts` | integer minor units (ADR-010) | 11 | (A4) |
| `src/utils/mongo-filters.ts`, `src/utils/business-timezone.ts` | query helpers, the business clock | 14, 14 | (machinery) |
| `src/lib/utils.ts`, `src/utils/date-buckets.ts`, `softDelete.ts`, `validators.ts`, `generateUniqueId.ts`, `pdf-attachment.ts`, `cache-bust-url.ts` | generic helpers with no model and no import. **These were unmapped, so they were unchecked** (contract amendment A2) | 0–9 | — |

**Model.** `AuditLog` moves from platform to kernel. The audit writer is kernel, so the model it writes has to be kernel too, or the kernel would read platform. Its references are already opaque (ADR-019), and §4 keeps them that way.

### 2.2 What is deliberately NOT kernel

Contract amendment A4 calls some of these files "machinery". By the test above, they are not: each has business meaning, or reads a platform model.

| File | Why it stays where it is |
|---|---|
| `src/utils/pdf-settings.ts` (A4) | reads `Company`, `CompanyPdfSettings`, `UtilityCompany`: who manages. It stays **platform**, which every module may read |
| `src/utils/company-access.ts`, `company-settings.ts` (A4's `company-*.ts`) | read Company and membership. They stay **platform**. Only `company-context.ts` is kernel |
| `src/lib/redis.ts`, `src/lib/token-blacklist.ts` | auth infrastructure, used by platform's auth middleware. They stay platform (`src/lib/**` folder rule) |
| `src/lib/counter-floor-survey.ts`, `src/lib/partial-unique-indexes.ts` | Tier 2 release tooling. The survey reads `FinancialPayment`/`Invoice` through raw `db.collection(...)`, which the check can't see (ARCH-REVIEW Q4). It is **not** neutral and must never be kernel |
| `src/utils/pdfGenerator.ts` | dead code, deleted by Brief 8 section A. It is mapped to platform on the proof branch only so that nothing under `src/utils` is unmapped |

### 2.3 Map in place; don't move the files

**Recommendation: the build maps the kernel files where they stand, as the proof does, and does not move them into a folder.**
- `src/lib/prisma.ts` alone has **249 importers**, `utils/logger.ts` 114 and `company-context.ts` 60. A physical move is a ~400-file codemod. It would conflict with every open branch, including tonight's ten.
- The layering is enforced by the map, not by the folder. So a move buys nothing the test can see.
- A folder rule **`src/kernel/** → kernel`** is in the map now (proof branch). New kernel machinery goes there, and the existing files can migrate one at a time, each in its own revertible commit, whenever convenient.

### 2.4 Closing the unmapped hole (contract amendment A2, review item (i))

The platform rules list files one by one, so a new `src/utils/<x>.ts` maps to nothing, and the code check skips an unmapped file silently (`code-check.ts:148-151`). The proof closes this for the machinery folders:
- `MACHINERY_FOLDERS = ["src/lib/**", "src/utils/**", "src/kernel/**"]` and `unmappedMachineryFiles()` in `code-area-map.ts`.
- A real-tree assertion in `architecture.test.ts` checks that **no file under `src/lib` or `src/utils` maps to no area**. It found 7 unmapped files on the base, now mapped (§2.1), plus `pdfGenerator.ts`.
- A negative test checks that a new `src/utils/apportion.ts` with no map line fails.
- **The build should extend the same assertion** to `src/controller/**` and `src/validation/**` once P1-T1 maps the 60 remaining unmapped files. It would fail today on reports, dashboards and jobs.

## 3. `Ownership.owner`, `Document.uploadedBy`, and the third link

Under the kernel rules all three fail as `core -> platform`, measured on the real schema (§6, run 1). They are not the same move.

### 3.1 `Ownership.owner -> User`: yes, this is the ADR-026 / step 6 move

- The Owner is still a login (ADR-003: "`Ownership.ownerId` still points at a `User`, and `personId` is added beside it"). Step 6 added `Ownership.personId`.
- ADR-026 moves identity details (name, email, phone) onto Person.
- When the readers of `owner` take name, email and phone from the Person (`Ownership.personId`), the relation has no reader left and is dropped. **That is the kernel split's move and ADR-026's move at once. Do it once.**
- Then `ownerId` stays as the login id, a plain `@db.ObjectId`. Its name resolves to no model (there is no `Owner` model), so the checker treats it as opaque, like `createdById`.
- **Readers to repoint:** 30 `owner:` include/select sites in 10 files. Two are core (`OwnershipController.ts`, `ownership-creation.service.ts`); the rest are pm (owner invoices, the owner ledger, owner finance, unit assignment, the owner-invoice overdue job) and stock (`supply-usage.service.ts`).
- **This is the step 5 remainder** (`STEP-5-remainder.md`), so it is scheduled work, not new work.
- Responses stay frozen (ADR-018). Where a pm screen shows the login's name today, the Person carries the same value after the step 5 backfill (ADR-026, name and phone follow).

### 3.2 `Document.uploadedBy -> User`: no, a different move

- The uploader is a **staff login** (admin, manager, platform staff), and staff logins have **no Person** (step 5 backfills Tenants, owner logins and the Company only; Q4-13 defaulted "staff Persons" to Phase 1). So `uploadedBy` cannot move to Person.
- It becomes an **opaque actor id**, as `createdById`, `recordedById` and `AuditLog.userId` already are.
- The move: drop the relation (and `User.uploadedDocuments`, a platform mirror, from the snapshot), and keep `uploadedById` as a plain `@db.ObjectId`. Its name resolves to no model, so no rule or list entry is needed.
- **Cost: one nested write.** `CompanyController.ts:260` does `uploadedBy: { connect: { id } }` and becomes `uploadedById: id`. **There are no readers**: the other 13 `uploadedBy:` sites are keys inside audit `newData` payloads, not relation reads.

### 3.3 `Person.userId -> User`: not in the brief, and it needs its own decision

- Step 5 put the login link on the Person (`userId`, with the partial unique index `core_persons_userId_unique`). Under the kernel rules that is core → platform.
- **The direction is now backwards.** Platform may read core, so the link belongs on the platform side: **`User.personId`**. ADR-003 already says "a User is a login linked to at most one Person".
- **Options:**
  - (a) reverse the link: add `User.personId`, backfill it from `Person.userId`, move the unique index, repoint the step 5 writers, then drop `Person.userId` in a later commit (ADR-005's order);
  - (b) keep it as named residue until Phase 1.
  - **Not acceptable:** renaming the field so that its name resolves to no model (for example `loginId @map("userId")`). That is an exemption by spelling.
- **Default: (a), in the build.** It is a data migration on production data, so it goes to round 6 (§9).

### 3.4 The six code reads that are not machinery

| Key | Read | Move |
|---|---|---|
| K-C1 | `areas/core/person.service.ts:124`, `ensureOwnerPerson` reads the owner login | **The Q4-14 port, inverted.** Platform's user screens read `User` themselves and call core's Person service with the values. Platform → core is now legal (§8) |
| K-C2 | `areas/core/unit-history.service.ts:179`, owner names for Ownership events | names from Person, via `Ownership.personId` (with §3.1) |
| K-C3 | `BuildingController.ts:249`, counts owner logins per Building | count distinct `Ownership.personId` (with §3.1) |
| K-C4 | `OwnershipController.ts:112`, checks the chosen owner login | validate the owner's Person (with §3.1) |
| K-C5 | `ownership-creation.service.ts:96`, loads the owner login's name, email and phone | read Person (ADR-026, with §3.1) |
| K-C6 | `UnitCompanyController.ts:256`, `Company.currency` for the Unit page | carry `currency` in the kernel company context, or compose the field at the route |

## 4. The `companyId` fields as opaque ids: one rule, no list

- **What the held rewrite does.** `454dada` drops the six `company Company @relation(...)` lines and keeps `companyId String @db.ObjectId`, the audit-log pattern (ADR-019).
- **What the checker then does.** ADR-041(j) counts an id-named `@db.ObjectId` with no relation as an implied link. So the flip measured these as `New cross-area implied link: <Model>.companyId -> Company (core -> platform)`, needing 6 opaque-reference entries. On this base it is **10**, because Property, Address, Person and UnitEvent (steps 3–7) carry `companyId` too.
- **The design: a tenancy key** (`TENANCY_KEY` in `areas.ts`).
  - Every record's `companyId` is the kernel's company context written down. It is not a read of platform's `Company` record.
  - So the implied-link rule skips **exactly** the field named `companyId` that resolves to `Company`.
  - A declared relation `company Company @relation` is still a stored link, and is still checked.
  - Any other field naming Company is still an implied link: `parentCompanyId`, `companyIds`, or the proof's probe `Property.managingCompanyId`.
  - It changes outcomes **only for kernel and core**, the two areas that may not read platform. Every other area may read Company anyway, so nothing is weakened elsewhere.
- **The audit-log pattern, applied to the model it came from.** `OPAQUE_REFERENCE_MODELS` (`AuditLog`) already "may declare no relation at all" (ADR-019). The proof also treats its id-named scalars (`userId`, `companyId`) as opaque. That rule changes nothing until AuditLog moves to the kernel, and then it keeps it legal.
- **This is a rule, and the ADR must name it.** It is not an allowlist, snapshot or opaque-reference entry (P1-L acceptance 2). The alternative, 10 opaque entries (11 with `AuditLog.userId`), is the exemption list R5-B-6 asked not to grow.

## 5. The rules, and the lists, after the split

### 5.1 `areas.ts`

| Area | Reads today | Reads after |
|---|---|---|
| kernel | — (new) | nothing |
| core | platform | **kernel** |
| platform | nothing | **kernel, core** |
| books | platform, core | kernel, platform, core |
| billing | platform | kernel, platform |
| pm, assoc, sales, utility, shop | platform, core, books, stock, hr | + kernel |
| stock, hr | platform, core, books | + kernel |

`ruleInvariantFailures` encodes:
- kernel reads nothing;
- every area reads kernel;
- core reads only kernel;
- platform reads only kernel and core.

Every other invariant is unchanged: Module ↔ Module, books → Module, billing, stock ↔ hr, and lines.

### 5.2 The lists (base `9043585` → proof tip)

| List | Base | Proof | Change |
|---|---|---|---|
| Schema allowlist | 19 | 20 | −2 stale (`SmsBatch.building`, `SmsMessage.building`: platform → core is now legal) · **+3 residue** K-S1 `Ownership.owner`, K-S2 `Document.uploadedBy`, K-S3 `Person.userId` |
| Code allowlist | 207 | 207 | −6 stale (the 6 frozen pre-port platform → core reads: `CompanyProfileController`, `SmsAdminController`, `CompanyUsers.Controller`, `CompanyController`, `SettingsController`, `communication-report.service`) · **+6 residue** K-C1…K-C6 (§3.4) |
| Mirror snapshot | 152 | 146 | −6 (`Company.buildings` etc., from `454dada`) |
| Opaque references | 1 | 1 | none |
| Ruled edges | — (not on the base) | — | see §8 |

- **The 9 residue entries are named by key in this design**, which is what P1-L acceptance 2 allows ("except entries the ADR names by key"). Each says which move deletes it.
- **They are additions, so ADR-041's non-weakening rule needs the ADR to carry them explicitly.** The ADR that records the split must list the 9 keys.
- **The 8 "frozen pre-port crossings" go stale**, which is the measurement direction. They were never edges, only reads the old rule forbade.

## 6. The proof

### 6.1 The held rewrite, reused

`454dada` (with its two test commits, `cda1f63` and `b23c7ea`) was cherry-picked onto the base. The code is reused as written. There were three conflicts, all where steps 3–7 had changed the same lines afterwards:
- `schema.prisma`: Building and Unit gained `propertyId`/`addressId`, and `Unit.buildingId` became optional. Those were kept, and only the company relation lines were dropped.
- `CompanyController.getCompanyReport`: took `454dada`'s version.
- `ReportsController.getCompaniesReport`: step 4 now selects the Building's `addressId` and rebuilds the address fields from Address. `companyListsForCompaniesReport` gained an optional extra select, and the caller passes `BUILDING_ADDRESS_ID_SELECT`. **This is the only line of `454dada`'s own file that changed.**

The 8-site characterisation test passes **7/7**, with snapshots unchanged from `b23c7ea`, both on the base code and on the rewrite.

### 6.2 The two failure modes the flip proved, re-proved

The flip's fresh edits on `454dada` (ARCHITECTURE-TEST-report Revision 3, "Failure modes re-proved"):
- (a) Facility re-acquires `company Company @relation`;
- (b) a new core mirror `Facility.probeSuppliers -> Supplier`.

Under the flip, (a) failed on the link itself as well as on the mirror. Under the kernel rules, both fail as they should. They are now **permanent negative tests** (`architecture-negative.test.ts`, "kernel split …"), and were also run as fresh edits on the real tree, each reverted:

| Edit | Result |
|---|---|
| (a) Facility gains `company Company @relation(...)` and `Company.facilities Facility[]` | ✖ `New cross-area stored link: Facility.company -> Company (core -> platform) … core may not read platform` ✖ `Platform model gained a mirror list not in the snapshot: Company.facilities -> Facility` |
| (b) `Supplier.probeFacility` stored, `Facility.probeSuppliers` mirror | ✖ `Core model gained a mirror list not in the snapshot: Facility.probeSuppliers -> Supplier. ADR-020 …` |
| (c) the flip's third edit, platform → core implied link (`Notification.probeUnitId`) | passes, **as designed**: platform reads core now |

The new tests also pin the boundaries of the rules:
- the tenancy key is exactly `companyId`;
- a kernel model's stored link fails;
- kernel code importing core or platform fails;
- core importing platform code or the `User` model still fails;
- platform reading a Module still fails;
- core reaching every kernel file, and platform reading core, pass;
- an unmapped util fails.

**These proofs are by the author. ADR-041 asks for a re-proof by someone else**: the architecture reviewer, with their own edits.

### 6.3 The 33 dependencies, measured with the kernel map on this base

| Target (round 5 count) | Count | After the split |
|---|---|---|
| `src/lib/prisma.ts` | 9 | legal (kernel) |
| `src/utils/logger.ts` | 6 | legal (kernel) |
| `src/utils/company-context.ts` | 6 | legal (kernel) |
| `src/lib/digitalocean-spaces.ts` | 2 | legal (kernel) |
| `createAuditLog` (`AuditLogController.ts`) | 6 | legal after the verbatim move to `src/lib/audit-log-writer.ts` and 6 one-line import repoints in core files |
| `User` model | 3 | **remain**: K-C3, K-C4, K-C5 |
| `Company` model | 1 | **remains**: K-C6 |
| *(new since round 5)* `User` in step 5 and step 7 services | 2 | **remain**: K-C1, K-C2 |

## 7. Gates (proof tip)

- **Golden master:** `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed` on my own mongod (27149), compared with the orchestrator's `base-steps` for `9043585`: **31/31 identical**, exit 0.
- **Architecture test (new form):** **65/65**: 13 main and 52 negative, including the 9 kernel tests. The coverage line shows `kernel: 24` files mapped.
- **Characterisation:** the 8-site test 7/7.
- **Full suite and typechecks:** in the commit message and the J report.

## 8. The port machinery

- **The port is not on `spike/three-lines-base`.** It is on `spike/p0-q4-14-port` (`36ed122`), carried by section A as `spike/b8-a-p6`. Whichever lands first, the split then removes:
  - `src/architecture/ruled-edges.ts` (269 lines) and `src/architecture/ruled-edge-decision.ts` (the decision file);
  - the code-check exemption and `ruledEdgeUses` in `code-check.ts`;
  - the `ruledEdgeUses` pins in `architecture.test.ts`;
  - the 10 "Q4-14 …" negative tests;
  - `PRE_PORT_PLATFORM_TO_CORE`. Its 8 entries all go stale under the new rules (§5.2), so the list empties itself.
- **`src/areas/core/person-identity.port.ts` stays as an ordinary core service.** Its three callers (`CompanyUsers.Controller.ts`, global `UserController.ts`, `BranchUsers.Controller.ts`) keep calling it. That is now a plain downward platform → core call, with no named-caller list.
- The ADR-019 and ADR-041 amendments for the port are superseded by the split's ADR. That is expected, not wasted (R5-B-6).
- **K-C1 is the port's other half.** `ensureOwnerPerson` should not read `User` from core. The caller, which is platform, passes the values in.

## 9. Brief 8's new assoc and sales code

Tonight's sections reach the machinery directly through `src/lib/**` and `src/utils/**`, as PM does (contract R4 and A4).
- **With the files mapped in place (§2.3), that code needs no change.** Its imports of `@/lib/prisma`, `@/utils/logger`, `@/lib/audit-logger`, `@/lib/digitalocean-spaces`, `@/utils/money` and `@/utils/errors` simply resolve to kernel instead of platform. Assoc and sales may read both, so nothing new fails.
- **Their new utils need a decision, because "platform" no longer means machinery.** Section C maps `src/utils/apportion.ts`, `calendar-period.ts` and `due-date.ts` to platform in its own block, and D and E add `payment-application.ts` and `statement-lines.ts`. At integration:
  - **pure math with no business meaning → kernel**: `apportion.ts` (largest remainder), `calendar-period.ts`, `due-date.ts`;
  - **money rules → books**: `payment-application.ts` (C5 and M1 classification) and `statement-lines.ts`. Platform is "who manages", and these are neither.
  - Either way it is one map line each, and the §2.4 assertion makes forgetting one a failure.
- **What the split does not change for assoc** (review items (iii) and (iv)):
  - ADR-041(h) / P2-1 still blocks the first assoc merge (round 6 R6-0d). The kernel split doesn't touch books' reads of pm.
  - The per-Association Book (contract A7, an opaque `bookRef` on books models) is books' own field, so the kernel rules don't constrain it. It must stay opaque. A field named `associationId` on a books model would resolve to `Association` and fail as books → assoc, before and after the split.
- **Order.** R5-B-6 put the split before any assoc or sales code. Brief 8 wrote that code first (R6-0c). The proof shows the cost of that order is small: map lines only, and no import changes, provided the build maps in place.

## 10. Engineer-days

**Basis:**
- the measured counts above, on `9043585`;
- the proof's actual work, which took about 4 hours of the run: the replay conflicts, the rules, 9 tests, the audit move, and one golden-master run of about 10 minutes;
- the earlier figures for the same kinds of work: `454dada`'s 8 sites with three proofs (Revision 3), and the port's 3 writers with characterisation (Revision 4).

| Item | Low | High | Basis |
|---|---|---|---|
| Rules, map, tenancy key, tests: done in the proof; review fixes and the ADR | 0.5 | 1 | proof exists; the ADR must name the rule and the 9 keys |
| Independent re-proof (ADR-041) and the allowlist diff | 0.5 | 0.5 | Revision 4's re-proof took 35 min of agent time, plus write-up |
| `454dada` on the boundaries branch, with the real-MongoDB equivalence re-run on the new base | 0.5 | 1 | the replay is done; the real-DB check (Revision 3, proof 2) was not re-run here |
| Audit writer move: done | 0 | 0.25 | 1 new file, 6 import lines |
| Port removal (if the port has landed), plus K-C1 | 0.5 | 1 | 4 architecture files, 10 tests, 1 core read inverted |
| K-S2 `Document.uploadedBy` | 0.5 | 0.5 | 1 write, 1 mirror, no readers |
| K-S1 `Ownership.owner` with K-C2…K-C5: owner identity to Person | 2 | 4 | 30 sites in 10 files, mostly pm; the step 5 remainder; `454dada`'s pattern was about 1 day per 8 sites with proofs |
| K-S3 `Person.userId` → `User.personId` (a data migration) | 1.5 | 2.5 | schema, backfill with up and down scripts, the index move, writers; like step 5's Person link |
| K-C6 currency | 0.25 | 0.5 | one read |
| Golden master and characterisation per commit | 1 | 1.5 | 10–13 min per run under load, several commits |
| Brief 8 carry-over (map lines and placement of the new utils) | 0.5 | 1 | map lines only (§9) |
| **Total** | **7.75** | **13.75** | |

- **About 8 to 14 engineer-days.** P1-L estimated 7 to 11 without the third link and the two newer reads.
- **About 1.5 of those days are already spent in the proof**, which leaves about **6.5 to 12**.
- **The largest single item is K-S1, and it is the step 5 remainder.** It is scheduled work either way. If it is counted under step 5 rather than the split, the split alone is about **5 to 9 days**.
- **Confidence: medium.** The 33 were re-measured on the real code and each remaining read was read in full. The pm-side `owner` sites were counted, not read.
- The include-following re-count (P1-T1) has not been done, so hidden `include` reads may still exist (R5-B-3).

## 11. Open points, and the round 6 candidates

- **R6 candidate: `Person.userId` reversal (§3.3).** It is a migration on the client's real data. Default: (a), reverse to `User.personId` in the build. If that default is wrong, the link stays as residue K-S3 until Phase 1, and nothing else changes.
- **R6 candidate: the tenancy-key rule (§4).** It narrows ADR-041(j) for one field name, which contradicts an accepted ADR's letter. Default: the rule, recorded in the split's ADR. If wrong, 10 or 11 opaque-reference entries replace it, with the same test outcome.
- **A RUN-DECISION, not a question:** map the kernel in place rather than move the files (§2.3). That is the smaller of two safe options, and it is reversible.

**Addendum (Brief 12 integration, 2026-11-10): kernel residue K-C7.** Landing the Brief 8 modules onto the kernel added one core -> platform read: `src/areas/core/ownership.service.ts -> model:User` (the handover's owner-login check). Its threshold was written first (= 1) and it is named in the kernel's pin test. It sits beside K-C1..K-C5 and goes with K-S1.
