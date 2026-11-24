# Brief 12 — progress

The model policy is the owner's (Brief 12):
- Opus: the ledger and architecture reviewers only.
- Fable: hard work, at most three agents at once.
- Sonnet: building, tests, the demo and documents.
- Haiku: surveys and bookkeeping.

| Time | What closed | Result |
|---|---|---|
| Tue 04:48 | Read BRIEF-12 and the tail of Brief 11 | A's kernel six-relation check is already done (d924d3b). Running on Fable: step 8's ledger fixes and P2-1 |
| Tue 04:49 | **Owner's rulings recorded** | ADR-041 (h)'s merge gate overridden (modules merge this run); **P2-1 is gate item 13**, a first-real-data gate; R8-1 (a) ratified in `PHASE-0-answers-round-8.md`. Integrator launched (Fable, third slot). Brief note: `spike/b11-r7` already contains the switch, the ACL and both modules (built on 4c4008d), so the integrator lands them as distinct steps first |
| Tue 04:50 | **Step 8's six ledger fixes done** (Fable; `spike/b11-s8-step8` @ `8cd581e`) | D1 (money): the four ownership-change routes run in a transaction; a stranded fee row is moved and otherwise refused rather than fee 0. D2: the second active Mandate is a 409 and nothing is saved. D3–D6 fixed. Golden master 31/31 on each of the six commits; mongo live (mandate suite 13/13); merge-tree clean against the kernel and step 9. **R8-2 filed:** D2 changes one frozen response (a PUT that wrote two active Ownerships was 200, now 409); default keep the 409. Narrow Opus confirmation dispatched |
| Tue 04:52 | **P2-1 stopped at the slice 4 boundary** (Fable) | Threshold written before counting; the recount matched the count document exactly (143 sites, 107 entries, 6 paths). **Allowlist 107 → 81 → 77 → 65 → 65** (slice 4 was the ledger's corrections). Each slice: golden master 31/31, mongo live, merge-tree 0 conflicts against the module line, criteria 6 and 7 proven. Ledger: slice 1 ACCEPTED WITH CORRECTIONS (landed in slice 4), slice 2 ACCEPTED, slices 3 and 4 in Opus review. Remaining: 65 entries in 3 slices (pm through the ports, rent-postings plus the trio, accounting and controllers). P2-1 stays gate 13 (first real data) |
| Tue 04:58 | **Step 8 fixes confirmed** (Opus, narrow) | **CONFIRMED 6/6, NEW 0.** D1 holds: the ownership change and Mandate sync roll back together, and a stranded fee row refuses the payment, never fee 0. The integrator was told to merge 8cd581e |
| Tue 04:59 | **P2-1 slices 3 and 4 ledger-ACCEPTED** (Opus) | No behaviour change on any money path; findings Low and Info only. The integrator now lands slices 1–4 (`-4` @ 1f8f34e) after step 9 |
| Tue 05:11 | **Demo phase 1 done** (Sonnet) | `demo:start` now serves the API (4000) and the web app (3000) together; `demo:stop` and `demo:reset` cover both. Web sign-in verified for every role (one demo password for all, already in the seed). **Screens: PM full; assoc one screen (owner statement PDF, no menu entry); sales none, so the walkthrough command covers them.** Brief 11 (a) fixed (same-day handover); (b) listed as by design. `docs/DEMO.md` rewritten and `docs/OWNER-FEEDBACK.md` written. Phase 2 (re-point at the final tip, two cycles) waits for the integration |
| Tue 06:10 | **Integration done** (Fable) | `phase-0/boundaries` = **`fcf7f55`**, pushed. Eight landings in order (kernel, step 8, step 9 + N1, P2-1 1-4, switch with the Brief 8 modules, ACL, 4c4008d, r7), gates at each. **Final tip: golden master 31/31 identical; mongo live 16/16 suites, 139/139, 0 skipped; vitest 1,639 passed / 0 failed; tsc clean; architecture 135/135.** New kernel residue K-C7 (core -> platform User read, threshold 1) recorded in KERNEL-SPLIT-design. PM-route characterisation 428/430 identical; two assignment routes add `monthlyRent: null`. Report: `b12/INTEGRATION-report.md` |


## Closing report

Written by the section E agent. Evidence below is from `b12/INTEGRATION-report.md` (sections 1 and 2), not re-run.

### What is on the line

`phase-0/boundaries` (sukaan-api) at **`fcf7f55`**, pushed. It carries: core; the kernel split (`d924d3b`); Property Management; step 8, Mandates (`8cd581e`, confirmed 6/6); step 9, Rental Profiles (`a990ba7`, with the N1 fix and the combined hook); P2-1 slices 1 to 4 (`1f8f34e`); the per-company switch with the Brief 8 modules (association, sales, handover); the private ACL; the Brief 9 integration (`4c4008d`); and the round 7 branch (`cc70ca4`). Eight landings, gates run at each; golden master 31/31 identical at all nine runs.

| Gate on `fcf7f55` | Result |
|---|---|
| Golden master (combined hook, vs `base-steps`) | 31/31 identical, manifest `1807cdad82e4df41...`, no movement at any landing |
| Database suites live (port 27192) | 16/16 files, 139/139 passed, 0 failed, 0 skipped |
| Full vitest | exit 0; 1,639 passed, 111 skipped (the mongo suites run without a URL, run live above), 0 failed |
| tsc | clean |
| Architecture test | 135/135 (8 files; 583 files, 433 mapped) |

Per live suite (passed/failed/skipped): assoc-statements-fund 11/0/0; association 4/0/0; levy-payments 2/0/0; levy-run-cancel-race 2/0/0; levy-run 7/0/0; unit-handover 29/0/0; hidden-traces 2/0/0; mandate 13/0/0; deal.service 4/0/0; double-sale 24/0/0; role-tables 3/0/0; company-delete 7/0/0; user-delete 2/0/0; counter-floor-survey 4/0/0; partial-unique-indexes 22/0/0; gateway-overpayment-survey 3/0/0. Total 139/0/0.

PM-route characterisation: 428 of 430 routes byte-identical to the `9fad621` recording; the two assignment routes add `monthlyRent: null` (step 9). The specification now marks every former "built, off the main line" claim (106 of them) as built, naming `fcf7f55`; round 8 is in `ALL-QUESTIONS-CLOSED.md`; the status page is regenerated.

Demo on the final tip: **`spike/b12-demo` @ `5ec0066`** (fcf7f55 + the Brief 11 demo, merged with no conflicts; one demo-script fix: the seed registers the books ports as `src/index.ts` does). **Two clean cycles:** reset exit 0 (133 s, 98 s); API and web up; web sign-in for all six demo roles; walkthrough exit 0 both times (the association month MATCHED, Plot 15 handed over, Plot 15A refused, the upheld hold blocks a further close); stop closed every port. `docs/DEMO.md` needed no change.

### What remains open

- **P2-1 slices 5 to 7.** 65 allowlist entries remain (107 -> 81 -> 77 -> 65 after slices 1 to 4), in three slices: pm through the ports; rent-postings plus the trio; accounting and controllers. P2-1 is first-real-data gate 13.
- **Step 13.** Not started: shims the 60 response paths and drops the Unit's rental columns. It is the removal condition of R8-1's allowlist entry.
- **Deferred kernel items:** K-S1, K-S3, K-C1, J-2. **New K-C7** (core -> platform `User` read in `ownership.service.ts`, the handover's owner-login check; threshold 1; removed with K-S1). The ADR recording the kernel split should list K-C7 beside K-C1..K-C5.
- **RD-4.** Brief 8's five lifted utils (`apportion`, `calendar-period`, `due-date`, `statement-lines`, `payment-application`) stay in platform; whether they belong in platform or the kernel is an architecture-review question.
- **R8-2.** Step 8's D2 fix answers 409 `ONE_ACTIVE_MANDATE` where a PUT used to answer 200 and write two active Ownerships. The default (keep the 409) is applied; no owner answer is on file. **Default applied, owner may overturn.**
- **Web screens not yet built.** Association has one screen (owner statement PDF, no menu entry); Real Estate (sales) has none. Brief 13 builds them. The web app's levy notice, receipt and statement work is on separate `sukaan-web` branches with no web integration branch.
- **Specification wording not refreshed.** Claims 3.1.5, 6.2.3 and 7.4.3 still quote the original allowlist count (107 entries); it is now 65. Left as written (P2-1 is not closed).
- **The four first-real-data gates** (`docs/plans/PHASE-0-plan.md` gate table, rows 10 to 13): **10, R7-AC-1** (a witness's ID scan visible only to conveyancing roles); **11, R7-AS-4** (association money that is not a levy can be recorded, so the reconciliation can be resolved); **12, R7-SA-11** (the web title form sends `coordinateDecimals`); **13, P2-1** (the books inversion closes before any client data is imported). All open. The private ACL (row 9's code) is now on the line, but rows 10 to 12 remain gates on the first real data.

### Agent-hours per model

**Measured**, from each agent's own run time as the harness reports it (wall time of the agent, not of the orchestrator). Concurrency is not netted. Agents resumed across briefs report one cumulative time, so their Brief 12 share cannot be separated; they are listed apart.

| Model | Brief 12 agents (measured) | Agent-hours |
|---|---|---|
| Fable | the integrator (1.01 h) | **1.01 h** |
| Fable, resumed from Brief 11 | kernel split incl. the six-relation check (0.51 h total), step 8 incl. the six fixes (0.66 h total), P2-1 slices 1-4 (0.27 h total) | 1.44 h cumulative across Briefs 11 and 12 |
| Opus | P2-1 slice reviews (slice 3: 0.24 h; slices 1-2 were Brief 11), step 8 review incl. the narrow confirmation (0.29 h cumulative) | about 0.5 h |
| Sonnet | demo phase 1 (0.35 h), demo phase 2 (0.16 h), section E (0.05 h) | **0.56 h** |
| Haiku | none | 0 |

The orchestrator (Opus) is not counted.
