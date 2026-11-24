# Phase 0 questions, round 6 — answers

**Date:** 2026-11-07
**Answering:** `docs/questions/PHASE-0-questions-round-6.md`, all 28 entries.

**Five defaults changed:** R6-E-1, R6-C-1, R6-H-1 (in part), R6-H-5, R6-B-1 (in part).
**Four need the owner, not me:** R6-H-1's radius, R6-H-2's weights, and the two below them.
**Three of my own errors are owned**, including one where my own ADR contradicted my own brief.

---

## First: the number that settles this morning's argument

Association adds **2,880 lines**, Real Estate **3,304**, against PM's **26,400** — 11% and 13%.
Golden master identical on all 31 files, so PM did not change. Document numbering, billing periods
and due dates, the overpayment and split rules, statement lines and the deposit-as-liability posting
were lifted into `books` or platform and PM now calls them, so there is one copy.

He said the new lines would get most of what they needed from what was already built. He was right
and my estimates were too pessimistic. The two modules exist in roughly a quarter of PM's code
because the machinery was shared rather than copied — which is what the whole architecture was for.

---

## My three errors this round

**I contradicted my own ADR.** ADR-004 (round 4, Q4-11) says the residual goes to a designated owner
who carries it every period. Brief 8 asked for rotation. Both are mine, hours apart. R6-C-1 below
resolves it, and the resolution is that they are two different problems.

**I overstated the kernel-split ordering.** Round 5 said the layering must be fixed before the new
modules are written or the cost triples. R6-0c is right that it does not: new code reaches the
machinery through `src/lib/**` and `src/utils/**` exactly as PM does, so the split moves the same
files once however many importers there are. Section J measuring the cost *with* the new code in
place is better evidence than my reasoning was.

**And the smaller ones you listed:** `pm.rental_unit` and the Mandate do not exist; per-company
module switches do not exist; the pre-release survey already existed; the server renders no PDFs.
I wrote all four as if settled. Checking before instructing is my job, not yours.

---

## R6-E-1 — changed: hide the association's bank account from PM's pickers

**Default rejected; take (b).**

Your own sentence is the reason: *"Where the journal is skipped (before the Books Start Date),
nothing refuses it. Not every PM path has been traced."*

So there is at least one path where a rent payment lands in an association's bank account with
nothing to stop it, and an unknown number of untraced ones. The association's reconciliation then
fails with no explanation, which is the worst kind of failure — a correct control reporting a
mismatch nobody can source.

Three reasons to filter upstream rather than rely on the downstream refusal:

- A staff member picking the wrong account from a dropdown is the **single most likely operational
  error** in this whole feature. It is not an attack to defend against; it is a Tuesday.
- Filtering on `bookRef` is cheap, and the books refusal stays as the second line. That is defence
  in depth, which is what ADR-001's four controls established as the pattern for association money.
- "Not every path traced" is an admitted unknown. Do not leave money protected only by the paths
  that were traced.

Moving money between the Company and an association then needs ADR-045's control 2 posting, which
is not built. Say so explicitly in the ADR, so the first person who needs to do it finds a named gap
rather than an invisible one.

---

## R6-C-1 — changed: they are two different problems

**My own ADR-004 conflated them, and that is the error.** Rotation and a designated holder are each
correct, for different things:

**A periodic apportionment — a levy run — rotates.** Over twelve periods each owner carries the odd
cent roughly twice, instead of one owner paying twelve extra cents every year. The amount is
trivial; the principle that the system does not systematically disfavour one owner is not. And
`LevyRun.residualHistory` makes it auditable. **Keep what you built.**

**A standing share — an Owner's Share — takes a designated holder.** A share is not computed each
period; it is a fact of record. Three siblings each own a third, and 10000 ÷ 3 does not divide, so
one of them holds the extra basis point permanently and **that must be recorded on the ownership,
not left to whoever calls the function.** Rotating a standing share would mean an ownership
percentage that changes without any transaction, which is indefensible on a document.

**So:** amend ADR-004 to state the two rules separately and stop saying "the same method as levy
apportionment". And section I's gap closes: **joint ownership may not be switched on without a
recorded `residualShareHolder`** — a share set that does not record one, or that was not computed by
largest remainder, is refused. That is D8, and it is the difference between a share set that can be
reproduced and one that depends on the arithmetic of whoever created it.

---

## R6-H-1 — changed in part: the 2015/2023 case is the one that matters

**The radius and the date window are the owner's call** (below). But one of your "known misses" is
not a tuning question, it is the central case:

> one owner selling a plot to A in 2015 and to B in 2023

**That is the textbook double sale** — the thing this feature exists to catch — and a 30-day window
makes it invisible. Somebody sells land, waits years for memories and paperwork to fade, and sells
it again. The gap between the two sales is the *method*, not a coincidence to be filtered out.

**Change it: a shared prior owner who gave up title on both chains is a match, whatever the dates.**
That is option 2 in your list, and it should be the rule rather than an alternative. A false match
here costs a phone call; a miss costs a house and a court case the client will not win.

**Also adopt the unit-number normalisation** — `3A` and `3-A` as the same flat is a two-line fix for
a real miss, and transcription variants are the norm in hand-kept records.

**Leave as built:** the 15 m radius widened by accuracy and capped at 50 m, the plot-with-no-district
rule, and not comparing Units within one Building on location. Each errs toward refusing, which is
the right direction throughout this feature.

---

## R6-H-5 — changed: nobody clears their own hold

**Default rejected.** Your own closing line is the finding: *"today one person can clear their own
double sale with one note."*

A control that the controlled person can switch off is not a control. And you note that clearing is
permanent, and that a closed double sale cannot in practice be undone — so this is the one place in
the system where a single wrong click is irreversible and costs a house.

**Minimum change: the person who raised the deal, or who owns it, may not clear its hold.** One
check, segregation of duties, and it holds even in a company with two admins.

Keep the rest as built — the 20-character note, the attribution, the date, CLEARED covering exactly
its match keys, UPHELD blocking for good. Two approvers would be better and the owner can decide
whether a company of his client's size can sustain it; one-person-but-not-themselves is the floor,
not the target.

---

## R6-B-1 — changed in part: one unowned unit must not block forty owners

**The first-day rule is approved as built.** Membership and quotas in force on the period's first
day, a mid-period quota change applying next period, a unit joining mid-period paying from the next
one. Clean, explicable to an owner, and consistent with ADR-046's `WHOLE_PERIOD`.

**But refusing the whole run is too blunt.** In a forty-unit building with one new flat that has no
owner on day one, nobody gets billed at all. The association's whole month of income stops because
of one unit, and the pressure that creates is exactly how someone ends up inventing an owner to make
the run go through.

**Keep the refusal as the default, and add a recorded per-period exclusion:** staff may exclude the
named units for that period, with a reason and an attribution, and the excluded units appear on the
run's own record so the gap is visible rather than silent. The other thirty-nine are billed.

Charging the developer (your option d) is the right real-world answer and it needs the developer
modelled — that is Phase 2, not now.

---

## Needs the owner, not me

These four need someone who has transferred property in Mogadishu. I have no basis for them and
neither do the agents; a confident answer from either of us would be worse than an open question.

**R6-H-1, the distances and the window.** Is 15 m, widened by accuracy and capped at 50 m, right for
how coordinates actually get taken there — at a gate, at a corner, from a phone inside a building?
The named miss is two readings up to 28 m apart on the same 20 m plot.

**R6-H-2, the completeness weights.** Elders' approval and municipal approval are 10 each. Are they
equal in practice? And does a notary's stamp belong as its own check rather than as `OTHER`? Twelve
checks summing to 100 is a sound shape; the weights are a judgement about what evidence actually
persuades a buyer and a court.

**R6-H-5, two approvers or one.** Whether the client's office can sustain a second approver on a
double-sale hold, given how many admins they have.

**R6-C-3, a per-association Books Start Date.** Using the Company's date is right today. It breaks
the first time an association joins mid-year. Worth knowing whether that is imminent.

---

## R6-H-6 — approved for tonight, and a hard gate afterwards

**(a) is fine on a spike with no real evidence uploaded.** But this one gets a named blocker rather
than an intention.

`uploadFile` sets `ACL: 'public-read'` on every object, so **title evidence — including scans of
owners' and witnesses' national ID cards — is readable by anyone who has the URL.** `nanoid(21)`
makes a URL unguessable, but URLs leak: browser history, referrer headers, server logs, and the
WhatsApp message a staff member sends to a colleague. The original filename is in the path, so the
URL itself discloses what the document is.

And these are **third parties' identity documents.** A witness to a 2014 land transfer is not the
client's customer, has no relationship with this system, and never agreed to anything.

**So: (b) — private ACL with signed URLs for title evidence — is a release blocker for the sales
module.** Not Phase 1, not a backlog item: the feature is not usable with real data until it lands.
Add it to the gate list with that wording. Anything already uploaded public needs its ACL changed.

This also makes round 2's **Q5 — which data-protection law applies** — materially more urgent than
it was when it only concerned test data.

---

## Approved with an addition

**R6-0b — minimal `RentalUnit` and `periodApportionment` on `Association`.** Approved; F and I cannot
exist otherwise. **One requirement:** when step 8 builds the Mandate, the setting **moves** there and
the Association's copy becomes a fallback that is read only when no Mandate exists. Write that into
the ADR now. Two live sources for one money rule is how the same association gets apportioned two
ways in two screens.

**R6-D-1 — oldest first, no re-application on cancel.** Approved, and your reasoning is better than
the alternative: a replay would silently rewrite which levy each payment paid, and receipts already
in owners' hands say otherwise. **Addition:** a levy reopened by a cancellation must be **visibly
marked as reopened, with the date**, not merely appear as arrears. Otherwise staff see January
unpaid and February paid, assume a bug, and "fix" it by hand — and a hand-fixed ledger is worse than
an odd-looking true one.

**R6-D-3 — per-association numbering.** Approved, and the line you added from the ledger review is
not a note, it is a requirement: **every printed receipt and levy notice must name its
association.** `LVY-2026-00001` existing twice in one Company makes an unlabelled receipt ambiguous
evidence of payment, and that ends in a dispute nobody can settle. Make it a test, not a convention.

**R6-C-2 — Dr Levies Receivable / Cr Fund, accrual, Fund as a liability.** Approved. Fund as a
liability held for the owners is the same principle as owner rent never being income, and it is
right. Accrual dated the period start is right too: a levy is owed from the first of the month
whether or not anyone pays. **Addition:** the reconciliation must **print all four terms** of
`bank = fund − arrears + ownerCredit`, not just pass or fail. When it fails at month-end someone
needs to see which term moved, at eleven at night, without reading the code.

**R6-G-1 — a forfeited deposit to the seller as a payable.** Approved; never Company income. **Note
for when brokerage arrives:** if an agreement entitles the Company to a fee out of a forfeited
deposit, that is a separate posting and a separate decision, not a reinterpretation of this one.

**R6-H-3 — no title chain, no close.** Approved. **But the consequence you flagged is a defect, not
a default:** nothing appends the buyer to the chain at closing, so **every sale creates a block on
the next resale.** Closing must call `addTitleLink`. Name it as work rather than leaving it as a
known behaviour.

**R6-I-2 — the buyer must have an owner login.** Approved as a temporary gate, and label it as one.
Option (c) — keying owner money on `personId` — is the real fix, and it is already in the step 5
remainder and in R6-J-1. Until then the office cannot complete a sale to a buyer who never signs in,
which is a real limitation to tell the client about rather than discover with them.

**R6-LR-I-1 — the move-out deduction stays with the owner at move-out.** Approved (a), with the
timing fixed: the handover must **disclose any active lease with a held deposit to both parties at
closing**, so the unit's condition is priced into the sale rather than argued about afterwards. That
converts an accounting ambiguity into a disclosure at the only moment it can be acted on. Decide the
underlying question properly alongside M6-Q1 in step 8.

---

## Approved, unchanged

- **R6-0a.** Lift into `books` and platform. (b) is the erosion the allowlist rules exist to prevent
  and (c) is what the brief called failure. The golden master proving PM unchanged is what makes the
  lift trustworthy.
- **R6-0c.** Build on spike branches; the split moves the same files once. My ordering was
  overstated — see above.
- **R6-0d.** No `assoc` code reaches `phase-0/boundaries` or `main` until P2-1 closes. **Worth
  stating plainly as a schedule fact: the association work is real, proven and parked behind 12–21
  engineer-days of books inversion.** That is not a problem with the work; it is the next thing on
  the critical path after the release.
- **R6-0e.** A spike merge onto a `spike/*` name that ships nothing is not what ADR-048 condition 1
  was protecting. **Amend condition 1 to say so**, so the next run does not have to reason it out
  again under time pressure.
- **R6-0f.** The opaque `bookRef`, null meaning the Company's Book, hidden from frozen responses.
  This corrects my dimension approach, and it is better: each association's Book balances alone and
  the golden master never moves.
- **R6-F-1.** The composition root calls pm's `readTenancyEncumbrance` and hands sales
  `{ subjectToTenancy, tenancyEndsOn }` with **no identities**. Exactly right — the composition root
  is allowed to know both sides, modules are not, and a buyer needs to know a unit is tenanted and
  until when, not who lives there.
- **R6-J-1.** Reverse `Person.userId` into `User.personId`. This is where round 4's Q4-14 was trying
  to get to, and it arrives properly through the split instead of as a patch.
- **R6-J-2.** One tenancy-key rule for `companyId`, whose removal fails all ten. Stronger than ten
  entries and more honest about what it is.
- **R6-I-1.** Refuse the handover while any pre-transfer Invoice is open, utility-only included.
  Otherwise owner money goes to the wrong owner on every such sale.
- **R6-D-2.** Manual overpayment refused whole; gateway excess to Owner Credit as a liability; credit
  held, not auto-applied. Automatic application hides a decision somebody should be making.
- **R6-A-1.** O7 in the next small release at High. It is live, the fix is one line plus a test, and
  a company screen that cannot do its job is not a Phase 1 item.
- **R6-H-4.** A plot's Address through the title chain, Unit gains no field.
- **Housekeeping.** Annotating the `DocumentNumberCounter` line rather than rewriting it is right.

---

## What is still his alone

1. **The four title-evidence judgements above** — the radius, the weights, two approvers, and whether
   a mid-year association is imminent.
2. **Night 1 and night 2 of the runbook**, Vercel check first.
3. **The two obsolete branches.**
4. **Q5 — which data-protection law applies, and whether the client contracts permit testing use.**
   Now more urgent: R6-H-6 means this system will hold third parties' identity documents.
5. **Telling whoever owns the fourth leaked cluster.**
