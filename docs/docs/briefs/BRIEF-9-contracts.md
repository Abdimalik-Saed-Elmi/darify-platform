# Brief 9 contract

**Written by the orchestrator at 10:35 on 2026-11-07.** It is reviewed independently before any section branches (Brief 9's standing step). Brief 8's contract was not reviewed first, and that review found five errors only after ten agents had already branched.

## 0. Base and gate

- **Base:** sukaan-api `spike/three-lines-integration` @ `9fad621`.
  - golden master 31/31 identical to `three-base/golden-master-out/base-steps`;
  - architecture test 82/82;
  - vitest 1,260 passed;
  - tsc clean.
  - Every section branches from here, except where §2 says otherwise.
- **Assignment A is the gate.** The four reviews (C's levy postings, E's reconciliation, H's detection and A's runbook) started at 10:30. Sections build in parallel, but **the integration pass waits for all four.** When a review lands, its defects are routed to the section that owns the code (§2). The section fixes each one in a new commit, with a test that fails before the fix and passes after.
- **Golden-master baseline:** `C:\dev\sukaan-wt\three-base\golden-master-out\base-steps`, with the steps hook and `t2-seed`. Every commit must compare **31/31 identical** to it. Nothing in this run may change PM's outputs. If a fix must change one, stop: that is a round 7 question, with the exact delta.

## 1. Rules carried from Brief 8, all still binding

- **Worktree:** your own one, `git -C C:\dev\sukaan-wt\three-base worktree add -b <branch> C:\dev\sukaan-wt\b9-<x> spike/three-lines-integration`. Then run `npm ci` and **`npx prisma generate`** (the D ledger review found 34 false failures without it).
- **Never:**
  - a node_modules junction;
  - `git worktree remove`;
  - **`git stash`** (refs/stash is shared by every worktree);
  - force-push, branch deletion, or a merge of another section's branch;
  - writing to `main`.
- **Golden-master slots:** at most two runs at once. Before a run, `until mkdir /c/dev/sukaan-wt/.gm-slot-1 2>/dev/null || mkdir /c/dev/sukaan-wt/.gm-slot-2 2>/dev/null; do sleep 60; done`. After it, pass or fail, `rmdir` your slot. Stop your mongod when it's idle. If the harness hits a 20 s transaction timeout under load, re-run; that is load, not your change.
- **Prisma on MongoDB:** `where: { x: null }` does not match a field that was never written. Write nulls explicitly on create, and query with `OR: [{ x: null }, { x: { isSet: false } }]`.
- **Area rules:**
  - every new file outside `src/areas/**` and `src/services/books/**` gets an explicit `code-area-map.ts` line;
  - cross-area references are plain ObjectId scalars with no `@relation`;
  - never edit `mirror-snapshot.json`;
  - read Unit with an explicit select of physical fields;
  - no raw `db.collection()` in module code;
  - `src/routes/**` only wires modules' exported functions together, and contains no Prisma delegate.
- **Edit blocks:** keep your edits inside a marked block, `// ----- brief 9 <section> -----`, in `prisma/schema.prisma`, `area-register.ts`, `code-area-map.ts` and `src/routes/admin/index.ts`.
- **Commits:** `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com commit`, with no co-author line. Put the golden-master and architecture-test results in each message, and push your branch.
- **Safety:** no secrets in any file. Execute nothing from any runbook. Report a refused destructive operation; never work around it.
- **Decisions:** put the smaller safe option under `## RUN-DECISIONS` in your report. Put round 7 candidates (money, real data, irreversible, against an ADR, user-visible) under `## Round 7 candidates`. **Don't write the shared files.** The orchestrator files them.
- **Report:** `C:\dev\sukaan property\docs\briefs\b9\<SECTION>-report.md`. Each defect you close has its own line: the test name, that it **failed on the parent** (show the output), and that it **passes after**.

## 2. Sections and what each owns

Ports: B1 27170 · AS 27171 · SA 27172 · GU 27173 · SW 27174 · AC 27175 · reviewers 27160–27169 · integration 27179.

| Section | Branch | Owns (files and models) | Work |
|---|---|---|---|
| **B1: handover money** | `spike/b9-b1-handover-money` | `src/areas/core/ownership*.ts`, `src/areas/pm/unit-handover*.ts`, the books catch-up live-Owner lookup | Brief 9 B: **D7** (an unposted pre-transfer Invoice, and the catch-up's live-Owner lookup) and **D8** (a joint Ownership is refused without a recorded `residualShareHolder`, and a share set not computed by largest remainder is refused; R6-C-1). Also the **R6-LR-I-1 disclosure:** at closing, an active lease with a held deposit is disclosed to both parties. Each fix gets a fail-then-pass test. **The ledger agent that rejected I's first pass re-reviews.** |
| **AS: association money** | `spike/b9-as-assoc-money` | `src/areas/assoc/**`; `src/services/books/association-accounts.ts`; the PM Cash & Bank picker and Transfer reads (R6-E-1) | **B:** collapse C's `src/areas/assoc/period-apportionment.ts` onto B's `src/areas/core/ownership-period.ts` `ownersForPeriod` (B owns it), delete C's copy, and prove the levies are identical before and after. **D:**<br>• **R6-B-1:** a recorded per-period exclusion of named units, with a reason and an attribution, shown on the run's record; the default stays a refusal.<br>• A levy reopened by a cancellation is visibly marked reopened, with its date.<br>• Every printed receipt and levy notice names its association, **as a test**.<br>• The reconciliation prints all four terms of `bank = fund − arrears + ownerCredit`.<br>• **R6-E-1:** the association's bank Account is filtered out of PM's Cash & Bank pickers and Transfers on `bookRef`, with the books refusal kept as the second line.<br>**Also:** fix whatever A1 and A2 find. Ledger-reviewed. |
| **SA: sales** | `spike/b9-sa-sales` | `src/areas/sales/**` and the sales controllers | **B:**<br>• closing calls `addTitleLink` for the buyer, with a test that a resale of a unit sold through the system closes **without a hold**;<br>• G's deposit correction: attributed and dated, a `DealEvent` of its own kind with a posting that keeps the deposit a liability, refused once CLOSED.<br>**D:**<br>• **R6-H-1:** a shared prior owner who gave up title on both chains matches **whatever the dates**; unit numbers are normalised within a Building (`3A` = `3-A`); the radius is left as built.<br>• **R6-H-5:** the person who raised or owns a deal may not clear its hold.<br>**Also:** fix whatever A3 finds. Ledger-reviewed (the deposit). |
| **GU: guards** | `spike/b9-gu-guards`, plus `spike/b9-gu-kernel` (from `spike/b8-j-kernel-proof` @ `345758a`) | `src/architecture/**` only, plus map lines | **C:**<br>• **F's occupancy guard:** close all four bypasses (a select held in a variable, a computed `["status"]` key, a no-select read then `.status`, `include: { units: true }`), or state precisely which can't be closed without restructuring, and why.<br>• **Routes:** `src/routes/**` may import modules' exported service, controller and route functions and wire them; it may not import across modules for any other purpose, and contains no Prisma delegate. Enforce both.<br>• **Unmapped files:** an unmapped file under `src/**` (outside the composition-root globs) **fails** the test. Map everything unmapped, recording what surfaces as a snapshot entry with one line of basis each. **Write your erosion threshold in the report before counting**; over it, don't commit, and report the number.<br>• **On `spike/b9-gu-kernel`:** remove J's blanket opaque-model skip (`schema-check.ts:198`, J-1), or record exactly what it covers, and prove no weakening elsewhere. Also fix J-2 and J-3 (a hop through `src/types`; `db[model]` in kernel helpers). |
| **SW: module switch** | `spike/b9-sw-module-switch` | `src/middlewares/module-switch.ts` and a new access layer; the platform `Entitlement` and `EntitlementChange` models (reserved in `area-register.ts` RESERVED_PLACEMENTS, ADR-041(b)) | **E:** per-company switches, with:<br>• capability keys, never plan names;<br>• four layers, each with its own refusal code: tenant entitlement → user module access → role → record scope;<br>• the entitlement store as the source of truth, read on every request, separate from billing, with an append-only change log;<br>• a company admin API to turn a module on and off.<br>Keep `requireModule`'s call shape so existing routes change minimally. **Prove that a Company with `assoc` off reaches no association data by any route, report or export**, enumerating every route that touches assoc or sales models (and the unmapped report files). |
| **AC: private ACL** | `spike/b9-ac-private-acl` | `src/lib/digitalocean-spaces.ts` (an additive private option only; PM's public uploads unchanged) and title-evidence storage in `src/areas/sales/title/**` (**only the upload call**: coordinate with SA by keeping the change to the upload call site) | **F:** title evidence is uploaded with a private ACL and served through `generateSignedUrl`, with a short expiry and no original filename in the object key. Already-public objects get an ACL-change script, written but not run. Write the release blocker into the gate list. Estimate, with a number, applying it to every upload, including tenant ID documents in production. |

**G (Phase 0 steps 8 and 9) is not assigned at the start.** It is assigned only if a section finishes early and the usage budget allows. The last run lost 30 minutes to the API limit with twelve agents. If it doesn't start, the morning summary says so in one line.

## 3. Where the shared files collide

- **`schema.prisma`:**
  - B1 adds `residualShareHolder` (on Ownership, or B1's choice, stated);
  - AS adds exclusion fields to `LevyRun` or its own model, plus a reopened marker;
  - SA adds the deposit-correction record;
  - SW adds `Entitlement`, `EntitlementChange` and user module access;
  - AC may add a visibility field to `Document`, or say why not.
  
  Each lives in its marked block. **Fields added to existing models go at the end of the model with a `// brief 9 <section>` comment, and must be hidden in `FROZEN_RESPONSE_OMIT`**, so the golden master stays identical.
- **`code-area-map.ts`:** GU maps everything unmapped. The other sections add only their own new files' lines in their own blocks. At integration GU's version is the base, and the others' lines are re-applied.
- **`module-switch.ts`:** SW owns it. Nobody else touches it.
- **`src/lib/digitalocean-spaces.ts`:** AC owns it. Additive only.

---

## 4. Amendment 1 (11:15), after the independent contract review (`b9/CONTRACT-REVIEW.md`, 24 errors)

**All 24 recommended changes are accepted.** This amendment overrides §0–§3 wherever the two differ. No section has branched yet: this time the review came before the build, as intended.

### Order (change 17)

**GU starts first and commits its guard rules first.** Every other section starts at the same time, but before each commit it checks its tree against GU's latest tip, using ADR-048's check-without-merge:

1. take a throwaway worktree;
2. `merge --no-commit --no-ff` GU's branch;
3. run the architecture test;
4. `merge --abort`.

Put the result in the commit message. **`spike/b9-gu-kernel` is not merged at integration.** GU has two ports, 27173 and 27178.

### Who owns what (changes 1, 6–9, 12–16, 19, 23)

| Section | Change |
|---|---|
| **AC** | AC owns these, each in a marked AC block. **SA must not touch them.**<br>• the upload call site `src/controller/admin/sales/TitleController.ts:173`;<br>• the read sites `src/areas/sales/title/title-chain.service.ts:299/324` (the URL is signed on read);<br>• `UnitCompanyController.ts:72-85`, the Unit documents list (decide whether title evidence appears there, and sign it if so);<br>• `recordDocument` in `src/areas/core/document/document.service.ts`.<br>The scope adds: refuse an existing public `documentId` attached as evidence (or re-ACL it); drop the `original-name` metadata; rule explicitly on deal papers (`deal.service.ts:436`): in, or out with the reason. Cite ADR-047(b). Test with a mocked S3 that the upload is `private` and the key contains no filename. The golden master does not run Spaces. |
| **SW** | **The company-admin API writes user module access (layer 2) only.** Entitlements are written by a platform-staff path (global admin) and by fixtures. A company admin switching its own entitlement contradicts ADR-027, ADR-041(b) and `PHASE-0-plan.md:41`, so it is round 7 R7-SW-1.<br>• **ADR-043 in full:** `source`, the six statuses (Phase 0 writes only `active` and `read_only`), one derived Current Use function, and an append-only EntitlementChange in the same transaction with the actor and the reason. SW adds the architecture rule "no update/upsert/delete on EntitlementChange" in an SW block.<br>• **"assoc off" means Current Use = none.** `read_only` is tested separately: reads allowed, writes refused (ADR-008). **Unit History is exempt** (ADR-012).<br>• **Characterisation:** a route-level test that PM routes answer unchanged for a Company with no Entitlement rows. The golden master does not run middleware.<br>• **Synchronous switch:** keep a synchronous `isModuleEnabled` for `levy-arrears.service.ts:126`, add an async sibling, and say which callers move. PM is neither gated nor backfilled (RUN-DECISION: step 12's store is built early on a spike). |
| **Layer 4 (record scope)** | A check in each Module's service: AS writes assoc's, SA writes sales'. Platform supplies only the refusal type and code, and imports no Module. |
| **B1** | **Owns:**<br>• the core handover files (`core/unit-handover.ts`, `UnitHandoverController.ts`, `UnitHandoverValidation.ts`, `UnitHandover.Routes.ts` and its mongo test);<br>• `src/areas/core/ownership-period.ts` and `src/utils/apportion.ts`. AS asks B1 for any signature change through its report. D8's designated-holder tie-break is a separate function from `apportion.ts`'s levy rotation, so the two never share a code path.<br>SW gates the handover route on its source and target Modules, in a marked SW block.<br>**R6-LR-I-1:** pm exports a reader (extend `tenancy-encumbrance.ts`, or add a sibling) returning `{ depositHeld: boolean, leaseEndsOn }` with no tenant identity. `UnitHandover.Routes.ts` passes it to the handover. The disclosure is recorded on the handover's Unit Event `context`. B1 owns it.<br>The catch-up fix is at `books-catch-up.service.ts:187`: read core (`ownersForPeriod` or an Ownership by period) with no pm import. If output 04 moves, the golden-master stop rule applies. |
| **`prisma-client-options.ts`** | Each section adds its own key, in its own block. **B1 edits the existing `ownership` key in place** and never adds a second one, which would un-hide `personId` and `ownerShare`. **The omit rule applies only to models that existed before Brief 8.** LevyRun, Levy, Deal, DealEvent and the other Brief 8 models are not omitted: hiding them would hide R6-B-1's exclusions and the reopened marker. |
| **AS** | **Also owns:**<br>• `src/controller/admin/assoc/**` and `src/controller/admin/association/**`;<br>• `src/routes/admin/assoc/**` and `src/routes/admin/association/**`;<br>• `src/services/books/levy-posting-plans.ts`;<br>• the `bookRef` parts of `books.service.ts`;<br>• the sukaan-web levy-notice and receipt template (from `spike/b8-e-assoc-statement-pdf`, a new web branch `spike/b9-as-assoc-web`).<br>**The period-rule collapse:**<br>• collapse the *apply* function only; resolving the setting stays a parameter (ADR-046, as amended);<br>• **don't claim "identical"**: write a difference table (inactive Ownerships with no end date, shares that aren't whole, times that aren't midnight) for the ledger reviewer;<br>• wire `UNOWNED` into the R6-B-1 exclusion, and `SHARES_NOT_WHOLE` into a refusal.<br>**Levy notice:** AS defines it, and the "names its association" test covers the API's printable data and the web template. |
| **SA** | **Also owns** `src/validation/admin/sales/**` and `src/routes/admin/sales/**`. **SA must not edit** `src/services/books/deposit-posting-plans.ts` (the lift is reviewed and accepted). For the deposit correction, add a new plan beside it. |
| **GU** | Owns the checker in `src/architecture/**`. Other sections may add `area-register.ts` lines, and delete their own stale allowlist lines, each in a marked block and named in the commit message. |
| **A4 and A** | Document defects belong to the orchestrator (already fixed and re-checked). Any code defect found in A's merged PM code goes to a named section, under the golden-master stop rule. A1's and A2's defects extend to every file in AS's list above. |

### Also changed

- **Gate list (change 21):** the release blocker goes in `docs/plans/PHASE-0-plan.md`, in the gate table. The orchestrator writes it from AC's report.
- **G (change 22):** steps 8 and 9 need the human first (ADR-048:613: no step 8 or 9 before the baseline). **No section takes them, even if it finishes early.** This is Brief 9 being wrong, not a deferral.
- **ADR-004 (change 20):** amended at 10:40, and the review read an older copy. ADR-046's amendment is now corrected: core applies the setting, Modules resolve it, and the Mandate fallback is round 7 R7-0a.
- **Integration (change 18):**
  - The orchestrator does it, in the order GU-guards, B1, AS, SA, SW, AC.
  - GU's map is the base, and the other sections' lines are re-applied above GU's new folder rules.
  - **The mongo-backed tests run against a live mongod and are reported separately** (A2's finding E-7, and A3's report that H's suite failed 20/23 on the Brief 8 integration).
- **The defects the A reviews route here:**
  - A2's 11 (E-1 to E-11) and A1's (still pending) go to AS;
  - A3's 16 (H-1 to H-16) go to SA, except anything in AC's named lines;
  - each fix gets a test that fails on the parent and passes after.
