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

## R5-A2-1a. Correction to R5-A2-1's remedy (brief 6; ledger review condition 3)

**Correction.** R5-A2-1 (a) says "Clearing it means refunding the excess." **Until Phase 1, no partial refund is used to clear an over-total gateway Invoice.** The only refund path is the partial WaafiPay refund (`refundPaymentInBooks`), which is known-bugs row 11 (ADR-040 H7). It marks the whole Payment REFUNDED and reverses the Owner's whole rent credit, and it books the part kept as 4900 Other Income. So it **moves the Owner's rent into Company Other Income**, which breaks the rule that owner rent is a liability and never income.
**Until Phase 1:** the over-total gateway Invoice stays listed in the split report, and no partial refund is made to clear it. The Phase 1 fix of row 11 decides how it is cleared.
**What it does not change:** decision (a) itself, which the ledger review accepted, and R5-A2-1's text above. The web-app "refund the excess" action suggested under "If wrong" must also wait for the row 11 fix.
**Counting them:** `scripts/gateway-overpayment-survey.ts` (`b949406`, release condition 4) counts these Invoices per Company as `OVER_TOTAL`, apart from `RENT_OVER_WITHIN_TOTAL`.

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

## R5-A1-1. Does a later signed webhook re-open an `AMOUNT_REFUSED` transaction?

**Question.** RC2's rule for CANCELLED and FAILED is "only the signed, amount-checked webhook may record a late approval". Applied word for word to `AMOUNT_REFUSED`, a later signed webhook carrying the transaction's own amount would turn a refused transaction into a recorded payment. Q4-4 says "a refusal must be terminal".
**Options:**
- (a) **Fully terminal.** No path records a payment for `AMOUNT_REFUSED`, the signed webhook included. A later signed approval appends another `WAAFI_APPROVAL_REFUSED` row (`AMOUNT_MISMATCH`) for staff to reconcile with WaafiPay.
- (b) **Exactly RC2's rule.** The legacy callback, poll, reconcile and the synchronous answer are refused, but a later signed webhook with the matching amount records the payment.

**Default followed:** (a). Two signed messages that disagree about the amount aren't settled automatically. The first one has already been judged, and the refusal row is how staff reach it. (a) is also the narrower behaviour. Test: "not even a later signed webhook with the right amount re-opens it" in `waafi-amount-refused.m1r2.test.ts`.
**If wrong:** in `finalizeWaafiPayTransaction`, drop `|| refusedForAmount` from the guard and invert that one test. The demo scenario never sends a second signed webhook for W09, so the golden master doesn't move.

## R5-A1-2. Does the refusal set `completedAt`?

**Question.** Every other terminal transition (`markWaafiTransactionTerminal`) sets `completedAt`. The refusal moves the transaction to a terminal state. The status endpoint returns `completedAt`, so setting it adds one line to the golden-master delta, and brief 6 allows only refusal rows and the terminal status.
**Options:** (a) leave `completedAt` null; (b) set it in the same write.
**Default followed:** (a). Nothing reads `completedAt` for a non-COMPLETED transaction: the refund lookup orders COMPLETED rows only. The golden-master delta stays exactly the status line and the row.
**If wrong:** add `completedAt: new Date()` to the `updateMany` in `handleWaafiPayHppWebhook`. The golden master then also shows W09 `"completedAt": null` → a time label, and nothing else.

## R5-A1-3. The web app doesn't know `AMOUNT_REFUSED`

**Question.** `sukaan-web` has no status label for WaafiPay transactions. It turns a status into an outcome in `lib/waafipay-errors.ts` and `app/dashboard/_components/WaafiPayPayDialog.tsx`. For `AMOUNT_REFUSED` (with the stored `responseCode` "2001"), none of its stop conditions match. The pay dialog keeps polling the status every 3 s and shows the attempt as still waiting until the user closes it. It never shows a success, because `isWaafiPaymentSuccessful` needs COMPLETED or a COMPLETED state in `rawResponse`. Before the re-cut, the same transaction stayed PROCESSING. The dialog polled the same way until the poll's stale auto-fail turned it CANCELLED after 5 minutes, and then it stopped and showed the timeout. Now nothing ends the polling but closing the dialog.
**Options:**
- (a) Change nothing in `sukaan-web` tonight, and report it.
- (b) A `sukaan-web` branch that:
  - adds `AMOUNT_REFUSED` to the `WaafiPayResult["status"]` union;
  - adds it to `isWaafiTerminalStatus` and the `refetchInterval` stop list;
  - maps it to an outcome in `resolveWaafiOutcome` ("failed", or a new "amount refused" message).

**Default followed:** (a). This isn't a label: it is four behavioural edits in another repo, outside this brief's API scope. ADR-018 freezes response shapes, not values, but the web change still needs its own review.
**If wrong:** (b) is a small `sukaan-web` spike branch from `main` `09a6374`, with no API change.

## R5-A1-4. `AMOUNT_REFUSED` lands in an enum that two models share

**Question.** `WaafiPayTransactionStatus` is the status type of both `WaafiPayTransaction` (invoice payments, PM) and `PlatformWaafiPayTransaction` (subscription payments, platform). Adding the value to the existing enum, as instructed, also widens the platform model's type. A separate enum would be a restructure.
**Default followed:** the existing enum, with a schema comment that only `WaafiPayTransaction` uses the value. `PlatformWaafiPayController` never sets it, and its status logic has no default branch that it could fall into: `nextStatus` starts at the current status, and COMPLETED/FAILED/CANCELLED are explicit.
**If wrong:** splitting the enum is a schema change for Phase 0 step work, not for M1.

## R5-A1-5. A mismatched signed approval on an already-terminal transaction keeps its status

**Question.** Only an in-flight (PENDING/PROCESSING) transaction moves to `AMOUNT_REFUSED`. The write is conditioned on that. A mismatched signed approval for a CANCELLED or FAILED transaction still only writes the refusal row, as under RC2, and the status stays CANCELLED or FAILED. A **later** signed approval with the right amount can then still record it, by RC2's late-approval rule. That is a signed path only; the legacy callback can't do it.
**Options:** (a) only in-flight transactions move, as the brief words it ("does not return to PENDING or PROCESSING"); (b) a mismatch also moves CANCELLED and FAILED to `AMOUNT_REFUSED`.
**Default followed:** (a). It is the smaller change, and the unsigned bypass Q4-4 names is closed either way. COMPLETED and REFUNDED are never relabelled.
**If wrong:** widen the `updateMany` condition to include CANCELLED and FAILED, and add a test. The golden master doesn't move, because W10's mismatch case doesn't exist in the scenario.

## R5-A1-6. Finalize re-reads the status inside its own transaction

**Question.** "No new mechanism" was asked for. A refusal that lands between finalize's first read and its payment write (a legacy callback racing the signed webhook) would otherwise still record the payment. I added one read inside the existing `withCashAndBankTransaction`. A concurrent refusal write aborts the transaction on the write conflict, and the re-run sees `AMOUNT_REFUSED`. This is the same rule, evaluated where the money is written. It adds no new collection, flag or path.
**Default followed:** kept. It has no golden-master effect, because reads allocate no ids.
**If wrong:** delete the `current` read and the `amountRefused` branch (about 20 lines). The race window reopens; nothing else changes.

## R5-B-1. The flip can't be made green without adding exemptions, so it stopped at step 3

**Question.** The count (R = 6, Q = 8, W = 14) selected flip, and Q4-14's premise was "if `companyId` on core models can be an opaque id, core depends on nothing". Measured on `e04ee14` with the flipped table applied in memory, core still depends on platform in three ways the count did not measure:
- **2 stored links to User:** `Ownership.owner` (ADR-003's `ownerId → User`) and `Document.uploadedBy`.
- **The 6 `companyId` fields themselves.** ADR-041(j) counts an id-named `@db.ObjectId` with no relation as an implied link, so dropping the relation turns each into `implied link core -> platform`. Each would need an `opaque-references.ts` entry.
- **33 code dependencies in 9 core files:** `src/lib/prisma.ts` (9), the logger (6), `createAuditLog` (6), `company-context` (6), the `User` model (3), `digitalocean-spaces` (2), the `Company` model (1).

The brief says adding an allowlist entry is a weakening, and to stop and report.

**Options:**
- (a) Add the 41 entries (6 opaque, 2 schema, 33 code). This weakens the test, which the brief forbids.
- (b) Stop at step 3, change no rule, and report.
- (c) Re-map the infrastructure out of platform: move the Prisma client, logger, errors, `company-context` and the audit writer into a "kernel" that every area reads. Make the User links opaque, or move them to Person, which is ADR-026's direction. This is a rules redesign beyond this task.
- (d) Take the port after all.

**Default followed:** (b). `areas.ts`, `ruleInvariantFailures`, `known-violations.ts`, `known-code-violations.ts` and `opaque-references.ts` are untouched. Steps 1–2 are built and proven, and held (R5-B-2).

**If the default is wrong:**
- If (c) is what you want, it is a decision about what "platform" contains. Platform currently holds both "who manages" (Company, User) and the machinery every area uses (the client, the logger, the audit writer). The flip only works once those are separated. The held branch is reused unchanged, and the rules change is a new, reviewed revision.
- If (d), the held branch is dropped. The two test commits on `spike/p0-layering-flip` still pin the 8 endpoints and are worth keeping on either path.
- R5-0's result stands as pre-registered. This is a new question about what the measurement measured, not a re-run of it.

## R5-B-2. Where the built-but-not-green rewrite lives

**Question.** Steps 1–2 (the schema change and the 8 rewritten sites) are proven equivalent: real MongoDB byte-identical, characterisation tests 7/7, golden master 28/28, `db push` changes no index. But under today's rules the architecture test fails 1/55. Explicit queries in `company-core-lists.ts` show 3 platform → core reads (Building, Document, Unit). Relation `include`s made the same reads, but the code check can't see an include. Committing it on `spike/p0-layering-flip` would leave that branch's tip red.

**Options:**
- (a) Commit it on `spike/p0-layering-flip`, red.
- (b) Allowlist the 3 reads. This is an addition, so it is forbidden.
- (c) Put it on its own branch, so `spike/p0-layering-flip` stays green.

**Default followed:** (c). `spike/p0-layering-flip-rewrite-held` at `454dada`, pushed. `spike/p0-layering-flip` is `b23c7ea`, with test-only commits, green.

**If wrong:** cherry-pick `454dada` onto `spike/p0-layering-flip` once the rules allow platform → core. That branch then becomes 55/55 with no other change.

## R5-B-3. The code check can't see relation traversals, and this hid a billing → core read

**Question.** All 8 Q4-14 sites were platform → core reads through `include`/`_count`. Site 1 (`MembershipController.ts:29`) was a **billing → core** read, which no rule allows. The code check passed them because it doesn't follow nested relation loads (a revision-1 limit). Rewritten as explicit queries, they appear. So for Company's lists the shrink-only allowlists understate today's real crossings, and the same is likely for other relation includes.

**Options:**
- (a) Leave it as a known limit.
- (b) Extend the code check to follow `include`/`select`/`_count` into relations. The count's AST walker already does this, and it would add allowlist entries as a snapshot of crossings newly brought under the check, which ADR-041's non-weakening rule allows.

**Default followed:** (a) tonight, because nothing was in scope to change the checker. In the rewrite, billing reads no core model: it imports the platform helper.

**If wrong:** (b) is a P1-T1-sized task (`docs/plans/PHASE-1-tasks.md`). Expect the code allowlist to grow by the number of hidden traversals. That growth is the measurement, not a weakening.

## R5-B-4. The first characterisation test leaned on the in-memory fake; it was fixed by a new commit, not rewritten

**Question.** `cda1f63` snapshotted responses from FakePrisma. FakePrisma returns whole rows for `select` (for example, `units: { select: { id } }`), and it shared one database across tests. So on the rewrite, three snapshots differed in fields that real Prisma never returns, and one differed in ids. These were artefacts, not changes.

**Options:**
- (a) Amend `cda1f63`.
- (b) Fix the test in a new commit, and recapture the snapshots on the parent code.

**Default followed:** (b), as `b23c7ea`:
- a fresh database per test;
- each endpoint's own selection applied in the test;
- sorted-key JSON, so a match means deep equality.

The snapshots were recaptured with the parent's schema and client, and are stable over two runs. The real-MongoDB check, byte-for-byte including key order, is the stronger proof.

**One disclosure.** The held commit's message wrongly reported 20 failing negative tests. It was corrected with `--amend` before it was ever pushed, on a branch created minutes earlier. No pushed history was rewritten.

**If wrong:** nothing depends on it; both commits are test-only.

## R5-B-5. ADR-019 and ADR-041 are not amended

**Question.** The brief asks for amendments saying the layering changed and that Q4-14's port no longer exists. Neither is true tonight: the rules didn't change, and the port-vs-flip question is open again (R5-B-1).

**Options:**
- (a) Amend them anyway, as "pending".
- (b) Leave them unamended, and record the halt here and in `ARCHITECTURE-TEST-report.md` Revision 3.

**Default followed:** (b). An accepted ADR describing a rule that the code doesn't enforce would mislead the next reader.

**If wrong:** once R5-B-1 is decided, the amendment text is short. Under (c) it states the kernel split and the flipped rows. Under (d) it states the port and its single-edge test.

## R5-B-6 (orchestrator). Q4-14 after the flip halted: the brief's premise was incomplete

**Correction to the brief, with evidence.** Round 4's Q4-14 argued that core's only dependency on platform was `companyId` on core records ("because core records carry `companyId`, and Company is in platform"). The flip build measured more, with the real checkers and the flipped rules applied in memory (R5-B-1, `ARCHITECTURE-TEST-report.md` revision 3). Core also depends on platform through:
- 2 stored links to User: `Ownership.owner`, `Document.uploadedBy`;
- 33 code dependencies on platform machinery: the Prisma client, the logger, the audit writer, company context, the Spaces client.

The pre-registered count measured what R5-0 defined, and its result stands. But R5-0 measured the `Company` relations only, so "below the threshold" didn't mean "the flip is cheap".

**Options:**
- (a) the port;
- (b) a "kernel" split: separate the shared machinery from "who manages" (Company, User), then flip;
- (c) leave Q4-14 unresolved.

**Default followed: both are built, and neither is chosen for you.**
- The flip's rewrite of the 8 sites, proven equivalent, is held on `spike/p0-layering-flip-rewrite-held`.
- The port is being built on `spike/p0-q4-14-port` (from the rehearsal at `8e1eee3`).
- **The default for shipping is (a), the port.** It is the brief's own fallback, and it needs no restructuring. Requirement 1 says restructuring is your decision, not the run's.
- The Phase 1 layering task (P1-L) carries the full count.

**If wrong (you want (b)):** the port branch is set aside. The held rewrite is reused. A kernel area is designed as a new reviewed revision of the rules (ADR-019, ADR-041), and both failure modes are re-proved.

**Gate finding to note (R5-B-3).** The architecture test's code check doesn't follow Prisma `include`. The flip exposed 3 platform → core reads and 1 billing → core read that it had never seen. The test is weaker than its report claimed for nested includes. *Default:* add include-following to P1-T1 (Phase 1). New violations it finds go on the shrink-only allowlist with a basis, and that is recorded as a known weakening of the claim, not of the rule.

## R5-C-8. `BranchUsers.Controller.ts` creates owner logins, and the architecture test doesn't check it

**Question.** Counting step 5's remainder turned up a third writer of user identity, beside the company and global user screens: `src/controller/admin/branch/BranchUsers.Controller.ts`. It creates, updates and soft-deletes `PROPERTY_OWNER` logins (:173, :312, :415). It matches no rule in `src/architecture/code-area-map.ts`, so the architecture test leaves it unchecked. It reads and writes `User` today. If it is ever repointed to Person, nothing would stop that crossing.
**Options:**
- (a) Leave it unmapped and list it in STEP-5-remainder.md §C (done).
- (b) Map `src/controller/admin/branch/**` to platform, like `src/controller/admin/user/**`, in a register commit. The code map gains a line. This is a test change and doesn't touch the allowlist, unless the file already crosses an area.

**Default followed:** (a). Changing the code map wasn't in the replay's steps, and the brief says not to restructure.
**If wrong:** (b) is one line in `code-area-map.ts`, plus whatever allowlist entries the test then reports, recorded under ADR-041's non-weakening rule.

## R5-C-9. How the step 7 down script tells backfilled Unit Events from live ones, and when it may delete live ones

**Question.** `scripts/phase0-step7-unit-history-down.ts` deleted every `core_unit_events` row (independent review, finding 2). After the cutover, that includes events written by live code: `LEASE_RENEWED`, `CORRECTION`, `OWNERSHIP_ENDED`, `LEASE_TERMINATED`, and new `OWNERSHIP_BEGAN` and `LEASED`. No backfill can recreate them, and ADR-012 says Unit Events are never deleted. To delete only what the backfill wrote, the script needs a marker. `UnitEvent` had none: no origin or source field. `sourceKind` and `sourceRef` describe the record an event is about, not who wrote it. The backfill and live code write through the same call (`recordSourceStates`), so nothing in a row told them apart.

**Options for the marker:**
- (a) **A provenance field on UnitEvent:** `origin UnitEventOrigin` (`BACKFILL` | `RECORDED`), `@default(RECORDED)`. The backfill passes `BACKFILL`, and application code passes nothing. This is the `PersonOrigin` pattern from step 5.
- (b) **A cut-off time:** delete events with `createdAt` up to the end of the backfill run (the review's suggestion). It needs the run's end time stored somewhere or typed in by hand. Live events written during the run would be misclassified, and a re-run of the backfill moves the line.
- (c) **A run record:** a separate collection holding the backfill run's event ids. That is a second collection to keep consistent, for what one field on the row says.

**Options for live events:**
- (i) **Refuse** while any event isn't `BACKFILL`. Delete nothing, and exit 1. `--include-live-events` prints the count and refuses again unless `--confirm` is also given. With both flags, it deletes everything.
- (ii) Delete the `BACKFILL` events and leave the live ones. The result is a history that begins in the middle (a `LEASE_RENEWED` with no `LEASED`), which a later re-run of the backfill would then add to.
- (iii) Delete everything, but say so (the old behaviour, with a header).

**Default followed:** (a) and (i), committed on `spike/p0-boundaries-rehearsal` as `628cf7d`.
- **The marker is the smallest one that is decided by the writer, not by the clock.** It is one enum field. An event with no `origin` counts as live, which is the safe side; nothing deployed has such rows.
- `UnitEvent` is new in step 7, and no existing response returns it. So it needs no `FROZEN_RESPONSE_OMIT` entry, and the golden master is unchanged: 28/28 identical to `reh-base`.
- ADR-032 limits the event *types* backfilled, not the fields, as ADR-044 already relied on.
- `--dry-run` reports the refusal too, and deletes nothing.
- **Proven:**
  - On the post-scenario golden-master database (72 `BACKFILL`, 8 live), the down script refuses. With `--include-live-events` alone it refuses and gives the count, 8. With `--confirm` added, as a dry run, it would delete 80.
  - The round trip over steps 3–7 deletes 72 `BACKFILL` events and 0 live ones, and is reversible.
  - 9 new unit tests failed first, then passed.

**If wrong:**
- (b) instead of (a): the field goes, which is one schema line and two pass-throughs. The script takes a cut-off argument, and the refusal logic stays.
- (ii) instead of (i): the refusal branch becomes a warning and the raw delete keeps its `{ origin: "BACKFILL" }` filter. It is one condition.
- (iii) restores the old behaviour, against ADR-012. It shouldn't be chosen without amending ADR-012 to allow a migration reversal to delete live history.
- Whatever is chosen, revert order is unchanged: the down runs before the step 7 schema commit is reverted.

## R5-W-1. The wording of the `AMOUNT_REFUSED` panel in the pay dialog

**Question.** The dialog needs its own text for a refused amount. What do staff and tenants see?
**Options:**
- (a) The brief's suggested text for both.
- (b) The suggested text for staff, and a tenant variant in the dialog's existing tenant wording.
- (c) Reuse the generic "Payment failed" text.

**Default followed:** (b).
- Title: "Payment not recorded".
- Staff: "The amount WaafiPay reported does not match this payment, so nothing was recorded. Contact the office before paying again."
- Tenant: the same sentence ending "Contact your property manager before paying again". `config_error`'s tenant text already says "Contact your property manager". A tenant has no "office" in the portal's language.
- The panel is red with `XCircle`, like `failed`.

(c) was rejected: "check the number and try again" invites a second payment, and that is exactly what must not happen.
**If wrong:** two strings in `WaafiPayPayDialog.tsx` (`OUTCOME_UI.amount_refused`, and the tenant map), in both branches. No logic changes.

## R5-W-2. No "Try again" on a refused amount

**Question.** Every other terminal failure in the dialog offers Close and "Try again". Should `AMOUNT_REFUSED`?
**Options:**
- (a) Close only.
- (b) Close and "Try again", like the others.

**Default followed:** (a). The money may already have been taken. The message tells the payer to contact the office before paying again, and a retry button one line below would contradict it. Release condition 4's operator procedure is how this gets resolved. A refused attempt doesn't block a new one in the API, so a determined user can still re-open the dialog.
**If wrong:** remove `outcome !== "amount_refused"` from `canRetry` and drop the Close-only block. It is one line each.

## R5-W-3. The stored provider message is not shown on a refused amount

**Question.** For most outcomes the dialog shows the stored `responseMsg`/`userMessage` instead of, or under, its own text. After a refusal, a later legacy callback or signed approval can overwrite that message with "Payment successful". Should it be shown?
**Options:**
- (a) Never show it for `amount_refused`; show only the dialog's own text.
- (b) Show it under the text, as `failed` does.

**Default followed:** (a). A refusal panel that says "Payment successful" in small print is the same false success this fix removes. The reference ID is still shown.
**If wrong:** add `amount_refused` to the secondary-message list in the panel. It would be better done after condition 3(a) stops the API storing a success message on a refused row.

## R5-W-4. The live web gets the `AMOUNT_REFUSED` handling now, not only "success only on COMPLETED"

**Question.** The live API (`aebf690`) has no `AMOUNT_REFUSED`. Should `fix/waafipay-refused-not-paid-served` carry only the success rule, or the whole change?
**Options:**
- (a) The whole change, identical to `sukaan-web`.
- (b) Only the success rule; add the refusal outcome when Tier 2 ships.

**Default followed:** (a). Release condition 3(b) applies to "whichever web app is live at the cutover", and today that is `fr-skyproperty`. The refusal half does nothing until the API sends the status, so shipping it early costs nothing. It also means one patch, byte-identical in both repos, and no second web deploy that has to be timed with the API cutover.
**Checked:** safe against the live API (`TIER-2-deltas.md`, "RC4 web (brief 6)"). Every path that records a payment writes COMPLETED to the field the web reads, and the status endpoint finalizes an in-flight success before it answers.
**If wrong:** drop the `AMOUNT_REFUSED` lines from the live branch. The test's two refusal cases then need removing too.

## R5-P-1. The port's golden master runs without the step 3–7 hook

**Question.** The brief asks for the base with `--save-seed port-seed --out port-base` on the unchanged tip. The rehearsal gated its steps with `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts`. On this tip, a fresh seed plus that hook refuses to run: `GM_BEFORE_EXERCISE inserted into existing collection(s): core_persons 6->39`. The tip's own seed already writes 6 owner Persons through step 5's writers, so the backfill adds to an existing collection.
**Options:**
- (a) Base and candidate both without the hook.
- (b) Allow `core_persons` in `GM_ALLOW_EXISTING_INSERTS`.
- (c) Take the seed on pre-step-5 code, as the rehearsal did.

**Default followed:** (a), which is exactly the command the brief names. Base `port-base` and candidate `port-cand` (`--from-seed port-seed`) are both hookless: **28/28 identical**, manifest `37de1812…be918`.
**If wrong:** run (c). The port changes no code that the scenario reaches, so the expected result is the same 28/28, but it hasn't been run.

## R5-P-2. Callers of the port are restricted

**Question.** The brief leaves it open whether the port may be imported from any platform file or only from named ones.
**Options:**
- (a) Restricted: three named callers, and the list may only shrink.
- (b) Any platform file may import the port.

**Default followed:** (a). `RULED_EDGES[0].callers` in `src/architecture/ruled-edges.ts` names `CompanyUsers.Controller.ts`, `global/user/UserController.ts` and `BranchUsers.Controller.ts`. Any other file importing the port fails, in any area or none, and so does a stale caller. With (b), the port would become a general platform → core door that grows one caller at a time, which is the failure Q4-14 warned about.
**If wrong:** delete the caller check (rule 3 in `ruledEdgeFailures`) and the exemption's `callers` condition. The single-edge and surface checks still hold.

## R5-P-3. `BranchUsers.Controller.ts` is repointed, and stays unmapped

**Question.** R5-C-8 found a third writer of owner logins, which no area maps. Is it repointed? And does it get mapped to platform?
**Options:**
- (a) Repoint it, list it as a named caller, and leave it unmapped.
- (b) Map it to platform as well (R5-C-8 (b)).
- (c) Leave it alone.

**Default followed:** (a). Mapping it would surface its existing Building and StaffAssignment reads as new platform crossings. Those would need allowlist additions, and the brief says the allowlists may only shrink. As a named caller, its use of the port is checked anyway: `ruledEdgeFailures` checks callers whatever their area, including Person delegate use and the `core_persons` name.
**If wrong:** (b) is one line in `code-area-map.ts`, plus whatever allowlist entries it then reports, recorded under ADR-041's non-weakening rule. (c) is reverting three lines and dropping it from the caller list.

## R5-P-4. "The only platform → core edge" with 8 older crossings on the allowlists

**Question.** Six platform → core code crossings (all model reads, none an import of core code) and two schema links (`SmsBatch.building`, `SmsMessage.building`) predate the port, on the shrink-only allowlists. Read literally, "the ONLY platform → core edge" is false on day one.
**Options:**
- (a) The port is the only edge *by rule*. The 8 are frozen in `PRE_PORT_PLATFORM_TO_CORE`, and any other platform → core crossing fails, even if someone allowlists it.
- (b) Remove the 8 first.
- (c) Leave the allowlists as the only guard.

**Default followed:** (a). Proof (a2) in Revision 4: a new `prisma.unit` read in a platform file, added to `known-code-violations.ts`, still fails. (b) is restructuring beyond the task. With (c), "a second edge fails" would depend on nobody editing an allowlist.
**If wrong:** if (b) is wanted, each of the 8 needs its own repointing; P1-L criterion 3 asks for a removal step or a reason for each.

## R5-P-5. A tenant login moved to another role is released before it can become an owner

**Question.** On the company screen, changing a TENANT login to PROPERTY_OWNER unlinks its profiles. Then `ensureOwnerPerson` would find the tenant profile's Person still holding the login, and adopt it as the owner's Person, overwriting its name and phone from the User.
**Options:**
- (a) Release the login (`loginReleased`) when it leaves TENANT, so the owner gets a new Person.
- (b) Let it adopt the tenant's Person.

**Default followed:** (a). Adopting it is a guess at identity (ADR-003, ADR-024), and it would rename a tenant Person from a login. The same human is then two Persons, and ADR-003 leaves merging to a later admin action.
**Edge not changed:** the **global** role change doesn't unlink tenant profiles, so a TENANT login made an owner there still holds its one profile's Person, and `ensureOwnerPerson` adopts it. That matches ADR-024's "a login with one profile belongs to that profile's Person", but its name and phone then follow the User.
**If wrong:** for (b), drop the `loginReleased` call from `updateCompanyUser`. For the global edge, release there too (one line), at the cost of the login holding no profile's Person while Tenant.userId still points at it.

## R5-P-6. Creating a TENANT login with a `tenantId` answers 500 on the fake

**Question.** The characterisation test found it. `createCompanyUser` runs `validateUserForTenantProfile(user.id, …)` inside its transaction, but that function reads through the global client. Outside the transaction the new login isn't visible, so it throws `User not found`, and the handler answers 500.
**Options:**
- (a) Pin it as observed and change nothing.
- (b) Investigate and fix.

**Default followed:** (a). The port doesn't change it, and the fix changes behaviour. It wasn't checked on real MongoDB. If it reproduces there, the company screen can't create a tenant login with a profile today. That belongs in `EXISTING-DEFECTS.md` and triage, not in this branch.
**If wrong:** run the endpoint against the harness mongod. If it answers 201, the fake differs from MongoDB here, and the snapshot pins a fake artefact; recapture that case.

## R5-P-7. The characterisation test compares the fake's timestamps by rank

**Question.** FakePrisma stamps every write from one clock, so the port's Person writes shifted later User `updatedAt` values by a few fake seconds. Real MongoDB uses wall-clock time.
**Options:**
- (a) Rank-normalise every stamp in the compared output.
- (b) Keep exact values and accept the diffs.
- (c) Move the test to real MongoDB.

**Default followed:** (a), fixed in a new commit (`3d53378`) with the snapshots recaptured on the parent code, the way R5-B-4 fixed the flip's test. Order is still compared; only the gaps are dropped, as with mask register R2.
**If wrong:** (c) is about 2 h. A real-database run of the three writers' endpoints, like `real-db-equivalence.ts` for the flip, would also settle R5-P-6.

## R5-P-8. A hard-deleted login keeps its Person

**Question.** The global screen hard-deletes Users. What happens to the Person?
**Options:**
- (a) The Person stays, and its `userId` is cleared.
- (b) Mark the Person deleted.
- (c) Do nothing.

**Default followed:** (a). A Person is never deleted by the app, and Ownerships and Unit Events refer to it. Pointing at a login that no longer exists would be a dangling link. (b) would hide an Owner's identity from history because a login went.
**If wrong:** for (b), add `setPersonDeleted` to `loginReleased`'s hard-delete caller only. That widens the port by one function, which is a reviewed change (the surface is pinned).

## R5-P-9. The 6 platform readers are not repointed through the port

**Question.** STEP-5-remainder §B lists 6 platform readers of Tenant identity that also wait on Q4-14. The brief names the writers.
**Options:**
- (a) Writers only; the port stays at three write functions.
- (b) Add read functions to the port now.

**Default followed:** (a). Readers would widen the port's surface, which is pinned. They are also part of the 39–50-file reader repointing (STEP-5-remainder, revised count), not a separate piece.
**If wrong:** add one batched read function (for example `personsByLogin`), list it in `RULED_EDGES[0].exports`, and add the 6 files as callers. That is about 5 h at the remainder's rates. Each addition is visible in the diff of `ruled-edges.ts`.

## R5-P-10. The docs edits are left uncommitted in the docs repository

**Question.** Other agents are committing to `C:\dev\sukaan property` tonight.
**Options:**
- (a) Leave the appended docs uncommitted for the orchestrator.
- (b) Commit them myself.

**Default followed:** (a). Only the sukaan-api branch was named for commits and pushes. The changes are append-only: ADR-019, ADR-041, `PHASE-1-tasks.md` (P1-L), `ARCHITECTURE-TEST-report.md` (Revision 4), `BRIEF-6-progress.md` and this file.
**If wrong:** commit those six files as one docs commit.

## R5-A1-5a. R5-A1-5 is changed: a signed amount refusal binds whatever the status (RC4)

**Question.** The ledger review of the M1 re-cut rejected R5-A1-5 (a) as the release rule (condition 2). Under (a), a signed, amount-mismatched approval moved only an in-flight transaction to `AMOUNT_REFUSED`. On a CANCELLED or FAILED one it wrote only the refusal row, so a **later** signed approval for the right amount still recorded the payment under RC2's late-approval rule. Whether the mismatch bound the transaction depended only on whether a cancel or the stale auto-fail had come first. Which rule ships?
**Options:**
- (a) As before: only PENDING/PROCESSING move to `AMOUNT_REFUSED`.
- (b) The refusal's conditional `updateMany` also matches CANCELLED and FAILED, so they move to `AMOUNT_REFUSED` too. Finalize's existing terminal guard then refuses every later approval and appends a row.
- (c) Leave the status alone, and have finalize's late-approval branch look up an append-only `AMOUNT_MISMATCH` row for the reference before recording.

**Default followed:** (b), on `spike/tier2-rc4-refusal-hardening-r2` (commit RC4-2). It is the ledger's first suggested mechanism. It is one widened filter in a write that is already conditional, and it needs no new read. COMPLETED and REFUNDED are never in the filter, so a transaction with a real payment is never relabelled. The refusal row is written in every case, as before. `completedAt` is left as it was (R5-A1-2), so a CANCELLED or FAILED transaction keeps the `completedAt` its earlier terminal write set. Tests in `waafi-status-race.rc4.test.ts`: a mismatch on CANCELLED, and on FAILED, moves it to `AMOUNT_REFUSED`; a signed approval for the right amount afterwards records nothing and appends a second `AMOUNT_MISMATCH` row; COMPLETED stays COMPLETED with its payment. The control still holds: a signed approval on CANCELLED with no mismatch is recorded (RC2). Golden master: 31/31 identical, because the demo has no mismatch on a cancelled transaction.
**What changes if wrong:**
- If you want (a) back, remove CANCELLED and FAILED from the filter in `handleWaafiPayHppWebhook` and invert the two tests. Nothing else depends on them.
- If you want (c), the status stays CANCELLED/FAILED. The guard then has to read PostingFailure rows by `sourceId`, and the stale-auto-fail race in RC4-1 would need this second check as well.
- **Historical rows.** Under (b), a CANCELLED/FAILED transaction refused before RC4 shipped keeps its old status. None exists in production, because the refusal hasn't shipped.

## R5-RC4-1. "Never 2001 when not COMPLETED": which statuses and which fields (RC4)

**Question.** Brief 6 words condition 3 as: a transaction that isn't COMPLETED is never returned "with response code "2001" **or** a SUCCESS/APPROVED state field". The ledger's condition 3(a) says "2001 **and** a SUCCESS/APPROVED state (top-level, `params` or `mapped`)". Read literally, the brief's wording also covers two things:
- Every in-flight transaction. A PENDING/PROCESSING purchase answer is `2001` with state `PENDING`, which is the provider's "request accepted, approve on your phone", and every pay call returns it (golden-master W10a and others).
- REFUNDED transactions. They were paid, then refunded. Their stored `2001`/`APPROVED` answers are true (golden-master W08).

**Options:**
- (a) The literal brief: withhold `2001` and approved states from every non-COMPLETED status.
- (b) Withhold by meaning. FAILED, CANCELLED and `AMOUNT_REFUSED` (ended, no payment) are never returned with `responseCode "2001"`. No status except COMPLETED and REFUNDED is returned with an approved state in `rawResponse` (top-level, `params`, `mapped`). PENDING/PROCESSING keep `2001` with a waiting state.

**Default followed:** (b), in RC4-3 (`presentWaafiTransactionForClient`). It is stricter than the ledger's "and" for ended transactions: W09's bare stored `2001` is withheld too. It doesn't turn true answers into false ones. When an approved state is withheld, `rawResponse` is returned as `null`, and `responseMsg` as "Payment not recorded: …", because the same write stored the provider's "Payment approved". `responseCode` is returned as `null` on the status endpoints (a nullable field) and as `""` on the pay call (where it was always a string). The stored row keeps the provider's answer. Golden master: one line (W09 poll `responseCode` `"2001"` → `null`).

**Not changed:**
- A `{refused, webhook}` evidence blob keeps its nested `webhook.payment.status: "APPROVED"`. That is the refused signed payload, labelled `refused`, at a path no client reads as a state.
- The platform subscription model (`PlatformWaafiPayTransaction`, `GET` platform payment by id) is not covered. It never gets `AMOUNT_REFUSED`, and it is a separate flow.

**If wrong:**
- Under (a), add PENDING, PROCESSING and REFUNDED to the withheld set in `presentWaafiTransactionForClient`. The golden master then also moves every in-flight pay answer and poll (`responseCode`, and `userMessage`, which is derived from it) and W08's refund poll. The web treats a missing code on PROCESSING as still waiting.
- If you want the nested webhook status gone too, return `rawResponse: null` for every `AMOUNT_REFUSED` row. W09's `rawResponse` lines then move as well.

## R5-D-7 (orchestrator). The leaked password may stay valid after night 1 on the SHARED path

**Question.** Suppose step 3.4 shows the leaked MongoDB user is the live app's own user (the SHARED path). The runbook then moves the app to a new user (10S.2–10S.3). It changes the old password (10S.4) only if nothing else uses that user. The runbook can't know whether a Vercel deployment uses it: `Backend/vercel.json` exists, and Q6 is open. So an answer of "don't know" skips 10S.4, and **the leaked password stays live** until a daylight decision.
**Options:**
- (a) Skip 10S.4 on "don't know": a possible Vercel-hosted copy keeps working, and the leak stays open.
- (b) Change the old password anyway: the leak closes, and anything still on it breaks.

**Default followed:** (a). Nothing in the runbook may break production on a guess at night.
**What you do in daylight:**
- Check the Vercel dashboard for a project using this repo.
- If there is none, run 10S.4 the next morning. It is pre-written, about 5 minutes.

**If wrong (you want (b)):** run 10S.4 on night 1 regardless. The rollback is in the runbook.

## R5-P-11. The port's two lists are pinned by a separate decision file, and a two-file edit still passes

**Question.** The independent re-proof found that `RULED_EDGES[0].callers` (4d2) and `PRE_PORT_PLATFORM_TO_CORE` (4c2) could each grow by a one-line edit with a green build. The brief asks that an addition fail with a clear message, and that only removal be allowed. Where does the pin live?
**Options:**
- (a) A separate file, `src/architecture/ruled-edge-decision.ts`, holds the decided callers and the decided 8. The working lists must equal it both ways: an addition fails as "added", and a removal tells you to shrink the decision too.
- (b) Pin the lists inside the test with literal arrays or a hash.
- (c) A ceiling only (the lists must be subsets), with no two-way equality.

**Default followed:** (a), in `36ed122`. Each addition names its entry (E1 and E3, verbatim in `ARCHITECTURE-TEST-report.md` Revision 4a). The code check's exemption reads the same file, so it honours only the decided edge (E4). (b) is the same guarantee in a less obvious place. (c) would let a removed entry come back later without failing.
**Known limit, proved (E2c):** adding the same caller to both `RULED_EDGES` and `DECIDED_CALLERS` stays green for an unmapped caller. A mapped platform caller is also stopped by the `ruledEdgeUses` pin (E2b). No pin kept in the repository can stop someone who edits the pin as well. This one turns a silent one-line addition into a named failure, or a deliberate edit to a file that holds nothing but the decision. That is the review-backed guarantee every allowlist has had since `dfd3459`.
**If wrong:** if you want a pin outside this repository (for example a hash of the decision file in the docs repository, checked in CI), that is a CI change, not a test change. It isn't built.

## R5-P-12. The include gap is measured at 23 new keys, and not enforced

**Question.** R5-B-3 and the re-proof's edit 5 show that the code check doesn't follow Prisma `include`/`select`/`_count`. The brief asks for a count, and says not to enforce it or add allowlist entries.
**Options:**
- (a) Measure with an uncommitted script, report, and change nothing.
- (b) Enforce now, allowlisting what it finds.
- (c) Enforce now, fixing what it finds.

**Default followed:** (a), as the brief says. On `36ed122`: 79 unseen cross-area traversal sites, 32 distinct file → model keys in 17 files. 9 keys are covered by an allowlisted crossing of the same file → model; **23 are new, in 14 files**. **platform → core: 26 sites, 7 keys, 3 new** (`CompanyController.ts -> Building` and `-> Unit`, `sms-building-resolve.service.ts -> Unit`). So the ADR-019 amendment's "only platform → core edge" doesn't hold for reads through `include`. Person isn't reachable, because it declares no relations. The breakdown is in Revision 4a. The script is `golden-master-out/measure-include-gap.ts` in the port worktree; it is gitignored, so it isn't committed. It doesn't measure `where` relation filters or nested writes.
**If wrong:** (b) contradicts ADR-041's rule that a revision may add an entry only as a snapshot of mirrors newly brought under the check. Strictly, an include-following check is a new kind of check, so its first findings could be taken as a snapshot in that sense, but someone has to decide that. (c) is 23 code changes across 14 files, and most of them change behaviour in pm-adjacent screens that the golden master pins. R5-B-3's default (P1-T1, Phase 1) still stands. With this count, P1-T1 can be sized: 23 keys to fix or allowlist, 3 of them platform → core.

## R5-RC5-1. A stored approval that cancel or the stale auto-fail would end: refuse to end it, or end it with an alarm (RC5, ledger N2)

**Question.** Since RC4's F-W2, an approval whose finalize throws is left PROCESSING with the provider's answer stored. The ledger's N2 found two exits that end such a row with no payment and no alarm: a cancel (staff or tenant), and the stale auto-fail after the signed webhook stored its `{webhook, mapped}` shape, which reconcile and poll didn't read as an approval. (The stale auto-fail writes code 5309, which `resolveFailedWaafiStatus` maps to **CANCELLED**, not FAILED as the ledger wrote.) When either exit meets a stored approval, in either shape, what happens?
**Options:**
- (a) Refuse to end it. Cancel answers 200 with the row's status (PROCESSING), as it already does for a row that is no longer in flight, and writes an append-only `WAAFI_APPROVED_NOT_RECORDED` row (errorName `CANCEL_REFUSED`). Reconcile and poll recognise both stored shapes, so they finalize first and never reach the stale branch. A finalize that keeps throwing raises `WAAFI_RECONCILE_FINALIZE` on each reconcile, as M4 does.
- (b) End it (CANCELLED), and write the same alarm row.

**Default followed:** (a), on `spike/tier2-rc5-unrecorded-approval-alarm`. It is the structure reconcile already has: a stored success is finalized before staleness is checked, and is never stale-failed (`reconcileInFlightWaafiTransactions`, M4). Under (b) the row would leave PENDING/PROCESSING, so reconcile and poll would stop retrying it, and only a signed webhook could still record it (RC2). Under (a) the money stays recoverable by the code, and the alarm still exists. The synchronous pay call, the signed webhook and the legacy callback also write `WAAFI_APPROVED_NOT_RECORDED` (errorName `FINALIZE_FAILED`) when their finalize throws after an approval, then rethrow, so their answers are unchanged.
**What changes if wrong:**
- Under (b), `cancelWaafiPayTransaction`'s guard writes CANCELLED (through `markWaafiTransactionTerminal`) after the alarm row, instead of returning. The two cancel tests in `waafi-unrecorded-approval.rc5.test.ts` change from "stays PROCESSING, then reconcile records it" to "CANCELLED, one alarm row, and reconcile records nothing". Reconcile's and poll's two-shape recognition stays either way: without it, the stale branch ends a webhook-stored approval silently.
- **The web.** A cancel can now answer 200 with `PROCESSING`. The pay dialog's "Cancel & try again" (`WaafiPayPayDialog.tsx`, `cancelMutation.onSuccess`) ignores the returned status and starts a new pay attempt straight away. That attempt runs reconcile first, which either records the stored approval or alarms and answers 409 "already in progress" while the row stays in flight. No web change was made.
- **A pre-existing gap this makes reachable (not fixed; see RC5 in `TIER-2-deltas.md`).** `initiateInvoiceWaafiPayment` reads the Invoice *before* it runs reconcile, and sizes the new charge from that read. If reconcile records the stored approval, the new attempt still asks for the old balance. It is recorded as an overpayment, with its `WAAFI_OVERPAYMENT` row. Before RC5 the same click charged the old balance too, with the first payment never recorded and no alarm at all.
- **Historical rows.** Rows that pre-RC5 code already ended this way are not touched. The weekly query in the ledger's N2 still finds them.
