# 21 — The A/B route comparator: the tool first, then the Mongo/Postgres run

**What to build:** One tool that puts the same request to two implementations and reports the differences by name and content. Built once and used twice: here it compares Mongo against Postgres; at the ports it compares a ported route against a **recording**, which is what lets the Express route be deleted the same day and keeps no route live twice (ADR-057). **This is the proof, and it is most of the work.** Measured at `origin/phase-0/boundaries` `324c21cc`: **428 `router.<verb>` registrations across 107 route files**, against a behavioural oracle of **8 characterisation snapshots in 2 files plus about 12 golden-master endpoints — roughly 20 routes of 428** (`docs/plans/MIGRATION-BRIEF.md:54-55`, ADR-057). ADR-018 freezes every one of those responses and nothing checks the freeze on 95% of the route table. This ticket is what turns ticket 25 onward's done-when from a judgement into a verdict.

**Blocked by:** **Nothing — the tool.** **17 — Translate the schema to PostgreSQL — the Mongo/Postgres run only.** See `DEPENDENCIES.md`: the old edge `21 ← 17` was deleted on 25 November 2026 because the comparator needs a **route table and two targets**, and its own third criterion makes a recording one of the two sides. The tool is buildable today; only the specific pairing "Mongo against Postgres" waits on the schema. **This ticket is now the head of the critical path — tickets 22, 24, 25 and every port behind it.**

## Part A — the comparator. Blocked by nothing

- [ ] **The comparator enumerates the route table itself**, from the same `router.<verb>` registrations the application registers, and never a chosen sample. It **states how many registrations it reached out of the 428 measured at `324c21cc`**, and any registration it cannot reach is listed by file, verb and path
- [ ] **A route it could not reach is `UNREACHABLE`, not `IDENTICAL`.** The classes are named and **every class except identical fails**: a route needing an input the harness cannot construct, a route whose response depends on wall-clock time, a route that 500s on both sides — each is named and none is silently absent. This is ticket 45's four-class model applied one layer out: *naming a class is not forgiving it*
- [ ] **A difference is reported by name and content, never as a count.** `3 differences` is not a verdict; the JSON pointer, the left value and the right value are
- [ ] **Coverage is the gate's own first claim, and it is planted.** The set of routes compared must equal the enumerated route table exactly — nothing missing, nothing twice, nothing foreign — and a route dealt to no comparison **fails the run as loudly as a difference**. This is the project's own twice-learned bug: the golden-master test that matched no glob and reported nothing, and the sharded gate that could go green by running less (`docs/findings/U-exit-code-disagrees-with-the-reporter.md`)
- [ ] It can **record one side's answers to disk** and compare against the recording later. **A recording carries the ref it was taken at and a hash of its own contents**, and the comparator refuses a recording whose hash does not match or whose ref does not resolve — a recording that silently drifted is a frozen response nobody is checking
- [ ] **Recording a group and comparing it against itself produces no differences**, and that self-comparison is a committed case, not a one-off demonstration. It is the only thing that separates "identical" from "the comparator compared nothing"
- [ ] **It judges from its own reporter and its exit code, and the two are proven to agree.** Both channels, on every run, and a disagreement is a failure under both readings — the standing two-way rule. No verdict is grepped from human output
- [ ] **A plant on the side of the claim.** The claim is *"the two sides answer the same"*, so the plant is a difference injected into one side: a changed field value, a dropped field, a reordered array, a changed HTTP status. Each is reported by name and content, and **each plant is asserted to have landed before its result is believed** — a plant that failed to apply is indistinguishable from a comparator that held
- [ ] Reviewed by somebody who did not write it

### The two hard parts, named here so the first attempt does not find them

**1. Every id differs by construction, and a wildcard that hides them hides the migration.** Ticket 17's own criterion is *"every id is `cuid()`, with the old ObjectId hex kept in an indexed `legacy_id` column"*. So **every id in every response body differs between the two sides**, and so does every field derived from one. A comparator that normalises ids with a pattern — *anything matching 24 hex characters, anything matching a cuid* — will also normalise the field where a route returns the **wrong** record's id, which is precisely the class of defect a database swap introduces. Therefore:

- [ ] **Normalisation is a declared, per-field allowlist, not a pattern.** Each normalised field is named by its JSON pointer with a written reason, and the list is a file a person can read
- [ ] **An id is normalised by resolution, not by erasure**: the Postgres side's `legacy_id` maps back to the Mongo hex, so two ids compare **equal only when they denote the same record**, and a route returning a different record's id is reported as a difference. Where resolution is impossible, the field is normalised and **listed as a reduction in what this run proves**
- [ ] **A field normalised but never present is a defect**, and the run says so: an allowlist entry that matched nothing is a stale rule, and a stale rule is how an allowlist stops being a measurement
- [ ] The same treatment, stated separately, for timestamps, for anything seeded from a random source, and for ordering: **an array whose order is not specified by the route is sorted by a declared key, and an array whose order IS the answer is compared in order**. Which arrays are which is written down, not inferred

**2. A write-side route changes the state it is compared in.** The 428 registrations are not all reads. Putting the same `POST` to two implementations leaves two databases that have each moved, and the next comparison runs against divergent state — so a comparator that replays writes naively reports differences that are its own residue. Therefore:

- [ ] **Each side's state is reset to the same declared starting point before each comparison**, or the comparison is a declared ordered replay whose order is part of the recording. Which of the two a route gets is written down per route group
- [ ] **The starting point is the demo seed** — the golden master's own baseline (ticket 22, ADR-055) — so the comparator and the golden master agree about what "the same state" means
- [ ] **A comparison whose reset failed is a failure, not a skip.** The reset is asserted to have landed, by a count read back from the database, before any request is sent
- [ ] **How many of the 428 are reads and how many are writes is a measured number in this ticket**, taken at a named ref, because it is what the reset strategy costs

## Part B — the Mongo/Postgres run. Blocked by 17

- [ ] It is **clean across the route table against PostgreSQL**, with every remaining difference declared by name and content
- [ ] **Every difference is ruled, not tolerated.** ADR-018 freezes the existing responses, so a difference is either a defect in the translation or a deliberate, ADR-recorded exception. A difference list with no rulings attached is the same thing as no comparison
- [ ] The run's coverage number — routes compared, routes `UNREACHABLE`, with the reason for each — is **copied from the tool's own artifact** into the ticket, at the ref it was taken from

## What this ticket needs from ticket 17's output, exactly — a real coupling, written as one

**Why this section exists.** The per-field id allowlist above is cheap or expensive entirely
according to three decisions ticket 17 makes about the column that keeps the old ObjectId hex, and
Lane 2 is making them now. If those decisions and this ticket drift, the comparator gets written
against a column that does not behave as assumed, which is the most expensive kind of late surprise.
So the three facts are named, and **measured against Lane 2's translator as it stands rather than
assumed**: `scripts/schema-translate/translate.py:254` emits

```
legacyId String? @unique @map("legacy_id")
```

| what 21 needs to know | as emitted today | what it means for this ticket |
|---|---|---|
| **The column's name** | Prisma field `legacyId`, column **`legacy_id`** | The allowlist's resolution step names one column, so the comparator has one join to write rather than a per-model lookup table. |
| **Whether it is unique** | **`@unique`**, and in Prisma a unique constraint carries its index | **This is the answer to "cheap or expensive": cheap.** Resolution is a single-row indexed lookup per id, so a per-field allowlist resolved through `legacy_id` costs one point read per compared id and needs no cache to be viable. Had it been non-unique or unindexed, resolution across 428 routes would have been a scan per id and the design above would have had to change. |
| **Whether it is nullable** | **`String?` — nullable, and that is correct**, because a row created after the translation has no Mongo ancestor | **The one consequence that bites, and it bites the write side.** A `POST` compared across the two sides creates a row on each: the Mongo side mints an ObjectId, the Postgres side mints a `cuid()` with **`legacy_id = NULL`**. That id pair is **unresolvable by construction** — not missing, not a defect, simply not a fact that exists. So the comparator needs a **second** id rule for rows created *during* a comparison: pair them by **the request that created them**, positionally, and never by `legacy_id`. A design that resolves every id through `legacy_id` fails on the first `POST` it meets. |

- [ ] The comparator's id handling has **two** rules, not one, and both are written down: pre-existing rows resolve through `legacy_id`; rows created during the comparison pair by the request that created them, and a `legacy_id` of `NULL` on such a row is **expected**, never an `UNRESOLVED` difference
- [ ] **A `legacy_id` of `NULL` on a row the comparison did not create IS a difference**, and is reported — that is a seeded row with no Mongo ancestor, which means the translation or the seed lost a row's provenance
- [ ] If any of the three facts above changes in ticket 17 — the column renamed, the uniqueness dropped, the index separated from the constraint — **this ticket's checklist is revisited before the comparator is built**, and the change is recorded here

**And one collision between the two tickets, named now while it is cheap.** Ticket 17's second
criterion reads *"No application code looks anything up by `legacy_id`, and a check proves it"* —
and the resolution step above does exactly that lookup. **The two tickets as written contradict each
other**, and the contradiction is resolvable but must be resolved deliberately rather than by
whoever hits it first quietly dodging a gate:

- [ ] **The comparator is declared as harness, not application code**, and ticket 17's check **names
  the exemption explicitly** — one path, in a list a person can read, with the reason written beside
  it. The alternative, a comparator that obtains the mapping some other way to avoid tripping a
  check, is worse: it would carry a second copy of the id correspondence with nothing that reddens
  when the two disagree, which is the defect shape this project has now fixed three times
- [ ] **If the exemption is refused**, the comparator takes the mapping as a **dumped artifact** of
  the translation — produced once by ticket 17, hashed, and carrying the ref it was taken at — and
  the comparator refuses a mapping whose hash does not match. That is the only other honest form,
  and it costs an artifact to keep fresh. **Whoever lands 17 or 21 first writes down which of the
  two was taken**

## Why this ticket is being strengthened now, and what in it is measured

**Written 25 November 2026 by Lane 3**, as part of the dependency pass that produced `DEPENDENCIES.md`. Deleting `21 ← 17` moved this ticket from nine links deep to the head of the critical path, and at `eb06033` it carried **5 acceptance criteria** — the same number as ticket 17 and fewer than ticket 36 — for a tool its own text calls *most of the work* and that stands between the plan and 428 frozen responses. **A ticket at the head of the critical path with the specification density of a ticket at the tail is where the next review-refusal comes from**, and this project has had five.

**Measured, with refs.** 428 `router.<verb>` registrations across 107 route files, and ~20 routes of 428 under the behavioural oracle: `docs/plans/MIGRATION-BRIEF.md:54-55` and ADR-057, both taken against the schema and routes at `origin/phase-0/boundaries` `324c21cc`. Ticket 17's `cuid()` + `legacy_id` criterion: `docs/plans/migration/17-translate-the-schema.md`. The coverage-hole lesson and the two-way reporter rule: `docs/findings/U-exit-code-disagrees-with-the-reporter.md`.

**Measured on 25 November, against Lane 2's translator in flight.** `legacyId String? @unique @map("legacy_id")` at `scripts/schema-translate/translate.py:254` — the three facts in the coupling section, and the reason the allowlist is cheap. Ticket 17's own two id criteria, including the one the comparator contradicts: `docs/plans/migration/17-translate-the-schema.md`.

**Derived, not measured — and flagged as such rather than presented as fact.** The two hard parts above are reasoned from ticket 17's id criterion and from the fact that the route table contains write verbs; **the read/write split of the 428 was not counted for this ticket**, which is why counting it is one of the ticket's own checkboxes. The nullable-`legacy_id` consequence for write-side comparisons is derived from a measured column definition, not observed in a running comparator — nothing here was run, and no comparator code exists yet. The design constraints are offered as specification for whoever builds it, to be argued with on measurement rather than inherited.
