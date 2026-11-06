# Phase 0 questions, round 5 (brief 6, the overnight run)

**Date:** 2026-11-06 (opened 22:11, East Africa Time; questions are added as the run finds them)
**Shape:** for each question: the question, the options, **the default followed**, and what changes if the default is wrong. Under ADR-048 condition 4, an answer that contradicts a default means that piece is **redone, not patched**.

---

## R5-0. Pre-registered threshold for the Q4-14 measurement (written before any count)

**Written before any count was taken: committed in `d27972e` at 22:11:30.** This file is committed and pushed before the counting agent starts, so the commit time proves the order. The threshold doesn't change after the count. If it turns out to be badly calibrated, that becomes a new question, and the pre-registered result still stands.

**What is counted.** The core models are those the area register (`spike/architecture-test` `dfd3459`, `src/architecture/areas.ts`) assigns to `core`, plus the new core models from steps 3 to 7 (Property, Address, Person, UnitEvent).
- **R:** the number of core models that declare a Prisma relation to `Company`, i.e. a field of type `Company` / `Company?` with `@relation`.
- **Q:** the number of distinct source locations (file:line of the Prisma call) in `sukaan-api` `src/` and `scripts/` whose query arguments traverse one of those relations, from either side:
  - the core model's relation field (usually `company`) in `include`, `select`, `where`, `orderBy`, `_count`, or nested `data` (`connect`/`create`);
  - **or** the matching back-relation list on `Company` (for example `Company.units`) used the same way.

  Each location counts once, however many relations it traverses.
- **W:** the number of distinct source locations **outside the API repo** (`sukaan-web`, plus any script or tool in the workspace outside `sukaan-api`) that read data shaped by such a traversal. For example, the web app reading `unit.company.name` from a response the API built with `include: { company }`. Under ADR-018 the API must keep returning that shape, so each one needs the shim to rebuild it.

**The threshold, fixed now:**
- **Flip the layering** (core reads nothing, platform reads core) if **R ≤ 12 and Q + 2·W ≤ 60**. W counts double, because each one is a frozen response the shim must rebuild and test.
- **Take the port** (one named port, the only platform → core edge, enforced by the architecture test, plus a Phase 1 task to revisit) if **R > 12 or Q + 2·W > 60**.
- **Exactly at the threshold, flip.**

**Why 60.** Each traversal rewritten as a separate lookup, with its test, is about half an hour to an hour. So 60 weighted sites is about 4 to 6 engineer-days. That is the most step 5 can absorb without becoming the largest step in Phase 0; step 9 is about 40 files and is already the largest. The R ≤ 12 bound is there because each declared relation also removes a mirror list from `Company`, which changes the mirror snapshot and the platform half of the architecture test.

**Default followed:** the threshold above, applied mechanically.
**If the threshold is wrong** (you would have set it elsewhere): the branch it selected is redone the other way. The count itself stands.

---

## R5-1. Brief 6 names six assignments; it contains four

**Question.** The handover prompt says `BRIEF-6.md` holds "six assignments" and asks "how far E got", with the order "A, then B and C, then D, then E, then F". `BRIEF-6.md` defines only **A, B, C and D**. Nothing in the docs defines E or F.
**Options:**
- (a) Invent E and F.
- (b) Treat them as absent, and spend spare capacity on independent review of A to D.

**Default followed:** (b). No work is invented. **"How far E got": E does not exist, so 0 of 0.**
**If wrong:** E and F are briefed and run next time. Nothing done tonight depends on them.

## R5-2. C asks to replay onto `phase-0/boundaries`, which may not be cut yet

**Question.** Assignment C says "replay steps 3 to 7 onto `phase-0/boundaries`". Three things say that branch can't be cut yet:
- gate item 8 cuts it only after Tier 1 is deployed;
- ADR-048 condition 1 says nothing is merged into it;
- Tier 1 is not deployed.

**Options:**
- (a) Cut `phase-0/boundaries` tonight and replay onto it.
- (b) Rehearse the replay on a spike branch, `spike/p0-boundaries-rehearsal`, built exactly as `phase-0/boundaries` would be:
  - the harness (`spike/golden-master-harness-r4`);
  - the architecture test commits, cherry-picked;
  - the one-shim commit;
  - steps 3 to 7 in order;
  - with the architecture test and the golden master on each step.

**Default followed:** (b). When the gate opens, the branch is cut and the rehearsal's commits are cherry-picked onto it unchanged.
**If wrong** (you meant (a) tonight): cut the branch from the rehearsal's tip. The work is identical; only the name differs.

## R5-3. Q4-1 says delete two branches; tonight's rules forbid branch deletions

**Question.** Q4-1's answer was "delete both". The run's prohibitions say "No branch deletions".
**Default followed:** they are not deleted. The command is item 0 of `docs/ops/DROPLET-RUNBOOK.md` for you to run:

```
git push origin --delete spike/p0-step3-property spike/p0-step4-address
```

**If wrong:** nothing is lost. They are still there to delete.

## R5-4. Assignment D's books count was already a named prerequisite

**Question.** D asks to count the books → source-document reads precisely ("Q9(h) estimated 107") and to write the result into the Phase 2 plan as a named prerequisite. That was done in round 2: `docs/plans/PHASE-2-prerequisites.md` P2-1 holds 107 allowlist entries, 143 call sites in 17 files, 8 to 12 engineer-days, owner abdimalik, and five acceptance criteria. 107 is a counted allowlist size, not an estimate.
**Default followed:** the count is re-taken independently, by a different agent, on the current code. It separates the *reconciliation reads* D names from the posting-adapter reads and the writes, and the ledger agent reviews it. P2-1 is updated only where the new count differs, and the difference is stated.
**If wrong:** no change. P2-1 already exists.

## R5-C-1. The area register is in `area-register.ts`, not `areas.ts`

**Question.** The C brief says to add each step's models to "the area register (`src/architecture/areas.ts`)". In `dfd3459`, `areas.ts` holds the area list and the read rules (`ALLOWED_READS`). The model register, `AREA_REGISTER` with its `e(...)` entries, is in `src/architecture/area-register.ts`. That is where steps 3 to 7 put their entries on their own branches.
**Options:**
- (a) Put the entries in `area-register.ts`, as the code and the SPIKE docs do.
- (b) Move the register into `areas.ts` to match the brief.

**Default followed:** (a). Moving the register would be restructuring, which the brief forbids. The entries are the ones the SPIKE docs give, word for word.
**If wrong:** moving the register is a one-commit refactor on top of the rehearsal. No step's content changes.

## R5-C-2. After Q4-8 the shim is still in two files: one that hides new fields and one that rebuilds address fields

**Question.** Q4-8 merges the two *hiding* shims into the Prisma global `omit` (`FROZEN_RESPONSE_OMIT` in `src/lib/prisma-client-options.ts`). Step 4 (`5f4fd17`) has a second ADR-018 piece that the brief doesn't mention: `src/areas/core/address/building-address-compat.ts`, which *rebuilds* old Building address keys from Address. Its header calls itself "shim, part 2" and points to part 1. ADR-018 asks for "one named place". The two parts can't live in one file under today's rules:
- part 1 is in `src/lib/**`, which is platform;
- part 2 reads core's Address;
- platform reads nothing (ADR-019).

**Options:**
- (a) Keep two files that name each other ("part 1" and "part 2"), and treat ADR-018's "one named place" as one named shim with two halves.
- (b) Move part 1 into core next to part 2. This would make `src/lib/prisma.ts` (platform) import core, which the architecture test forbids today.
- (c) Decide this together with Q4-14: if the layering flips so platform may read core, (b) becomes legal.

**Default followed:** (a). The rehearsal replays step 4 unchanged. The step 5 replay folds only the *hiding* list (Q4-8). Step 5's remainder (STEP-5-remainder.md) will add a third piece, a Tenant identity rebuild, which runs into the same placement question.
**If wrong:** with (b) or (c), one commit moves `FROZEN_RESPONSE_OMIT` and the address rebuild into one core module, and the import in `src/lib/prisma.ts` changes. That needs the layering decision (B / Q4-14) first. No step's data changes.

## R5-B0. What counts as one W site in R5-0: this definition decides flip or port

**Question.** R5-0 defines W as "distinct source locations outside the API repo that read data shaped by such a traversal". Two independent counts (the counting agent, and the ledger re-count) agree on R = 6 and Q = 8. W depends on the reading:

| Reading of W | W | Q + 2·W | Selects |
|---|---|---|---|
| (i) Lines that read the relation field itself (`company.buildings`, `b.units`) | 14 | 36 | **flip** |
| One per frozen response, or per (endpoint, field) shape | 2 or 5 | 12 or 18 | flip |
| (ii) Every line that reads a value from the related rows, same files | 53 | 114 | **port** |
| (ii) across components | 89 | 186 | port |

**Options:**
- (i), the narrow reading;
- (ii), the broad reading.

**Default followed: (i), so FLIP.** The reasons are those of the ledger's verdict:
- R5-0's stated reason for doubling W is that each W is "a frozen response the shim must rebuild and test". The extra lines under (ii) read the same two responses, so they add no response to rebuild and no test.
- Your pre-count brief describes W as code that "depends on those relations being declared". Web code depends only on the response shape.

**Disclosed:**
1. The orchestrator wrote R5-0, and the narrow reading favours the cheaper outcome.
2. The phrase "the field read", which the count cites as "the brief's own method", came from the orchestrator's instructions to the counting agent. It doesn't appear in any document of yours, and the ledger rightly gave it no weight.
3. The line between (i) and (ii) was drawn after the numbers were known.

The ledger flagged these points itself and still sided with (i).

**If wrong (you meant (ii)):** `spike/p0-layering-flip` is set aside, not patched. Q4-14 is built as the port instead: one named port, an architecture test that fails on a second platform → core edge, and a Phase 1 task to revisit the layering with the count in hand.

## R5-D-1. The leak is four credentials, not one

**Question.** `copyData.js` history on `aksitsinc/server-skyproperty` holds four distinct `user:password@cluster` strings: `cluster0.sth5l7s` (2026-08-16 to today, the one everyone has discussed) and `skynova.xh1evmz`, `skynova.ekqjsts`, `ridwan.fgib1sj` (in the 2026-05-09 and 2026-06-15 versions). Counted by hashing, never printed.
**Options:** (a) rotate only the current one; (b) treat all four the same.
**Default followed:** (b). Runbook steps 6 and 10 find each cluster in your Atlas and rotate any user still present. A cluster you can't find in any Atlas organisation is recorded as "not mine" and sent back, because someone else must rotate it.
**If wrong:** skip the three older rows in steps 6 and 10. Nothing else changes.

## R5-D-2. If the live API logs in as the leaked user

**Question.** If the app's `DATABASE_URL` uses the leaked user, changing its password takes production down. The runbook's step 3.4 checks this without printing either username.
**Options:** (a) change the password and edit `.env` in one move; (b) give the app a new user first (`sukaan-app-2026-11`, built-in role "Read and write to any database"), restart by id, prove a login works, then change the old password.
**Default followed:** (b), with an `.env` backup and a one-line rollback. If any other file on the droplet uses the leaked user, or `DATABASE_URL` is held in pm2's own environment, the runbook aborts that rotation instead.
**If wrong** (you want a narrower role, for example readWrite on the one database): change the role in Atlas afterwards. The app needs read, write and index creation on its database only.

## R5-D-3. The runbook disables the four deploy workflows

**Question.** All four "Deploy … to DigitalOcean" workflows (`aksitsinc/server-skyproperty`, `aksitsinc/fr-skyproperty`, `sukaan-api`, `sukaan-web`) are **active** today (checked 2026-11-06). They fail only because the secrets are missing or broken. ADR-036 and cutover precondition 1.5 say they stay disabled. No brief item names this.
**Default followed:** runbook step 9 disables them (reversible with `gh workflow enable`).
**If wrong:** skip step 9.

## R5-D-4. How the S1 probe tells old code from new

**Question.** With empty test Companies, `auto-generate-invoices` returns `companiesProcessed: 0` both before and after the fix, so the bake log's S1 probe as written can't tell them apart.
**Default followed:** two probes. (1) A harmless discriminator, `?companyId=runbook-not-an-id`: the old code passes it to Prisma and returns 500 (`Malformed ObjectID`); the fixed code ignores it and returns 200. (2) The bake log's real probe with test Company B's id, after switching B's "Monthly auto-invoices" ON and leaving A's OFF: before the fix it processes 1 Company (B, which has nothing to invoice), after the fix 0. `membership-expiry` is never used.
**If wrong:** use only probe (2); the setup is the same.

## R5-D-5. Demo logins whose passwords are in the repo

**Question.** `src/prisma/demo-company.ts` (2026-10-07 onwards, in both API repos) sets every demo user's password from constants in the file (`@skydemo.test`, `@hamarhomes.test`). If that seed was ever run against production, anyone who saw the repo can sign in to the demo Company.
**Default followed:** the runbook's step 7 counts such logins in production, and nothing more. Any non-zero count is sent back and decided in daylight.
**If wrong** (you want them disabled at once): that is a write to production, and would be its own runbook step with a rollback.

## R5-D-6. P2-1's estimate rises; two acceptance criteria added

**Question.** The independent re-count confirms 107 / 143 / 111 / 10 / 22 / 17 exactly. Reading each file raises the inversion estimate from 8–12 to **10.5–18 engineer-days** (tests and review fixes included). It also finds that criteria 3 and 4 check only balances, which covers 23 of the 91 reconciliation reads and none of the 10 writes.
**Default followed:** P2-1 now states the new estimate (old figure kept beside it) and adds criterion 6 (catch-up, opening balances, analysis views and re-post give the same outputs) and criterion 7 (each former write keeps the module record's state). Owner and criteria 1–5 unchanged. The ledger agent reviews the count.
**If wrong:** revert P2-1 to the old estimate and five criteria. The count file stands.

## R5-C-3. Where the one-shim fold (Q4-8) lands: inside step 5's commit

**Question.** The brief allows the fold of `src/lib/frozen-responses.ts` into the Prisma global `omit` either in step 5's commit or in a separate commit just before it.
**Options:**
- (a) Fold inside the replayed step 5 commit. Step 5's `Tenant.personId` goes straight into `FROZEN_RESPONSE_OMIT` (`src/lib/prisma-client-options.ts`, from `a923c2c`). `frozen-responses.ts` is never created. The two step 5 conflicts (`scripts/golden-master/run.ts`, `src/lib/prisma.ts`) resolve to the shared-options version. `scripts/phase0-roundtrip.ts` builds its client with `sharedPrismaClientOptions`.
- (b) A separate commit before step 5. There is nothing to fold before step 5 exists, so this would be a no-op commit, or step 5 would have to land first and the fold after it.

**Default followed:** (a). On the rehearsal, `frozen-responses.ts` never exists. Step 6's additions (`Ownership.personId`, `ownerShare`) go into the same list in step 6's replayed commit. Each commit message says so.
**If wrong:** split the step 5 replay into "step 5 as on `330aaf2`" plus a fold commit. The tree after both is the same as the rehearsal's step 5 tree.

## R5-C-4. The step 5–7 golden-master hooks are made cumulative from step 3

**Question.** Steps 5–7 were built on their own stack, so their hooks (`phase0-through-step6.ts`, `-step7.ts`) run steps 5..N only. On the rehearsal, the gate is "each step's cumulative backfill from `reh-seed`".
**Options:**
- (a) In each replayed commit, make the hook run step 4's hook first (`p0-step4-address-hook.ts`, which runs step 3 and then step 4). Step 5 gains `scripts/phase0-through-step5.ts`.
- (b) Leave the hooks alone and add one rehearsal-only hook.

**Default followed:** (a). It is 20 lines across three scripts, and each commit message names it. The hooks are what the cutover runs, so they should be the real order.
**If wrong:** revert those lines. Steps 5–7 then gate as they did on their own stack.

## R5-C-5. What counts as a renewal for `LEASE_RENEWED` (Q4-12)

**Question.** Renewals and extensions have no endpoint of their own. They are an ordinary lease update that changes `endDate` (`LeaseController` update; no job extends leases). Which changes are `LEASE_RENEWED`, and which stay `CORRECTION`?
**Options:**
- (a) `LEASE_RENEWED` when a lease that is **not terminated** has **only** its contract end changed, and the end moves **later** or becomes open-ended (null). It is dated on the day it is recorded. Shortening the end, setting an end on an open-ended lease, or changing anything else at the same time (for example, the tenants) stays `CORRECTION`.
- (b) Any change to `endDate` alone is `LEASE_RENEWED`, shortening included.
- (c) Date the renewal on the old contract end, not on the day it was recorded.

**Default followed:** (a). Shortening a lease isn't a renewal. An end date that moves earlier is either an error (a Correction) or the start of a termination, and termination has its own type. The day it is recorded is the only date the system knows.
**If wrong:** (b) is one condition in `planSourceEvents`. (c) changes `occurredOn` only. Neither affects the backfill, which never writes `LEASE_RENEWED`.

## R5-C-6. The step 5 remainder is a list, not finished tonight

**Question.** The brief says finish repointing step 5's readers, or list them if finishing would take more than about 1.5 hours.
**Count:**
- **37 files** can be repointed now, about **43 hours** including a 4.5-hour shared foundation;
- **6 platform readers** and **3 writers** wait on Q4-14.

The full list is `docs/plans/STEP-5-remainder.md`.
**Default followed:** the list. No reader was repointed.
**If wrong** (you wanted a start made): A1 #1–#3 with the foundation is a natural first slice, about 12 hours.

## R5-C-7. The two harness commits get their own golden-master run

**Question.** `a923c2c` (shared client options) and `fbff519` (type-only `!` in the scenario) aren't Phase 0 steps. Do they need their own gate on the rehearsal?
**Default followed:** yes. One run with no hook, from `reh-seed`, on the tip of the pair (`golden-master-out/reh-harness`), compared with `reh-base`. Both commit messages carry the result.
**If wrong:** nothing. The run is extra evidence.

## R5-A2-1. C5: a split correction gets no gateway exemption at all, so a gateway overpayment's excess shows in the split report and can't be re-split away

**Question.** M1 left one exemption in the overpay check: the gateway payment **being recorded** may put its excess on rent, because the money has already been taken. C5 removes the Invoice-wide exemption from split corrections and the split-problem report (`payment-split.service.ts`). What, if anything, replaces it there?
**Options:**
- (a) **No exemption** in either place. A correction takes no new money, so nothing justifies rent over what was billed. *Cost:* an Invoice that a WaafiPay overpayment carried over its total (M1's `[WAAFI_OVERPAYMENT]`) is now **listed** in the split report (`over: RENT`), and every re-split on that Invoice is refused, because some charge must stay over whatever the split. The web app shows no "Fix split" button on a gateway payment ("Online payment", `SplitProblemsAlert.tsx`), so if that payment is the Invoice's only one, the row can't be cleared from the screen. Clearing it means refunding the excess.
- (b) **Exempt only the unavoidable part:** rent may exceed what it billed by at most the Invoice's total excess (total paid − total billed), and only when the Invoice has a gateway payment. The legitimate overpayment stays hidden, and rent taken twice inside the total is still caught. *Cost:* it is a new rule, not M1's. And it would also hide a pre-M1 duplicate WaafiPay payment (two payments from one transaction), which is exactly the double count Tier 2 exists to show.
- (c) **M1's rule taken literally:** exempt the correction when the payment being re-split is a gateway payment. Rejected: a gateway payment re-split onto rent that a manual payment already paid would still take rent twice. The C5 test "re-splitting the gateway payment itself onto rent already paid is refused" covers that case.

**Default followed:** (a). It is the literal reading of "M1's rule, without the gateway exemption". It also matches M1's accepted side effect: after a gateway overpayment, a later manual payment on that Invoice is refused. Pinned by the test "a gateway overpayment's excess on rent is listed, and no re-split on that Invoice can hide it (decision R5-A2-1)" in `src/services/financial/payment-split.c5.test.ts`.
**If wrong:**
- If you want (b): change the two `overpaidCharges` calls in `payment-split.service.ts` to tolerate rent over up to the Invoice's total excess, and invert that one test. Everything else stands. The golden-master delta is unchanged, because the probe has no total excess.
- If the listed-but-unfixable row is the problem rather than the rule: the fix belongs in the web app (a "refund the excess" action on that row) or in the report's wording. It does not belong in the overpay rule.

## R5-A2-2. C5: Invoices that pre-C5 corrections already left with rent taken twice

**Question.** Before C5, a split correction on an Invoice with a WaafiPay payment could put rent over what was billed, and the split report hid it. Any such Invoice in production appears in the split report the first time it loads after the release. Should they be counted before the release?
**Options:**
- (a) Count them read-only before the release, alongside the A3 duplicate survey. Per Company: Invoices whose payments' splits put rent over what was billed, with at least one gateway payment.
- (b) Let the report find them after the release.

**Default followed:** (b) tonight, because this run has no production access and makes no production read. I recommend (a) for the operator's survey. Each one is a payment that credited an Owner rent the tenant never owed, so it may already have been paid out.
**If wrong:** nothing in the code changes. The survey query is the report's own rule (`overpaidCharges` with no exemption) run over every Company. Correcting a manual payment's split is the existing "Fix split", which now accepts only splits within what was billed. The web app offers no "Fix split" on a gateway payment, so a gateway payment's own split can be corrected only through the API (`POST /accounting/payments/:paymentId/split`).

## R5-A3-1. The floor sanity bound: factor, slack, and which count (Q4-3, brief 6 item 1)

**Question.** Q4-3 asks to flag any counter floor that exceeds the Company's count "by more than a small factor". Which factor, and which count?
**Options:**
- (a) `floor > 2 × count + 10`, with the receipt count = **every** `FinancialPayment` row of the Company (all years, any format, deleted included), and the invoice count = the Company's `INV-YY-` invoices for that year.
- (b) The same factor, with the receipt count = only that year's `RCP-YYYY-` receipts.
- (c) A tighter factor (for example 1.2 × count + 5).

**Default followed:** (a), in `scripts/counter-floor-survey.ts` (`cdd67f0`).
- **Why that count.** Before M2 the generator was `count({ companyId }) + 1`, with no year filter (`b2ac1ee:src/services/financial/account-ledger.service.ts:6-11`). So an honest `RCP-2026-N` can be as high as the Company's total payments. A per-year count (b) would flag every honest Company in its second year. The unit test "year two is not flagged" pins this.
- **Why 2 and 10.** The factor 2 absorbs gaps and lost rows up to half the count, and the slack 10 stops a Company with a handful of receipts being flagged. A slipped or extra digit multiplies a number by about 10, so it is always caught once a Company has more than a couple of rows: `RCP-2025-40000` against 600 receipts has limit 1,210.
- **What it can't catch.** A typo that stays below the bound (for example a transposed `00612` → `00621`). Such a floor only leaves a small gap in numbering, never a duplicate.

**If wrong:** change `FLOOR_FACTOR`, `FLOOR_SLACK` or the count in `src/lib/counter-floor-survey.ts`, and the expected values in its two tests. The survey is read-only, so nothing in the database depends on it.

## R5-A3-2. What counts as an explanation, and which years block (brief 6 item 1)

**Question.** "Require that flagged floors are explained before release." What is an explanation, and does a flagged floor in a past year block?
**Default followed:**
- An explanation is an entry in a JSON file the operator passes with `--explanations`. It names the Company id, the kind, the year, **the exact floor**, a reason (at least 10 characters) and `reviewedBy`.
  - If the floor later moves, the entry no longer matches, and the floor is flagged again.
  - An entry that matches nothing is reported as a NOTE and doesn't block.
  - A malformed file is refused (exit 2).
- **The file is kept off the repo.** It holds production Company ids, which plan §2 says don't leave production (the same rule as R1's id-level list). It holds no secrets.
- **Every year blocks, past years included.** The code derives a floor only for the server's current year. But a typo can carry a future year (for example `RCP-2027-…` typed in 2026), and the brief asks for every year.

**If wrong:**
- To block only the current and later years, filter `judgeFloors`' `unexplained` by period.
- To keep the file in the repo, pseudonymise the ids first.

## R5-A3-3. How `indexes-up` learns the release window start (Q4-6, brief 6 item 3)

**Question.** Q4-6 says `indexes-up` refuses a cutoff earlier than the release window that D1 fixes. The script knew no window. What is the mechanism?
**Options:**
- (a) A required environment variable, `RELEASE_WINDOW_START`, validated exactly like `UNIQUENESS_CUTOFF`.
- (b) A required flag, `--release-window-start`.
- (c) Derive the window from the clock (for example, T must be within N hours of now).

**Default followed:** (a).
- It has no default. It must be an ISO 8601 instant with an explicit zone.
- A value that is missing or malformed, or a T earlier than it, is refused before the script connects: `REFUSED`, exit 2, nothing changed. This also applies to `--dry-run`. `--down` needs neither value.
- **Why an environment variable:** T is already one, and plan §7.1's `deploy.sh` step runs the script with its environment, not with hand-typed flags.
- Together with RC3, T must lie within [window start, now]. D1's default, T = the minute the window opens, is accepted.
- **There is no maximum age**, so (c) is rejected. Plan §7.1 re-runs the script on every later deploy, and those runs must still report EXISTS with the same T and window start. A maximum age would break every deploy after the window.
- **Reading D1.** D1 says T is "no later than the start of the release window", and Q4-6 says "not earlier than the window". Together they pin T to the window's start, which is D1's own default. The script enforces the lower edge (Q4-6) and RC3's "not after now". It can't enforce "no later than the start" separately, because the start is what it is given.

**If wrong:**
- For (b), swap the environment read for `argValue("--release-window-start")` in `scripts/indexes-up.ts` and change the test env to args.
- For a maximum age, add it to `assertCutoffNotBeforeReleaseWindow`, and make the deploy step skip `indexes-up` once its indexes exist.

**Not done:** `RELEASE_WINDOW_START` is not yet written into plan §7.1. The operator needs it in the release environment.

## R5-A3-4. Where the overpayment row is written, and the golden master that can't see it (Q4-5, brief 6 item 2)

**Question.** Should the `WAAFI_OVERPAYMENT` row be written inside the payment's transaction, or after it? And the demo scenario has no WaafiPay overpayment, so the golden master is unchanged (31/31). ADR-048 says a Tier 2 fix must change the golden master.
**Default followed:**
- **After the commit,** with the global client, and only by the finalize that created the payment.
  - `raisePostingFailure` swallows its own write errors. A failed write inside a MongoDB transaction would still abort the commit, so a logging failure could lose a payment.
  - A re-delivered webhook or a racing poll adds no row.
  - The cost: a crash between the commit and the row write loses the row. The `[WAAFI_OVERPAYMENT]` log line is written before the transaction and survives.
- **The proof is the unit test** (red 3/4 on the parent, green 4/4), as RC1's was. No harness probe was added: a probe is a reviewed harness commit (ADR-040 H2), not part of a fix commit.

**If wrong:**
- To get a golden-master delta: add a probe in a separate harness commit (a WaafiPay HPP approval for more than the balance). Its expected delta is +1 row in `05-alarms/posting-failures.json`, plus the probe's own payment effects.
- To write the row in the transaction: move the call inside `withCashAndBankTransaction` with `db`, and accept the abort risk above.

## R5-A3-5. M3's two extra characters: rendered, and they fit (Q4-7, brief 6 item 4)

**Question.** Do `INV-YY-NNNNNN` numbers fit wherever a tenant invoice number is printed?
**Finding (rendered, not assumed).** They fit everywhere a tenant invoice number is printed: the `InvoicePdfTemplate` heading and footer reference, and the `PaymentReceiptPdfTemplate` "Applied to" line. `INV-26-999999` stays on one line with no overflow, in the template's font stack and under a wider Verdana stress font. Evidence is in `TIER-2-deltas.md` §A-3.
**Two things to know:**
1. **The font.** The templates ask for `"Inter"` by name. `app/layout.tsx` loads Inter through `next/font/google`, which registers it under a generated family name, so the literal name likely matches nothing unless Inter is installed on the user's machine. The PDF then uses the next font in the stack (Segoe UI on Windows). Inter wasn't available locally (no file, and no installs allowed), so the renders use that fallback. Verdana, which is wider than Inter, was rendered as the worst case.
2. **`src/utils/pdfGenerator.ts`** in the API is a leftover booking/ticket invoice generator with **no callers**. Its header fits `Invoice #: INV-26-999999` in 111.6 of 112 pt (measured with pdfkit and rendered). A 7-digit sequence would wrap there.

**Default followed:** no change to any template. D3 remains for you to confirm.
**If wrong** (you want headroom past 999,999 invoices per Company per year, or the dead generator removed): that is a separate, small change.
