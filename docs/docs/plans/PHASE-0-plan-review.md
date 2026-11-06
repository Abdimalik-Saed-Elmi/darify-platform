# Phase 0 plan — review

**Date:** 2026-11-06
**Reviewing:** `docs/plans/PHASE-0-plan.md` (written 2026-11-06, 25 seconds after the question file)
**Also read:** `docs/findings/EXISTING-DEFECTS.md`, ADR-001, 003, 005, 007, 008, 011, 013
**Reviewer:** the design session behind the build mandate

---

## 1. Verdict

**Approved, with nine changes and one decision that was not yours to make.**

The plan is sound. It is additive-first, every step has a revert, the golden master gates each
one, and the step order is right — in particular the architecture test sits at step 2, which is
better than the order proposed in the question file. One concrete catch: putting it before the
backfills means it guards the risky middle of the phase instead of certifying it afterwards.
That change was yours, not mine, and it was the right call.

Two things the plan could not know, because it was written before the answers came back:

- **It predates `PHASE-0-answers-round-1.md`.** Several steps follow the stated defaults, and
  four of those defaults have since been overruled. §2 lists them.
- **The defect list changes the shape of what comes before Phase 0.** §3.

---

## 2. Nine changes to the plan

### 2.1 Step 13 leaves Phase 0 — collection rename is deferred

Q0.6 was answered **B, not A**. The rename does not enforce anything; the architecture test
does. It is the only step that mutates the live database at the riskiest moment of the project,
and nobody has yet confirmed that no external tool reads collections by name.

**Delete step 13.** It becomes the first commit of Phase 1, conditional on three things: the
human confirms nothing outside the repo reads collection names, the four maintenance scripts are
updated in the same commit, and a restore-from-backup rehearsal passes. In Phase 1 it carries a
normal rollback instead of riding on a once-only cutover.

This matters more than it looks, because of ADR-001. On MongoDB with areas by convention there
are no schemas and no grants, so **the architecture test is the only enforcement there is.**
That makes step 2 the load-bearing step of the whole phase and the rename purely cosmetic.

### 2.2 Step 2 — the mirror-list exemption must be bounded

With no database-level backstop, an unbounded exemption becomes a loophole that grows.

The plan says known violations go on an allowlist that can only shrink. Apply the same to
mirrors: **snapshot the current set of core-side mirror lists into the test as a fixture, and
fail the build when a core model gains a mirror that is not in the snapshot.** Existing mirrors
are tolerated; a new one is a decision someone has to argue for. Removing one is always allowed.

### 2.3 Step 4 — four amendments to the Person backfill

The plan says "no deduplication". Q0.9 was answered **B**, so:

- **Link system-created owner-occupier profiles to their Owner's Person**, but only when all four
  hold: the profile came from the system's own owner-occupier flow, same Company, same email,
  and the owner-occupied label is present. Any one missing → two Persons, logged as a candidate
  pair. This is not a fuzzy merge; it is reading a fact the schema failed to store as a link.
- **If the email matches a placeholder pattern, do not link.** Log it as a candidate instead.
  Matching on an address staff invented is exactly the guess ADR-003 forbids.
- **Do not carry fabricated emails into Person at all.** Where an email matches the placeholder
  pattern, `Person.email` is empty and the address stays on the login for sign-in only. A
  made-up address in the identity record will one day be used to send something to a real person
  who does not own it.
- **A login linked to several tenant profiles is left unlinked**, and logged. Not attached to the
  most recently active one. That is a guess at identity, and the Unit History screen will later
  print a name beside it. A login with no Person still signs in; nothing reads Person for
  authentication in Phase 0. Resolve them in Phase 1 with a small admin screen.

Also: **include soft-deleted Tenants, Ownerships and Leases in every backfill**, carrying the
deleted flag across. Skip them and restoring from the recycle bin produces a Tenant with no
Person — a live defect introduced by an omission.

### 2.4 Step 7 — mark the assumed Mandates

Every live Unit gets an open Mandate, as planned. But where the Representative Owner is the
Company because no Owner was recorded, that is an assumption, not a fact.

Set **`origin: backfill_assumed`** on those Mandates. When the real Owner is entered later they
can be found in one query. Without it, a migration's assumption is indistinguishable from a
recorded fact within a month.

Amend ADR-007 while you are there: "head office" is a label on a building, not a statement about
ownership. Your own finding — the demo company's head office is a residential block with
privately-owned flats — proves it.

### 2.5 Step 7 — closed Mandates carry a field, not a note

A change of Owner ends the Mandate and opens a new one (Q0.10 A). The backfill therefore creates
one closed Mandate per past ownership period, plus the open one.

Past fee values were never recorded, so those closed Mandates carry today's fees. **Record that
in the data, not in a migration log: `fees_are_assumed: true`, defaulting to false.** These are
financial terms attached to historical periods. Someone will eventually use them to reconstruct
what an Owner was owed in 2024 and be confidently wrong. A note in a file nobody opens does not
prevent that; a field that travels with the record does.

### 2.6 Step 8 — `frontend` should not be on this step

Q0.3 was answered **A**: every existing endpoint is frozen — same shape, same values, same
accepted input. The server reads and writes the moved fields in their new homes and reassembles
the old shape on the way out.

If that holds, the roughly fifteen frontend files that read rents and the Management Charge rate
off a Unit do not change, and neither do the unit create and edit forms, because the endpoint
still accepts what they send. **Step 8 is backend, schema and ledger. Frontend appears in step
11 only**, for the admin console.

If `frontend` is genuinely needed on step 8, then the freeze is not holding somewhere, and that
is worth finding before 40 files are touched.

Add one deliverable to this step: **the reassembly layer lives in one named place**, labelled as
a compatibility shim pointing at the Q0.3 ADR. At the end of Phase 1, decide explicitly whether
to migrate the frontend or keep it. An unreviewed translation layer becomes permanent by
accident.

### 2.7 Three steps are missing

| Add | Where | Why |
|---|---|---|
| **Address becomes its own core record** | Between steps 3 and 4 | Mandate §6 lists it among the things moving to core, so it is decided rather than open. It also earns its keep immediately: a Building and all its Units share one address today, stored repeatedly. |
| **`Unit.buildingId` becomes optional** | With step 3 | Plots in Phase 3 have no building. Relaxing a required field costs nothing while no record uses the relaxation — the schema permits null, no data is null, no code path changes. Doing it in Phase 3 is a migration on a far larger collection at a far worse moment. Leave the unit-kind question to Phase 3; only the requirement moves now. |
| **The mask register** | With step 1 | Every masked field carries a one-line reason, the list lives in one file, and the human reviews it **before the first baseline is taken**. If it passes ten fields, stop and raise it. The mask list is the gate's weak point, so it is governed like one. |

### 2.8 Step 6 — state the minimum-set rule

Write the minimum set of Unit Events needed to reconstruct the existing Unit History screen
exactly, and no more. Phase 0 is not the place to enrich history; a richer event set that nothing
reads cannot be verified.

### 2.9 The gate — two items still open

Gate item 2 says the spec PDFs are in `docs/spec/`. They are not; the directory does not exist.
Place all five before the next question round. Gate item 1 is now satisfiable: the answers exist
and should be recorded as ADRs before step 1 begins.

---

## 3. The decision the gate is waiting on — defect triage

Gate item 3 asks the human to decide on S1 to S4. Here is the full triage, and it is wider than
security, because `EXISTING-DEFECTS.md` contains things more urgent than anything in Phase 0.

### Tier 1 — this week, before the branch is cut

| # | Defect | Why now |
|---|---|---|
| **S1** | Any company ADMIN can run invoice generation and tenant reminders **for another company** | Confirmed in code. In a multi-tenant system this is the most serious defect that exists: one customer generating financial documents and messaging another customer's tenants. |
| **S2** | `/api/proxy-image` unauthenticated, matches hosts by substring | Open proxy and SSRF, reachable without logging in. |
| **S4** | `optionalAuth` skips the blacklist, so a revoked token still works on `/auth/check` | A revoked token is supposed to be revoked. |
| **S6** | A CANCELLED membership stays writable until its end date | Access continues after it was withdrawn. |

All four are small, self-contained, and sit outside the structures Phase 0 moves. Deploy them,
then **let them run for at least three working days before the baseline is captured.** Do not
baseline on the day of a deploy; if a fix has a follow-on problem you want to find it against the
old code, not inside the Phase 0 comparison.

### Tier 2 — a short remediation sprint before the baseline, roughly two to three weeks

This is the recommendation that is not in the plan, and I think it is the right call.

| # | Defect | Why before Phase 0 and not after |
|---|---|---|
| **M1** | One WaafiPay transaction can create **two payments**; approval after a cancel or auto-fail records **none**. Webhook amounts are not checked. | Money is being double-recorded or lost in production today. Nothing in Phase 0 is worth three more months of that. |
| **M2** | Duplicate receipt numbers — count+1, no unique index | Fixing it **removes a mask from the golden master.** |
| **M3** | Invoice numbers are random four digits, checked outside the transaction | Same: fixing it removes a mask, and collisions already cause 500s. |
| **M9** | Invoices can be **hard-deleted** — the only use of the hard-delete dialog in the product | The single most dangerous control in the system. Removing the path is small and purely protective. Tell the client it is going. |
| **M4** (partial) | Posting failures are swallowed | Do not rebuild posting now. Just make a swallowed failure alarm loudly. Cheap, and it stops the silent loss while the real fix waits for Phase 1. |

The argument for doing this first rather than later is not only that money is wrong today. It is
that **M2 and M3 are two of the reasons the golden master needs masks at all.** Fix them and the
Phase 0 gate gets strictly stronger. A remediation sprint that improves the thing it delays is
rare; take it.

Cost: two to three weeks before Phase 0 starts. Against months of incorrect payment records.

### Tier 3 — Phase 1, deliberately

**S3** — the fourteen controllers that do not restrict a building manager to their own buildings
— is **not** a hot-fix, and I disagree with grouping it with S1 to S4. It is fourteen controllers,
and fixing it changes behaviour: a manager who can see everything today suddenly cannot. That
must not be slipped in before a baseline. It belongs with step 10, where role checks move into
the service layer — but as a Phase 1 change made deliberately, with the client told that manager
scope is tightening. Phase 0's step 10 keeps manager access exactly as it is today, which is
correct.

In the meantime, tell the client: a building manager account can currently reach other buildings'
leases, tenant documents, owners and owner finance. They may want to restrict who holds those
accounts until it is fixed.

Everything else — S5, M5 through M8, M10, M11, and the O and hygiene items — is Phase 1 backlog
as the plan has it. **M5 in particular (the owner ledger rewrites history, so a printed statement
cannot be reproduced) is not a bug fix; it is the period-lock and immutable-statement work** that
Phase 1 already contains. Leave it there.

---

## 4. Three things for the human, not for the build

1. **Is the scheduler actually off in production?** O1 says `startAutomationScheduler()` is
   commented out, so auto-invoicing, reminders, lease expiry and membership expiry run only when
   someone triggers them by hand. If nothing else triggers them, then the automation the product
   documentation describes **is not running**, and the client may not know. This is a
   conversation to have today, separately from Phase 0.
2. **The three facts from §4 of the answers file** — more-than-one-company people, the placeholder
   email pattern, and whether Units with no Owner are really the Company's own.
3. **Does anything outside the repository read the database by collection name?** This is the one
   answer that would change a decision rather than a detail (§2.1).

---

## 5. Approval

Phase 0 may begin when:

- [ ] The answers file is recorded as ADRs, and ADR-007 and ADR-013 are amended
- [ ] The nine changes in §2 are folded into the plan
- [ ] Tier 1 is deployed and has run for three working days
- [ ] A decision is taken on Tier 2 — do it, or record why not
- [ ] The five specification PDFs are in `docs/spec/`
- [ ] The mask register is written and reviewed before the first baseline

Nothing else blocks. The plan is good work; it needs the answers folded in and the ground
cleared beneath it first.
