# Brief 9 — progress

Clock times are local (EAT). Each row is written when the thing it records closes.

| Time | What closed | Result |
|---|---|---|
| 10:26 | Read BRIEF-9, round 6 answers, the Brief 8 integration report | Base for the run: `spike/three-lines-integration` @ `9fad621` |
| 10:30 | A reviews A1–A4 launched (two ledger, two independent reviewers); contract written and sent for independent review before any section branches; ADR-004/045/046/048 amended for round 6 (R6-C-1, R6-E-1, R6-0b, R6-0e) | Running |
| 10:37 | **A4 review (runbook and plan edits) closed** | **15 defects** (7 Medium, 8 Low); 3 touch the live server (R-1: the temp write user is left alive on Bad paths; R-2: readWrite on every collection; R-3: the Vercel check misses a third-party project). Also found: the seed upserts a GLOBAL_ADMIN login with a repo-written password, not covered by N2.0. Fixer agent dispatched; the A4 reviewer re-checks |
| 10:44 | **A2 review (E's reconciliation) closed** | **11 defects** (5 high, 4 medium, 2 low). The identity is REJECTED: a legitimate cancel gives a false MISMATCH (E-1), and four real errors pass (cash with no journal, a levy deleted with its journal, a duplicate payment, bank and fund posted together). Sources are REJECTED: THREE_WAY follows algebraically from the other three ties (E-3). Company Book is REJECTED: moving the Company's start date reverses 5 association entries (E-4); the PM pickers still offer the association account (E-11). The statement lift is ACCEPTED (31/31). **E-7: E's mongo test fails on the integrated tip, which the Brief 8 integration report did not catch** (mongo tests were skipped in the 1,260). Routed to section AS |
| 10:46 | **A4 fixes re-checked by the original reviewer** | 14/15 FIXED on first pass, 1 new Low (N-1); R-4 and N-1 then closed by the orchestrator (wording only). Global admin login: a stranger may own the Gmail address, so a password reset could take it over (for the owner) |
| 10:46 | **A3 review (H's double-sale detection) closed** | **16 defects** (2 critical, 6 high, 6 medium, 2 low). **H-1 critical:** the seller is never compared with the chain's current owner, so X can sell to P and then to Q unblocked (round 6's closing append makes it the normal path). **H-2 critical:** an empty chain passes 'no chain, no close'. H-3: identifiers edited in place evade the check. **H-4: a blocked deal can be forfeited, moving the deposit.** H-6: self-clearing through a resolver Person taken from the request body. **Round 6's wording 'gave up title on both chains' misses the seller-still-owner case (H-5), so the rule is read as 'whatever the dates' (round 7).** H's mongo suite fails 20/23 at integration (same gap as E-7). Routed to section SA |
| 11:10 | **Contract review closed** (independent, before any section branched) | **24 contract errors** (4 wrong, 20 missing). All accepted as contract amendment 1. Two were Brief 9 contradicting ADRs: a company admin switching its own entitlement (R7-SW-1), and G against ADR-048 (R7-G-1). Also R6-0b's Mandate fallback cannot be built within a Module (R7-0a); ADR-046's amendment corrected |
| 10:55 | **A1 review (C's levy postings) closed** | **9 defects** (3 high, 3 medium, 3 low); REJECT. The arithmetic is exact (a 20,000-case fuzz, BigInt totals, 40×12, crash and concurrent-resume probes). C-1: moving the Company's Books Start Date reverses every levy posting (the same defect as E-4). C-2: the stub period rule bills an inactive owner and a half-share owner at 100%. C-3: overlapping budgets bill owners twice. Numbering lift ACCEPTED. Routed to AS |
| 10:55 | **Gate A complete: 51 defects across the four reviews** (A1 9, A2 11, A3 16, A4 15; C-1 and E-4 are one defect, so 50 distinct) | Not zero, and more than six times section I's eight. **Brief 8's gates (golden master, architecture test, unit tests) measured that PM did not change and that the areas held; they did not measure that the new money and detection code was correct.** |
| 10:56 | Six sections launched after the contract review: GU (guards, first), AS, SA, B1, SW, AC. G not started (R7-G-1, ADR-048) | Running |
| 11:32 | **Section AC closed** (`spike/b9-ac-private-acl` @ `73a37f6`) | Title evidence uploads private (key has no filename or type; metadata dropped), signed on read (300 s, fails closed); a public documentId is refused. ACL-change script written, NOT run. Golden master 31/31; architecture 82/82 (90/90 against GU); vitest 1,275 passed; mocked-S3 tests: 10 fail on parent, pass after. **Release blocker written to PHASE-0-plan gate item 9.** Every upload: about 9 engineer-days (7–11). Deal papers in scope: interface sent to SA. **Brief wrong:** `generateSignedUrl` can't be used raw (it throws, returns the URL unchanged when Spaces is unconfigured, defaults to 1 h) |
| 12:56 | **Incident: the previous session ended about 11:32, and the shared sukaan-api git config was found ZEROED** (5,975 NUL bytes, written 11:30, probably a crash mid-write while several pushes ran) | Every worktree's git failed. Scanned 3,465 files in `.git`: only the config and two throwaway check-worktree indexes (`b9-as-parent`, `b9-b1-check`) were zeroed. **Refs and objects are intact, and no work was lost.** The config was rebuilt (`[core]` and `origin` only; the zeroed copy kept as `config.zeroed-20261107-1255`), and the indexes were rebuilt from HEAD (zeroed copies kept). Upstream tracking was lost, so every push names its branch. `ls-remote` and fetch work. State at restart: AC done (`73a37f6`); GU 2 commits pushed (`efc3d41`); AS, B1, SA and SW had 10–19 uncommitted files each, intact. All five resumed at 12:57 |
| 13:11 | **B1 (handover money) closed** (`spike/b9-b1-handover-money` @ `e006b52`) | D7 (guard, catch-up, payments with no ledger row), D1's standing check, the Expense owner charge, D8 (`residualShareHolder` + parts, largest remainder, the tie-break separate from `apportion.ts`) and R6-LR-I-1 (`readTenancyDisclosure`, no identity) closed, each with a fail-then-pass mongo test. **At base 9fad621 the handover mongo suite failed 14/14** (a stale Deal fixture), so Brief 8's six I fixes had no running test: the third suite after E and H. Golden master 31/31; architecture 82/82, and 97/97 against GU's tip; vitest 1,266; mongo 23/23 + 6/6. Open: supply-usage owner charge (R7-B1-3). Sent for ledger re-review to the I reviewer |
| 13:19 | **GU (guards) closed** (`spike/b9-gu-guards` @ `b246a02`, architecture 102/102; kernel proof `spike/b9-gu-kernel` @ `23c0f2f`, 76/76, not integrated) | **F-1:** all four occupancy bypasses closed (6 fail / 7 pass against the parent guard; 1 residual pinned). **F-2:** routes rules R1–R3 enforced. **Unmapped files now fail**; 60 are listed shrink-only. Threshold written at 11:01, before counting: more than 20 is erosion. Mapping all 60 would surface **37**, so it is **held** (R7-GU-1). **New: 21 existing crossings hidden by hops through unmapped files**, 9 of them core reading pm (R7-GU-2). J-1: the blanket skip removed; only `AuditLog.userId` is exempt. J-2 and J-3 closed; 65 old tests pass, and 8/8 adversarial edits are caught (3 were missed before). **Incident:** the shared scratchpad let GU run B1's overwritten golden-master script, which dropped and rebuilt B1's `gm_b9b1` once (about 13:01–13:07). The ledger re-reviewer is re-running B1's golden master independently, and every agent now keeps scripts in its own folder |
| 13:27 | **Ledger re-review of B1** | D7 and D8 ACCEPTED (D1–D8 re-probed; 23/23 + 6/6 really run); shares ACCEPTED; the reviewer's own golden master on e006b52 is **31/31**, which settles the GU incident. **4 new defects:** N1 (string month compare, probed, 500 to the buyer), N2 (a later old-way owner change, probed), N3 (WaafiPay initiation), N4 (supplier-utility repost). B1 reopened |
| 13:45 | **SA (sales) closed** (`spike/b9-sa-sales` @ `d6ddbfb`) | H-1 to H-16 closed except P3's datum (needs the owner's radius decision) and ids-not-names on the printed hold. 33/35 defect tests fail on the parent; 36/36 after. The double-sale mongo suite goes from 3/23 to 24/24, the deal mongo suite from 0/4 to 4/4. The buyer is appended to the chain at closing, and is safe only with H-1 (SA: the brief alone would have made the second sale the normal path). Deposit correction via a new plan; `deposit-posting-plans.ts` untouched. R6-H-1 and R6-H-5 built. Golden master 31/31; architecture 102/102 against GU; vitest 1,296. **The crash had also zeroed two files inside SA's worktree** (restored from git); AS, SW and B1 told to scan. Sent to the ledger (deposit) and to the A3 reviewer (re-check) |

## Where the run stands at the usage limit (about 13:45)

**Done:**
- **Gate A:** all four reviews done. 51 defects (50 distinct).
- **Runbook:** A4's 15 fixed and re-checked.
- **Contract:** reviewed before the build, with 24 errors fixed.
- **ADRs:** ADR-004, 045, 046 and 048 amended.
- **Round 7 opened.**
- **Sections:**
  - AC done (`73a37f6`), and its blocker is in the gate table.
  - GU done (`b246a02`; kernel proof `23c0f2f`).
  - SA done (`d6ddbfb`).
  - B1 done (`e006b52`). Its ledger re-review accepted D7 and D8 and found 4 new defects.

**Still running when the limit hit (they may stop):**
- AS (association money), with nothing pushed yet;
- SW (per-company switch), with nothing pushed yet;
- B1, fixing N1–N4;
- ledger review of SA's deposit correction;
- A3 reviewer re-checking SA's H fixes.

**Not done:**
- filing the section RUN-DECISIONS and round 7 candidates (B1, GU, SA, AC partly);
- the integration pass, which needs AS and SW and runs the mongo tests live;
- the regenerated status page.
- G is not started (R7-G-1).

**To resume:** send each running agent a message, check every worktree for crash-zeroed files first, then integrate in the order GU, B1, AS, SA, SW, AC.

**Model allocation (owner's instruction, about 13:50):** from now on, every section and bulk agent runs on **Fable**. Only the orchestrator and the ledger and architecture reviewers run on **Opus**. Agents already running are left as they are. **The split so far, honestly: 100% Opus.** That is 4 A reviews, 1 contract review, 6 sections, 1 runbook fixer and 3 re-reviews, all on Opus, which is the failure the instruction names. It has to be corrected from the next launch onward, and reported as agent-hours per model at the end of the run.
