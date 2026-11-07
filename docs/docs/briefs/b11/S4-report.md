# Brief 11, section 4: `phase-0/boundaries` cut, steps 3–7 evidence, Tier 2 landed, Tier 1 (O-5)

**Agent:** section 4 (Fable). **Repo:** sukaan-api. **Worktree:** `C:\dev\sukaan-wt\b11-s4`. **Scripts:** `C:\dev\sukaan-wt\.b11-s4-scripts\` (port 27184 only, dbpath `C:\dev\sukaan-wt\.mongo-b11-s4`). **Date:** 2026-11-08 (00:10–00:45; a first attempt on 2026-11-07 was stopped by the API limit before it created anything).
**Binding text:** BRIEF-11 §4, BRIEF-11-contracts §3 and §5 (amendment 1), ADR-049's last paragraph, CONTRACT-REVIEW items 4, 12, 13.

## Summary

- `phase-0/boundaries` now exists on origin. It was made by fast-forward, exactly as amendment 1 says: created at `628cf7d` (the rehearsal, `main` `bb33179` + 25 commits, unchanged byte for byte), pushed; fast-forwarded to `9043585` (`spike/three-lines-base`: rehearsal + Tier 2 tip `a083872` + the two register lines), pushed. `git diff --quiet 9043585 HEAD` was empty before the push, and `9043585` is an ancestor of the line, so sections 5–8's merge base is `9043585` (O-3).
- Every rehearsal commit behaved on the line exactly as it did in the rehearsal: golden master **28/28 identical** against `reh-base` at all seven step commits, manifest sha `37de1812717bf761…` every time; architecture test **55/55** from `a364644` on (26/26 at `13c87b6` alone, which the rehearsal never ran alone); step 7's post-scenario verify 42/42 Units. **No stop condition was met.**
- On `9043585`: golden master **31/31 identical** against `base-steps` (hook `phase0-through-step7.ts`, a copy of `t2-seed`), architecture 55/55.
- The Tier 2 delta, re-verified once on the branch: the branch's own step-7 output (`628cf7d`) against `base-steps` is **7/31 identical, 24 differ, 3 outputs new** — and the compare text is byte-identical to the rehearsal's own step-7 output against `base-steps`. All 1,845 changed lines fall into the reviewed classes (§3 below); nothing is unexplained.
- Tier 1 (O-5): the three API fix branches were merged with `--no-ff`, S1 `623015f`, S4 `51a3a8b`, S6 `78dfb56`; each golden master **31/31 identical** against `base-steps` (the expected delta: the scenario never reaches any of the three routes/states), architecture 55/55 each. None held. All pushed.
- Final gates on the tip `78dfb56`: tsc clean; architecture 55/55; full vitest 1011 passed, 0 failed (24 skipped = the three mongo suites, run live); mongo suites live 22/22, 4/4, 3/3, 0 skipped. Origin `phase-0/boundaries` = `78dfb56`.

## 1. The branch

| Action | Command | Result |
|---|---|---|
| worktree | `git -C C:\dev\sukaan-wt\three-base worktree add -b phase-0/boundaries C:\dev\sukaan-wt\b11-s4 628cf7d` | HEAD `628cf7d`, status clean |
| first push | `git push -u origin phase-0/boundaries` | `[new branch] phase-0/boundaries -> phase-0/boundaries` at `628cf7dd6c3085b949e6126b739d60c32c40305f` (00:14) |
| deps | `npm ci`, `npx prisma generate` | exit 0 both. `package.json` changes in `1242356..9043585` are script entries only, and none of the Tier 1 branches touches `package.json` or the lockfile, so one `npm ci` serves every checkout |
| fast-forward | `git merge --ff-only 9043585` | `9043585`; `git diff --quiet 9043585 HEAD` empty; NUL scan clean (671 files); pushed at `904358500bf46b77a5b5b729218ec4394b63cbf0` |

No commit was made to `main`, nothing was force-pushed, no branch was deleted, no `git stash`, no `git worktree remove`. Detached checkouts of each step commit were made inside the `b11-s4` worktree; the branch ref was never moved except by the two fast-forwards and the Tier 1 merges below.

## 2. Evidence for steps 3–7 (amendment 1, review change 12)

**Baselines.** `reh-base` and `reh-seed` still exist in `C:\dev\sukaan-wt\rehearsal\golden-master-out\` and were copied, unchanged, into `b11-s4/golden-master-out/`. Nothing had to be regenerated. (`reh-seed` was taken at rehearsal-prep code `d64803b`, `t2-seed` at `676528b`; the two seeds differ only in Prisma-generated raw ObjectIds of 12 collections and bcrypt salts in `User`, which the R1 masks absorb — the rehearsal already showed `reh-base` = `s57-base` 28/28 across such a seed difference.)

**Procedure at each commit** (`.b11-s4-scripts/steps.sh`): `git checkout --detach <commit>`, `npx prisma generate`, `npx vitest run src/architecture`, then `GM_MONGO_PORT=27184 GM_BEFORE_EXERCISE=<that step's cumulative hook> golden-master:run --from-seed golden-master-out/reh-seed --out golden-master-out/<name>`, compared against `reh-base` with `GM_DIFF_LINES=100000`; from step 7 on, `phase0:step7:verify` on the run's database before the mongod was stopped. One golden-master slot held per run; mongod stopped after each run.

| Commit | What | Architecture test | Golden master vs `reh-base` (hook) | Rehearsal's result | Same? |
|---|---|---|---|---|---|
| `13c87b6` | area register + architecture test | **26/26** (files 460, mapped 314) | — | gated as a pair with the next commit (no solo result) | n/a (no solo rehearsal figure) |
| `a364644` | ADR-041 rules | **55/55** (460 / 314) | — | 55/55 | yes |
| `2ecbedf` | shared Prisma client options | **55/55** (461 / 315) | — | 55/55 | yes |
| `f505908` | harness types allow a null Building | **55/55** (461 / 315) | — | 55/55 | yes |
| `1242356` | **step 3** Property | **55/55** (463 / 317) | **28/28 identical** (`p0-step3-property-up.ts`), 71.8 s | 28/28 | yes |
| `9ff3a87` | **step 4** Address | **55/55** (467 / 321) | **28/28 identical** (`p0-step4-address-hook.ts`), 39.7 s | 28/28 | yes |
| `7aae176` | **step 5** Person | **55/55** (470 / 324) | **28/28 identical** (`phase0-through-step5.ts`), 40.0 s | 28/28 | yes |
| `976a57b` | **step 6** Ownership | **55/55** (471 / 325) | **28/28 identical** (`phase0-through-step6.ts`), 58.3 s | 28/28 | yes |
| `b48b525` | **step 7** Unit History | **55/55** (474 / 328) | **28/28 identical** (`phase0-through-step7.ts`), 72.0 s; verify 42/42 | 28/28; 42/42 | yes |
| `1f32eac` | `LEASE_RENEWED` (Q4-12) | **55/55** (474 / 328) | **28/28 identical** (`phase0-through-step7.ts`), 49.6 s; verify 42/42 | 28/28 | yes |
| `628cf7d` | step 7 down refuses while live events exist | **55/55** (474 / 328) | **28/28 identical** (`phase0-through-step7.ts`), 42.0 s; verify 42/42 | 28/28 (`reh2-downfix`) | yes |

Every run: exit 0, leak check clean, manifest sha256 `37de1812717bf761b0e78972bcea129d0afbde315d96f0d132a8cb4f7d5be918` (the harness proof's value, identical to `reh-base`). Backfill counts on the demo seed, the same as the rehearsal's: Properties 3, Units linked 42; Addresses 3; Persons 1/6/32, 0 candidates, 0 unlinked logins; Ownerships 40; Unit Events 72 (40 `OWNERSHIP_BEGAN`, 32 `LEASED`); after the scenario 43/34/2/1 by type, rebuilt view = rows view on 42/42 Units.

Evidence files: `C:\dev\sukaan-wt\b11-s4\golden-master-out\s4-step{3,4,5,6,7}.{log,compare.txt}`, `s4-lease-renewed.*`, `s4-downfix.*`, `*.post-scenario-verify.txt`, `arch-*.txt`, `steps-driver.log`.

Not re-run (the brief asks for the golden master and the architecture test at each step): the full vitest per step, the round trip, and `phase0-step7-renewal-proof.ts`. The full vitest and tsc are run once on the final tip (§5).

### On `9043585` (Tier 2 landed)

- Architecture test **55/55**; coverage line `files: 479, mapped: 332 … unmapped: 147 (composition roots: 80, not yet mapped: 67)`, the same as `ARCH-REVIEW-base.md` records for `9043585`.
- Golden master `s4-base-steps`: `GM_BEFORE_EXERCISE=scripts/phase0-through-step7.ts --from-seed golden-master-out/t2-seed` (a copy), compared with a copy of `three-base/golden-master-out/base-steps`: **31/31 identical**, exit 0, manifest `1807cdad82e4df41…`, 100.9 s; side-range models Property, Address, UnitEvent, Person, DocumentNumberCounter, PostingFailure; post-scenario verify 42/42.

## 3. The Tier 2 delta, re-verified once (amendment 1; CONTRACT-REVIEW change 12)

`golden-master:compare golden-master-out/s4-downfix golden-master-out/base-steps` (the branch's step-7 output at `628cf7d`, `reh-seed` lineage, against `base-steps` at `9043585`, `t2-seed` lineage): **7/31 files identical; 24 differ**, of which 3 exist only in the candidate (`waafipay-m1-probes.json`, `invoice-delete-m9-probe.json`, `05-alarms/posting-failures.json`). Document counts: AccountTransaction 197→198, FinancialPayment 112→113, Invoice 126→127, JournalEntry 379→382, OwnerLedgerTransaction 224→226, waafipay_transactions 2→4 — the M1-probe and M9-probe counts the deltas document.

**Cross-check:** the same compare with the rehearsal's own `reh-step7` output as baseline (`preview-rehstep7-vs-basesteps.compare.txt`) is **byte-identical** to the branch's compare text, so the branch output at `628cf7d` equals the rehearsal's.

**Every changed line classified** (`.b11-s4-scripts/classify-t2-delta.sh`, 1,845 `-`/`+` lines, 0 unclassified):

| Lines | Reviewed delta (TIER-2-deltas.md) |
|---|---|
| 768 | **M3** invoice numbers from a counter: `INV-25-NNNN` → `INV-25-000001…000034` (memos, receipts, e-mail/WhatsApp texts, journal source keys and their reorder) |
| 520 | **M2** receipt numbers gapless: `RCP-2025-00096…00113` → `00095…00112`, one lower from P09 on; W10's receipt `RCP-2025-00112` |
| 4 | **M3/M4 consequence**: WaafiPay `referenceId` embeds the raw invoice id, shifted by the counter and alarm documents (`waafipay.json`), and their `x-webhook-signature` |
| 499 | **M1 probe harness + M1 fix + M9 probe** money effects, by file: `cash-and-bank.json` 392 (EVC Plus 25044.59 → 25124.59; top movement 80, `balanceAfter` 25124.59; the latest-50 window shifts), `owner-fadumo-ledger.json` 71 (RENT_INCOME **80** and SERVICE_FEE **6.4** on unit **202**, closing balance **7953.6**), `trial-balance-2025-03-31.json` 24 (EVC Plus 25124.59, Tenant Receivable 14994.70, Owner Funds Payable 35019.92, Uncollected Owner Rent 11463.20, Service Fee Income 3839.38; account totals 1100 Dr 83657.8 / Cr 68663.1 and 2110 Cr 55400 / Dr 43936.8, the M9 probe's +550 posting and reversal), `books-health-check.json` 12 |
| 54 | `manifest.json`: the three new `files[]` entries, counts, register tallies |

Spot checks on the `+` side: `e380` PAYMENT RCP-2025-00112 on unit 202 `Dr 80.00` / `Cr 73.60` / `Cr 6.40`; `e381`/`e382` INVOICE `INV-25-000035` 550 `[REVERSED]`/`[REVERSAL]`. In `base-steps` itself: the M9 probe answers 409 `INVOICE_DELETE_NOT_ALLOWED` ("Invoices can't be deleted. Cancel INV-25-000035 instead…"); W09 is PROCESSING with "Webhook amount 1 does not match 100; not recorded", W10 COMPLETED; `posting-failures.json` holds exactly one row, `WAAFI_APPROVAL_REFUSED` / `AMOUNT_MISMATCH` on `INV-00000e65-m8e9j1c0`, which is RC2's documented +1 row. M4, C5, RC1, RC3, RC4–6 and A-3 leave the demo unchanged, as documented.

**The delta is exactly the reviewed Tier 2 deltas.** Nothing is unexplained.

## 4. Tier 1 (O-5, amendment 1)

**Fact check (amendment 1's §0 addition holds):** `fix/s1-automation-company-scope` `60cc85c`, `fix/s4-optional-auth-blacklist` `7e83d23` and `fix/s6-cancelled-membership` `3e8a746` all fork from `bb33179`; none is an ancestor of `main`, `628cf7d` or `9043585`; each `merge-tree` onto `9043585` is clean. The "S4 branch" the brief names is `fix/s4-optional-auth-blacklist` (TIER-1-fixes.md's table). All eight fix/test commits carry author `abdimalik`, no co-author line.

**The expected golden-master delta for each fix is 31/31 identical.** TIER-1-fixes.md records no golden-master figure for any of the three (they predate the harness' use on these branches), but it does document exactly which behaviour each changes, and the scenario never reaches it:
- S1 changes only `POST /admin/automation/run/:jobName` and `GET /admin/automation/jobs` (plus `processExpiredMemberships` scoping). `scripts/golden-master/scenario.ts` never calls an automation route.
- S4 changes only `GET /auth/check` for a revoked, inactive or deleted user; the scenario never calls `/auth/check` and has no revoked token.
- S6 changes only a `CANCELLED` membership past its end date; the seed holds one `CompanyMembership`, `ACTIVE`.

So "the delta equals the fix's documented behaviour change" means, for the golden master, no change at all. The fixes' own red/green tests are the behavioural evidence (they run in §5's full vitest).

**Each merge** (`.b11-s4-scripts/tier1.sh`): `git -c user.name=abdimalik -c user.email=abdimaliksaedelmi@gmail.com merge --no-ff --no-edit <branch>`, then `vitest run src/architecture`, then the golden master (`phase0-through-step7.ts`, `t2-seed` copy) against `base-steps`; NUL scan; push only on 31/31 and architecture exit 0, otherwise `git reset --hard` to the pre-merge tip (never pushed). All three passed, so no reset happened.

| Order | Branch | Merge commit (parents) | Files | Architecture | Golden master vs `base-steps` | Pushed |
|---|---|---|---|---|---|---|
| 1 | `fix/s1-automation-company-scope` `60cc85c` | `623015f` (`9043585`, `60cc85c`) | 5 files, +259/−14 (`AutomationController.ts`, `runner.ts`, `membership-expiry.job.ts`, `membership.service.ts`, +`AutomationController.test.ts`) | **55/55** (479 / 332) | **31/31 identical**, manifest `1807cdad…` | yes, see note |
| 2 | `fix/s4-optional-auth-blacklist` `7e83d23` | `51a3a8b` (`623015f`, `7e83d23`) | 2 files, +228/−61 (`middlewares/auth.ts`, +`auth.test.ts`) | **55/55** (479 / 332) | **31/31 identical** | yes: `9043585..51a3a8b` |
| 3 | `fix/s6-cancelled-membership` `3e8a746` | `78dfb56` (`51a3a8b`, `3e8a746`) | 2 files, +113/−4 (`utils/company-access.ts`, +`company-access.test.ts`) | **55/55** (479 / 332) | **31/31 identical** | yes: `51a3a8b..78dfb56` |

All three merge commits: author `abdimalik <abdimaliksaedelmi@gmail.com>`, default merge message, no co-author or attribution line. Nothing was held.

**Note on the S1 push.** The push right after merge 1 printed `error: failed to push some refs` (my driver kept only the last line of git's output, so the reason text was not captured; the local branch was at `623015f` and origin at `9043585`, so it was not a non-fast-forward rejection). The push after merge 2, 81 seconds later, succeeded and moved origin `9043585..51a3a8b`, which carries `623015f`. Origin was verified at `78dfb56f103b05e161f1b77f11ab5bdac5d5baf1` after merge 3. Nothing was force-pushed.

Evidence: `golden-master-out/tier1-{s1,s4,s6}.txt`, `s4-tier1-{s1,s4,s6}.{log,compare.txt}`, `arch-tier1-*.txt`, `tier1-driver-*.log`.

## 5. Final gates on the tip `78dfb56` (`.b11-s4-scripts/gates.sh`, 00:40–00:44)

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | **exit 0, no output** |
| `npx vitest run src/architecture` | **55/55 passed** (2 files); coverage `files: 479, mapped: 332, unmapped: 147 (composition roots: 80, not yet mapped: 67)` |
| `npx vitest run` (full) | **92 files passed, 2 skipped (94); 1011 tests passed, 24 skipped (1035), 0 failed**, 79 s. The 24 skipped are exactly the three mongo suites' tests (17 of `partial-unique-indexes`, 4 of `counter-floor-survey`, 3 of `gateway-overpayment-survey`), which skip without `TIER2_INDEX_TEST_URL` and ran live below. No other skip. |

**Mongo suites, live**, on the section's own mongod (`127.0.0.1:27184`, replica set `rs0`, dbpath `.mongo-b11-s4`, started with `golden-master:mongo up` and stopped after). Variables set for every suite: `TIER2_INDEX_TEST_URL`, `TITLE_TEST_URL` (same URL) and `ASSOC_MONGO_TEST_URL` (`…/b11s4_assoc_test`). `git grep` on this tree finds suites reading only `TIER2_INDEX_TEST_URL`; no suite reads `TITLE_TEST_URL` or `ASSOC_MONGO_TEST_URL` here (those suites live on `spike/b9-integration`), so there is nothing to report for them on this tip.

| Suite | Passed | Skipped | Failed |
|---|---|---|---|
| `src/lib/partial-unique-indexes.mongo.test.ts` | **22/22** | 0 | 0 |
| `src/lib/counter-floor-survey.mongo.test.ts` | **4/4** | 0 | 0 |
| `src/services/financial/gateway-overpayment-survey.mongo.test.ts` | **3/3** | 0 | 0 |
| Total | **29/29** (3 suites) | 0 | 0 |

The tip was already on origin before the gates (pushed after merge 3); the gates changed nothing, the worktree is clean (`git status` empty), and origin `refs/heads/phase-0/boundaries` = `78dfb56f103b05e161f1b77f11ab5bdac5d5baf1`.

Evidence: `C:\dev\sukaan-wt\b11-s4\golden-master-out\gates\{summary,tsc,arch,vitest,mongo-*}.txt`.

## 6. Line state at the end

```
78dfb56  Merge branch 'fix/s6-cancelled-membership' into phase-0/boundaries      (origin/phase-0/boundaries)
51a3a8b  Merge branch 'fix/s4-optional-auth-blacklist' into phase-0/boundaries
623015f  Merge branch 'fix/s1-automation-company-scope' into phase-0/boundaries
9043585  Brief 8 base: steps 3-7 rehearsal (628cf7d) + Tier 2 tip (a083872)      (= spike/three-lines-base)
628cf7d  Step 7 down: ...                                                         (= spike/p0-boundaries-rehearsal)
  ... 24 rehearsal commits, unchanged ...
bb33179  Initial commit: Sukaan API baseline                                      (= main)
```

Golden-master runs this section: 12 (7 steps + `base-steps` + 3 Tier 1 + 0 reruns), all exit 0, plus 2 compares without a run. Mongod on 27184 only; stopped after every run; port confirmed free at the end. Slots: one taken per run and released; `.gm-slot-1` was held by another section throughout and was never touched.

## Agent-hours

Section 4 on Fable: about 0.6 agent-hours wall clock (00:10–00:45), one agent, no subagents. No Opus time.

## RUN-DECISIONS

1. **Fast-forward, not cherry-pick** (amendment 1 over BRIEF-11 §4's "cherry-pick the rehearsal's commits unchanged"): `phase-0/boundaries` was created at `628cf7d` and fast-forwarded to `9043585`. The rehearsal's commits are on the line unchanged byte for byte, and `9043585` is an ancestor of the line (O-3). Taken as written in the contract.
2. **Step evidence against `reh-base`, not `base-steps`** (review change 12): the rehearsal's own baseline and seed were reused, unchanged. `base-steps` only once `9043585` was on the branch.
3. **Tier 1 expected delta = 31/31.** With no documented golden-master figure for S1/S4/S6, "equals the fix's documented behaviour change" was read against TIER-1-fixes.md's route-level descriptions and the scenario's coverage (§4). Each merge was kept because it was 31/31 and the architecture test passed. No behaviour change was cherry-picked; the merges are the three fix branches whole, as O-5 (decided) says.
4. **Order S1, S4, S6**, the order the brief lists them. All three are independent (disjoint files), so order does not affect the trees.
5. **`13c87b6` alone**: the architecture test was run alone (26/26) although the rehearsal gated it as a pair with `a364644`; the pair result (55/55) is also recorded. No stop: there is no rehearsal figure to differ from.
6. **Renewal proof, round trip and per-step full vitest were not re-run** per step; the brief asks for the golden master and the architecture test at each step. tsc and full vitest run once on the tip (§5).
7. **Mongo variables.** `TITLE_TEST_URL` and `ASSOC_MONGO_TEST_URL` are set in the gate run but no suite on this tree reads them (`git grep` finds only the three `TIER2_INDEX_TEST_URL` suites; the Tier 1 branches add none). Reported as such, not as "0 skipped" for suites that do not exist here.
8. **No round 8 proposed.** Nothing met the threshold (money, irreversible, or contradicting a post-ADR-049 ADR).

## What in the brief is wrong, or needed a decision

- **BRIEF-11 §4 says "cherry-pick"; amendment 1 says fast-forward.** Followed amendment 1 (it is explicitly binding and overrides). §4's text should be updated so a later reader does not re-cherry-pick onto a line that already has these commits.
- **The brief's section-4 prompt says "keep the merge only if the delta equals that fix's documented behaviour change", but TIER-1-fixes.md documents no golden-master delta for S1, S4 or S6.** The judgement had to be derived (§4). Suggest the integration pass records "Tier 1: expected 31/31, observed 31/31" as the canonical figure.
- **The brief names "the S4 branch" without its name.** It is `fix/s4-optional-auth-blacklist` `7e83d23`.
- **`three-base/golden-master-out/base-steps-vs-a083872.compare.txt` is a failed compare** ("not a directory: golden-master-out/base-steps", cmp=2), not evidence. The valid prior compares there are `base-nohook-vs-a083872` (26/31) and `base-steps-vs-nohook` (31/31). Nothing in this section relied on it.
- **The contract's NUL-scan rule needs a byte-level test.** My first scanner (`tr | head -c 1 | grep .`) flagged `.env.example` (UTF-8 BOM), `nova.jpg` and `sky-logo.png` as all-NUL under the Git Bash locale; all three blobs are identical to `bb33179`'s. The scan was rewritten to count non-NUL bytes before anything was pushed. Other sections using a text-mode check may hit the same false positive.
- **Nothing in the rehearsal behaved differently on the line.** Brief §4's stop clause was never triggered.
