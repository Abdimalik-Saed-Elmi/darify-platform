# Phase 0 questions, round 7 — answers

**Date:** 2026-11-07
**Answering:** `docs/questions/PHASE-0-questions-round-7.md`, the 14 entries still open.
R7-SA-1, R7-H-1, N-1 and N-3 were answered in conversation and are recorded in
`PHASE-0-answers-round-7-partial.md`.

**Four defaults changed:** R7-0a, R7-SA-4, R7-SA-7, R7-AS-6.
**Three get a release gate rather than a yes:** R7-AC-1, R7-AS-4, R7-SA-11.
**One is mine to correct:** R7-SW-1, and the ADR was right.

---

## R7-SA-8 — the subdivider: the shared-owner rule is a proxy, so make it behave like one

This is the open one from R7-SA-1, and it has a cleaner answer than any of the listed options.

**Why the subdivider breaks the rule.** In a double sale, X sells plot P to A and then sells **the
same plot P** to B — two chains describing **one piece of land**. In a subdivision, developer D
splits one parcel and sells plot 1 to A and plot 2 to B — two chains sharing an owner but
describing **different land**. The shared owner looks identical in both cases, which is why 80 of
120 sales are held.

So the shared-owner test is not really a test for a double sale. It is a **proxy for "these two
chains might be the same land"**, used when the location evidence cannot settle it.

**Therefore: the shared-owner rule fires only when the two chains are not already distinguished by
location or plot identity.** It becomes a secondary check rather than an independent one.

- Two chains with usable coordinates 500 m apart are different land, and a shared prior owner
  proves nothing about them. No hold.
- Two chains with no usable location and no distinguishing plot identity might be the same land,
  and then the shared owner is the only signal there is. Hold.

The developer's 80 plots have 80 different locations and 80 plot numbers, so they separate
themselves as soon as either is recorded. P11 and P12 are the *same* plot, so their identifiers
match or are absent, and the rule still fires. The known cases are still caught and the subdivider
stops being a special case needing a record that does not exist.

Option (d) from SA's report — no hold when the other link was recorded by a closed system sale —
is a good additional filter and worth keeping, but it is secondary to this.

**Measure it the way N-1 was measured:** hold rates before and after on the reviewer's books, with
P11 and P12 still caught. If the number does not fall, I have the principle wrong and want to know.

---

## R7-0a — changed: associations never take a Mandate's setting

**Take (c).** My round 6 wording created a crossing that cannot be built, and the concern behind it
was misplaced.

I asked for the Association's `periodApportionment` to be a fallback read only when no Mandate
exists, because I was worried about one money rule having two live sources. But a Mandate is an
agreement between a property **owner** and the **manager**, governing how rent is apportioned. An
association levy is between the **association** and its **owners**, and no Mandate is party to it.

They are not two sources for one rule. They are **one rule applied to two different charges**, each
with its own configuration. A unit can perfectly well have a Mandate whose rent apportionment is
`whole_period` and sit in an association whose levy apportionment is `pro_rata`, and neither is
inconsistent with the other.

So associations read their own setting and never a Mandate's, the crossing disappears, and
ADR-046's named gap closes rather than waiting for step 8.

---

## R7-SA-4 — changed: allow the downward correction, with an acknowledgement and an alarm

**Take (b), as the ledger review recommends.** Its reasoning is right and decisive: *the money being
removed never existed, so a refusal keeps books that are already wrong.*

A deposit typed as 50,000 when 5,000 arrived puts 45,000 of imaginary money on the Cash & Bank
record. Refusing the correction because the account "cannot cover" removing it makes that error
**permanent** — the books are wrong, everyone knows they are wrong, and the system's answer is no.

So: allow it with `acknowledgeShortfall` recorded on the DealEvent, attributed and dated, plus a
durable alarm row in the `PostingFailure` pattern saying the account is short and must be
reconciled. The shortfall becomes visible and chased instead of frozen.

Keep the refusal as the default path; the acknowledgement is the deliberate exception, and it
leaves a record precisely because it is one.

---

## R7-SA-7 — changed: forfeiture needs no open hold, not a full chain

**Take (b), A3's minimal fix.**

Forfeiture moves money to the seller. It transfers **no title**. Running the full double-sale check
on it means a defaulting buyer's deposit stays frozen because the *seller's* paperwork is
incomplete — which punishes the wrong party for the wrong thing, indefinitely.

But an **open hold** is different: it means the system does not currently know who the seller is,
and paying a forfeited deposit to the wrong "seller" is a real loss. So the hold must block, and a
missing chain must not.

"No chain, no money to the seller" was the right instinct applied one step too far. At a closing,
title moves and the chain is the point. At a forfeiture, only money moves.

---

## R7-AS-6 — changed: a budget must be cancellable

**Take (b).** The default rests on "no association data exists outside harnesses", which is true
today and false the day this ships.

A budget keyed to the wrong period claims those months permanently, and the only remedy is editing
the database by hand. In a system whose entire purpose is that staff do not need a developer for
ordinary work, a typo that requires one is a defect — and it will happen in the first month,
because the first month is when people are learning the screen.

One append-only cancellation record, attributed and dated, releasing the month rows, and refused
once a LevyRun exists against the budget. It is cheap now and awkward to add once associations have
live data.

---

## Three that get a release gate rather than a yes

These are fine for Phase 0 because no real data exists. Each must land before the module meets real
data, and each goes in the gate list beside the ACL blocker — as a named gate item, not an
intention.

**R7-AC-1 — who sees a witness's ID scan.** (a) is acceptable while nothing real is uploaded, but
ADR-014's "evidence stays visible whatever Modules are off" is about **module gating**, not about
**role scoping**, and (a) conflates them. A witness's national ID belongs to people doing
conveyancing, not to every PM clerk who can open the unit. **(b) lands with the ACL blocker**, at
the same gate and for the same reason: these are third parties' identity documents and the witness
never agreed to anything.

**R7-AS-4 — association money that is not a levy.** (a) is right for Phase 0. But bank interest, a
refund, a transfer in and an expense paid from the fund are **ordinary monthly events** for an
association, and today the reconciliation flags each one with no way to record it. The first month
live, the control fires, staff cannot resolve it, and they learn to ignore it — which is the
failure mode I described in round 6 for the split report, arriving by a different door. **An
association module cannot go live holding levy money only.** Gate item.

**R7-SA-11 — `coordinateDecimals`.** Default accepted. But note the direction of the failure: a
form that does not send the precision causes accurate readings to be **silently discarded**, which
produces a **missed match**, not a false one. That is the expensive direction. The web change lands
before any real title data is entered. Gate item.

---

## R7-B1-1 — (a), plus (c): don't show a tenant an invoice they cannot pay

**The refusal is right.** But (c) is not optional in practice. The tenant portal lists a
pre-handover Invoice and then answers 409 at "Pay". Every tenant who meets that will call the
office, and the office will not know why either. That is a support call per occurrence, forever,
for a condition the system already knows about.

So: refuse as built, **and hide those Invoices from the tenant portal**. The correction path
(ADR-046 M6-Q2) stays in step 8 as planned.

---

## R7-SW-2 — (a), and amend ADR-008 to draw the distinction

**Built as (a), which is right, and my instruction caused the apparent conflict — so fix the ADR
rather than leave a visible contradiction.**

ADR-008's "shown locked, not hidden" is a **commercial** affordance: you should see that a module
exists and is locked, so you know there is something to buy. It is about the **module**.

An association's bank account, statements and journal rows are not a feature teaser. They are
another business line's **money**. A company that has not bought Association Management should not
see them at all.

Amend ADR-008 to say exactly that: the module is shown locked; the module's **data** is not
reachable. Once stated, there is no conflict — only a distinction that was never written down.

---

## Approved, unchanged

**R7-SW-1 — (a), and the ADRs were right.** The platform writes the Entitlement; a company admin
grants modules to its own users within what the company is entitled to. My Brief 9 wording had a
company admin flipping its own switch, which is precisely what an entitlement exists to prevent —
it is the record of what was **sold**. Nobody sells themselves a module.

**R7-G-1 — G stays unstarted.** ADR-048 holding is correct and I would rather it held than be
amended for convenience. Both steps move rental data, where production matters most, and the
baseline is exactly what they need.

**R7-SA-3 — (a), with its consequence named.** A user who touched nothing clears the hold. In a
two-admin company where both touched the deal, that means platform staff — which means **you**.
That is acceptable: a double-sale hold is the most consequential irreversible decision in the
system, and escalating it to the vendor is a feature rather than a defect. If the client finds it
burdensome in practice, the answer is (c), a named escalation role — **never** loosening the
self-clear rule.

**R7-GU-1 — (a), hold both.** GU wrote down a threshold of 20 before counting, measured 37, and
held rather than committing. That is the discipline working exactly as designed, and it is the
third time in two days that a pre-registered threshold has produced an honest stop instead of a
convenient number.

**But the 21 hidden hops are not a held snapshot, they are findings.** Twenty-one existing
crossings that the test could never see, nine of them core reading pm. Those are real violations
that predate all of this. Give them a named Phase 1 task with the count and an owner, so they are
scheduled rather than remembered.

**R7-AC-2 — (a).** Cover images are marketing; public is the design.

**R7-AC-4 — approved exactly as written.** Dry run as a runbook step after the bucket is confirmed,
`--apply` on your approval, `--delete-old` on a second and separate approval. That is the right
shape for an irreversible operation on real data.

**R7-AS-1 — (a), the association bears it.** (b) would bill owners for a flat they do not own, which
is indefensible on a statement. **One addition:** the shortfall must appear **on the association's
own statement**, not only in the run's record. The committee should see that the fund is short and
why, in the document they actually read.

**R7-AS-5 — (a).** One notice per levy, named for its association. (b) is what an owner with three
units will eventually ask for, and it is a second template over the same rows — not a model change,
so it can wait until someone asks.

---

**Amendment (2026-11-07, ADR-049).** **R7-G-1 is superseded.** "The baseline is exactly what they need" assumed a production baseline exists. There is no production and no baseline (ADR-049 V3, V17); steps 8 and 9 start in Brief 11 (sections 7 and 8), gated by the golden master, the architecture test and the ledger review only. R7-AC-1, R7-AS-4 and R7-SA-11 stay as gates on the **first real data**, now rows 10–12 of the gate table (ADR-049 U10). R7-AC-4's "dry run on production" is dormant (D9).
