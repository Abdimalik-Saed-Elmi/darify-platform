# Brief 7 — and its handover prompt

**Date:** 2026-11-07
**This file is both the brief and the handover.** Brief 6 was a brief plus a separate prompt, the
two fell out of step, and two assignments were lost because the prompt described six while the file
held four. One file now. Paste the next section as the opening message; everything after it is the
work.

---

## Handover prompt — paste this

You are taking a long unattended run on the Sukaan Property Management platform. Read
`docs/briefs/BRIEF-7.md` in full, then `docs/questions/PHASE-0-answers-round-5.md`, then
`docs/plans/THREE-LINE-COMPLETION-PATH.md`. Those three govern the run.

**The three requirements that do not bend.** The existing structure is the law — you add ideas, not
rearrangement, and saving, displaying, updating and deleting all follow what is already there. One
orchestrator with subagents, every one of them on Opus or Fable and no other model anywhere,
including small checks; work is reviewed by an agent that did not produce it, and anything touching
money or counts goes through the ledger agent. The question loop is your only route to the owner, so
every decision you would have asked about goes into `PHASE-0-questions-round-6.md` with a default —
subject to the new rule below, which should make that file much shorter than round 5's.

**Prohibitions.** Nothing deployed. Nothing merged to `main`. No force-push, no branch deletions. No
database but local harness ones; nothing reads or writes production. Every commit in the owner's
name only. No secrets in any file, fixtures included. Report a refused destructive operation rather
than working around it — that has been right three times now.

**No idle minutes.** The assignments below are ordered, but only A is a gate. Anything else may
start immediately and in parallel. An agent that finishes takes the next unclaimed assignment.
Append to `docs/briefs/BRIEF-7-progress.md` as each one closes, with the clock time, so a run that
dies at hour five still shows five hours of work. When blocked, record it with a default and take
the next item; a blocked assignment costs one assignment, a stalled run costs the night.

Run until the queue is empty or you are genuinely blocked on all of it.

---

## The new standing rule, which matters more than any single assignment

Round 5 produced sixty questions. Perhaps half were the same shape: **two safe options, one smaller
than the other.** Those should never have reached a human.

**From now on: when the choice is between two safe options and one is smaller, take the smaller one,
record it in one line in `docs/decisions/RUN-DECISIONS.md`, and carry on.** It does not go in the
questions file.

Escalate to the questions file only when one of these is true:

- **money** is involved — amounts, postings, who is owed what;
- **the client's real data** is involved — production reads or writes, migrations, anything whose
  mistake is not revertible by a git revert;
- it is **irreversible**;
- it **contradicts an accepted ADR**;
- the two options **differ in behaviour a user would notice**.

Everything else is yours. If you are unsure whether something qualifies, it qualifies — but the test
is meant to exclude most things, not to be satisfied by a careful reading. The owner runs an entire
group alone; his attention is the scarcest resource on this project, scarcer than engineering time.

---

## A — the build consequences of round 5

The four changed defaults, plus the loose ends round 5 itself marked as not done.

**Map the branch controller.** `src/controller/admin/branch/**` goes to platform in
`code-area-map.ts`. Record whatever crossings it surfaces as a snapshot of crossings newly brought
under the check, each with a one-line basis, exactly as R5-B-3 sets out for the include gap. **If
the count looks like erosion rather than measurement, stop and report the number before committing
it.** An identity writer that creates and deletes owner logins must not sit outside the test.

**Build the pre-release survey for R5-A2-2.** Read-only, per Company: Invoices whose payment splits
put rent over what was billed, with at least one gateway payment. It joins the A3 duplicate survey
and the counter-floor survey in the runbook, and the three run together on the operator's pass. Each
row is rent credited to an Owner that a tenant never owed, and it may already have been paid out, so
the operator needs the size of it before he releases rather than after.

**Split the report into two sections.** `RENT_OVER_WITHIN_TOTAL` — rent taken twice, act now, and
this list must be able to reach empty. `OVER_TOTAL` — the payer paid more than the invoice, expected,
awaiting the row 11 fix, shown in its own acknowledged section with the reason. A report that
permanently shows unfixable rows gets ignored, and an ignored control is not a control.

**Settle R5-P-6 on real MongoDB.** Twenty minutes against the harness mongod: does creating a TENANT
login with a `tenantId` really answer 500? If it reproduces, it is a live defect in
`EXISTING-DEFECTS.md` with a triage priority — the company screen cannot create a tenant login with
a profile, and the client may be hitting it weekly. If it does not, recapture that snapshot.

**Three things round 5 marked not done.** `RELEASE_WINDOW_START` written into plan §7.1, or the
deploy fails on a required variable the operator was never told about. The **Vercel check moved into
the runbook's pre-flight, before step 0**, so the "don't know" at 10S.4 cannot arise. The demo-login
count promoted to the top of night 2 if it came back non-zero, because a password in a repository is
an open door, not a backlog item.

**The ADR amendments, worded honestly.** ADR-019 and ADR-041 take the port. **Do not write that the
port is the only platform → core edge.** Write what is true: it is the only one permitted by rule and
the only one the check can see; 8 are frozen and may only shrink; reads through Prisma `include` are
not followed, and 3 known platform → core reads pass that way. An ADR that overclaims is worse than
none, because the next person trusts it.

**Two small things.** Delete `src/utils/pdfGenerator.ts` — a dead invoice generator with no callers
is a trap for whoever next needs one. And record the Inter font finding as a Phase 1 item: the
templates ask for `"Inter"` by literal name while `next/font/google` registers a generated family,
so every invoice and receipt PDF the client has received has rendered in a fallback font.

---

## B — design the kernel split

Round 5's R5-B-6 settled it: the shared machinery does not belong inside `platform`. **Design it
now; it cannot be built until the boundaries branch is cut, but the rules revision and its proof can
be done today.**

`platform` currently holds two unrelated things — *who manages* (Company, User, subscriptions,
entitlements) and *the machinery every area uses* (the Prisma client, the logger, the error types,
company context, the audit writer, the storage client). The machinery has no business meaning and
every area needs it, core included. That is why core depended on platform, and why "platform reads
nothing" had to be invented to keep the graph acyclic. The rule was a symptom.

```
kernel    → depends on nothing
core      → depends on kernel
platform  → depends on kernel + core
modules   → depend on kernel + core + platform
```

Produce: a reviewed revision of ADR-019 and ADR-041; the exact file list moving into `kernel`; what
happens to the 2 User links (`Ownership.owner`, `Document.uploadedBy` — ADR-026 and step 6 are
already moving these toward Person, so say whether that is the same move); the 6 `companyId` fields
as opaque ids; **both failure modes re-proved** against the revised rules with the held rewrite
(`spike/p0-layering-flip-rewrite-held`) reused unchanged; and the removal plan for the port's
machinery, which this task retires by design rather than by waste.

State the engineer-days. It sits between the boundaries branch and the two new modules, and its
whole value is being done before `assoc` and `sales` exist.

---

## C — carry the step sequence forward (re-issued from brief 6)

This was assignment E in the brief 6 rewrite and the run never saw it.

Steps 3 to 7 are on the rehearsal. **Continue through the remaining steps as `PHASE-0-plan.md`
defines them** — the plan's own sequence is the authority and I am not renumbering it here. One
spike branch each, architecture test and golden master on every one, as far as the time honestly
allows. A step half-built and labelled as such beats a step skipped.

**Step 9, the occupancy caches.** `Waberi Heights` stores `totalUnits: 12` against a real count of
42. That is a cached count that has already drifted, inside the step whose whole job is moving
cached counts. Check **every** cached count against its real count before and after the move, and
report both lists. The golden master will faithfully preserve any disagreement, which is correct and
worth knowing before someone reads those numbers and believes them.

Every step touching money or counts goes through the ledger agent. The architecture test proves
structure and nothing about arithmetic.

---

## D — one screen that says where everything stands (re-issued from brief 6)

This was assignment F, and it is the thing the owner would most like to open.

A script that **reads the repository and generates** `docs/status/index.html` — generated, never
hand-written, so it cannot rot into a lie. No server, no dependencies beyond what is in the repo.
One command regenerates it.

On one screen, no scrolling for the top-level picture:

- every Phase 0 step: built, replayed, incomplete, not started — and the golden master result for
  the built ones;
- every Tier 1 and Tier 2 item: branch, ledger verdict, released or not;
- every open question across rounds 1 to 6, with who owes the answer;
- the items waiting on him, in the runbook's order;
- **what is deployed versus what is built, and the date the two last agreed.**

Plain and legible, not decorated. The one thing it must do well is make a problem visible without
being looked for. Deploys have been failing since 6 October; the page should say so in a way he
cannot miss at five in the morning.

---

## E — the two thin-slice specifications

The owner asked to finish all three business lines. `assoc` and `sales` are empty, and they cannot
be built until Tier 1 is deployed, the boundaries branch is cut, the kernel split lands and steps
3–7 are in. **What can be done today is the design**, and that is the most honest progress available
toward his question.

Two documents: `docs/plans/ASSOC-THIN-SLICE.md` and `docs/plans/SALES-THIN-SLICE.md`.

Each one: the role table on `core.unit` (`assoc.assoc_unit`, `sales.inventory_item`) and how it
attaches and detaches; the entities the slice needs and no more; **one complete monthly cycle**, end
to end, named screen by screen; what is deliberately deferred and why; what it reads from `core`,
`books`, `billing`, `utility` and `hr` rather than rebuilding; the entitlement keys; and an
engineer-day estimate with a confidence level.

**The association slice is the monthly cycle only:** owners register, participation quotas, a budget,
a levy run apportioned by largest remainder so the charges sum exactly to the budget, owner
statements, arrears. **Deferred:** governance (meetings, resolutions, votes, proxies, quorum),
reserve and sinking-fund modelling, and the full fund-accounting apparatus beyond one fund per
association.

**The real estate slice is one sale, end to end:** a listing, a viewing, an offer, a reservation, a
closing, the title evidence chain with its completeness score, and the handover that transfers the
unit to Property Management or to an association. **Deferred:** the three separate P&L shapes
(brokerage, trading, off-plan development), Murabaha instalment modelling, and off-plan
development accounting.

Design only. No schema committed, no code. Where a design choice is genuinely open, it goes in round
6 with a default — the new standing rule applies here as everywhere, so do not bring me twenty
naming questions.

---

## What must exist at the end

`BRIEF-7-progress.md` written as the work happened. `RUN-DECISIONS.md`, which I expect to be long.
`PHASE-0-questions-round-6.md`, which I expect to be short — if it is another sixty entries, the
standing rule was not applied and that is itself the thing to report. `docs/status/index.html` and
the script that generates it. The two thin-slice specifications. The kernel split design with its
estimate. Everything pushed.

And if something here is wrong once you are in the code, say so and say why. My Q4-14 premise was
wrong and your evidence corrected it; that is the third correction in five rounds and each one has
improved the result. Do not soften a finding to match what you were told to expect.
