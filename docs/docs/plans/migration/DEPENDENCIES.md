# The real dependency graph — every edge re-derived against the owner's rule

**Written 25 November 2026 by Lane 3, against the owner's ruling of 05:10:**

> **Nothing is "blocked on" another item unless it literally cannot be built without it. Write the
> real dependency, never the order you thought of it in.**

The owner's own worked example of the error is the reason this document exists: *"L2–L5 blocked on
L1 is not true. The merge does not need ticket 02. The oracle does not need it. The schema
translation does not need it. I wrote the order I happened to think of and called it a
dependency."* This is that pass, applied to all forty-five tickets.

**Measured, from the files.** `docs/plans/migration/` holds **45** ticket files (44 at `eb06033`, plus
ticket 45 written today). The README's tables at `eb06033` carried **61** blocking edges across
tickets 01–44. After this pass: **16 edges deleted, 45 kept, 4 added — 49 edges across 45 tickets.**
The longest path to ticket 39, the last thing in the plan, falls from **16 links to 10**.

**The test I applied to every edge.** *Does the blocker produce an artifact — a file, a column, a
tool, a recipe — that the dependent must consume to exist at all?* If yes, the edge is real. If the
blocker only produces **confidence** — a greener gate, a proved suite, a reviewed list — then the
edge is a landing policy or a narrative order, and it is deleted with its reason written down. A
deleted edge is **not** a claim that the order is wrong; it is a claim that the order is not a
**block**, so a lane may start the dependent without waiting.

**What a row says.** Real blockers only, transitively reduced: `22` is blocked by `18`, and `18` by
`17`, so `22` does not list `17` again. `✓` marks a blocker already satisfied by a named artifact.

---

## The deletions — the evidence the rule was applied rather than announced

**This is the most important section in the document.** Twelve live edges were false; four sit on
superseded tickets and are void rather than false.

### The twelve live edges that were not dependencies

| deleted edge | the one-line reason it was not a dependency |
|---|---|
| **09 ← 01** | **A merge reads local history.** None of `git merge`, `git read-tree` or the subtree graft that ticket 09 performs reads a remote ref. Pushing and tagging protects that history from being lost — which is worth doing, and is not an input the merge consumes. **Corrected 25 November:** this row first rested on 01 being unfinished, quoting a number from a section of `docs/findings/P0-dirty-worktrees.md` that was superseded the same afternoon. **01 is complete** (see its row below), so that reasoning was both stale and unnecessary. The edge is still deleted, and the one-line reason above is the whole of it. |
| **12 ← 10** | A workflow that checks out the monorepo, brings up `postgres:16` and a `mongod` replica set and runs lint, type-check, test and build as four steps each owning its exit code **can be written and can run** before `apps/api` is green. **A CI that reports red is a working CI.** 10 is what makes 12's answer green, which is a landing condition on 10, not a build blocker on 12. |
| **12 ← 11** | The same, for `apps/web`. And it cuts the other way too: writing the workflow **first** is how 10 and 11 get a verdict that does not depend on whose machine it ran on, which is ticket 12's own stated point. |
| **17 ← 16** | **The owner has already ruled this false by running Lane 2 against it:** *"Lane 2 — the schema. Depends on nothing — it is written against the schema at a named ref."* A mechanical translation of `schema.prisma` is a text transformation; it does not consume a gate's reddening. The oracle is how the swap is **trusted** (ticket 22), not how the schema is **written**. |
| **21 ← 17** | **The largest single deletion in the plan, and it moves most of the remaining work to the front.** The comparator is *one tool that puts the same request to two implementations and reports the differences by name and content*. It needs the route table — **428 registrations, which exist today** — and two targets. Its own third criterion is *"it can record one side's answers to disk and compare against the recording later"*, and a recording is a side. **Only the specific run "Mongo against Postgres" needs 17.** The tool, which its own ticket calls *"the proof, and most of the work"*, needs nothing. |
| **22 ← 19** | The seed writes rows; it does not read what the company-scope column is **called**. 19 renames three columns and adds eight enforced ones, so landing 19 after 22 means re-running 22 — which is a reason to sequence them and not a reason 22 cannot be built. |
| **22 ← 20** | Partial unique indexes change **which rows collide**. The seed is one clean dataset with no soft-deleted rows, so it has nothing to collide with; 20's own acceptance is a red test for the undelete refusal, which 22 never exercises. |
| **23 ← 16** | The dependency rule is an architecture-suite rule about **imports** — *nothing under a domain layer imports NestJS, Prisma, Express or anything HTTP* — with a planted violation per rule. It is source code plus plants. A gate having reddened **in CI** is not an input to writing a different gate. |
| **24 ← 22** | **A recording is taken from the side that already works.** The recorder records the *current* implementation's answers — Mongo — and stores them with the ref they were taken at. Nothing about recording the old side requires PostgreSQL to be green. This edge had the recorder waiting on the thing the recorder exists to make unnecessary. |
| **25 ← 23** | **The most arguable deletion, and it is ruled rather than left balanced — see the ruling below the table.** Deleted: the pilot port is buildable with no import rule in place, and the rule is what makes the pilot's layering *checkable*, which is a landing policy on 25's review rather than a block on its construction. |
| **34 ← 22** | 34 adds integer columns beside the floats. It needs a **PostgreSQL schema to add them to** (17) and the verdict list that says which 169 fields and at what scale (07). It does not need the seed and the golden master to be green: the expand step changes no call site and removes no column, and its own third criterion is *"the gates are green with both forms present"* — which is a thing to measure, not a precondition. **Replaced by 34 ← 17.** |
| **40 ← 23** | Two different rules. 40 is a runtime query extension that refuses an unscoped read or write, with a model list **derived from the schema**. 23 is a static import rule. The guard needs one name for the scope column (19 — kept) and nothing from 23. |

### The ruling on `25 ← 23`, because an edge recorded as "arguable" with no ruling is the false dependency's cousin

**Ruled: deleted. 25 is not blocked by 23.** Three reasons, in the order they carry weight.

1. **The edge buys no safety it does not already have.** 25's own acceptance is *"the ported routes
   answer identically to the recording, with any difference declared by name and content"*, and
   **nothing lands on its own author's verdict** — so the pilot already faces a reviewer who did not
   write it. An import rule arriving before or after that review changes when the layering is
   checked, not whether it is.
2. **The edge costs the parallelism it was supposed to protect.** **23 is itself on the frontier and
   blocked by nothing**, so in practice it will exist well before 25 can land — 25 is four links
   further out. Keeping the edge therefore serialises two things that were never going to contend,
   which is precisely the shape of the mistake this pass exists to remove.
3. **Confidence is not an artifact.** 23 produces a rule plus planted violations. 25 consumes a
   gateway, a recorder and a route group. The test this pass applied to all 61 edges returns the
   same answer here as everywhere else, and an exception made for a case that *feels* risky is how a
   rule stops being a rule.

**What would change my mind, stated so it can be checked rather than argued.** 25's second
deliverable is *"the written porting recipe the remaining eight follow"*. **If that recipe is meant
to be where the layer boundaries are written down — if its content is derived from 23's rules rather
than merely consistent with them — then the recipe consumes 23's output and the edge is real.** The
check is one question put to whoever writes the recipe: *does it cite the rules, or restate them?* If
it cites them, restore `25 ← 23`. If it restates them, the restatement is itself the defect — a rule
defined twice with nothing that reddens when the two drift — and the edge stays deleted while the
recipe is fixed instead.

### The four edges on superseded tickets, void rather than false

**Does an edge *from* a superseded ticket still mean anything? No — and here is the ruling, either
way, as asked.** An edge is a **build order**, and a ticket nobody will build has no build order. 03,
04 and 05 are replaced by 41; 06 by 42; 02 by 45. The README keeps them in place because the ADRs
and the findings cite them by number, and **a citation target needs a number and a body, not a
blocker**. So their rows carry `SUPERSEDED BY`, no blockers and no dependents, and their edges come
out of the count. **A superseded ticket with live edges is the chain fault one layer down:** it keeps
a dead row in the frontier calculation, and `queue-has-next` is the project's own proof that a dead
row left in a live table gets counted exactly as if it were alive.

| deleted edge | reason |
|---|---|
| **03 ← 02** | Void: 03 is superseded by 41. And false anyway — a one-live-lease-per-unit refusal and the failing test that pins it do not consume a gate that tells a starved worker from a failing test. |
| **04 ← 02** | Void: superseded by 41. False anyway, for the same reason. **These three are the owner's own named error:** the least important item was at the head of the chain, and three lease tickets were written as its dependents. |
| **05 ← 02** | Void: superseded by 41. False anyway. |
| **06 ← 05** | Void: 06 is superseded by 42. The **live form of this edge is 42 ← 41, and it is real** — twelve lines cannot be rewritten onto predicates that do not exist. The edge was never wrong; its tickets were replaced. |

### The four edges added

| added edge | why it is real |
|---|---|
| **12 ← 09** | Replaces 12 ← 10, 11. A workflow cannot check out a monorepo that does not exist. Already satisfied. |
| **23 ← 09** | Replaces 23 ← 16. The rule lives in `apps/api`'s architecture suite, which exists at its new path only after the merge. Already satisfied. |
| **34 ← 17** | Replaces 34 ← 22. Integer minor-unit columns need a PostgreSQL schema to be added to. |
| **45 ← 12** | New ticket. 45 is the Tier 2 form of 02: built once, in CI, on the gate ticket 12 creates. |

---

## Why the three wide refactors keep every edge

The deletions above all have the same shape: the blocker produced **confidence** and the dependent
consumed none of it. The wide refactors are the exact opposite, and that is the distinction worth
stating plainly, because it is what makes this pass a rule rather than a cull.

**Expand → migrate in batches → contract.** Each step's subject **is** the previous step's output.

- **34 → 35 → 36/37/38 → 39.** 35 splits columns 34 created. 36, 37 and 38 move call sites onto
  columns 34 created. 39 drops a column **only after its last reader is gone**, which is precisely
  36, 37 and 38's output. **You cannot read a column before it exists and you cannot delete one
  before its last reader** — these are not orders of preference, they are the compiler's and the
  database's own refusals. Every one of these edges names an artifact.
- **17 → 18/19/20 → 22, and 19 → 40.** 18, 19 and 20 edit a PostgreSQL schema; before 17 there is no
  such file to edit, and an array of ObjectIds has no PostgreSQL form at all, so without 18 the seed
  cannot write those three relations. 40's model list is **derived from the schema**, so it requires
  the scope column to have one name — 19's output, consumed directly.
- **36/37/38 → 33.** A money site in Property Management posts to the ledger. It cannot move onto
  minor units while the ledger it posts to is still unported and still floating. The money batches
  consume the ported financial module.
- **33 → 27…32.** The financial module's postings have **sources**: leasing, association, sales,
  utility, HR, the console. An unported source has no ported posting to make.

**One of the kept edges is weaker than the rest and is named so it can be argued with:** **29 ← 26.**
Sales, POS, inventory and suppliers reference the core records — but if a reviewer finds a route in
that group that references no building, unit, owner or tenant, that edge is ordering and should be
deleted. **What would disprove it is written down**, which is the condition for keeping an edge at
all.

---

## Couplings that are not edges, and must not become invisible for it

**A deletion pass has a failure mode of its own: a real relationship between two tickets that is not
a *block* can fall out of the document entirely, because the only column it could have lived in was
`blocked by`.** One such relationship is live right now and is recorded here rather than lost.

**17 ↔ 21, on the shape of `legacy_id`.** Ticket 21's id normalisation is cheap or expensive entirely
according to three decisions ticket 17 makes about the column holding the old ObjectId hex — its
name, whether it is unique, whether it is indexed. Measured against Lane 2's translator as it stands
(`scripts/schema-translate/translate.py:254`): `legacyId String? @unique @map("legacy_id")`. Unique
and indexed, so resolution is a point read and **the allowlist is cheap**; nullable, so a row created
during a comparison has no Mongo ancestor and **must be paired by the request that created it rather
than by `legacy_id`**. Written into ticket 21 as its own section with a checklist.

**And the coupling surfaced a contradiction between the two tickets that neither had noticed.**
Ticket 17's criterion *"no application code looks anything up by `legacy_id`, and a check proves
it"* forbids exactly what the comparator must do. **Resolvable, but deliberately:** either the
comparator is declared harness and 17's check names the exemption in a list a person can read, or 17
produces the mapping as a hashed artifact carrying its ref. Ticket 21 carries both options and the
instruction that whoever lands first writes down which was taken. **The wrong outcome is the quiet
one** — a comparator written to obtain the mapping some other way to avoid tripping a gate, leaving
two copies of the id correspondence with nothing that reddens when they disagree.

**This is not the kind of edge the pass was deleting.** The deleted edges claimed a block where
there was none. This claims no block at all — 21's Part A still needs nothing from 17 — and instead
names **a fact one ticket must tell the other**. A dependency graph that can only say "blocks" cannot
say that, which is why this section exists beside the rows rather than inside them.

## The rows

**Status vocabulary.** `DONE` names the artifact or commit that makes it done — nothing is called
done without one. `LANE 1` / `LANE 2` means in flight in another lane **right now**, so it is not
Lane 3's to start. `FRONTIER` means every real blocker is satisfied and no other lane is holding it.

| # | ticket | real blockers | status |
|---|---|---|---|
| 01 | Push and tag everything | — | **DONE**, re-measured 25 November 2026 after the owner unchecked GitHub's *"Block command line pushes that expose my email"* at 13:30 on 24 November and pushed: **`sukaan-api` 134 of 134 local branch tips reachable from a remote ref and 132 of 132 tags on the remote; `sukaan-web` 44 of 44 and 44 of 44; the docs repository 1 of 1 and no tags — zero local-only tips in all three.** Taken with `git fetch` first, then `git for-each-ref --contains <tip> refs/remotes/origin` per tip and `git ls-remote --tags` compared with `comm`, in `C:\dev\sukaan property\Backend`, `C:\dev\sukaan property\Frontend` and `C:\dev\sukaan property`. Reachability, not name matching, is the right test, because the question the ticket asks is *"does any commit exist in only one place"* and the answer is no. **This row was wrong in the first edition of this document** and the correction is kept rather than quietly swapped: it read *"part done, not finished — 149 of 176 branch tips and 8 of 176 tags"*, quoting the *"P0's done-when, honestly / Not met"* paragraph of `docs/findings/P0-dirty-worktrees.md`, which was written in the morning of 24 November, superseded by the owner's push that afternoon, and left in the file with no marker. **A superseded claim left standing in a findings file reads as current to whoever greps it next** — which is this project's `queue-has-next` lesson in a different file, and I walked into it. Incidentally the stale denominator was wrong too: 176 is the combined **tag** count (132 + 44), where the heads are 178 (134 + 44). **One criterion is worth stating precisely rather than waving through:** the ticket also asks that `git status` be clean in all 145 worktrees or each dirty one be named with its reason, and that was resolved on 24 November — two committed, eleven reported in the same finding. Working trees are dirty again tonight, in all three repositories, because three lanes are writing in them; that is live work, not unpushed history, and **the loss risk this ticket exists to remove is gone**. |
| 02 | Make the whole-suite gate answer for itself | — | **SUPERSEDED BY 45.** Tier 2 by the owner's ruling of 05:10; its attempt is at `spike/b26-gate-says-which` `a3f4b44`, refused by an independent reviewer (`eb06033`). |
| 03 | The double-let refusal | — | **SUPERSEDED BY 41.** Kept for citation by number. |
| 04 | RENEWED reads as running | — | **SUPERSEDED BY 41.** Kept for citation by number. |
| 05 | The two named lease predicates | — | **SUPERSEDED BY 41.** Kept for citation by number. |
| 06 | AA's twelve lines on the predicates | — | **SUPERSEDED BY 42.** Kept for citation by number. |
| 07 | The 169-field money verdict list | — | **DONE.** `docs/plans/MONEY-VERDICTS.md` — 116 MONEY + 14 RATE + 30 QUANTITY + 4 GEO + 1 BASIS_POINTS + 4 SPLIT = **169**, rendered from `scripts/money-verdicts/verdicts.json` against the schema at `origin/phase-0/boundaries` `324c21cc`. Reviewed by somebody who did not write it: `docs/findings/TICKET-07-review.md` — NOT FIT as delivered, two of five criteria failed, both corrected; all five now met. **One thing is open and is the owner's, not a blocker:** the gate is Python and the monorepo's CI has no Python toolchain. |
| 08 | The monorepo skeleton | — | **DONE.** `C:\dev\darify-platform` carries `pnpm-workspace.yaml`, `turbo.json`, `apps/`, `packages/` at `main` `b77c40f8`. |
| 09 | Merge the three histories | 08 ✓ | **DONE.** `darify-platform` `main` `b77c40f8`; the three histories are present and each path keeps its own past — measured: 433 commits touch `apps/api`, 197 touch `apps/web`, 577 touch `docs`, 1,373 commits reachable in all. |
| 10 | `apps/api` green in the monorepo | 09 ✓ | **LANE 1** — the oracle carry-across is in this tree now. |
| 11 | `apps/web` green, freeze intact | 09 ✓ | **LANE 1.** |
| 12 | CI on real Postgres and `mongod` | 09 ✓ | **LANE 1.** Unblocked for construction; 10 and 11 are what make its verdict green. |
| 13 | The golden master boots `mongod` in CI | 12 | **LANE 1 (downstream).** *Split, and the split is real:* the first criterion — *"the hardcoded absolute mongod path is gone"* — needs nothing and is Lane 1's carry-across work today; *"a full golden-master run completes in CI"* needs 12. **The edge survives for the CI claim only.** |
| 14 | The PowerShell gates answer in CI | 12 | **LANE 1 (downstream).** Same split: the gates' move into `docs/` is carry-across; answering **in CI** needs 12. |
| 15 | No gate verdict comes from a cache | 12 | **LANE 1 (downstream).** The turbo config is writable now; *"CI still reddens"* needs CI. |
| 16 | Every gate reddens in CI | 13, 14, 15 | Blocked, really. 16 certifies in CI what 13–15 make runnable in CI, and without 15 a planted failure can replay a cached pass — so 16 is **literally unmeasurable** without it. |
| 17 | Translate the schema to PostgreSQL | — | **LANE 2** — in flight right now, blocked on nothing, by the owner's own ruling. **Coupled to 21 without blocking it** — see "couplings that are not edges" above, including the `legacy_id` contradiction between the two tickets. |
| 18 | Join tables for the three array relations | 17 | **LANE 2, partly.** Lane 2's brief names *"the three ObjectId arrays as join tables"*, so this may land inside 17; if it does, 18 becomes a verification ticket. |
| 19 | Normalise the Company scope column | 17 | **LANE 2, partly.** Lane 2's brief names *"`company_id` on the ten parent-only models"*. 19 also renames three columns and demands **enforced** agreement with the parent by composite FK or trigger, which Lane 2's brief does not name — that remainder is this ticket. |
| 20 | Partial unique indexes, and undelete | 17 | Blocked on Lane 2. **Not in Lane 2's brief** — the 19 partial unique indexes and the undelete refusal are this ticket's alone. |
| 21 | The A/B route comparator | **—** (the tool; **17** for the Mongo/Postgres run only) | **FRONTIER, and the head of the critical path.** Unblocked by the deletion of 21 ← 17. Its own words: *"This is the proof, and it is most of the work."* Held by no lane. Rewritten 25 November with the two hard parts specified and the `legacy_id` coupling to 17 written down. |
| 22 | Seed and golden master on PostgreSQL | 18, 21 | Blocked. |
| 23 | The dependency rule | 09 ✓ | **FRONTIER.** Unblocked by the deletion of 23 ← 16. **Caution: it is code in `apps/api`, where Lane 1 is working right now** — see "a frontier is not a licence to collide" below. |
| 24 | The gateway and the route recorder | 21 | Blocked on 21 alone now, not on 21 **and** 22. |
| 25 | Port reference and settings reads (pilot) | 24 | Blocked. |
| 26 | Port the core records | 25 | Blocked. **The edge is kept and it is not ordering:** 25 delivers *"the written porting recipe the remaining eight follow"* — an artifact 26 consumes. |
| 27 | Port leasing | 26 | Blocked. |
| 28 | Port association | 26 | Blocked. |
| 29 | Port sales, POS, inventory, suppliers | 26 | Blocked. **The weakest kept edge** — see above for what would disprove it. |
| 30 | Port utility billing | 26 | Blocked. |
| 31 | Port HR and payroll | 25 | Blocked. Correctly **not** behind 26 in the README either: payroll references no building or unit. |
| 32 | Port the platform console | 26 | Blocked. |
| 33 | Port the financial module | 27, 28, 29, 30, 31, 32 | Blocked. Real by construction. |
| 34 | Expand: minor-unit columns | 07 ✓, **17** | Blocked on Lane 2 only. **Now two links from the frontier instead of nine** — this is the practical effect of deleting 34 ← 22. |
| 35 | Split the fields that are two things at once | 34 | Blocked. |
| 36 | Migrate PM's money sites | 34, 33 | Blocked. |
| 37 | Migrate utility billing's money sites | 34, 33 | Blocked. |
| 38 | Migrate HR and payroll's money sites | 34, 33 | Blocked. |
| 39 | Contract: drop every float money column | 35, 36, 37, 38 | Blocked. The last thing in the plan. |
| 40 | The Company-scope guard | 19 | Blocked on Lane 2's remainder only. |
| 41 | The three lease predicates | 27 | Blocked. |
| 42 | AA's twelve lines, rewritten | 41 | Blocked. |
| 43 | Every lease-status read gets a verdict | 41 | Blocked. |
| 44 | F7 / the Prisma skew: closed as Tier 3 | — | **DONE by ruling** — a closure note with no work in it (owner, 24 Nov 14:15). Its one live condition is that a later cycle does not re-open it. |
| 45 | The whole-suite gate says WHICH | 12 | Blocked on Lane 1. Supersedes 02. **The five-minute part was carved out and already landed** — `verdict.json` cleared at the start of every run, in `C:\dev\darify-platform\apps\api\scripts\suite-shards.js` with `apps/api/scripts/prove-verdict-is-this-runs.mjs`, present in the working tree at `main` `b77c40f8` and **not yet committed**. |

---

## The frontier, honestly

**Tickets with every real blocker satisfied and no other lane holding them: 21 and 23.** That is the
whole list. Everything else is either done, superseded, in Lane 1's tree, in Lane 2's schema, or
downstream of those. **01 is not on this list, and the first edition of this document said it was** —
that was the stale-number error recorded in 01's row above; 01 is complete and nothing of it remains
to work.

**And a frontier is not a licence to collide.** Both are **code**, and both sit in a tree another
lane is writing in this minute: 21 and 23 are `apps/api` in `darify-platform`, where Lane 1 is
carrying nine gates across. **Lane 3 is a writing lane.** Two agents editing `apps/api` in parallel
is exactly the class of failure the lanes were created to avoid, one level down from the chain.

So the honest reading, written here rather than worked around: **the implementation frontier this
pass uncovered belongs to Lane 1's tree, and what Lane 3 can do with it is make 21 ready to be built
the minute a lane has a hand free.** That is the finding, and it is the reason the pass was worth
making: **21 went from nine links deep to zero, and it is the thinnest-specified ticket in the set
relative to its weight** — 5 acceptance criteria for 428 route registrations and a tool its own text
calls most of the work, against 14 for ticket 41 and 8 for ticket 33. A ticket at the head of the
critical path with the specification density of a ticket at the tail is where the next review-refusal
comes from.

---

## Tickets 46-52 (added 1 Dec 2026): the seven Phase 1 lanes, zero edges

The 121 remaining read routes at `origin/main` `071a2248`, as seven lane tickets: 46 tenancy-people (24) · 47 utility-billing (15) · 48 owner-tenant-financials (11) · 49 global-platform (25) · 50 messaging-webhooks (19) · 51 maintenance-suppliers (16) · 52 auth-audit (11). **No ticket 46-52 consumes an artifact another produces, so there are no edges among them** — each creates its own mongod, database and port set, and the route groups are disjoint (asserted by the generator, not by eye). All seven sit on the frontier; two run at a time (RUN.md §8).

## Ticket 53 (added 1 Dec 2026, from PR #23 review)

53 (port the dead field reads) has no blockers. **Real edges from it:** the completion of 47 (its 11 unreached routes consume the ported code), the status-clean re-run of the earlier utility routes (m2-core-manager-hygiene, m2-settings), and the utility module not qualifying for Phase 2 before it. Nothing else consumes its artifact.

## Ticket 54 (added 1 Dec 2026, from PR #24 review)

54 (the ObjectId-regex sweep) is **blocked by PR #24** - it consumes `src/utils/record-id.ts`, which that branch introduces. Nothing consumes 54 in turn, but every lane whose validators 400 on cuid() ids is quietly wrong until it lands.

## Tickets 55-56 (added 1 Dec 2026, from PR #24 verification)

55 (the ADR-018 response shim) has no blockers; it unblocks deleting the legacyId/companyId declarations across four lanes and keeps future lanes clean. 56 (the rule deriver refuses to shrink) has no blockers; nothing consumes it, but every lane using derive-resolve-id-rules.mjs is exposed until it lands.

## Ticket 57 (added 1 Dec 2026, from PR #28 review)

57 (enums declared in code-unit order) has no blockers; its proof deletes lane 47's two (order) classes. Cheapest before cutover: enum re-declaration is free while P3 databases rebuild from the baseline.

## Ticket 58 (added 1 Dec 2026, from PR #28's merged-tree re-runs)

58 (tied ORDER BY rows are not deterministic) has no blockers. Until it lands, any lane with an (order) class pinned by membersSha can fail on a rebuild through no fault of its own - treat such a failure as ticket 58's subject, not the lane's.

## Tickets 59-60 (added 2 Dec 2026, from BROKEN-81-CAUSES.md)

59 (inline isSet, 19 routes) has no blockers; **54 must not land its reservation-link changes before 59 covers the isSet hiding behind that regex** - the one real cross-edge. 60 (re-run the repaired 44) is blocked by 54 (the AccountingController:299 silent filter drop), 58 (core-manager tie classes) and 59 (the POS/inventory 500s). 60 is pure re-running: the cheapest 44 routes left on the board.

## Ticket 61 (added 2 Dec 2026)

61 (the five ruled routes of ticket 46, under ruling #25a) has no blockers; it is the "46-completion" slot in the owner's 2 Dec work order. Its declared classes need a fresh-context reviewer before landing.

## Ticket 62 (added 2 Dec 2026, from lane 50)

62 (verbatim Json columns keep their bytes) has no blockers; cheapest before cutover, like 57. Lane 50 parked its providerResponse finding on it.

## Ticket 63 (added 2 Dec 2026, from lane 52)

63 (NULL ordering on sorts) has no blockers; its proof deletes lane 52's 119 declared classes. Distinct from 57 (enum order) and 58 (tie instability); one site can suffer all three.

## Ticket 64 (added 2 Dec 2026, from lane 51)

64 (text collation matches Mongo) has no blockers; its proof deletes lane 51's 3 collation classes. Fourth sibling of the ordering family: 57 enums, 58 ties, 63 NULLs, 64 collation.

## Ticket 65 (added 2 Dec 2026, from PR #39 review)

65 (the translator learns to sort) is blocked by PR #39 - it must reproduce the sorted schema byte-identically. Until it lands, the documented regenerate path unsorts 62 enums; the enum gate is the net.

## Ticket 66 (added 2 Dec 2026, from ticket 60's wall)

66 (port the Nov-26 lane harnesses onto main) has no blockers and owns the last big block: ~50 routes whose lanes never reached main's harness. It subsumes ticket 60's unrunnable remainder (core-manager now unblocked by #43 runs here too). PR #45's review verifies the stuck-list facts first.

## Ticket 67 (added 2 Dec 2026, from PR #45 review)

67 (the claims gate is red on main) has no blockers: 19 offending docs, identical on every ref measured, invisible because the gate is wired into no CI. Disposition each offender, fix the path resolution with a plant, wire it in.

## Ticket 68 (added 2 Dec 2026, from PR #46 review)

68 (missing-relation sorts) is blocked by PR #46; six COVERED routes are held on it. The proof REQUIRES a planted building-less Unit - no natural fixture row exercises the defect.
