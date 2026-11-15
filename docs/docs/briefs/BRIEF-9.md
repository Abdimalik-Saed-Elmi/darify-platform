# Brief 9 — and its handover prompt

**Date:** 2026-11-07
**One file, brief and handover together.**

---

## Handover prompt — paste this

You are taking a long unattended run on the Sukaan Property Management platform. Read
`docs/briefs/BRIEF-9.md` in full, then `docs/questions/PHASE-0-answers-round-6.md`, then
`docs/briefs/b8/INTEGRATION-report.md`.

**Models:** every agent on Opus or Fable. No other model anywhere, for anything.

**Shape:** one orchestrator, parallel section agents, a ledger reviewer and an architecture
reviewer. **The contract is written and independently reviewed before any section starts** — Brief
8's review found five errors in the contract after ten agents had already branched, so that review
is now a standing step, not an improvisation. Own branch and worktree per section; no section merges
another's; one integration pass at the end. No `git stash`.

**This run is not about building more.** Brief 8 built two modules and they passed every gate. But
four pieces of it were never independently reviewed, two money defects are open, and three guard
rails have measured holes. In this project every ledger review so far has found real money defects —
section I alone had eight. Unreviewed money code has a high prior of containing more. So review and
close come before anything new, and assignment A is the gate for the rest.

**Questions:** two safe options and one is smaller → take the smaller, one line in
`docs/decisions/RUN-DECISIONS.md`, carry on. Escalate to `PHASE-0-questions-round-7.md` only for
money, the client's real data, anything irreversible, anything contradicting an ADR, or a difference
a user would notice. Round 6's 28 was a good number; the rule is working.

**Prohibitions:** nothing deployed, nothing merged to `main`, **no `assoc` code to
`phase-0/boundaries` or `main` until P2-1 closes** (R6-0d), no force-push, no branch deletions, no
database but local harness ones, every commit in the owner's name, no secrets in any file. Report a
refused destructive operation instead of working around it — that is now four for four.

**No idle minutes.** Append to `docs/briefs/BRIEF-9-progress.md` as each piece closes, with the clock
time. Blocked → record a default and take the next item.

---

## A — review what was never reviewed. This is the gate

Four pieces of Brief 8 have no independent review:

- **C's levy postings** — every levy that will ever be issued runs through them;
- **E's reconciliation** — the control that catches what the other three controls miss (ADR-001);
- **H's detection logic** — the double-sale check, where a miss costs a house;
- **A's runbook and plan edits** — and the runbook is what the owner executes on a live server.

Each goes to an agent that did not build it: the ledger agent for C, E and H's arithmetic and money
paths, a fresh reviewer for H's matching logic and for A's runbook edits. **Nothing else in this run
merges until these four report.** Build in parallel by all means — but the integration pass waits.

Treat a clean review as information, not as a formality. If a reviewer finds nothing in C's
postings, say so plainly; it will be the first time in this project that a money review came back
empty, and that is worth knowing either way.

---

## B — close the open money defects

**Section I, D7 and D8.** Six of eight are fixed. D8 is answered in round 6: **joint ownership may
not be switched on without a recorded `residualShareHolder`**, and a share set not computed by
largest remainder is refused. Close D7 on the same pass, with a test that fails before and passes
after, and send both back to the ledger agent that rejected the first pass.

**C's duplicated period-split rule.** ADR-046's rule now has two implementations — B's and C's own
copy. Two implementations of a money rule diverge; the only question is when. Collapse to one, with
B as the owner, and ledger-review the change because it touches money. This was listed as the next
step and it is.

**Closing must append the buyer to the title chain.** R6-H-3 surfaced that nothing calls
`addTitleLink` at closing, so **every sale creates a hold on the next resale.** That is not a
default, it is a defect: the feature generates its own false positives. Fix it, and test a resale of
a unit sold through the system closing without a hold.

**G's deposit correction.** A mistyped deposit can currently only be corrected by withdrawing the
whole deal. That is the ledger's accepted condition, not a resolution: staff will withdraw and
re-create deals to fix typos, which destroys the deal history the state machine exists to keep.
Build a correction that adjusts the deposit with an attributed, dated record, and refuse it once the
deal has closed.

---

## C — harden the three guards

These protect everything else, and all three have measured holes.

**F's occupancy guard can be beaten four ways.** Close all four, or state precisely which cannot be
closed without restructuring and why. A guard with four known bypasses gives false assurance, which
is worse than no guard, because the next person builds on it.

**The routes folder can hide a cross-module import.** `src/routes/**` is the composition root, so
it legitimately sees everything — but that makes it the one place a module-to-module import can hide
in plain sight. Distinguish what the composition root may wire from what it may not import, and make
the test enforce the distinction.

**J's blanket skip.** The kernel split's new rules are not yet as strong as the ones they replace,
because of a blanket skip in the checker. A revision that weakens the check while claiming to
strengthen the layering is exactly what ADR-041's non-weakening rule exists to prevent. Either
remove the skip, or record precisely what it covers and prove the new rules are no weaker on
everything else.

**And close the code-map hole:** a new file that maps to no area is silently unchecked. Make an
unmapped file **fail** the test, and map everything currently unmapped — recording what that
surfaces as a snapshot of crossings newly brought under the check, one line of basis each. Section A
pre-registered its own erosion threshold before counting and held its mapping when two entries
tripped it; do the same here, and report the number if it looks like erosion rather than
measurement.

---

## D — the build consequences of round 6

The five changed defaults, each argued in the answers file.

**R6-E-1:** filter the association's bank Account out of PM's Cash & Bank pickers and Transfers on
`bookRef`. The books refusal stays as the second line; the untraced paths are why the filter goes
upstream.

**R6-C-1:** amend ADR-004 to separate the two rules — **rotation for periodic apportionment,
a recorded designated holder for standing shares** — and stop saying "the same method as levy
apportionment". Keep `apportion.ts`'s rotation for levies.

**R6-H-1:** a shared prior owner who gave up title on both chains is a match **whatever the dates**.
The 2015-to-A, 2023-to-B case is the textbook double sale, and the date window makes it invisible.
Also normalise unit numbers within a Building (`3A` = `3-A`). Leave the radius as built; the owner is
deciding it.

**R6-H-5:** the person who raised or owns a deal may not clear its hold. One check.

**R6-B-1:** keep the refusal on an unowned unit, and add a recorded per-period exclusion with a
reason and an attribution, shown on the run's record, so one unowned flat does not stop an
association's whole month of billing.

**Two ADR amendments with it:** `periodApportionment` moves to the Mandate in step 8 and the
Association's copy becomes a fallback read only when no Mandate exists (R6-0b) — write that now, so
one money rule never has two live sources. And amend ADR-048 condition 1 to say that a merge onto a
`spike/*` name that ships nothing is permitted (R6-0e).

**Three smaller requirements:** a levy reopened by a cancellation is visibly marked as reopened with
its date; every printed receipt and levy notice names its association, as a test rather than a
convention; the reconciliation prints all four terms of `bank = fund − arrears + ownerCredit`
rather than only passing or failing.

---

## E — per-company module switches

Brief 8 built a **global** switch. The client's requirement, from the meeting that started all of
this, is that a company admin turns each module on and off **per company** — that is what
multi-tenancy means here, and it is how this gets sold to the next client.

Build it properly: capability keys, never plan names; the four permission layers each with their own
refusal code (tenant entitlement → user module access → role → record scope); and the entitlement
store as the source of truth read on every request, separate from billing, as the plan has it.

Then prove the thing that matters: **a company with `assoc` off cannot reach association data by any
route** — not through a URL, not through a report, not through an export. Test the refusal at each
of the four layers, and check the surfaces the specification calls "the ones teams forget": routes,
reports and exports.

---

## F — the private-ACL blocker for title evidence

`uploadFile` sets `ACL: 'public-read'` on every object, so title evidence — **scans of owners' and
witnesses' national ID cards** — is readable by anyone with the URL. The URLs are unguessable but
they leak, through browser history, referrer headers, server logs and forwarded messages, and the
original filename sits in the path.

Build (b): a **private ACL with signed URLs** for title evidence, using the existing
`generateSignedUrl`. Record it as a **release blocker for the sales module** — the feature is not
usable with real data until this lands. Then say what it would take to apply the same treatment to
every upload, with a number, because the same argument applies to tenant ID documents already in
production.

These are third parties' documents. A witness to a 2014 land transfer never agreed to anything.

---

## G — Phase 0 steps 8 and 9, if the run gets there

Last in the order, and expected to slip if anything above takes longer than planned. Step 9 moves the
rental fields off `Unit` and is about 40 files — the largest step in Phase 0. Step 8 builds the
Management Mandate, which `periodApportionment` is waiting for.

**Step 9 carries the instruction from round 5 that still stands:** `Waberi Heights` holds
`totalUnits: 12` against a real count of 42. Check **every** cached count against its real count
before and after the move, and report both lists. The golden master will faithfully preserve any
disagreement, which is correct, and worth knowing before someone reads those numbers and believes
them.

If G does not start, say so in one line. It is deferred, not lost — the same way Brief 8's step work
was deferred here rather than dropped.

---

## What must exist at the end

The four reviews from A, with verdicts. The money defects from B closed, each with a test that fails
before and passes after. The three guards from C either closed or precisely described. Round 6's
consequences built. The per-company switch with its four-layer refusal proof. The signed-URL change.
`BRIEF-9-progress.md`, `RUN-DECISIONS.md`, `PHASE-0-questions-round-7.md`, the regenerated status
page, everything pushed.

**The number I will look at first:** how many defects the four A reviews found. If it is zero, that
is genuinely good news and the first time. If it is eight again, then Brief 8's gates were measuring
something narrower than correctness, and I would rather know that now than after a release.

Brief 8's report listed eight places where my brief was wrong, with evidence for each. That is the
most useful thing I received this week. Keep doing it.
