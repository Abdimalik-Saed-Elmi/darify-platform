# The migration tickets

**Forty-five tickets.** Numbering is **not** dependency order and never was — the numbers are stable
citation handles, and `DEPENDENCIES.md` holds the real graph. Read them with
`docs/plans/MIGRATION-BRIEF.md` (the instruction),
`docs/plans/STACK-MIGRATION.md` (the review and the reasoning) and ADR-051 to ADR-058 (the
decisions). The measurements behind the numbers are in
`docs/findings/MIGRATION-BRIEF-measured-against-the-tip.md`.

**A ticket says WHAT. `docs/owner/QUEUE.md` says where it stands.** There is **no status field in
the ticket bodies**, by the ruling of 08:55 — status in two places is status in neither. The owner's
instruction of 25 November 05:10 asked for the frontier to be readable at a glance, so **this index
and `DEPENDENCIES.md` carry graph state** — done, in flight in a lane, superseded — and **each claim
of done names the artifact that makes it done.** The queue remains where a row's own status lives.

**`DEPENDENCIES.md` says what blocks what, and why every deleted edge was not a dependency.** It was
written 25 November 2026 against the owner's ruling of 05:10 — *"nothing is 'blocked on' another item
unless it literally cannot be built without it"* — and the tables below are its output. **Measured:
of the 61 edges these tables carried at `eb06033`, 16 were deleted, 45 kept and 4 added; the longest
path to ticket 39 falls from 16 links to 10.** The deletion list, with a reason per edge, is the
first section of that document. **The `blocked by` columns below are now real blockers only,
transitively reduced** — `22` lists `18`, and `18` lists `17`, so `22` does not list `17` again.

**41 onward are the Tier 2 carry-across**, written 24 November 2026 by the owner's freeze of 14:15 —
every defect that is not Tier 1 becomes a ticket here **with its findings attached** and is fixed
once, in the new stack, with the oracle proving it. They supersede 03–06, which were written for the
old stack; 03–06 are left in place because the ADRs and the findings cite them by number. **45 is the
same move applied to ticket 02** by the owner's ruling of 25 November 05:10.

**A superseded ticket keeps its number and its body and loses its edges.** An edge is a build order,
and a ticket nobody will build has no build order; a citation target needs a number and a body, not a
blocker. Leaving dead rows with live edges is `queue-has-next`'s own lesson one layer up.

**On the count:** the run brief says 33, which was the number before the eight port tickets were
enumerated. Enumerating them turned ticket 26 ("the remaining route groups, one ticket each") into
nine real tickets, 25–33, so the set was 40. The freeze of 24 November added 41–44, and the ruling of
25 November added 45.

## Where the work stands — 25 November 2026

**Done, each with the artifact that makes it done.** **01** push and tag everything — re-measured
25 November: `sukaan-api` **134 of 134** local branch tips reachable from a remote ref and **132 of
132** tags on the remote, `sukaan-web` **44 of 44** and **44 of 44**, the docs repository **1 of 1**,
**zero local-only tips in all three** · **07** the 169-field money verdict list
(`docs/plans/MONEY-VERDICTS.md`, reviewed in `docs/findings/TICKET-07-review.md`) · **08** the
monorepo skeleton and **09** the merge (`darify-platform` `main` `b77c40f8`, all three histories
present) · **44**, a closure note with no work in it.

**A warning attached to 01, because it cost this index an error for several hours.**
`docs/findings/P0-dirty-worktrees.md` still carries a *"P0's done-when, honestly / Not met"*
paragraph — *"149 of 176 branch tips are on their remote and 8 of 176 tags are"* — written on the
morning of 24 November and **superseded that afternoon**, when the owner unchecked GitHub's *"Block
command line pushes that expose my email"* at 13:30 and pushed. It carries no marker saying so, and
the first edition of this index quoted it as current. **A superseded claim left standing in a
findings file reads as current to whoever greps it next.**

**In flight in another lane, 25 November.** **Lane 1:** 10, 11, 12 — the oracle carry-across and CI,
and with them the non-CI halves of 13, 14 and 15. **Lane 2:** 17, and the parts of 18 and 19 its
brief names (the three array relations as join tables, `company_id` on the ten parent-only models).

**The frontier — every real blocker satisfied and no lane holding it: 21 and 23.** Both are code in
`apps/api`, where Lane 1 is working now, so neither is Lane 3's to start. `DEPENDENCIES.md` says why,
and why **21 is the head of the critical path**.

**Superseded, kept for citation by number.** 02 → 45 · 03, 04, 05 → 41 · 06 → 42.

## The tickets, by group

**Group headings are reading order, not build order.** `DEPENDENCIES.md` and the `blocked by` column
are the build order.

### The first four, and the four that replaced three of them
| | | blocked by |
|---|---|---|
| [01](01-push-and-tag-everything.md) | Push and tag every branch, worktree and tip | — (**done**) |
| [02](02-make-the-gate-answer-for-itself.md) | Make the whole-suite gate answer for itself | **superseded by 45** |
| [03](03-the-double-let-refusal.md) | The double-let refusal: one live lease per unit | **superseded by 41** |
| [04](04-renewed-reads-as-running.md) | RENEWED reads as running in vacancy and letting | **superseded by 41** |
| [05](05-two-named-lease-predicates.md) | The two named lease predicates, with a partition test | **superseded by 41** |
| [06](06-aa-twelve-lines-on-the-predicates.md) | AA's twelve lines on the predicates | **superseded by 42** |
| [07](07-money-verdict-list-169-fields.md) | The 169-field money verdict list, reviewed | — (**done**) |

### One repository
| | | blocked by |
|---|---|---|
| [08](08-monorepo-skeleton.md) | The monorepo skeleton | — (**done**) |
| [09](09-merge-the-three-histories.md) | Merge the three histories | 08 ✓ (**done**) |
| [10](10-api-green-in-the-monorepo.md) | `apps/api` green in the monorepo | 09 ✓ (**Lane 1**) |
| [11](11-web-green-in-the-monorepo.md) | `apps/web` green, with its freeze intact | 09 ✓ (**Lane 1**) |
| [12](12-ci-on-real-postgres-and-mongod.md) | CI on real Postgres and a `mongod` replica set | 09 ✓ (**Lane 1**) |

### The oracle, certified in CI
**Each of 13, 14 and 15 is two claims, and only the second needs 12: "the gate runs" and "the gate
runs *in CI*."** The first is Lane 1's carry-across work today — the hardcoded `mongod` path, the
gates' move into `docs/`, the turbo cache config — and needs nothing. **The edge below survives for
the CI claim only.**

| | | blocked by |
|---|---|---|
| [13](13-golden-master-boots-mongod-in-ci.md) | The golden master boots its `mongod` in CI | 12 (CI claim only) |
| [14](14-powershell-gates-in-ci.md) | The PowerShell gates answer in CI | 12 (CI claim only) |
| [15](15-no-verdict-from-a-cache.md) | No gate verdict comes from a cache | 12 (CI claim only) |
| [16](16-every-gate-reddens-in-ci.md) | Every gate reddens in CI on a planted failure | 13, 14, 15 |
| [45](45-the-whole-suite-gate-says-which.md) | The whole-suite gate says WHICH — *listed here because 12 is its blocker; its full row is with 41–44* | 12 |

### PostgreSQL, schema only
| | | blocked by |
|---|---|---|
| [17](17-translate-the-schema.md) | Translate the schema to PostgreSQL | — (**Lane 2**) |
| [18](18-join-tables-for-objectid-arrays.md) | Join tables for the three array relations | 17 (**part Lane 2**) |
| [19](19-normalise-the-scope-column.md) | Normalise the Company scope column | 17 (**part Lane 2**) |
| [20](20-partial-unique-indexes-and-undelete.md) | Partial unique indexes, and the undelete refusal | 17 |
| [21](21-the-ab-route-comparator.md) | The A/B route comparator — the tool, then the Mongo/Postgres run | **— (FRONTIER)** |
| [22](22-seed-and-golden-master-on-postgres.md) | The seed and the golden master green on PostgreSQL | 18, 21 |

### NestJS
| | | blocked by |
|---|---|---|
| [23](23-the-dependency-rule.md) | The dependency rule in the architecture suite | **09 ✓ (FRONTIER)** |
| [24](24-gateway-and-route-recorder.md) | The gateway and the route recorder | 21 |
| [25](25-port-reference-and-settings-reads.md) | Port the reference and settings reads (pilot) | 24 |
| [26](26-port-core-records.md) | Port the core records: buildings, units, owners, tenants | 25 |
| [27](27-port-leasing.md) | Port leasing: leases and rent | 26 |
| [28](28-port-association.md) | Port association management | 26 |
| [29](29-port-sales-pos-inventory-supplier.md) | Port sales, POS, inventory and suppliers | 26 |
| [30](30-port-utility.md) | Port utility billing | 26 |
| [31](31-port-hrm.md) | Port HR and payroll | 25 |
| [32](32-port-global-platform-console.md) | Port the platform console | 26 |
| [33](33-port-financial.md) | Port the financial module — last, and alone | 27–32 |

### Money — expand, migrate, contract
| | | blocked by |
|---|---|---|
| [34](34-expand-minor-unit-columns.md) | Expand: minor-unit columns beside the floats | 07 ✓, 17 |
| [35](35-split-polymorphic-and-lift-json.md) | Split the fields that are two things at once | 34 |
| [36](36-migrate-pm-money.md) | Migrate Property Management's money sites | 34, 33 |
| [37](37-migrate-utility-money.md) | Migrate utility billing's money sites | 34, 33 |
| [38](38-migrate-hrm-money.md) | Migrate HR and payroll's money sites | 34, 33 |
| [39](39-contract-drop-float-money.md) | Contract: drop every floating-point money column | 35, 36, 37, 38 |

### The guard
| | | blocked by |
|---|---|---|
| [40](40-company-scope-guard.md) | The Company-scope guard | 19 |

### The Tier 2 carry-across — the freeze of 24 Nov 14:15
| | | blocked by |
|---|---|---|
| [41](41-the-three-lease-predicates.md) | The three lease predicates, built once on PostgreSQL | 27 |
| [42](42-the-handover-zero-rent-lease-rewritten.md) | AA's twelve lines, rewritten on the predicates | 41 |
| [43](43-every-lease-status-read-gets-a-verdict.md) | Every lease-status read gets a verdict | 41 |
| [44](44-f7-the-prisma-skew-closed-tier-3.md) | F7 / the Prisma skew: closed as Tier 3 — a closure note | — |
| [45](45-the-whole-suite-gate-says-which.md) | The whole-suite gate says WHICH: a starved worker or a failing test | 12 |

**45 replaces 02**, by the owner's ruling of 25 November 05:10: ticket 02 is old-stack gate work and
ticket 12 replaces that gate with GitHub Actions, so the durable part — vitest's JSON reporter has no
field for an unhandled error, so `success: true` sits beside exit 1, and **the reporter and the exit
code must agree** — is built once, in the new stack. 45 carries the three defects an independent
reviewer found at `a3f4b44` (`eb06033`) as its specification. **The one piece the owner carved out is
not in 45 and already landed:** `verdict.json` is deleted at the start of every run
(`darify-platform` `apps/api/scripts/suite-shards.js`, prover
`apps/api/scripts/prove-verdict-is-this-runs.mjs`).

**41 replaces 03, 04 and 05; 42 replaces 06.** Those four were the old-stack form of the same
defects, and the ruling of 14:15 moved them: `b25` came back with eleven findings on its first
review and AA has had four, so polishing them on a stack being deleted is paying twice for one
answer. 41 and 42 carry the reviewers' measured lists of what the first attempts missed, which is
better specification than either would have been written cold. 43 exists because the sweep that
found L4's reach was itself short — in two different ways at once.

## The three wide refactors

These are **not** tracer bullets and are not shaped like one. A single mechanical change whose blast
radius crosses the whole codebase cannot land green as a vertical slice, so each is sequenced
expand → migrate in batches → contract, with the old form alive until no caller remains.

**Every edge in these three survived the 25 November dependency pass, and the reason is the test that
pass applied:** each step's subject **is** the previous step's output. 35 splits columns 34 created;
36–38 move call sites onto columns 34 created; 39 drops a column only after its last reader is gone,
which is 36–38's output. **You cannot read a column before it exists and you cannot delete one before
its last reader** — the compiler and the database refuse, which is what a dependency is. The sixteen
edges deleted that day all had the other shape: the blocker produced **confidence** and the dependent
consumed none of it.

- **Money**, 34 → 35 → 36/37/38 → 39. The widest: 420 of 1,015 files and about 344 arithmetic
  sites. Each batch is one area, reviewed by somebody who did not write it, landing with its own
  reviewed delta.
- **The schema**, 17 expands with money deliberately still floating, so that 21 and 22 prove the
  database swap and nothing else.
- **The scope column**, 19, which is what lets 40's guard derive its model list from the schema
  instead of carrying a hand-written one.

## What finishing one looks like

Every ticket's checklist is its own; these hold across all of them.

- **A completeness claim is a measurement** — to claim "all N sites", plant an N+1th and prove the
  sweep finds it.
- **A plant must be on the side of the claim.** Name the gate's claim in one sentence and plant on
  the side that sentence is about. Seven plants on a verdict file proved the converse of the
  sentence ticket 07 rested on.
- **A rule's reach is a measurement.** State what fraction of its subject a rule actually reaches —
  ticket 07's correctness rule read doc comments, and 29 of 169 fields have one.
- **A number in a report is copied from an artifact, and a measurement names the ref it was taken
  at.**
- **Nothing lands on its own author's verdict.**
- **Nothing is "blocked on" another item unless it literally cannot be built without it. Write the
  real dependency, never the order you thought of it in.** The owner's rule of 25 November 05:10,
  earned by a chain that stopped five items on a false edge. When you add a blocker to a ticket, name
  the **artifact** the blocker produces and the dependent consumes; if the answer is confidence
  rather than an artifact, it is a landing policy and it belongs in the checklist, not in the
  `blocked by` column. `DEPENDENCIES.md` is where that pass is recorded, deletions first.
