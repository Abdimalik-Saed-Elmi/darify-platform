# Brief 12 — the finish line

**Date:** 2026-11-10
**One file, brief and handover together. This brief finishes the system and leaves it running for
the owner to test. Target: complete today or tomorrow.**

---

## Handover prompt — paste this

You are taking the closing run on the Sukaan Property Management platform. Read
`docs/briefs/BRIEF-12.md` in full, then the tail of `docs/briefs/BRIEF-11-progress.md`.

### The model policy has changed, by the owner's instruction

The old rule — everything on Opus or Fable — has burned through two weekly pools and four 5-hour
windows. It is replaced:

- **Opus:** the ledger reviewer and the architecture reviewer. Nothing else.
- **Fable:** the hard work only — the kernel and step 8 closures, the integration merges, P2-1
  slices, and fix agents on money defects.
- **Sonnet:** ordinary build work — tests, the demo, documentation edits, report writing.
- **Haiku:** surveys, counts, file listings, the status page regeneration, progress bookkeeping.

**Parallelism cap: at most THREE Fable agents at once, in batches.** Eight at once consumed a full
5-hour window in under an hour, twice. A run that stops every ninety minutes is slower than a run
of three. Sequence the heavy work; let Sonnet and Haiku carry the volume. Keep your own
orchestrator turns lean — delegate bookkeeping to Haiku rather than writing progress tables in
long turns.

If a pool runs out anyway: commit and push everything immediately, write the resume list into the
progress file, and continue on whichever pool remains — Sonnet is permitted for any section if it
is the only pool left, with the ledger re-review still on Opus when it returns.

### An owner's ruling this run needs

**R6-0d / ADR-041(h) — "no assoc code merges until P2-1 closes" — is overridden by the owner.**
Its reason was to avoid writing more books-reads-source code before the inversion. That code is
now written either way; holding the merge no longer reduces P2-1 by a line. So:

- The association and sales modules **merge onto the line in this run**.
- **P2-1 becomes a first-real-data gate** instead of a merge gate: it joins R7-AC-1, R7-AS-4 and
  R7-SA-11 in the phase plan's gate table, and must close before any client data is imported.
- Record the override as an ADR amendment citing this brief, with the reason above.

**And round 8 is answered: R8-1 (a), ratified.** The single core → pm crossing was pre-registered
at a threshold of 1, carries its removal condition, and goes when step 13 ships. That is the
discipline working, not eroding. Record it in `PHASE-0-answers-round-8.md`.

### Prohibitions, unchanged

Nothing deployed. Nothing merged to `main` — the line is `phase-0/boundaries`. No force-push, no
branch deletions, no database but local ones, every commit in the owner's name, no secrets in any
file. A suite that cannot run is not a passing suite; every integration tip runs all database
suites live. Commit early and push; stop at provable boundaries, never mid-slice.

---

## A — close what is in flight (Fable, batch 1)

**Step 8's six ledger defects**, D1 first — the stranded fee row that turns every later payment's
fee to zero. Each fix with a fail-then-pass test, then the narrow Opus confirmation.

**The kernel's six-relation check** — the review found J's earlier replay dropped six Company
relations that may have the same delete-side effect as D1 (a delete that used to be refused now
succeeding). Check all six; fix any that do; then the kernel is clear to merge. This was held
exactly right — finish it rather than merge past it.

Step 9 is already confirmed. Nothing else is open from Brief 11's sections.

---

## B — the integration (Fable, batch 2, sequential)

Everything onto `phase-0/boundaries`, in this order, with the gates run at each landing and the
full set live on the final tip:

1. **Kernel split** (after A clears it) — architecture review already passed; merge.
2. **Step 8** (after its confirmation) and **step 9** (confirmed). The trial three-way merge was
   already clean.
3. **The round 7 branch** (`spike/b11-r7`) — built, reviewed, fixed, re-confirmed.
4. **The per-company switch** and **the private ACL** branches.
5. **The association and sales modules** — under the owner's override above. Resolve against the
   integration branch's prior art (`spike/b11-integration` / `4c4008d` history) rather than
   re-deciding conflicts.

**Final tip evidence, no exceptions:** golden master; every database suite live, counted per
suite with zero skipped; full vitest; tsc; the architecture test. Any unexplained golden-master
movement stops the merge that caused it and is reported, not explained away.

---

## C — P2-1 continues as its own thread (one Fable slot when A and B free one)

The 26 in-progress files and the pushed first slice continue, slice by slice, each with golden
master, live suites and ledger review, reporting the allowlist shrink per slice. Stop at slice
boundaries. It is no longer blocking anything in this run — but it must be closed before first
real data, and the gate table now says so.

---

## D — leave the system running for the owner (Sonnet)

This is what the owner asked for by name: **he will test the system and send updates.**

1. **Re-point the demo at the final integrated tip** and run two clean end-to-end cycles there —
   the Brief 11 demo ran on the pre-integration tree.
2. **One command starts it, one resets it, one stops it** — `npm run demo:start` serves the API
   and the web app together against the seeded local database, with no credentials and no cloud.
3. **Update `docs/DEMO.md`** as the owner's page: the commands; the demo logins for each role
   (platform staff, company admin, an owner, a tenant, the second admin who upholds holds); what
   to click for each of the three lines; and — honestly — **which screens exist and which flows
   are API-only**, so he does not spend an evening hunting a button that was never built. The two
   known behaviours from Brief 11 (the same-day handover instant-vs-day issue, and the
   early-second-chain hold) are either fixed in this run if small, or listed on that page if not.
4. **His feedback loop:** a `docs/OWNER-FEEDBACK.md` template — numbered rows: what he did, what
   he expected, what happened. His rows become round 9, and the spec's numbered claims are the
   reference for "expected".

---

## E — the closing documents (Haiku/Sonnet)

The specification updated: claims that were "built off the main line" become "built", with the
final tip named. `ALL-QUESTIONS-CLOSED.md` extended through round 8. The status page regenerated
from the final state. A closing report in the progress file with: what is on the line, what
remains open (P2-1 slices left, step 13, the deferred kernel items K-S1/K-S3/K-C1/J-2, the web
screens not yet built), the four first-real-data gates, and the agent-hours per model.

---

## What must exist at the end

`phase-0/boundaries` carrying the whole system — core, kernel, PM, association, sales, switches,
ACL — with every gate green on the tip and the evidence stated per suite. The demo running on
that tip with the owner's page and feedback template. The updated specification and status page.
P2-1's progress and its new gate entry. Round 8 answered. Everything pushed.

**The first thing the owner will do is run `npm run demo:start` and click.** Build toward that
moment: when something cannot be finished in time, say so on his page in one plain sentence
rather than leaving him to find it.
