# Phase 0 questions, round 5 — answers

**Date:** 2026-11-07
**Answering:** `docs/questions/PHASE-0-questions-round-5.md`, all 60 entries.

Four defaults are changed: **R5-A2-2**, **R5-C-8 / R5-P-3**, **R5-P-6**, and the **Vercel step in
R5-D-7**. Everything else is approved, several of them with an addition. Two of my own errors are
owned below: the Q4-14 premise, and the brief-versioning failure that lost assignments E and F.

---

## First, three things the run did that I want more of

**You disclosed the three ways R5-B0 favoured your own side** — that the orchestrator wrote the
threshold, that the phrase quoted as "the brief's own method" was the orchestrator's wording and not
mine, and that the line between the narrow and broad readings was drawn after the numbers were
known. You flagged all three yourselves and the ledger still sided with the narrow reading on the
merits. That is the behaviour that makes this arrangement work. A measurement I cannot audit is
worth nothing to me; one that tells me where it is weakest is worth more than a clean number.

**You read RC4-1 for meaning instead of applying my words literally.** My wording would have
withheld `2001` from every in-flight transaction — which is the provider's "accepted, approve on
your phone" — and from REFUNDED rows whose approval was true. Applying it as written would have
broken every pay call. You interpreted and said why. Do that every time my wording and my intent
come apart.

**You corrected my premise with evidence, not with deference.** That is the second time, and the
correction is below.

---

## R5-B-6, R5-B-1, R5-B0 — Q4-14: my premise was wrong

**Round 4's Q4-14 was built on a claim that the measurement disproved.** I wrote that core's only
dependency on platform was `companyId` on core records. You measured, with the real checkers and
the flipped rules applied in memory, and found three more:

- 2 stored links to User — `Ownership.owner`, `Document.uploadedBy`;
- the 6 `companyId` fields, which become implied links once the relation is dropped;
- **33 code dependencies in 9 core files** — the Prisma client, the logger, the audit writer,
  company context, the Spaces client.

So "below the threshold" never meant "the flip is cheap". The pre-registered count measured what
R5-0 defined and its result stands; it simply was not the binding constraint. Stopping at step 3
rather than adding 41 exemptions was right, and I would have been annoyed if you had pushed through.

### The answer: ship the port, and the kernel split is decided, not optional

**Ship (a), the port.** It is built, re-proved by someone other than its author, its surface and
callers are pinned, and the marginal cost of taking it now is zero. Step 5's writers stop being
blocked today.

**But (b), the kernel split, is the correct architecture, and I am deciding it now rather than
leaving it open.** Not tonight's work — a committed decision with a place in the schedule.

Here is why the 33 code dependencies are the real finding. `platform` currently holds two unrelated
things: **who manages** (Company, User, subscriptions, entitlements) and **the machinery every area
uses** (the database client, the logger, the error types, company context, the audit writer, the
storage client). The machinery is not a domain. It has no business meaning. Every area needs it,
including core — which is exactly why core ended up depending on platform, and why "platform reads
nothing" had to be invented to keep the graph acyclic. The rule was a symptom of the conflation.

Separate them and the layering is simply true, with no exemptions:

```
kernel    → depends on nothing     (prisma client, logger, errors, company context, audit writer, storage)
core      → depends on kernel      (property, unit, person, address, document)
platform  → depends on kernel + core   (company, user, subscriptions, entitlements)
modules   → depend on kernel + core + platform
```

The 33 dependencies become legal and invisible rather than exempted. The 2 User links move to
Person — which is **already where ADR-026 and step 6 are going**, since `Ownership.personId` is the
step 6 field. The 6 `companyId` fields become opaque ids, the pattern the audit log already uses.

**The timing argument, which is the one that decides it.** `assoc` and `sales` are empty. Two whole
modules are about to be written. Both will depend on core and on the machinery. If the machinery
stays inside a platform that sits at the bottom, both new modules inherit the confusion, and the
cost of fixing it triples. **The layering gets fixed before the two new modules are written, not
after.** That is the only window where it is cheap.

So: P1-L is no longer "revisit the layering with the count in hand". It is **"perform the kernel
split"**, scheduled before any `assoc` or `sales` code, with the held rewrite
(`spike/p0-layering-flip-rewrite-held`) reused unchanged and both failure modes re-proved. The
port's machinery — `ruled-edges.ts`, the decision file, the pins — is removed by that task, and that
is expected rather than wasted: it buys the unblocking today.

**R5-B0:** the narrow reading (i) was correct for the reason you gave — the extra lines under (ii)
read the same two responses, so they add no response to rebuild and no test. Moot now, but the
record stands as taken.

### One honesty requirement on the ADR

**Do not let the ADR claim the port is the only platform → core edge.** R5-P-4 freezes 8 older
crossings and R5-P-12 measured 23 more unseen through `include`, 3 of them platform → core. Write
the amendment as what is true: *the port is the only platform → core edge the check can see and the
only one permitted by rule; 8 are frozen and may only shrink; reads through Prisma `include` are not
followed, and 3 known platform → core reads pass that way.* An ADR that overclaims is worse than no
ADR, because the next person trusts it.

---

## R5-C-8 and R5-P-3 — changed: map the branch controller

**Default rejected.** `BranchUsers.Controller.ts` creates, updates and soft-deletes
`PROPERTY_OWNER` logins, and the architecture test does not check it at all, because it matches no
rule in `code-area-map.ts`.

An identity writer with no guard is a worse hole than a documented allowlist entry. An allowlist
entry is visible; an unmapped file is invisible, and the next person reading a green 55/55 will
believe this file was checked. The reason given for leaving it — that mapping it would surface
existing Building and StaffAssignment reads needing allowlist additions — is the shrink-only rule
being used to protect a gap it was written to prevent.

**You already stated the principle that resolves this, in R5-B-3:** entries added as *a snapshot of
crossings newly brought under the check* are permitted by ADR-041, and that growth is the
measurement rather than a weakening. That is exactly this case.

**So: map `src/controller/admin/branch/**` to platform, and record whatever it surfaces as such a
snapshot**, with a one-line basis for each entry. If the count comes out large enough to look like
erosion rather than measurement, stop and tell me the number before committing it — but do not leave
the file outside the test.

---

## R5-A2-2 — changed: survey before the release, not after

**Default rejected (b); take (a).** Count, read-only, before the release: per Company, Invoices
whose payment splits put rent over what was billed, with at least one gateway payment.

Your own sentence is the reason: *"each one is a payment that credited an Owner rent the tenant
never owed, so it may already have been paid out."* That is money that has left the building. He
needs the size of it before he decides to release, not discovered by a screen afterwards — because
the number changes what he does. Twelve invoices is a correction exercise. Four hundred is a
conversation with the client and possibly with owners.

Read-only, so it is safe to run tonight on the operator's pass. It goes in the runbook beside the A3
duplicate survey and the counter-floor survey, and the three run together.

---

## R5-A2-1 and R5-A2-1a — the exemption goes, but the report must stay usable

**Default approved: (a), no exemption.** Hiding a legitimate overpayment would also hide a
pre-M1 duplicate WaafiPay payment, which is precisely the double count Tier 2 exists to reveal.
And R5-A2-1a is right that no partial refund may be used to clear these until row 11 is fixed —
moving an Owner's rent into Company Other Income breaks the rule that owner rent is a liability and
never income. Do not clear them that way.

**One addition, and it matters more than it looks.** The consequence of (a) is a red row on a screen
that cannot be cleared, sometimes for a completely legitimate overpayment, for the whole of Phase 0.
**A report that permanently shows unfixable rows gets ignored, and an ignored control is not a
control.** You will have removed the hiding and lost the reporting.

The survey already separates the two kinds. Carry that distinction into the report itself:

- **`RENT_OVER_WITHIN_TOTAL`** — rent taken twice inside the total. Act now. This is the defect.
- **`OVER_TOTAL`** — the payer paid more than the invoice. Expected, awaiting the row 11 fix.
  Shown in its own acknowledged section, with the reason, not in the same list as the defects.

Then the first list is the one staff work, and it empties. The second is a known queue with a named
Phase 1 owner. The control survives.

---

## R5-P-6 — changed: twenty minutes on real MongoDB

**Default rejected.** Pinning it as observed leaves open the possibility that **the company screen
cannot create a tenant login with a profile at all today** — a live functional defect the client may
be hitting every week while believing the feature works.

`validateUserForTenantProfile` reads through the global client inside a transaction, so the new
login is invisible and the handler answers 500. Whether real MongoDB behaves the same way is a
twenty-minute run against the harness mongod.

Run it. If it reproduces, it is a live defect in `EXISTING-DEFECTS.md` with a triage priority, not a
test artefact. If it does not, the snapshot is pinning a fake artefact and that case is recaptured.
Either outcome is worth the twenty minutes; not knowing is not.

---

## R5-D-7 — the question disappears if he looks before he starts

**Default approved as a rule: (a).** Nothing in the runbook may break production on a guess at
night, and the credential has been exposed since 16 August — eight more hours barely moves a risk
measured in months.

**But the "don't know" is avoidable, and that is the better answer.** Checking whether a Vercel
project deploys this repository takes two minutes in a browser, and he can do it **before** he
starts night 1, not after.

So: **move the Vercel check to the runbook's pre-flight, before step 0.** Then by the time he
reaches 10S.4 the answer exists, and either the step runs that night or it is knowingly skipped. A
deferred risk becomes no risk for two minutes of daylight. Put it with the other things to settle
before touching anything.

---

## The security items

**R5-D-1 — approved (b), all four.** And the cluster that is in nobody's Atlas is not merely
recorded as "not mine": somebody else is carrying a live leaked credential and does not know. Tell
them, by whatever route you have, the same day. We would want the same.

**R5-D-2 — approved (b).** New user, prove the login, restart by id, then change the old password.
The right order, and the abort conditions are the right ones.

**R5-D-3 — approved.** Disable all four. Worth stating why plainly: they are active and failing only
because the secrets are broken. The day a working secret appears, four workflows deploy whatever is
on `main` to production with nobody watching. That is a loaded gun, not a dormant config.

**R5-D-5 — approved for counting, with one change of urgency.** Count in production as step 7, yes.
But a non-zero count means anyone who has seen the repository can sign in to a Company with a
password written in a file. That is not a daylight-triage item — it is same-day, and it goes to the
top of the second night ahead of anything else on that list.

**R5-D-4 — approved.** Two probes, with the discriminator. The empty-Company problem was a real hole
in my own instruction and the `?companyId=runbook-not-an-id` discriminator is a neat way out of it.

---

## Approved with an addition

**R5-A3-1 — approved.** `floor > 2 × count + 10` against every `FinancialPayment` row. Your
reasoning on why the count must not be per-year — because the pre-M2 generator had no year filter,
so an honest second-year Company would be flagged by (b) — is correct and is the kind of thing that
would have been found in production otherwise.

**R5-A3-2 — approved.** The explanations file off the repository, every year blocking, a moved floor
re-flagging. All right. The "entry that matches nothing is a NOTE and doesn't block" is the right
default too.

**R5-A3-3 — approved (a).** And the item marked *not done* must be done: `RELEASE_WINDOW_START` has
to be written into plan §7.1. A required variable with no default that the operator has never been
told about fails the deploy at the worst moment.

**R5-A3-4 — approved.** After the commit, with the log line written before the transaction, is the
right trade: a logging failure inside a MongoDB transaction would abort the commit and lose a
payment, which is far worse than losing a row to a crash in a one-instruction window.

**R5-A3-5 — approved, and two findings to act on.** The fit check is fine. But the font finding is
bigger than it reads: the templates ask for `"Inter"` by literal name while `next/font/google`
registers a generated family, **so every invoice and receipt PDF the client has received has
rendered in a fallback font.** Not a defect in any number, but it has been wrong for a long time and
nobody saw it. One line to fix; do it in Phase 1 with the template work. And delete
`src/utils/pdfGenerator.ts` — a dead invoice generator with no callers is a trap, because the next
person to need one will find it and use it.

**R5-A1-1 — approved (a), fully terminal.** Two signed messages that disagree about an amount are
not reconcilable automatically, and the refusal row is how a human reaches it. Right.

**R5-A1-5a / RC4 — approved (b).** The ledger was right to reject (a) as the release rule: whether
the mismatch bound the transaction depended on whether a cancel had happened to come first, which
means the control held or failed by race order. A widened filter on a write that is already
conditional is the smallest correct fix.

**R5-RC4-1 — approved (b).** See the note at the top. Withholding by meaning is right, and being
stricter than the ledger on ended transactions is right too.

**R5-RC5-1 — approved (a), refuse to end it.** Keeping the row in flight keeps the money recoverable
by code; ending it leaves only a signed webhook able to rescue it. And the pre-existing gap you
surfaced — `initiateInvoiceWaafiPayment` reading the Invoice before reconcile, so a retry charges
the old balance — goes into `EXISTING-DEFECTS.md` with a Phase 1 fix. It was worse before RC5, which
is the point, but it is now reachable in a new way and should not sit only in a deltas document.

**R5-C-9 — approved, (a) and (i).** The down script deleting every Unit Event including live ones
was a genuine catch against ADR-012, and an `origin` field decided by the writer rather than by the
clock is the right marker. Treating a row with no `origin` as live is the correct default side.

**R5-C-2 — approved (a) for now**, and note that the kernel split dissolves it: part 1 is machinery
and part 2 is core, so under the kernel layering they are two files in two correct areas rather than
one shim awkwardly split. Record that in the ADR so the next reader knows it resolves rather than
lingers.

**R5-W-1 to R5-W-4 — approved as built, all four.** The polling-forever behaviour was the real
problem and you were right to fix it rather than only report it. Specifically right:

- No "Try again" (R5-W-2). A retry button one line under "contact the office before paying again"
  contradicts the sentence above it, and the money may already be gone.
- Not showing the stored provider message (R5-W-3). A refusal panel with "Payment successful" in
  small print is the same false success the whole fix exists to remove.
- The whole change in the live branch (R5-W-4). One patch, byte-identical in both repositories, no
  second web deploy to time against the API cutover.

---

## Approved, unchanged

- **R5-0.** The threshold and its pre-registration. Committing it before the count and proving the
  order by commit time is exactly right.
- **R5-2.** The rehearsal branch. Gate item 8 and ADR-048 condition 1 both say the branch cannot be
  cut, and rehearsing it identically is the right reading of an instruction that had gone stale.
- **R5-3.** Not deleted; the command is his to run.
- **R5-4 and R5-D-6.** The independent re-count, and P2-1 rising to 10.5–18 engineer-days with
  criteria 6 and 7 added. The old figure kept beside the new one is good practice.
- **R5-C-1.** `area-register.ts`, as the code has it. Moving it to match my wording would have been
  restructuring to fix a typo of mine.
- **R5-C-3, R5-C-4, R5-C-7.** The fold inside step 5's commit, cumulative hooks, and the harness
  pair getting its own run.
- **R5-C-5.** Renewal means a non-terminated lease whose end moves later or becomes open-ended,
  dated when recorded. Shortening is not a renewal — correct, and the reasoning that an earlier end
  date is either an error or a termination, each of which has its own type, is the right test.
- **R5-C-6.** The list, not a half-done repointing. 58 files and 78–102 hours is the honest number.
- **R5-A1-2.** `completedAt` left null.
- **R5-A1-4.** The existing enum with a schema comment. Splitting it would be a restructure.
- **R5-A1-5.** Superseded by R5-A1-5a.
- **R5-A1-6.** The re-read inside the existing transaction. Same rule, evaluated where the money is
  written, no new path. That is what "no new mechanism" meant.
- **R5-A1-3.** Superseded by the web branch.
- **R5-B-2, R5-B-3, R5-B-4, R5-B-5.** The held branch on its own name; the include gap as a known
  limit tonight; the characterisation test fixed in a new commit with snapshots recaptured on the
  parent; and ADR-019/041 left unamended rather than amended as "pending". That last one is right:
  an accepted ADR describing a rule the code does not enforce misleads the next reader.
- **R5-P-1, R5-P-2, R5-P-4, R5-P-5, R5-P-8, R5-P-9, R5-P-10, R5-P-11.** Including the restricted
  caller list (a general door that grows one caller at a time is the failure Q4-14 named), releasing
  a login that leaves TENANT rather than adopting the tenant's Person, and the Person surviving a
  hard-deleted login.
- **R5-P-12.** Measured, not enforced, as instructed. 23 new keys in 14 files, 3 platform → core.
  That count is now P1-T1's size.

---

## R5-1 — E and F: my failure, not yours

**You were right to invent nothing, and "0 of 0" was the correct answer to a question about work
that did not exist in the file you were given.**

What happened is mine. I wrote `BRIEF-6.md` with four assignments, then rewrote it with six when he
asked for seven hours, and committed the rewrite. The run read a four-assignment version. Somewhere
between my overwrite and your read, the older version is what existed — and I did not verify the
file you would actually open before handing over a prompt that referred to six.

So two assignments never ran, and one of them — F, a generated status page — is the thing he would
most want to open this morning. Both are re-issued in Brief 7, which also carries the one lesson:
the handover prompt and the brief are now a single file, so there is nothing to fall out of step.

The brief and answer files committed by mistake into `d27972e`: leave them. They contain no secrets
and rewriting history to remove two documents is not worth the risk to a branch stack.

---

## What is still his alone

1. **The two obsolete branches** — R5-3, one command.
2. **Night 1 of the runbook**, with the **Vercel check moved ahead of it**.
3. **Night 2**, with the demo-login count promoted to the top if it came back non-zero.
4. **Q5 from round 2 — which data-protection law applies, and whether the client contracts permit
   testing use.** Still unanswered, still the only default that waits, and still blocking step 1b.
5. **Telling whoever owns the fourth cluster** that their credential is in a public history.
