# The migration tickets

**Forty-four tickets**, numbered in dependency order: every ticket's blockers have lower numbers than
it does. Read them with `docs/plans/MIGRATION-BRIEF.md` (the instruction),
`docs/plans/STACK-MIGRATION.md` (the review and the reasoning) and ADR-051 to ADR-058 (the
decisions). The measurements behind the numbers are in
`docs/findings/MIGRATION-BRIEF-measured-against-the-tip.md`.

**A ticket says WHAT. `docs/owner/QUEUE.md` says where it stands.** There is no status field in
these files, by the ruling of 08:55 — status in two places is status in neither.

**41 onward are the Tier 2 carry-across**, written 24 November 2026 by the owner's freeze of 14:15 —
every defect that is not Tier 1 becomes a ticket here **with its findings attached** and is fixed
once, in the new stack, with the oracle proving it. They supersede 03–06, which were written for the
old stack; 03–06 are left in place because the ADRs and the findings cite them by number.

**On the count:** the run brief says 33, which was the number before the eight port tickets were
enumerated. Enumerating them turned ticket 26 ("the remaining route groups, one ticket each") into
nine real tickets, 25–33, so the set was 40. The freeze of 24 November added 41–44 and nothing else.

## Ready now — nothing blocks these

**01** push and tag everything · **02** make the whole-suite gate answer for itself · **07** the
169-field money verdict list · **08** the monorepo skeleton. And **44**, which is a closure note with
no work in it.

## The order

### Unblock — the migration starts through these
| | | blocked by |
|---|---|---|
| [01](01-push-and-tag-everything.md) | Push and tag every branch, worktree and tip | — |
| [02](02-make-the-gate-answer-for-itself.md) | Make the whole-suite gate answer for itself | — |
| [03](03-the-double-let-refusal.md) | The double-let refusal: one live lease per unit | 02 |
| [04](04-renewed-reads-as-running.md) | RENEWED reads as running in vacancy and letting | 02 |
| [05](05-two-named-lease-predicates.md) | The two named lease predicates, with a partition test | 02 |
| [06](06-aa-twelve-lines-on-the-predicates.md) | AA's twelve lines on the predicates | 05 |
| [07](07-money-verdict-list-169-fields.md) | The 169-field money verdict list, reviewed | — |

### One repository
| | | blocked by |
|---|---|---|
| [08](08-monorepo-skeleton.md) | The monorepo skeleton | — |
| [09](09-merge-the-three-histories.md) | Merge the three histories | 01, 08 |
| [10](10-api-green-in-the-monorepo.md) | `apps/api` green in the monorepo | 09 |
| [11](11-web-green-in-the-monorepo.md) | `apps/web` green, with its freeze intact | 09 |
| [12](12-ci-on-real-postgres-and-mongod.md) | CI on real Postgres and a `mongod` replica set | 10, 11 |

### The oracle, certified in CI
| | | blocked by |
|---|---|---|
| [13](13-golden-master-boots-mongod-in-ci.md) | The golden master boots its `mongod` in CI | 12 |
| [14](14-powershell-gates-in-ci.md) | The PowerShell gates answer in CI | 12 |
| [15](15-no-verdict-from-a-cache.md) | No gate verdict comes from a cache | 12 |
| [16](16-every-gate-reddens-in-ci.md) | Every gate reddens in CI on a planted failure | 13, 14, 15 |

### PostgreSQL, schema only
| | | blocked by |
|---|---|---|
| [17](17-translate-the-schema.md) | Translate the schema to PostgreSQL | 16 |
| [18](18-join-tables-for-objectid-arrays.md) | Join tables for the three array relations | 17 |
| [19](19-normalise-the-scope-column.md) | Normalise the Company scope column | 17 |
| [20](20-partial-unique-indexes-and-undelete.md) | Partial unique indexes, and the undelete refusal | 17 |
| [21](21-the-ab-route-comparator.md) | The A/B route comparator, Mongo against Postgres | 17 |
| [22](22-seed-and-golden-master-on-postgres.md) | The seed and the golden master green on PostgreSQL | 18, 19, 20, 21 |

### NestJS
| | | blocked by |
|---|---|---|
| [23](23-the-dependency-rule.md) | The dependency rule in the architecture suite | 16 |
| [24](24-gateway-and-route-recorder.md) | The gateway and the route recorder | 21, 22 |
| [25](25-port-reference-and-settings-reads.md) | Port the reference and settings reads (pilot) | 23, 24 |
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
| [34](34-expand-minor-unit-columns.md) | Expand: minor-unit columns beside the floats | 07, 22 |
| [35](35-split-polymorphic-and-lift-json.md) | Split the fields that are two things at once | 34 |
| [36](36-migrate-pm-money.md) | Migrate Property Management's money sites | 34, 33 |
| [37](37-migrate-utility-money.md) | Migrate utility billing's money sites | 34, 33 |
| [38](38-migrate-hrm-money.md) | Migrate HR and payroll's money sites | 34, 33 |
| [39](39-contract-drop-float-money.md) | Contract: drop every floating-point money column | 35, 36, 37, 38 |

### The guard
| | | blocked by |
|---|---|---|
| [40](40-company-scope-guard.md) | The Company-scope guard | 19, 23 |

### The Tier 2 carry-across — the freeze of 24 Nov 14:15
| | | blocked by |
|---|---|---|
| [41](41-the-three-lease-predicates.md) | The three lease predicates, built once on PostgreSQL | 27 |
| [42](42-the-handover-zero-rent-lease-rewritten.md) | AA's twelve lines, rewritten on the predicates | 41 |
| [43](43-every-lease-status-read-gets-a-verdict.md) | Every lease-status read gets a verdict | 41 |
| [44](44-f7-the-prisma-skew-closed-tier-3.md) | F7 / the Prisma skew: closed as Tier 3 — a closure note | — |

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
