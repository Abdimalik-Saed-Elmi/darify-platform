# Brief 8, section A: close round 5's build consequences (final, 09:26)

**Section agent A.** Mongods: 27140 (section) and 27153 (p6), both mine; no other database touched. Nothing from the runbook was executed. Docs-repo files edited, **not committed** (the orchestrator commits them).

## Branches and tips

| Repo | Branch | Tip | From | What |
|---|---|---|---|---|
| sukaan-api | `spike/b8-a-round5` | `d5c776e` | `spike/three-lines-base` `9043585` | item 4 `7e96918` (delete `pdfGenerator.ts`); items 2+3 `d5c776e` (the report's two groups, and the R5-A2-2 count in the survey) |
| sukaan-api | `spike/b8-a-branch-map-held` | `d9ff804` | `9043585` | item 1, **held** (see below): the branch-folder mapping plus its 3 snapshot entries, ready to cherry-pick |
| sukaan-api | `spike/b8-a-p6` | `95c700d` | `36ed122` (port) | item 5: the R5-P-6 real-MongoDB test (it reproduces) |
| sukaan-web | `spike/b8-a-split-report` | `c37398f` | `main` `09a6374` | item 3's screen: two sections in `SplitProblemsAlert.tsx` |

Worktrees: `C:\dev\sukaan-wt\b8-a`, `C:\dev\sukaan-wt\b8-a-p6`, `C:\dev\sukaan-wt\b8-a-web`. All pushed. No force-push, no deletion, no merge.

## Item by item

### 1. Map `src/controller/admin/branch/**` to platform: done, and **held, not committed on the section branch**

**The threshold, written before the count** (06:17, before the mapped run; the full text was in this file before the count was added):

> **More than 6 new allowlist entries is erosion, not measurement.** The reason: the nearest comparable file already under the check, `CompanyUsers.Controller.ts` (the company screen's identity writer, the same role, mapped to platform), carries 6. **A second condition, independent of the number:** any entry that is a write into another area's model, or an import of another area's code (not a model read), is also a stop. The R5-C-8 basis covers existing reads being measured, not new kinds of dependency.
>
> *Disclosed at the time:* before writing it I had read R5-P-3 ("its existing Building and StaffAssignment reads") and grepped the folder's `prisma.<model>` uses (user, building, staffAssignment). So I expected about 2 entries. The number was not set blind.

**The count (06:31): 3 entries, 54/55.**

| # | Key | Kind | Basis recorded |
|---|---|---|---|
| 1 | `Branch.Controller.ts -> import:src/controller/admin/building/BuildingController.ts` | **import of core code**: the file is a 9-line re-export of seven core Building handlers (the legacy `/branches` routes) | snapshot of crossings newly brought under the check (ADR-041; R5-C-8, R5-B-3). It goes when the alias is mapped to core with its target, or removed with the legacy routes |
| 2 | `BranchUsers.Controller.ts -> model:Building` | read (:38, :142, :260, :378) | snapshot; the same crossing as `CompanyUsers.Controller.ts -> model:Building`; legal under the kernel split |
| 3 | `BranchUsers.Controller.ts -> model:StaffAssignment` | **write** (`tx.staffAssignment.create`, :194) | snapshot; ADR-041(a), ADR-015: it goes with step 11 |

**3 is under 6, but my second condition fires twice** (entry 1 is an import, entry 3 is a write). So, by my own pre-registered rule, the mapping is **not committed on `spike/b8-a-round5`**. Instead it is committed and pushed, gated (55/55, GM 31/31), on **`spike/b8-a-branch-map-held` `d9ff804`**: one cherry-pick once someone decides.

**What argues for committing it anyway** (for the decision, not to soften the stop):
- the sibling's own allowlisted `CompanyUsers -> StaffAssignment` is also a write (`updateMany`/`upsert`), so entry 3 is not a new *kind*;
- entry 1 is an alias, and the honest alternative is to map `Branch.Controller.ts` and the empty `BranchReport.Controller.ts` to **core** with their target. That leaves 2 entries, both the same kind as existing ones.

My second condition was stricter than precedent. Writing it down was the point; I did not move it after seeing the count.

**A second finding that blocks landing it with the port as it stands.** I applied the mapping in memory on `36ed122` (the port), then reverted it. The result is **5 failures**: the 3 crossings; entries 1 and 2 refused as "a new platform -> core crossing even if allowlisted" (the frozen 8 may only shrink); and the port-use pin, because `BranchUsers.Controller.ts` stops being an *unmapped* caller. So integrating port + mapping needs an ADR-level decision (round 6 candidate 1).

### 2. R5-A2-2 read-only pre-release survey: **it already existed. Extended, not rebuilt.**

**Brief wrong, part 1:** the survey is `scripts/gateway-overpayment-survey.ts` (`fd7d692`, release condition 4), whose header already cites R5-A2-2. It is in the base. Building a second one would have duplicated it. **What was missing:**
- **R5-A2-2's own number was never printed.** "Invoices whose splits put rent over billed, with a gateway payment" spans both groups, while the survey printed only `OVER_TOTAL` (any charge) and `RENT_OVER_WITHIN_TOTAL` (rent) apart. It now prints `rentOverGateway` and `rentOverGatewayExcess` per Company, and a summary line: `R5-A2-2: N gateway-paid Invoice(s) with rent paid over what was billed, X of rent over in all`.
- **A rent double count inside an over-total Invoice was invisible.** For example, 1300 paid on 1200, all on rent, with the deposit unpaid: 100 is excess and 600 is rent taken twice, but the survey said `OVER_TOTAL` and nothing else. It now counts `overTotalWithinOver` and prints each hit's `overWithinTotal`.
- **The grouping is now the split report's own function** (`classifySplitProblem` in `charges.ts`), so the survey and the report cannot disagree.

**Read-only proven:** the existing mongo test (a real mongod, synthetic data) asserts the database is byte-identical before and after, and it now also asserts the new columns and line: 3/3. The guards are unchanged (explicit `DATABASE_URL`, `--confirm-database`, exit 2 before connecting). Unit tests: 9/9 (7 extended, 2 new).

### 3. The split-problem report in two groups: done (API and web)

- **API** (`payment-split.service.ts`, pm): each problem now also carries `group` (`RENT_OVER_WITHIN_TOTAL` | `OVER_TOTAL`), `excess`, `overWithinTotal` and `groupReason` (`SPLIT_PROBLEM_REASONS`). **Fields are added only:** the array, its order and every older field are unchanged, and a test pins the key set. `OVER_TOTAL` = total paid > total billed + 0.02 (the overpay checks' tolerance). Everything else is the act-now group.
- **It can reach empty:** a within-total row is cleared by "Fix split" (a test fixes it and asserts that the act-now list is `[]`). An `OVER_TOTAL` row is refused by every re-split (`fixPaymentSplit` is unchanged, R5-A2-1 (a)), so it sits in the acknowledged group, never in the act-now list.
- **Web** (`SplitProblemsAlert.tsx`): the act-now box is unchanged in look and wording, with Fix split. A separate slate box below it says "N invoices were paid more than they billed — known, waiting for a fix", shows the reason, has **no Fix split**, and shows the excess and any `overWithinTotal` in red ("Also X put on a charge already paid, inside the invoice's total"). An older API (no `group`) puts every row in act-now, so the screen behaves exactly as today. `tsc --noEmit` is clean in its own worktree (`npm ci`). ESLint could not run: the repository's ESLint config fails to load (`@eslint/eslintrc` config validation) before any file is linted. That is pre-existing.
- **Golden master: no delta, and none expected.** The harness never calls `GET /accounting/split-problems` (`scripts/golden-master/scenario.ts` has no call; it exercises only `fixPaymentSplit`, at P22, which is unchanged). So ADR-048's "reviewed delta" is **empty: 31/31 identical**. This change is money-adjacent, but reporting only: it writes nothing and changes no posting.

### 4. Delete `src/utils/pdfGenerator.ts`: done, `7e96918`

No callers: `git grep -n -i pdfGenerator` over the tree finds only the file, and neither export (`generateInvoicePDF`, `generateReceiptPDF`) is named elsewhere. It was pdfkit's only importer. `pdfkit` and `@types/pdfkit` stay in `package.json` (RUN-DECISION 2).

### 5. R5-P-6 on real MongoDB: **it reproduces. A live defect, filed as O7.**

On `spike/b8-a-p6` (from `36ed122`, `npm ci`), with a mongod on 27153 and dbpath `C:\dev\sukaan-wt\.mongo-b8-a-p6`, using the real Prisma client, transaction, audit writer and bcrypt:
- the owner login control: **201**;
- a **TENANT login with `tenantId`: 500** `{"error":"Failed to create user"}`. The swallowed error is `User not found`; 0 Users are written and the profile is left unlinked;
- a TENANT login without `tenantId`: **400**. **So the company screen cannot create a tenant login at all.**

The same call is at line 477 in `Backend` (the production baseline copy), `release/tier1-live` and the base. The snapshot pins real behaviour, so **nothing is recaptured** (R5-B-4 applies only to a non-reproduction). Filed as **`EXISTING-DEFECTS.md` O7**, with the one-line fix (read through `tx`) and a proposed **High** priority. The workaround is the tenant screen, which links an existing login outside any transaction.

**R5-RC5-1's gap is filed as M12, and the brief is partly wrong here (part 2):** **RC6 (`eda7092`, already in the base) fixed it.** `initiateInvoiceWaafiPayment` now sizes the charge from a re-read after reconcile (`waafi-invoice-payment.service.ts:1321-1345`). The gap is live in production only. The "Phase 1 fix" is therefore just releasing RC6, plus a regression case added to P1-M8. Historical over-charges already show as `OVER_TOTAL`.

### 6. Docs edits (uncommitted)

- **`plans/BASELINE-CUTOVER-plan.md` §7.1:** `RELEASE_WINDOW_START` and `UNIQUENESS_CUTOFF` are written in as required variables with no default and **equal**. It says what the operator sets (one recorded ISO instant with a zone, exported into both), when (after the instant has passed and payment entry is paused, before `deploy.sh`), and what happens on later deploys (the same values every time; a different one gives `CONFLICT`, exit 1, nothing changed). **Brief/plan wrong, part 3:** §7.1's command `node dist/scripts/indexes-up.js` would have failed on the night. That file is never built (`rootDir: ./src`), it lacked `--confirm-database`, and `DATABASE_URL` lives only in `.env`, which the script refuses to read. The line is corrected to the script's own invocation, and **how `deploy.sh` supplies `DATABASE_URL` is flagged as undecided** for the release review.
- **§2 gains A7**, the R5-A2-2 survey, run in the same session as A3 and the counter-floor survey: "the three run together".
- **`ops/DROPLET-RUNBOOK.md`:**
  - a **Pre-flight (P1–P3)** before step 1, with the Vercel check: a first-match decision table and no judgement. 6.1 now copies its answer, and 6.4/10S.4 are unchanged, so 10S.4 either runs on night 1 or is knowingly skipped;
  - **N2.0, "Demo logins off"**, first on night 2 (and the next evening at the latest), only if step 7's "of which active" is above 0. It uses a 6-hour scoped `readWrite` user and one script that aborts unless the count still equals step 7's, sets `isActive: false` on those logins only, and prints rollback ids. There is a rollback row, and step 7's Record now captures "of which active";
  - the three surveys named together in "Waiting on you".
  - **Brief wrong, part 4:** the A3 duplicate survey and the counter-floor survey are **not in the runbook**. They are in the cutover plan §2, and the runbook explicitly leaves them to "the cutover's survey session". So the survey went into plan §2 beside them, and the runbook only names the three together. There is also **no "step 0"** in the runbook, so the pre-flight sits before step 1.
- **`decisions/ADR-019` and `ADR-041`:** "the only platform -> core edge" is replaced by exactly the required wording: the only one the check can see and the only one permitted by rule; 8 older crossings frozen, may only shrink; `include` reads not followed, 3 known platform -> core reads pass that way (R5-P-12: 23 keys, 14 files). They also say the port is not in the base; the branch-mapping's two extra keys and the 5-failure probe; that the **kernel split (R5-B-6, decided) removes the port** and the ruled-edge machinery; and **R5-C-2: the kernel split dissolves the shim split** (part 1 to kernel, part 2 in core).
- **`plans/PHASE-1-tasks.md`:** appended **P1-PDF-FONT**, the Inter finding. Six templates name `"Inter"`, while `next/font/google` registers `--font-inter` under a generated family, so every PDF has used a fallback font. The fix is one line (or one shared constant), done with the template work, with acceptance criteria. Also a short **P1-L update** (decided: the kernel split).
- **`findings/EXISTING-DEFECTS.md`:** **O7** (above) and **M12** (above), with two triage rows.

## Reuse table (R5)

| Kind | What | Lines |
|---|---|---|
| Reused unchanged | `overpaidCharges`, `allocatePaymentsChronologically`, `invoiceChargeAmounts`, `totalOfCharges`, `TOLERANCE` (charges.ts); `listSplitProblems`'s selection and `fixPaymentSplit` (unchanged); the survey script's guards; the survey's mongo-test harness; the FakePrisma C5 test setup; `golden-master:mongo`; the characterisation test's `call()` shape | 0 changed |
| Extended or parameterised | `gateway-overpayment-survey.ts` (+3 Company fields, +2 hit fields, now on the shared classifier); `scripts/gateway-overpayment-survey.ts` (+3/+2 columns, +1 summary line); `listSplitProblems` (+4 fields per row); `SplitProblemsAlert.tsx` (two sections, one row component) | +40, +36, +25 API; +106/−52 web |
| Lifted (from → to) | none. The classifier is new and lives beside its inputs in `charges.ts` (pm); both callers are pm | 0 |
| New | `classifySplitProblem` (+32 in `charges.ts`); tests: +24 charges, +63 C5 report groups, +40/12 survey unit/mongo, +122 R5-P-6 mongo test (p6 branch); the held map line (+6) and 3 allowlist entries (+5) | about 300, most of it tests |
| Deleted | `src/utils/pdfGenerator.ts` | −about 500 |

## Golden master and architecture test

Every API commit: `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed t2-seed` on mongod 27140, compared with the orchestrator's `three-base/golden-master-out/base-steps` (`9043585`). My own base run (`a-base`) is **31/31 identical** to it.

| Commit | Architecture | tsc | GM vs base-steps | Tests |
|---|---|---|---|---|
| `d9ff804` (held map) | 55/55 (54/55 before the entries) | clean | 31/31 | — |
| `7e96918` (delete) | 55/55 | clean | **31/31** on the re-run. The first run was 28/31: P01 answered 500 because a Prisma interactive transaction expired (20,409 ms > 20,000 ms) on the saturated machine. The re-run, with nothing changed, is clean, and its log has no expired transaction | — |
| `d5c776e` (report + survey) | 55/55 | clean | **31/31** (one earlier attempt was killed by the session memory reaper during the 08:40 stall, before it compared; re-run at 09:11 on a slot, clean) | financial 242 passed / 3 skipped; survey mongo 3/3 |
| sukaan-web `c37398f` | n/a | clean | n/a (web) | ESLint config broken, pre-existing |
| `95c700d` (p6) | 67/67 | clean | hookless `--from-seed port-seed` on 27153 vs `port-4a`: 28/28 | new mongo test 3/3 |

## Contract amendment 1: what it changed for me

Only **A9**: my code-map line was moved out of the platform folder list into a marked `// ----- brief 8 section A -----` block, and the 3 allowlist entries are marked the same way, before the held commit. Nothing else needed redoing: I add no models, no new files outside existing pm/test locations (A2), and no cross-area references (A3). The orchestrator's two later rules were followed from receipt: GM slots (every run after the notice held a slot; the deletion's re-run had started just before it) and no `git stash` (never used).

## RUN-DECISIONS

1. A: the R5-A2-2 survey already existed (`fd7d692`); extended it (R5-A2-2's own count, plus the over-total-with-rent-taken-twice count) instead of writing a second survey.
2. A: the `pdfkit` / `@types/pdfkit` dependencies are kept after deleting their only importer; removing them changes `package-lock.json` and is a separate change.
3. A: the split report gains fields only (`group`, `excess`, `overWithinTotal`, `groupReason`); the array, order and older fields are unchanged, so an old web build still works.
4. A: the act-now group (`RENT_OVER_WITHIN_TOTAL`) holds any charge over within the total (a deposit chosen twice included), because the deciding property is "a re-split clears it"; the name is kept as round 5 wrote it.
5. A: the A7 survey goes in cutover plan §2 beside A3 and the counter-floor survey (where they live); the runbook names the three together but does not duplicate their blocks.
6. A: the runbook pre-flight sits before step 1 (the runbook has no step 0).
7. A: demo logins are switched off with `isActive: false` (reversible, no delete), through a 6-hour scoped database user, because the live UI has no platform-level deactivate and the company-level one needs the leaked demo password.
8. A: the R5-P-6 evidence is a committed, skip-by-default mongo test on `spike/b8-a-p6`, not a one-off script.
9. A: the web half of the report split is on its own sukaan-web branch from `main` (the file is unchanged on every web branch).

## Round 6 candidates

1. **The branch-folder mapping (contradicts an accepted pin; architecture).**
   - **Question:** commit `d9ff804` as is, or first re-map the alias file to core?
   - **Then, with the port:** grow `PRE_PORT_PLATFORM_TO_CORE` from 8 to 10 and the caller pin by an ADR-019/041 amendment, or repoint `BranchUsers -> Building` before the port lands?
   - **Options:** (a) cherry-pick `d9ff804` as it is; (b) map the two alias files to core and keep 2 entries; (c) leave the folder unmapped until the kernel split, which makes platform -> core legal anyway.
   - **Default followed:** held (none committed on the section branch), per my pre-registered stop.
   - **If wrong:** (a) or (b) is one cherry-pick or a two-line edit. Integrating with the port needs the amendment either way. Under (c) the identity writer stays unchecked, which round 5 called worse.
2. **O7's tier (a difference a user would notice).**
   - **Question:** fix "the company screen can't create a tenant login" in the next small release, or in Phase 1?
   - **Default followed:** proposed High, next small release after the Tier 2 baseline.
   - **If wrong:** Tier 3 / Phase 1 if the client confirms nobody uses that screen for tenants. The fix is one line plus its test, and it changes a 500 to a 201.
3. **An OVER_TOTAL Invoice that also took rent twice inside its total (money).**
   - **Question:** it is shown in the acknowledged group, flagged in red with the mis-split amount, because `fixPaymentSplit` refuses every re-split while the total is over (R5-A2-1 (a)). Should a re-split that reduces the over to exactly the excess be accepted, so the mis-split part becomes clearable now?
   - **Default followed:** no rule change (R5-A2-1 said the fix doesn't belong in the overpay rule). The amount is visible, and `overTotalWithinOver` counts it before the release.
   - **If wrong:** `fixPaymentSplit` tolerates over ≤ the Invoice's excess on one charge. That is a rule change, and ledger review is needed.
4. **How `deploy.sh` gives `indexes-up` its `DATABASE_URL` (irreversible night-of-release risk).**
   - **Question:** export it from `.env` in the deploy step, or have the operator set it by hand?
   - **Default followed:** none chosen; flagged in §7.1 for the release review.
   - **If wrong:** the step exits 2 on the night, before `pm2 restart`.

## Anything in the brief that is wrong

1. **"Build the read-only pre-release survey for R5-A2-2"**: it was built in brief 6 (`fd7d692`, header cites R5-A2-2) and is in the base. What was missing was R5-A2-2's own count and the hidden mixed case (item 2).
2. **"`initiateInvoiceWaafiPayment` reads the Invoice before reconcile … with a Phase 1 fix"**: RC6 (`eda7092`, in the base) already fixed it. It is live only because production has neither RC5 nor RC6.
3. **"Add the survey to the runbook beside the A3 duplicate survey and the counter-floor survey"**: those two are not in the runbook. They are in cutover plan §2, and the runbook defers them to the cutover's survey session.
4. **"Before step 0"**: the runbook has no step 0.
5. **§7.1's `node dist/scripts/indexes-up.js`** (in the plan, not the brief): not a file the build produces, missing `--confirm-database`, and with no explicit `DATABASE_URL`. It would have failed on the night.
6. **"8 frozen" will not stay 8** once R5-C-8's mapping meets the port: 2 more platform -> core keys appear (item 1).

## Housekeeping

Mongod 27153 is stopped. Mongod 27140 is stopped too. Golden-master outputs are in the gitignored `golden-master-out/` of each worktree. The scratch scripts are under the scratchpad's `a-section/`.
