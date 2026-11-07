# Brief 9: architecture review of the contract

**Reviewer:** the architecture reviewer (read-only, Opus; no subagents). **Date:** 2026-11-07.

**Reviewed:** `docs/briefs/BRIEF-9-contracts.md` (all of it), against:
- `BRIEF-9.md` and `PHASE-0-answers-round-6.md`;
- the Brief 8 reviews (`b8/ARCH-REVIEW-base.md`, `b8/ARCH-REVIEW-J-F.md`, `b8/INTEGRATION-report.md`);
- `CONTEXT.md`, ADR-001 to ADR-048 and `RUN-DECISIONS.md`;
- the code at sukaan-api `spike/three-lines-integration` @ `9fad621` (read in `C:\dev\sukaan-wt\b8-int`, untouched) and `spike/b8-j-kernel-proof` @ `345758a` (read with `git show`).

**Run by me:**
- A scratch resolver over the real `CODE_AREA_MAP`, kept in my scratchpad.
- In my own detached worktree `C:\dev\sukaan-wt\b9-archrev-contract` @ `9fad621` (its own `npm ci` and `prisma generate`, no junction):
  - `npx vitest run src/architecture`: **82/82 passed**. Its coverage line reads "files: 543, mapped: 390, unmapped: 153 (composition roots: 88, not yet mapped: 65)".
  - `npx tsc --noEmit`: **exit 0**.

**Not re-run:** the golden master and the full vitest suite. Their numbers below are the integration report's (`INTEGRATION-report.md:29-32`).

**Left behind:** nothing was committed or pushed anywhere. The probe worktree is still in place, because the run's rules forbid `git worktree remove`.

## Verdicts at a glance

| # | Item | Verdict |
|---|---|---|
| 1a | Base `9fad621` and its gates | **CONFIRMED.** I re-ran the architecture test and tsc. The golden master and vitest numbers are the integration report's |
| 1b | Paths for B1, AS, SA, GU and SW | **CONFIRMED.** Two of them have ownership consequences (2.2, 2.3) |
| 1c | AC: "title-evidence storage in `src/areas/sales/title/**` (only the upload call)" | **WRONG.** No upload call is there |
| 1d | `schema-check.ts:198` | **CONFIRMED** on `345758a` only, which is correctly where the contract puts it (`spike/b9-gu-kernel`) |
| 1e | RESERVED_PLACEMENTS for Entitlement | **CONFIRMED** (`area-register.ts:223-227`) |
| 1f | `generateSignedUrl` | **CONFIRMED.** It exists, and nothing calls it |
| 1g | `ownersForPeriod` and the C stub | **CONFIRMED.** But "prove the levies identical" is **WRONG** as an acceptance test (3.5) |
| 1h | The routes rule | **CONFIRMED** as a description of today. Two existing files break the rule as GU will write it |
| 2 | Ownership disjoint enough for six branches | **WRONG.** 9 files or file groups must be edited by two or more sections, and 4 needed groups are unowned |
| 2b | The `code-area-map.ts` plan | **WRONG as sequenced.** It goes red at integration, not on the branches |
| 3a | Forced module→module reads, unmapped files, mirror lists | **MISSING.** R6-LR-I-1's disclosure and the record-scope layer each force a module→module read unless the contract routes them |
| 3b | SW's Entitlement in platform (ADR-041(b)) | **The area is CONFIRMED.** The company-admin switch is **WRONG** against ADR-027, ADR-041(b) and plan step 12. Building step 12 early is a schedule departure to record, not a contradiction |
| 3c | A per-company switch read on every request, without platform reading a module | **CONFIRMED feasible**, on three conditions |
| 4 | FROZEN_RESPONSE_OMIT keeps the golden master identical | **CONFIRMED** for Ownership, Document and a scalar on User. **WRONG** for LevyRun, where it breaks AS's own requirement. The harness dumps no whole document that the omit can't hide |
| 5a | Brief 9 A–F fully assigned | **MISSING.** Six items have no owner (5.1 to 5.6) |
| 5b | Routing of the A-review defects | **MISSING.** A4 has no owner, and A1 and A2 reach files outside AS's list |
| 6 | Integration | 8 ways it fails (section 6) |

---

## 1. Facts

**1a. The base. CONFIRMED.**
- `spike/three-lines-integration` and its `origin/` both resolve to `9fad621`, and `spike/b8-j-kernel-proof` resolves to `345758a`.
- In my worktree the architecture test gives 82/82 and tsc exits 0.
- The golden master (31/31) and vitest (1,260) are as `INTEGRATION-report.md:29-32` states. I didn't re-run them.

**1b. The paths. CONFIRMED.**
- **`src/areas/core/ownership*.ts`** exists: `ownership.service.ts` and **`ownership-period.ts`**, plus their tests.
  - By this glob, B1 owns `ownersForPeriod`.
  - §2 AS says "B owns it", but B was Brief 8's section and no longer exists. See 2.3.
- **`src/areas/pm/unit-handover.ts`** exists. The handover itself, though, lives elsewhere, and none of these files is in anyone's list (2.2):
  - `src/areas/core/unit-handover.ts`;
  - `src/controller/admin/unit/UnitHandoverController.ts`;
  - `src/validation/admin/unit/UnitHandoverValidation.ts`;
  - `src/routes/admin/unit/UnitHandover.Routes.ts`.
- **The books catch-up live-Owner lookup** is at `src/services/books/books-catch-up.service.ts:187`: `findActiveUnitOwnerId(tx, companyId, invoice.unitId)`.
  - It is imported from **pm**'s `src/services/owner-charge.service.ts` (`:10`). That import is an allowlisted books→pm crossing (`known-code-violations.ts:102`).
  - The contract doesn't name the file (see change 15).
- **`src/services/books/association-accounts.ts`** exists.
- **`module-switch.ts:28-38`:** `requireModule(module)` is middleware. `isModuleEnabled` (`:19-24`) is **synchronous** and reads `ENABLED_MODULES` (see 2.5).

**1c. AC's file. WRONG.**

`src/areas/sales/title/**` holds `title-chain.service.ts`, `title-completeness.ts` and `title-match-rules.ts`. None of them uploads anything. The title-evidence paths are elsewhere:

| What | Where | Owner today |
|---|---|---|
| The upload | `src/controller/admin/sales/TitleController.ts:173`: `uploadFile(req.file, companyId, isIdentity ? "IDENTITY_CARD" : "OTHER", …)` | **SA** ("the sales controllers") |
| The Document row | `TitleController.ts:187-196`, through core `src/areas/core/document/document.service.ts:29` (`recordDocument`) | nobody |
| The URL served | `src/areas/sales/title/title-chain.service.ts:299` (`DOCUMENT_SELECT` includes `url`) and `:324` | SA |
| A second read of the URL | `src/controller/admin/unit/UnitCompanyController.ts:72-85` (`unitDocumentsInclude`, core-mapped) | nobody |
| A second sales upload | `src/areas/sales/deal.service.ts:436` (`attachSignedPaper`: sale agreements and transfer deeds, public-read, `type: SALES_<kind>`) | SA |

- **The second read matters.** `unitDocumentsInclude` returns `url` for **every** Document on the Unit. Title evidence is recorded with `unitId: chain.unitId` (`TitleController.ts:197`). So a witness's ID scan is listed, with its URL, on the PM/core Unit screen.
- **The second upload is unscoped.** The contract doesn't say whether signed sale papers are in AC's scope.

So "only the upload call, coordinate with SA by keeping the change to the upload call site" can't be done as written. Every site AC must touch is either an SA file or an unowned core file.

**1d. `schema-check.ts:198`. CONFIRMED.**
- `git show 345758a:src/architecture/schema-check.ts` has `if (opaqueModels.has(model.name)) continue;` at **line 198**. The line is absent on `9fad621` (`grep opaqueModels` finds nothing).
- The kernel branch forks from the integration line at `9043585`, the Brief 8 base, not at `9fad621`.
- `git diff --stat 345758a 9fad621 -- src/architecture` shows 11 files, +438/−212. So GU's two branches diverge heavily inside the checker (see 6.4).

**1e. RESERVED_PLACEMENTS. CONFIRMED.** `area-register.ts:225-226` reserve `Entitlement` and `EntitlementChange` for platform, with the basis "built in step 12".

**1f. `generateSignedUrl`. CONFIRMED.**
- **It exists, unused.** It is at `src/lib/digitalocean-spaces.ts:418`, and nothing in `src/` calls it.
- **Uploads are public.** `uploadFile` (`:223`) sets `ACL: 'public-read'` (`:295`).
- **The key leaks the filename.** `generateFileKey` (`:178-190`) builds `{folder}/{owner}/{type}/{nanoid}-{safeName}{ext}` from the original name.
- **So does the object metadata.** The object also carries `'original-name': file.originalname` (`:301`), which is returned as `x-amz-meta-original-name` to anyone who fetches the object, signed URL included. Dropping the name from the key alone leaves this.
- **No new dependency is needed.** `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` are already dependencies (`package.json:62-63`), and `PutObjectAclCommand` is in the installed SDK.
- **Tests can't see the change unless they mock S3.** When Spaces isn't configured (the harness, CI and local runs), `uploadFile` takes its fallback (`:255-275`) and `generateSignedUrl` returns the URL unchanged (`:421-424`). No golden-master run can see AC's change.

**1g. `ownersForPeriod` and the stub. CONFIRMED.**
- `src/areas/assoc/period-apportionment.ts:1-11` is labelled "STUB of section B". It is used by `levy-run.service.ts:30` and `levy-apportionment.test.ts:3`.
- B's function is `src/areas/core/ownership-period.ts:135`.
- The contract's acceptance test for collapsing the two is not sound (3.5).

**1h. The routes rule. CONFIRMED as of today.**
- `CODE_UNCHECKED_GLOBS` is `["src/index.ts", "src/routes/**"]` (`code-area-map.ts:218`), and no file in `src/routes/**` calls a Prisma delegate.
- **Two existing files would fail GU's rule on day one**, unless GU allows for them:
  - `src/areas/core/unit-handover.mongo.test.ts:17` imports `@/routes/admin/unit/UnitHandover.Routes`: a file outside the routes folder importing into it.
  - `src/routes/manager/Manager.Routes.ts:6` imports pm's `requireManagerScope` (`src/utils/manager-scope.ts`, pm, `code-area-map.ts:82`). That is a module's middleware, not a "service, controller or route function".
- **"May not import across modules for any other purpose" can't be checked mechanically.** GU should state the mechanical rules instead:
  1. nothing outside `src/routes/**` imports into it (tests named);
  2. no `prisma` or delegate appears in routes;
  3. routes may import any area's exported symbols.

---

## 2. Ownership: WRONG, not disjoint enough

These are the files that two or more sections must edit, or that a section needs and nobody owns. They are ranked by how likely they are to collide.

**2.1. `src/lib/prisma-client-options.ts` (FROZEN_RESPONSE_OMIT): B1, SW and AC, plus AS if the omit rule stands. It is unowned and has no edit block.**
- §3 requires every new field on an existing model to be hidden here. But this file is missing from §1's edit-block list (`schema.prisma`, `area-register.ts`, `code-area-map.ts`, `routes/admin/index.ts`).
- The object (`:16-31`) ends with Brief 8 E's block, which has no end marker. Three branches will each append a key (`ownership:`, `user:`, `document:`) before the closing `}`. That is a textual conflict.
- **Worse, B1 must edit the existing line** `ownership: { personId: true, ownerShare: true }` (`:24`). Unless the contract says otherwise, B1 would add a second `ownership` key.
  - In a TypeScript object literal, a duplicate key silently replaces the first.
  - That would un-hide `personId` and `ownerShare`, and **change the golden master**.

**2.2. The core handover files are unowned.** They are `src/areas/core/unit-handover.ts`, `UnitHandoverController.ts`, `UnitHandoverValidation.ts`, `UnitHandover.Routes.ts` and `unit-handover.mongo.test.ts`. Three pieces of work need them:
- **B1 (D8).** The joint buyers' shares come in through `HandoverInput.buyers` (`unit-handover.ts:122-123, 158`). A recorded `residualShareHolder` must be accepted there and validated before `transferOwnership` runs (`:179`).
- **B1 (R6-LR-I-1).** The disclosure "at closing… to both parties" needs a home here or in sales (see 3.1).
- **SW.** The handover route sits behind **no module switch** (`UnitHandover.Routes.ts:24-25`, mounted at `routes/admin/index.ts:97`). With assoc off, `POST /units/:unitId/handover` with an assoc target still writes an AssocUnit through `assoc/unit-handover-target.ts`. SW's proof will find this, and SW owns none of these files.

**2.3. `src/areas/core/ownership-period.ts` and `src/utils/apportion.ts`: B1 and AS both need them.**
- **`ownership-period.ts`.** B1 owns it by glob (`core/ownership*.ts`), and AS's collapse consumes it. If the collapse needs anything the function lacks (3.5), AS must edit B1's file.
- **`apportion.ts`.** D8 refuses "a share set not computed by largest remainder", which needs a largest-remainder computation in basis points.
  - The only one is C's `src/utils/apportion.ts`, mapped to platform (`code-area-map.ts:107`).
  - Its tie-break is **rotation through `residualHistory`**, which round 6 keeps for levies (R6-C-1).
  - B1 will want a designated-holder tie-break in the same file, and nobody owns the file.
- So two money rules would meet in one unowned function. That is exactly what ADR-046's "one implementation" is meant to prevent, and it needs an explicit owner.

**2.4. `src/areas/assoc/unit-handover-target.ts`: AS and B1.**
- The assoc target is the only one that accepts joint ownership (`unit-handover.ts:162`). pm refuses joint buyers (Brief 8 I-11).
- D8 lives on exactly that path, so B1 can't close it without touching an AS file.

**2.5. `src/areas/assoc/levy-arrears.service.ts:126`: SW and AS.**
- AS's reminder calls `isModuleEnabled("assoc", companyId)` **synchronously**.
- An entitlement store "read on every request" is a database read. So either the function becomes async, or its meaning changes behind a cache, which contradicts "read on every request".
- Either way an AS file changes. §3 only says that nobody else touches `module-switch.ts`.

**2.6. `src/architecture/**`: GU and everyone else.** GU owns "`src/architecture/**` only", yet other sections must edit it:
- B1, AS, SA, SW and AC all add `area-register.ts` lines.
- Any section that removes a crossing must delete its allowlist line, or ADR-041(l)'s stale-entry rule fails the build. One example is B1 dropping the `findActiveUnitOwnerId` import (`known-code-violations.ts:102`).
- SW needs ADR-043's rule: "the architecture test forbids `update`, `upsert` and `delete` calls on the EntitlementChange delegate". That is a new checker rule in GU's folder.

**2.7. `src/areas/sales/deal.service.ts`: SA, AC and B1.**
- **SA:** `addTitleLink` goes into `close()` (`:370-397`), and the deposit correction goes next to `settleDeposit` (`:241-293`).
- **AC:** `attachSignedPaper`'s upload (`:436`), if signed sale papers are in scope.
- **B1:** the R6-LR-I-1 disclosure, if it is placed at the Deal's closing.

**2.8. `TitleController.ts` and `title-chain.service.ts`: SA and AC** (see 1c).

**2.9. The assoc and sales HTTP layers are only partly owned.**
- AS owns `src/areas/assoc/**` only. Yet four of its pieces of work reach the user through files outside that folder (`src/controller/admin/assoc/LevyController.ts`, `src/controller/admin/association/*` and `src/routes/admin/{assoc,association}/*`):
  - the R6-B-1 exclusion endpoint;
  - the reopened marker;
  - the four-term print;
  - the "names its association" test.
- SA has "the sales controllers", but not `src/validation/admin/sales/**` or `src/routes/admin/sales/**`.

**Unowned files that are needed:**
- `src/areas/core/document/document.service.ts`, where AC's visibility field is written;
- `UnitCompanyController.ts:72-85` (see 1c);
- `src/services/books/levy-posting-plans.ts` and `src/services/books/books.service.ts` (`bookRef`), which the A1 and A2 reviews cover (5.2).

**2b. The `code-area-map.ts` plan. WRONG as sequenced.**
- **The other branches won't carry GU's new rules.** These are "unmapped fails", the closed occupancy guard and the routes rule.
  - A section that forgets a map line, or holds a `select` in a variable, is green on its own branch and **red at integration**, when it is most expensive to fix.
  - Today's size of "map everything": the architecture test reports **65 "not yet mapped"** production files on `9fad621`. Its loader already skips `src/architecture/**`, `src/test-support/**` and tests (`load-repo.ts:21`).
  - My resolver, over every non-test `.ts` file, finds 79 unmapped files. The 14 extra are mostly `src/architecture/**` itself.
  - The 65 include `src/prisma/**` (the seed, purge and backfill scripts), `src/services/jobs/**`, `src/services/ai/**`, `src/config/uniqueness-cutoff.ts` and the 27 files of `src/services/report/**`. GU must say before counting which of these are mapped and which are exempt.
- **"GU's version is the base, and the others' lines are re-applied" works only with an ordering rule.** Every section's new lines must sit in its own marked block **above** GU's new folder rules.
  - The map is first-match-wins (`code-area-map.ts:9-10`, `:235-238`), so a broad rule GU adds early can capture a later, more specific line.
  - Today `module-switch.ts` is already mapped three times (`:36`, `:131`, `:137`).

---

## 3. Area rules

**3.1. R6-LR-I-1 forces a module→module read unless the contract routes it. MISSING.**
- **The problem.** "An active lease with a held deposit is disclosed to both parties at closing" needs pm facts (the Lease, and the deposit held) at a sales moment (the Deal's close or the handover). sales may not read pm (`areas.ts:55`; ADR-041(c)).
- **The only lawful shape is R6-F-1's.** The composition root calls a reader that pm exports, and hands sales a fact with no identities in it.
  - `Sales.Routes.ts:17` does exactly this with `readTenancyEncumbrance` (`src/areas/pm/tenancy-encumbrance.ts:25-32`), which returns only `{ subjectToTenancy, tenancyEndsOn }`.
  - The disclosure needs at least "a deposit is held". So it changes `tenancy-encumbrance.ts` (pm, owned by nobody) and a routes file.
- **What the contract must name:** the reader, its output (no tenant identity, per R6-F-1), the composition-root file and the owner. Otherwise B1 will either read pm from sales or write into SA's files.

**3.2. The record-scope layer can't live in platform. MISSING.**
- §2 SW asks for "four layers … tenant entitlement → user module access → role → record scope", in "a new access layer".
- **Layers 1 and 2 are platform facts** (Company and User).
- **Layer 3 is platform too.** ADR-015 and ADR-041(a) put RoleAssignment in platform, reserved for step 11 (`area-register.ts:224`). Until then, admins pass by their login type (ADR-031).
- **Layer 4 is a module fact.** Is this Levy in an Association this user may act for? Is this Deal in this user's Project?
  - Platform reads nothing (`areas.ts:26,49`).
  - So layer 4 must be a check in each module's own service, in AS's and SA's files. Platform supplies only the refusal type and code.
- The contract must say this and assign the module halves. Otherwise SW writes platform→assoc and platform→sales reads, and the test fails at once.

**3.3. ADR-046's new amendment can't be built as worded.** This is an ADR finding, not a contract error, but AS inherits it.
- **`ADR-046:553` says** the one function that **resolves** the setting is B's `ownership-period.ts`. But `ownersForPeriod` takes `mode` as a parameter (`ownership-period.ts:135-139`) and resolves nothing.
- **A resolver in core is impossible.** It would have to read pm's Mandate and assoc's Association, and core reads only platform (`areas.ts:50`).
- **The R6-0b fallback is assoc→pm.** "The Association's copy is read only when no Mandate exists" means assoc asking whether a pm Mandate exists, which ADR-041(c) forbids. `ARCH-REVIEW-base.md` (Q3, R6-0b) made the same point, and it was not carried forward.
- **What to do:** AS collapses the **apply** function only. The orchestrator corrects ADR-046:553. Resolving the setting belongs in the composition root, or stays a parameter.

**3.4. SW's Entitlement under ADR-041(b), and step 12.**
- **The area is CONFIRMED.** Platform is the reserved placement (`area-register.ts:225-226`; ADR-041(b); ADR-043, "Area: platform").
- **The company-admin switch is WRONG.** Three accepted records forbid it, and Brief 9 E asks for exactly that switch, which the contract copies:
  - ADR-027: "Only platform staff hold the module switches. This is the design, not a Phase 0 shortcut… A Company administrator must never be able to grant their own Company a Module it hasn't paid for."
  - ADR-041(b): "Billing writes Entitlements, and Modules read them."
  - `PHASE-0-plan.md:41` (step 12), whose acceptance test is "**a Company admin can't flip a switch**".

  Under the run's own filter, a contradiction of accepted records is a **round 7 question**, not a section default. **The reconciliation the ADRs already allow:** ADR-027 gives layer 2 (user module access) to the Company administrator. So the company-admin API turns a Module on or off **for the Company's users, within what the Company is entitled to**, and writes no Entitlement. Only platform staff write the Entitlement, and later billing does too.
- **Building step 12 now is a schedule departure, not a contradiction.** Several records already allow it:
  - ADR-048 authorises Tier 2 and steps 3–7 on spikes;
  - R6-0c accepted building module code on spikes;
  - ADR-048 condition 4 (redo, don't patch) covers the risk.
- **It becomes a contradiction only if the shape departs from ADR-043, and the contract doesn't require that shape.** ADR-043 requires:
  - `source` (5 values);
  - six statuses, of which Phase 0 writes only `active` and `read_only`;
  - **Current Use**, derived by one platform function and never stored;
  - `EntitlementChange` append-only, written in the same transaction, with the actor, a required reason and an optional payment reference;
  - the architecture rule against `update`, `upsert` and `delete` on its delegate.
- **Record a RUN-DECISION:** "step 12's store built early, on a spike, in ADR-043's shape; PM is not switched (ADR-027), and there is no PM Entitlement backfill tonight".
- **"A Company with assoc off reaches no association data" conflicts with three ADRs unless "off" is defined:**
  - ADR-008: after switch-off, "the Module is read-only. Its data stays visible."
  - ADR-043: `read_only` gives Current Use read-only, and Phase 0 may write only `active` and `read_only`. So the only "off" Phase 0 can write keeps the data **visible**.
  - ADR-012 and CONTEXT "Unit History": the history "reads correctly even when the Module that wrote an entry is switched off". `GET /units/:unitId/history` will show assoc role events with their `scopeRef` (RUN-DECISIONS I-12).

  **The contract must define the proof as Current Use = none:** never entitled, or `suspended`/`archived`, written only by a test fixture. Separately, it must state what `read_only` permits (reads yes, writes no), and that Unit History is exempt by ADR-012.

**3.5. AS's "prove the levies are identical before and after" is a convenient reading. WRONG.** The two functions differ on inputs that production-shaped data contains:
1. **An inactive Ownership with no end date.**
   - The stub treats it as open forever (`period-apportionment.ts:42`, `end = Infinity`). `levy-run.service.ts:139-147` doesn't even select `isActive`, so it couldn't pass it.
   - B's function treats it as covering nothing (`ownership-period.ts:111-114`), so the Unit becomes UNOWNED.
   - So today the stub bills a past Owner, and after the collapse the Unit is refused.
2. **Overlapping shares that don't sum to 10000.**
   - The stub weights them and bills (`:44-50`).
   - B's reports `SHARES_NOT_WHOLE` and assigns nothing (`:182-185`).
3. **Times that aren't midnight.** The stub counts days by `Math.round` of milliseconds (`:47`). B's counts by UTC day number (`:100-102`).

The fixtures will very likely agree, so "identical" will be proved and will mean little. The contract should require a **difference table** instead, for the ledger reviewer:
- every case on which the two functions disagree;
- which answer is right in each (B's has a 1,680-case agreement with pm's day rule; `INTEGRATION-report.md:38`);
- how the run now handles B's `issues`: UNOWNED wired into R6-B-1's exclusion, and SHARES_NOT_WHOLE into a refusal.

**3.6. Unmapped files and mirror lists.**
- **SW's new files.** The "new access layer" and the company-admin controller, validation and route are all new files.
  - Under `src/middlewares/**` or `src/lib/**`, the folder rules map them to platform.
  - Under `src/controller/admin/<x>/**` or `src/validation/**`, they are **unmapped** unless given lines.
- **User module access as a relation on User** (`User.moduleAccess UserModuleAccess[]`) would be a new mirror list on a platform model, which fails the snapshot (ADR-041(i)). Use a separate platform model with a plain `userId` scalar (§1's rule), and leave User untouched (4.4).
- **`Entitlement.company Company @relation`** would add a Company mirror. Use a plain `companyId` scalar only.

**3.7. A per-request switch without platform reading a module. CONFIRMED feasible.**
- `requireModule` already has `req.user.companyId` (`module-switch.ts:31`). `auth.ts` sets it, and `getCompanyIdOrRespond` reads the same field (`src/utils/company-context.ts:4`).
- It holds on three conditions:
  1. the capability keys (`"assoc"`, `"sales"`) are string constants declared in platform, never imported from module code;
  2. the access layer imports nothing outside platform (and kernel, once kernel exists);
  3. layer 4 lives in the modules (3.2).
- **One open case:** `GLOBAL_ADMIN` has no `companyId` (`auth.ts:222-225`). SW must state the answer for an undefined `companyId`. Today the operator flag decides it. With a store, it should fail closed.

---

## 4. The golden master

**4.0. Does the harness dump whole documents that the omit can't hide? No. CONFIRMED.**
- **Outputs go through the omit.** Every output is a controller response, made through a Prisma client built with `sharedPrismaClientOptions` (`scripts/golden-master/run.ts:103`; the controllers are imported directly, `scenario.ts:59-81`). So the global omit applies to all of them.
- **The raw-driver reads can't expose a new field.** There are four:
  - R1 labels, which read `_id` only (`canonical.ts:139`);
  - collection counts (`run.ts:249`);
  - the leak check, which looks only at Date and ObjectId time values against the real run window (`run.ts:257-282`);
  - `PostingFailure` through `$runCommandRaw`, projected to five named fields (`scenario.ts:871-884`).
- **New collections change nothing.** `manifest.documentCounts` lists only collections whose labels appear in the outputs (`run.ts:206-213`). So a new collection (Entitlement, or an exclusion model) leaves it unchanged.
- **Inserts into existing collections are caught.** A hook that inserts into an **existing** collection fails the run (`run.ts:156-166`).

**4.1. Ownership `residualShareHolder`. CONFIRMED, provided it is added to the existing `ownership` key** (2.1).
- **Ownership is in the outputs** (`documentCounts.Ownership: 43`).
- **Caveat: write the field only on joint Ownerships**, that is, the handover's multi-buyer path.
  - Leave PM's single-owner `createOwnershipRecord` path alone. That is PM code outside B1's list, and "write nulls explicitly on create" would then touch every PM Ownership create for no reader.
  - Read an absent field as "not joint".
- **Naming:** a field called `residualShareHolder`, without `…Id`, escapes ADR-041(j)'s id-named check. Name it `residualShareHolderPersonId`. It then resolves to Person (core→core), so it is checked and allowed.

**4.2. LevyRun fields. WRONG to omit.**
- **There is nothing to freeze.** LevyRun (`schema.prisma:4081-4107`) is a Brief 8 model. No frozen response or golden-master output includes it, and no assoc collection is in `documentCounts` (`base-steps/manifest.json:391-425`). ADR-018 freezes *existing* responses.
- **The omit actively breaks AS's requirements.** A global omit also narrows the generated types, so `LevyRunResult.run: Prisma.LevyRunGetPayload<object>` (`levy-run.service.ts:182`) would stop carrying the exclusions and the reopened marker.
  - R6-B-1 asks for the exclusions to be "shown on the run's record". R6-D-1 asks for a levy to be "visibly marked reopened".
  - Both would **silently disappear** from every whole-row read, with every test still green.
- **The rule should read:** fields added to a model that **existed before Brief 8** (anything a golden-master output or a pre-Brief-8 endpoint returns) are hidden. Fields on Brief 8 and Brief 9 models are not.

**4.3. Document visibility. CONFIRMED.**
- No output references Document; it is absent from `documentCounts`.
- `unitDocumentsInclude` selects its fields explicitly (`UnitCompanyController.ts:72-85`), so a new field wouldn't appear there anyway.
- The whole-row reads that do need the omit are `CompanyController.ts:425,459,629` (`documents: true`).
- A `@default(...)` will write the field on every PM create, unseen. That is acceptable.

**4.4. User module access on User. CONFIRMED if scalar; WRONG if a relation** (3.6). User is in the outputs (`User: 12`). The recommendation is a separate platform model, so that User isn't touched at all.

**4.5. What the golden master can't see. MISSING from the contract.**
- **Middleware.** The scenario calls controllers directly, so `requireModule`, `authenticate` and any per-request entitlement read never run. Suppose SW adds a store read on PM routes, or a global `adminRoutes.use(...)`. It would pass 31/31 and could still refuse PM requests in production.
- **Spaces.** It is unconfigured in the harness, so uploads take the fallback (1f).
- **So SW and AC need their own characterisation.** That means a route-level test showing that every PM route answers exactly as before, for a Company with no Entitlement rows.
- **"PM is not gated tonight" should be a stated rule.** ADR-027 makes PM on for every Company, and step 12's PM backfill isn't in scope.

---

## 5. Gaps

**5.1. The ADR-004 amendment (R6-C-1) has no owner. MISSING.**
- Brief 9 D says: "amend ADR-004 to separate the two rules".
- `ADR-004:73` still reads "This is the same method as levy apportionment".
- ADR-045 (`:530-532`), ADR-046 (`:550-553`) and ADR-048 (`:634-637`) already carry their Brief 9 amendments. ADR-004 doesn't, so B1's D8 will be built against the old wording unless this amendment lands first.

**5.2. A-review routing. MISSING.**
- **A4 (A's runbook and plan edits) has no owner.**
  - The runbook is a document: `docs/plans/BASELINE-CUTOVER-plan.md`, cutover plan §7.1 (RUN-DECISIONS A-5, A-6 and A-12). Sections may not write shared files (§1).
  - A's code merged at `d5c776e` (the split report, the counter-floor survey, the `pdfGenerator` deletion) is PM code in nobody's list.
  - **Suggested:** the orchestrator owns document defects. Code defects go to a named section, under the golden-master stop rule, because A's code is on PM paths.
- **A1 (C's postings) reaches beyond `src/areas/assoc/**`:**
  - `src/services/books/levy-posting-plans.ts`. This is books, and not AS's: AS owns only `association-accounts.ts`.
  - `src/utils/apportion.ts`. This is a platform util, unowned, and contested with B1 (2.3).
  - `postJournalEntry`'s `bookRef` (`books.service.ts:413-433`).
- **A2 (E's reconciliation)** reaches the user through `src/controller/admin/association/AssociationStatementController.ts` and its route (2.9).
- **A3 → SA is complete.** `double-sale.ts`, `title/title-match-rules.ts`, `title-completeness.ts` and `TitleController.ts` are all SA's.

**5.3. The release blocker's "gate list". MISSING.**
- §2 AC says "Write the release blocker into the gate list", but names no file. The candidates are `PHASE-0-plan.md`'s §"Before any code (the gate)" and `THREE-LINE-COMPLETION-PATH.md:106`.
- §1 forbids sections writing shared files.
- **Fix:** name the file, and make the entry the orchestrator's, taken from AC's report line, in round 6's wording ("a release blocker for the sales module").

**5.4. G against ADR-048. MISSING.**
- ADR-048 (`:613`) says: "**Starting steps 8 and 9 now was rejected.** They move the rental fields, and that is where production data matters most. They wait for the baseline."
- Brief 9 G offers steps 8 and 9 to any section that finishes early, and the contract leaves that door open ("assigned only if a section finishes early").
- **Under the run's own filter,** this needs the human (round 7) before anyone starts. It is not a budget check.
- **The morning summary line** should therefore say "not started: ADR-048 bars steps 8–9 before the baseline", not "deferred for time".

**5.5. The printed receipts and levy notices: the web half has no owner. MISSING.**
- **The requirement has two halves.** Round 6 (`answers:37-38`) says "the server renders no PDFs". E's PDF is on sukaan-web `spike/b8-e-assoc-statement-pdf`. So "every printed receipt and levy notice names its association, as a test" means two things:
  - an API half: the printable data carries `associationName`;
  - a web half: the template prints it.
- **No web branch is assigned.** The contract should either assign one, or narrow the test to the API data and say so.
- **There is no levy notice today.** The levy run issues Levies, and no API notice document exists. AS must say what "the notice" is.

**5.6. The rest of AC's scope. MISSING.**
- (a) **Signing on read.** `title-chain.service.ts:299` returns the raw `url`, and a private object behind a raw URL is a dead link.
- (b) **The existing-Document path.**
  - `addEvidence` accepts a `documentId` (`TitleController.ts:185`), with no private-ACL check.
  - So a Unit document uploaded publicly through the PM screens can be attached as title evidence, and it stays public.
  - AC must refuse a public Document as evidence, or re-ACL it.
- (c) **The Unit documents list.**
  - `UnitCompanyController.ts:72-85` shows title evidence to PM screens, with its URL. After the change those links are dead.
  - Decide between two options. One is to filter `TITLE_*` and `SALES_*` out; that is a PM response change, but only for sales-created rows, which aren't in the golden master. The other is to sign the URLs there too.
- (d) **Signed sale papers.** Rule whether `attachSignedPaper` (`deal.service.ts:436`) is in scope.
- (e) **The `original-name` object metadata** (1f).
- (f) **ADR-047(b) has already decided F1 for every upload, in Tier 2.** New uploads become private and are served by signed URL. Existing objects other than logos are switched in one batch. The filename leaves the key.
  - So AC's "additive private option" should be the mechanism F1 uses, not a sales-only variant.
  - AC's estimate should be framed as the cost of F1.

**5.7. Smaller gaps.**
- **The integration pass** has no order and no owner. Brief 8's ran in a stated order.
- **The regenerated status page** (Brief 9, "What must exist") is unassigned.
- **R6-I-2's** "label it as a temporary gate" isn't carried anywhere.
- **R6-B-1's exclusion against `LevyRun @@unique([associationId, periodStart])`** (`schema.prisma:4104`). Once a Unit is excluded, no later run can bill it for that period.
  - If that is intended (the Unit is never billed for that month), say so.
  - If not, a supplementary levy is a money decision, so it is a round 7 candidate.

---

## 6. What would make integration fail

1. **GU's rules land last.** Every other branch is built without "unmapped fails", the closed occupancy guard and the routes rule (2b).
   - **Fix:** commit GU's rules first, on `spike/b9-gu-guards`.
   - Before every commit, each section checks against them with ADR-048's check-without-merge: `git merge --no-commit --no-ff`, run the architecture test, then `git merge --abort`. The result goes in the commit message.
2. **`prisma-client-options.ts`.** A textual conflict, plus the duplicate-`ownership`-key trap, which would change the golden master (2.1).
3. **The core handover files.** B1 and SW both edit them, with no owner (2.2). SA does too if `addTitleLink` goes in the handover rather than the Deal close.
4. **The kernel branch.**
   - It is based on `9043585`, and its `src/architecture` differs from the integration line by 11 files. If the integration pass merges `spike/b9-gu-kernel`, it conflicts with `spike/b9-gu-guards` across the whole checker.
   - State that, like `spike/b8-j-kernel-proof`, it is **not merged** at integration and is reviewed separately.
   - GU has one port (27173) for two branches, so it must never run both golden masters at once.
5. **`isModuleEnabled` turns async under AS's reminder** (2.5). That is either a tsc failure or a silent behaviour change at the merge.
6. **B1's catch-up change runs inside the golden master.**
   - `accounting.service.ts:197` starts the background catch-up on the trial-balance path, and golden-master output 04 is the trial balance.
   - The fix must read core: `ownersForPeriod`, or an Ownership read by period (books→core is allowed).
   - It must add no pm import. That would be a new books→pm crossing, which the non-weakening rule forbids.
   - If the seed holds an unposted pre-transfer Invoice, output 04 moves, and §0's stop rule applies.
7. **SA's deposit correction must stay in `src/areas/sales/deal-posting-plans.ts`.** `src/services/books/deposit-posting-plans.ts` is shared with PM (`rent-posting-plans.ts` imports it). Any edit there is on the golden-master path, and the file is in nobody's list.
8. **Stale or new allowlist entries.** A section that removes a crossing but leaves its allowlist line fails ADR-041(l). A section that adds one fails the non-weakening rule. Neither shows until the architecture test runs on the merged tree, unless item 1 is adopted.

---

## Contract errors counted

The contract has **24** errors: **4 WRONG** and **20 MISSING**. They are 1c, 3.4 (the company-admin switch), 3.5 and 4.2 (WRONG), plus the 20 omissions repaired by changes 2, 4–9 and 12–24 below. The "WRONG" verdicts on 2 and 2b in the table summarise several of these omissions.

Two findings are about ADRs, not the contract: ADR-046:553 (3.3) and ADR-004:73 (5.1). They are listed so the orchestrator can file them.

## Recommended contract changes

1. **AC's files.** Replace "`src/areas/sales/title/**` (only the upload call)" with three named sets:
   - the upload call sites: `src/controller/admin/sales/TitleController.ts:173`, plus `deal.service.ts:436` if it is in scope;
   - the read sites: `title-chain.service.ts:299/324` and `UnitCompanyController.ts:72-85`;
   - `recordDocument` in `src/areas/core/document/document.service.ts`.

   Give AC those lines by name, in marked blocks, and tell SA to leave them.
2. **AC's scope.** Add:
   - signing on read;
   - refusing, or re-ACLing, an existing public `documentId`;
   - the decision on the Unit documents list;
   - the `original-name` metadata;
   - an explicit in-or-out ruling on deal papers.

   Cite ADR-047(b), and build the option as F1's mechanism.
3. **SW's admin API.** File the company-admin Entitlement switch as **round 7**, because it contradicts ADR-027, ADR-041(b) and `PHASE-0-plan.md:41`.
   - Tonight, the company-admin API writes **user module access (layer 2) only**.
   - Entitlements are written by a platform-staff path and by test fixtures.
4. **SW's shape.** Require ADR-043 in full:
   - `source`, the six statuses, and Phase 0 writing only `active` and `read_only`;
   - one derived Current Use function;
   - EntitlementChange append-only, in the same transaction, with the actor and the reason.

   Give the "no update/upsert/delete on EntitlementChange" architecture rule to GU, or explicitly to SW. Record a RUN-DECISION: step 12's store is built early on a spike, and PM is neither gated nor backfilled.
5. **SW's proof.**
   - Define "assoc off" as Current Use = none.
   - Test `read_only` separately: reads allowed, writes refused (ADR-008).
   - Exempt Unit History, by ADR-012.
6. **Layer 4 (record scope).** It is a check in each module's service: AS writes the assoc half and SA the sales half. Platform supplies only the refusal type and code, and imports no module.
7. **The core handover files** (`core/unit-handover.ts`, `UnitHandoverController.ts`, `UnitHandoverValidation.ts`, `UnitHandover.Routes.ts` and the mongo test).
   - Owner: B1, with SW's gating lines in a marked SW block.
   - Gate the handover route on its source and target modules.
8. **R6-LR-I-1.** Name four things:
   - the pm-exported reader (extend `tenancy-encumbrance.ts`, or add a sibling) that returns `{ depositHeld: boolean }` and no tenant identity;
   - the composition-root file that passes it to the handover or the close;
   - where the disclosure is recorded;
   - its owner.
9. **`prisma-client-options.ts`.** Add it to §1's edit-block list.
   - B1 edits the existing `ownership` key in place, never adding a second one.
   - Each other section adds its own key, in its own block.
10. **The omit rule** applies only to models that existed before Brief 8. LevyRun, Levy, Deal, DealEvent and the other Brief 8 models are not omitted.
11. **AS's acceptance test.** Replace "prove the levies are identical" with a difference table for ledger review. It covers at least inactive Ownerships with no end date, shares that aren't whole, and times that aren't midnight.
    - Wire `UNOWNED` into the R6-B-1 exclusion, and `SHARES_NOT_WHOLE` into a refusal.
    - Collapse the apply function only. Resolving the setting stays a parameter (3.3).
12. **`ownership-period.ts` and `src/utils/apportion.ts`.** Name one owner for each.
    - Suggested: B1 owns both, and AS requests any signature change through B1's report.
    - State that `apportion.ts` keeps rotation for levies, and that D8's designated-holder tie-break is a separate function, so the two rules never share a code path.
13. **AS's list.** Add:
    - `src/controller/admin/assoc/**` and `src/controller/admin/association/**`;
    - `src/routes/admin/assoc/**` and `src/routes/admin/association/**`;
    - `src/services/books/levy-posting-plans.ts`, and the `bookRef` parts of `books.service.ts`.

    Also name `levy-arrears.service.ts:126` as the one line SW may change. Alternatively, SW keeps a synchronous `isModuleEnabled` and adds an async sibling.
14. **SA's list.** Add `src/validation/admin/sales/**` and `src/routes/admin/sales/**`. Forbid edits to `src/services/books/deposit-posting-plans.ts`.
15. **B1's catch-up fix.** Name `books-catch-up.service.ts:187`.
    - Read core: `ownersForPeriod`, or an Ownership read by period. Add no pm import.
    - Expect the golden-master stop rule if output 04 moves.
16. **`src/architecture/**`.** GU owns the checker.
    - Other sections may add `area-register.ts` lines, and delete their own now-stale allowlist lines, each in a marked block.
    - They must say so in the commit message.
17. **Order.**
    - GU's guard rules are committed first.
    - Every section checks against GU's branch with ADR-048's check-without-merge before each commit.
    - `spike/b9-gu-kernel` is not merged at integration.
    - GU gets a second port.
18. **The integration pass.** Name:
    - its owner: the orchestrator;
    - the merge order (suggested: GU-guards, B1, AS, SA, SW, AC);
    - that GU's map is the base, with the others' lines re-applied **above** GU's new folder rules.
19. **A4 and A1/A2.**
    - A4: the orchestrator owns document defects. Code defects in A's merged PM code go to a named section, under the golden-master stop rule.
    - A1 and A2 extend to the files in change 13.
20. **The ADR-004 amendment (R6-C-1).** Assign it to the orchestrator, to land before B1's D8 commit. Correct `ADR-046:553` (the resolver can't be in core) at the same time.
21. **The gate list.** Name the file, and have the orchestrator write the line from AC's report.
22. **G.** State that steps 8 and 9 need the human first (ADR-048:613). No section takes them as early-finish work; they aren't merely deferred.
23. **Receipts and notices.** Either assign the sukaan-web half (from `spike/b8-e-assoc-statement-pdf`), or narrow the test to the API's printable data. Either way, AS defines what "the levy notice" is.
24. **SW and AC characterisation outside the golden master.**
    - SW: a route-level test that PM routes answer unchanged for a Company with no Entitlement rows. The golden master doesn't run middleware.
    - AC: a mocked-S3 test that title evidence is uploaded `private`, with no filename in the key. The golden master doesn't run Spaces.
