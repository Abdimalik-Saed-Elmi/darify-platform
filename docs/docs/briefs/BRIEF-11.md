# Brief 11 — the re-baseline, and closing everything open

**Date:** 2026-11-07
**One file, brief and handover together.**

---

## The fact that changes this brief

**There is no production.** No deployment, no Vercel, no server. The owner started this system
fresh in a new GitHub repository. The old `server-skyproperty` droplet and its hostnames belong to
the predecessor system, not to this one.

Four days of planning assumed otherwise, mine most of all. A large amount of machinery in this
project exists only to protect production data that does not exist:

- "Tier 1 deployed → cut `phase-0/boundaries`" — the gate protects a live deploy. There isn't one.
- ADR-048's "steps 8 and 9 wait for the production baseline" — the baseline is an anonymised
  snapshot of production. There is nothing to snapshot, so that gate can never open on its own
  terms.
- `UNIQUENESS_CUTOFF`, partial unique indexes, the duplicate survey, the counter-floor survey, the
  release window, the bake log — every one of these exists because historical data might already
  hold duplicates and because customers already hold issued receipt numbers. A fresh database has
  neither.
- Round 2's Q5 — which data-protection law applies, and whether client contracts permit testing
  use — gated taking a snapshot of real client data. No snapshot, no gate.

**The owner's instruction: take the recommended option everywhere, close every open question,
and fold the resolutions into the specification.** He will test the system himself and send his own
corrections afterwards.

**What does not change.** The golden master still earns its place — it pins current behaviour so a
refactor cannot quietly alter it, and that is true with or without production. The architecture
test, the ledger reviews, the pre-registered thresholds and the independent-review rule all stay
exactly as they are. Removing production caution is not the same as removing rigour, and this run
removes only the first.

**One item is not a default to accept, and stays on the owner's list.** Four database credentials
are in the history of the predecessor repository on GitHub. A new repository does not un-leak them.
If those clusters still exist, anyone who ever cloned that repository can reach them, and one of
the four belongs to somebody else entirely. Rotating them is five minutes and it is unrelated to
whether anything is deployed.

---

## Handover prompt — paste this

You are taking a long unattended run on the Sukaan Property Management platform. Read
`docs/briefs/BRIEF-11.md` in full, then `docs/questions/PHASE-0-answers-round-7.md`.

**Models.** Every agent on Opus or Fable. **Fable for all ten section agents and every count,
refactor, test-writing and documentation pass; Opus only for the orchestrator, the ledger reviewer
and the architecture reviewer.** Report agent-hours per model at the end.

**Shape.** One orchestrator, **ten section agents in parallel**, plus a ledger reviewer and an
architecture reviewer who review work they did not produce. The contract is written and
**independently reviewed before any section branches**. Own branch and worktree per section; each
agent keeps its scripts in its own folder; no `git stash`; one integration pass at the end.

**Evidence rules.** A suite that cannot run is not a passing suite, and any count that excludes a
category must name what it excludes. Every integration pass runs all database suites live and
reports them separately.

**Questions.** The owner has said: take the recommended option everywhere. So `RUN-DECISIONS.md`
takes almost everything. Open `PHASE-0-questions-round-8.md` only for something that **no
recommendation covers** and that involves money, is irreversible, or contradicts an ADR after this
brief's re-baseline. Expect it to be short. Do not re-ask a question that already has a default —
take the default and record it.

**Prohibitions.** Nothing deployed. Nothing merged to `main` — the integration line is
`phase-0/boundaries`, which section 1 authorises this run to cut. No force-push, no branch
deletions, no database but local harness ones, every commit in the owner's name, no secrets in any
file. Report a refused destructive operation rather than working around it.

**No idle minutes.** Section 1 gates sections 4, 5, 7 and 8, and it is small — do it first and fast,
then launch everything. Append to `docs/briefs/BRIEF-11-progress.md` as each section closes.

---

## 1 — The re-baseline. Everything else waits on this, so do it first

Go through every ADR, gate item and plan, and sort each one that touches production into three
piles. Write the result as one amendment pass, with the list, and name every item.

- **Void** — exists only to protect production data that does not exist. The deploy gate on
  `phase-0/boundaries`; ADR-048's baseline gate on steps 8 and 9; Q5's snapshot gate.
- **Dormant** — the code stays, the gate comes off the path, and the amendment records **the exact
  condition that would reactivate it**: the first time real data is imported from the client's
  spreadsheets, or the first deploy to a machine with existing records. `UNIQUENESS_CUTOFF`,
  partial indexes, the three surveys, the release window, the bake log. **Do not delete any of
  it** — it is correct work that is simply not needed yet, and it will be needed the day the
  client's data arrives.
- **Unchanged** — the golden master, the architecture test, the ledger review, the independent
  review of the contract, the pre-registered thresholds, the shrink-only allowlists. None of these
  depended on production and none of them relax.

Then mark every superseded operational document as superseded **at the top of the file**, in one
line, rather than deleting it: the droplet runbook's server sections, the cutover plan, the
deploy-path findings. Someone will open those in six months; they should learn in the first line
that they describe the predecessor system.

**Output:** the three lists, the ADR amendments, and the single sentence that each section 4, 5, 7
and 8 needs — that its gate is open.

---

## 2 — Close every open question, rounds 1 to 8

Every question file, every entry still open, closed by its recommended option. Where I have given a
recommendation, that is the answer; where only the agents' default exists, the default is the
answer; where this brief's re-baseline makes a question moot, say so and close it as moot.

Produce one `docs/decisions/ALL-QUESTIONS-CLOSED.md`: the question, its resolution, the one-line
reason, and whether it is **built**, **recorded only**, or **moot**. One table, every round.

That file is what tells the owner, in one place, what the system now does — and it is the index
for the work in section 3.

---

## 3 — Fold everything into one specification

This is the deliverable the owner asked for by name, and the one he will read.

The decisions are currently spread across eight question files, eight answer files, forty-eight
ADRs, a dozen plans, six progress logs and twenty section reports. Nobody can hold that, and the
owner should not have to.

Write **one specification** that states what the system is and does, with the decisions folded into
the prose rather than cited by number. Someone who reads only this document should be able to
describe the whole platform. Structure it around the system, not around the history:

- the three business lines and what each one does in a month;
- the shared core, the role tables, and how a unit moves between lines;
- the money rules — what is a liability and never income, how apportionment works, what refuses and
  why;
- title evidence and double-sale detection;
- entitlements, the four permission layers, and what a company without a module can see;
- the areas, what may read what, and why;
- what is deliberately not built yet, and what would have to be true before it is.

**Keep the ADRs as the record of why.** The specification says what the system does; the ADRs stay
as the reasoning behind each decision. Cross-reference, do not duplicate.

Write it so the owner's own corrections can slot in after he tests: a numbered structure, each
behaviour stated as one claim that can be marked right or wrong.

---

## 4 — Cut `phase-0/boundaries` and land steps 3 to 7

The gate is open after section 1. The rehearsal branch `spike/p0-boundaries-rehearsal` was built to
be exactly what this branch would be, so cut the branch and cherry-pick the rehearsal's commits
unchanged — that is what the rehearsal was for.

Architecture test and golden master on every step, as the rehearsal proved them. If any step
behaves differently on the real branch than it did on the rehearsal, stop and report rather than
fixing it quietly: the rehearsal's whole value is that the two should be identical.

---

## 5 — Execute the kernel split

The design and its 8–14 engineer-day estimate are in `docs/plans/KERNEL-SPLIT-design.md`, with both
failure modes already re-proved against the revised rules and the held rewrite
(`spike/p0-layering-flip-rewrite-held`) ready to reuse unchanged.

`kernel → nothing`, `core → kernel`, `platform → kernel + core`, `modules → kernel + core +
platform`. The port and its pinning machinery (`ruled-edges.ts`, the decision file) are retired by
this work, as the design says — that is intended, not waste.

This is the right moment: the two new modules exist but have not yet merged into the line, so the
machinery moves once for every area instead of being worked around three times.

---

## 6 — P2-1, the books inversion

107 allowlist entries, 143 call sites in 17 files, plus the 6 indirect write paths the ledger found.
12–21 engineer-days, in slices, each with its own branch, golden master identical, database suites
live, and a ledger review because all of it is money.

Report the **allowlist shrink per slice** — that is the measure of progress. The acceptance tests
are criteria 6 and 7 (catch-up, opening balances, analysis views and re-post give the same outputs;
each former write keeps its module record's state), not the balances.

If the real size turns out well outside 12–21 days, stop at a slice boundary and report the number.

---

## 7 — Step 9: the rental fields

About 40 files, the largest step in Phase 0, unblocked by section 1.

**The standing instruction still holds:** `Waberi Heights` stores `totalUnits: 12` against a real
count of 42. Check **every** cached count against its real count before and after the move, and
report both lists. The golden master will faithfully preserve any disagreement, which is correct
behaviour and worth knowing before someone reads those numbers and believes them.

---

## 8 — Step 8: the Management Mandate

Build it, with `periodApportionment` on it, governing rent apportionment.

Round 7 settled the relationship: **associations never read a Mandate's setting.** A Mandate is
between an owner and the manager and governs rent; an association's levy is between the association
and its owners and uses the association's own setting. One rule, two different charges, each
configured where it belongs. There is no fallback and no crossing.

Then close ADR-046's named gap, which existed only for that fallback.

---

## 9 — Make it runnable, so the owner can test it

He has said he will test the system and send his own corrections. That is the most valuable input
this project can receive, and right now nothing is set up for it: nine thousand lines of new module
code and nobody has clicked a single screen.

Build a seeded demo that lets him walk all three lines end to end on his own machine, with one
command to start and one to reset:

- **Property management** — a building, units, tenants, a lease, a rent run, a payment, an owner
  statement.
- **An association** — a building whose flats have different owners, quotas, a budget, a levy run,
  a part payment, an owner statement, the reconciliation.
- **Real estate** — a listing, an offer, a deposit, a title chain with evidence, a closing, and the
  handover of that unit into property management.
- **A double-sale attempt that is refused**, because that is the feature he most needs to see
  working, and a refusal is only convincing when you watch it happen.

Write a short page telling him what to run and what he should see at each step, in plain language
with no identifiers or branch names. Note anything a screen cannot yet do, so he does not spend his
evening hunting a button that was never built.

---

## 10 — The dormant-machinery inventory

Section 1 decides the three piles; this section writes them up properly so the knowledge is not
lost.

For each dormant item: what it does, why it is not needed now, **the exact condition that brings it
back**, and how long it would take to reactivate. The client's spreadsheets will be imported one
day, and on that day somebody needs to find this list and not rediscover it.

Also survey what the empty-database assumption now simplifies: indexes that can simply be built,
migrations that need no cutoff, seeds that need no care about existing rows. Say which ones become
simpler, but **change nothing yet** — this is an inventory, and simplification is a later decision
once the owner has tested.

---

## What must exist at the end

`phase-0/boundaries` with steps 3 to 7 landed. The kernel split executed. P2-1's slices with their
shrink numbers. Steps 8 and 9. `ALL-QUESTIONS-CLOSED.md`. The single specification. The runnable
demo and its plain-language page. The dormant inventory. `BRIEF-11-progress.md`,
`RUN-DECISIONS.md`, the regenerated status page, agent-hours per model, everything pushed.

**The two things I will look at first:** the specification, because that is what the owner reads;
and the demo page, because that is what he acts on.

Brief 9 and Brief 10 each named places where my brief was wrong, with evidence. This brief rests on
a fact about the world that I had wrong for four days. If something here rests on another one, say
so and say why.
