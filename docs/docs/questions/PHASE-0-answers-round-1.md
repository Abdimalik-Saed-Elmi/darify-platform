# Phase 0 questions — round 1: answers

**Date:** 2026-11-06
**Answering:** `docs/questions/PHASE-0-questions.md`, all 12 questions, plus the six held back.
**Status of each answer:** final unless marked **CONDITIONAL**, which means it depends on a fact
from management that is listed in §4 below.

Record each as an ADR. Where an answer amends an existing ADR, the amendment is stated.

---

## 0. Two things before the answers

### 0.1 The specification is missing — fix this first

`docs/spec/` does not exist. The five PDFs the mandate names were never placed in the repo, so
every question that says "the plan PDF may answer this" was asked blind. Place these five in
`docs/spec/` before the next round:

- `Sukaan-Three-Line-Platform-Plan.pdf` — the primary specification
- `Sukaan-System-Review-and-Growth-Plan.pdf`
- `Sukaan-Accounting-Explained.pdf`
- `Sukaan-How-The-System-Works.pdf`
- `Sukaan-Management-Questionnaire.pdf`

The answers below are given from the design behind those documents, so they stand either way —
but round 2 should be asked with the specification in hand.

### 0.2 The cross-tenant defect is not a Phase 0 question

Q0.2 reports, in passing, that *a company administrator can run invoice generation and tenant
reminders against another company*. That is not a bug to be scheduled around a refactor. In a
multi-tenant system it is the most serious class of defect that exists: one customer acting on
another customer's data, and in this case generating financial documents and messaging their
tenants.

It is handled under mandate §5 ("something looks like a bug in the existing system") and goes
to the human **today**, separately from this file. The unauthenticated image-fetching endpoint
is second and also goes now.

Neither waits for Phase 0 planning.

---

## 1. Decisions at a glance

| ID | Decision | Differs from your recommendation? |
|---|---|---|
| Q0.1 | **A** in CI, **B** once at the rehearsal — with a capped, reviewed mask list | No, with a condition added |
| Q0.2 | **B** — security fixes first, then emergency-only; one cutover. Bake before baselining | No, with a condition added |
| Q0.3 | **A** — freeze every existing endpoint | No, with an exit condition |
| Q0.4 | **A** — add `platform`; maintenance and expenses to `pm` **provisionally** | Amended |
| Q0.5 | **A** — ignore mirrors, check stored fields and code; **plus** snapshot the mirror set | Amended |
| Q0.6 | **B unless proven otherwise** | **Yes — default flipped** |
| Q0.7 | **A** — a Person belongs to one Company. Fabricated emails are not carried into Person | No, hardened |
| Q0.8 | **A** — every live Unit gets a Mandate, marked as assumed where it is | No, with a marker added |
| Q0.9 | **B** — link only system-created owner-occupier profiles, on four conditions | Amended |
| Q0.10 | **A** — new Mandate on change of Owner. Assumed fees carry a **field**, not a note | **Yes — note becomes a field** |
| Q0.11 | **A** — with your classification, plus an explicit rule on the two emails | No, clarified |
| Q0.12 | **A** — platform staff only hold the module switches | No |

---

## 2. The answers

### Q0.1 — What the golden-master gate compares

**Decision: A in CI on every commit, B once at the cutover rehearsal.** Your recommendation,
accepted. Amend ADR-013 to say that "PDF bytes" means the data each PDF is drawn from.

Byte comparison of a browser-rendered PDF that stamps its own creation time is not achievable,
and chasing it would mean changing how PDFs are made — which is itself a change of behaviour.

Two conditions:

1. **The mask list is the gate's weak point, so it is governed.** Every masked field carries a
   one-line reason, the list lives in one file, and it is reviewed by the human **before the
   first baseline is taken**. If the list passes ten fields, stop and raise it — a gate with
   many holes is not a gate.
2. **Reproducing bugs is correct, and the bugs get written down.** Random invoice numbers,
   status computed from the current clock, unstable key generation and unstable row order are
   real defects. Create `docs/known-bugs-phase0.md`, list each one with the test that pins its
   current behaviour, and schedule them in Phase 1. A bug that is pinned and forgotten becomes
   a specification.

### Q0.2 — Hotfixes and the production cutover

**Decision: B, with one cutover.** Your recommendation, accepted — see §0.2 on urgency.

One amendment to the sequence: **deploy the security fixes and let them run for at least three
working days before the baseline is captured.** Do not baseline on the day of a deploy. If a
security fix has a follow-on problem, you want to find it against the old code, not have it
arrive inside the Phase 0 comparison.

After the baseline: emergency fixes only, each one deployed, merged straight into the Phase 0
branch, with the baseline recaptured before and after. Every such fix is logged with the date
and the reason, so the gate's history is auditable.

Phase 0 reaches production as a single cutover after the ADR-013 rehearsal. Commits stay
separately revertible; they deploy together.

### Q0.3 — Whether existing API responses are frozen

**Decision: A.** Freeze every existing endpoint — same shape, same values, same accepted input.
The server reads and writes the moved fields in their new homes and reassembles the old shape.

This is what mandate §2.4 requires, and it has a second benefit you named: with responses
frozen, identical JSON *is* the proof that no screen changed. The frontend diff for existing
screens is zero, which is the strongest possible evidence for the structure rule.

**Exit condition.** The reassembly layer is deliberate, temporary debt. It lives in **one named
place**, not scattered through the services, and it is labelled as a compatibility shim with a
comment pointing at this ADR. At the end of Phase 1, decide explicitly whether to migrate the
frontend onto the new shapes or keep the shim permanently. Write that decision down. An
unreviewed translation layer becomes permanent by accident and nobody remembers why.

### Q0.4 — Areas for the models no ADR places

**Decision: A, with one amendment.**

Add a seventh area, **`platform`**: the Company, its settings and branding, User, the audit log,
and the messaging machinery. Every area may read it; it reads nothing. The reasoning is clean:
**core is about the things being managed; platform is about who is managing and the machinery of
managing.** They have different reasons to change, so they are different areas. Putting Company
and User into core (option B) would stretch core past the mandate's list for no gain.

Two details to settle in the ADR:

- **The audit log references records in every module.** It must store type and id as opaque
  values — no foreign key, no declared link. Otherwise `platform` depends on every module and
  the "reads nothing" rule is broken on day one.
- **The unit-type catalogue goes to core**, without its Management Charge rate, which ADR-005
  already sends to `pm`. A unit's type is a physical fact; its charge rate is a rental concept.

**The amendment — maintenance and expenses are placed, not decided.** Put them in `pm`, because
that is where they link today and Phase 0 must not change behaviour. But record in the ADR that
this is **provisional**, with the real question written out:

> When Association Management needs work orders and building expenses in Phase 2, the choice
> will be to extract a shared work-order and expense core, or to build separate ones in `assoc`.
> That decision is deferred to Phase 2, to be made with Phase 2's evidence. Phase 0 places these
> in `pm` for continuity only and takes no position.

Do not let a continuity placement harden into an architectural decision nobody argued for. An
association's maintenance and an association's expenses belong to the association, not to the
rental line, and that will have to be faced.

### Q0.5 — Mirror link lists in the architecture test

**Decision: A, plus a hardening.** The test ignores mirror lists and checks stored link fields,
and it checks the code: core code may not use a mirror to load module records, and may not
import module code. Option B — rewriting hundreds of queries in the riskiest part of Phase 0 —
is exactly what Phase 0 exists to avoid.

**The hardening.** An exemption that is not bounded becomes a loophole that grows. So:
**snapshot the current set of core-side mirror lists into the test as a fixture, and fail the
build when a core model gains a mirror that is not in the snapshot.** Existing mirrors are
tolerated; new ones are a deliberate decision that has to be argued for. Removing one from the
snapshot is always allowed.

### Q0.6 — Whether existing collections are renamed with area prefixes

**Decision: B unless proven otherwise. This reverses your default.**

Your reasoning for A is sound and I am not disputing the benefit. I am disputing the risk
balance. Three things decide it:

1. **The rename enforces nothing.** The boundaries are enforced by the architecture test and the
   schema grants. The prefix is documentation written into the database — genuinely useful, but
   cosmetic against the purpose of Phase 0.
2. **It touches the one thing a cutover cannot easily undo.** Everything else in Phase 0 is code
   and additive schema. A collection rename is a mutation of the live database at the single
   riskiest moment of the project.
3. **The unknown is not yours to carry.** You asked whether anything outside the repo reads the
   database by collection name. Until someone answers that with certainty, the honest position
   is that nobody knows — and "nobody knows" should not default to the irreversible option.

**So: B for Phase 0.** Keep existing names, record each collection's area in the register the
architecture test reads, prefix only new collections.

**A becomes available as the first commit of Phase 1** — not Phase 0 — if, and only if, all
three hold: the human confirms nothing outside the repo reads collection names; the four
maintenance scripts are updated in the same commit; and a full restore-from-backup rehearsal
passes with the renames applied. In Phase 1 a rename is an ordinary change with a normal
rollback, instead of a passenger on a once-only cutover.

Two naming styles for a few months is a smaller cost than a half-renamed production database.

### Q0.7 — Whether a Person belongs to one Company

**Decision: A, hardened.** A Person belongs to one Company. The same human at two Companies is
two Persons. Email and phone carry no uniqueness rule on Person.

Option B is not a data-modelling choice, it is a privacy decision, and it is the wrong one: two
competing management companies would see the same person's record. In this market the same
landlord may well use two agents at once. Tenant isolation is the foundation the whole
entitlement design in Part 8 of the plan rests on, and nothing in Phase 0 is worth weakening it.
If a cross-company link is ever wanted, it is added later as an explicit, consented link between
two Persons — which is strictly more capable than merging them now.

**The hardening — do not carry fabricated emails into Person.** Your default copies every email
exactly. Change it: where an email matches a placeholder pattern, **Person.email is left empty**
and the address stays on the login for sign-in only. A made-up address sitting in the identity
record will one day be used to send something to a real person who does not own it. List every
such record in the migration log so they can be corrected.

This depends on management confirming the pattern — see §4.

**CONDITIONAL on §4.1 and §4.2.** If no pattern is identified, copy as-is and flag in the log.

### Q0.8 — Which Units get a Mandate

**Decision: A, with a marker.** Every Unit that has not been deleted gets an open Mandate, on
your terms: Representative Owner is the current Owner, or the Company where there is none; start
date is the earliest Ownership or Lease date, or the Unit's creation date; head office is
ignored; Units created during Phase 0 and at cutover get one automatically.

A is the only option that preserves behaviour. B would silently remove the ability to let any
Unit whose Owner was never entered, which is a behaviour change dressed as a data rule.

Your finding on head office is correct and ADR-007 should be amended: "head office" is a label
on a building, not a statement about ownership, and the demo company proves it — a residential
block with privately-owned flats carries the label.

**The marker.** Where the Representative Owner is the Company because no Owner was recorded, that
is an assumption, not a fact. Set **`origin: backfill_assumed`** on those Mandates. When the real
Owner is entered later, those records can be found and corrected in one query. Without the
marker, an assumption made in a migration becomes indistinguishable from a recorded fact within
a month.

**CONDITIONAL on §4.3**, which only changes how many records carry the marker, not the approach.

### Q0.9 — Owner-occupiers: one Person or two

**Decision: B, on four conditions — and your reading of ADR-003 is correct.**

ADR-003 bans *guessing* at duplicates. A tenant profile that **the system itself created** from
a specific Owner, in the same Company, carrying an "Owner-occupied profile for &lt;name&gt;" label, is
not a guess. It is a recorded fact that the schema failed to store as a link. Recovering it is
not merging; it is reading what is already there.

Link only when **all four** hold:

1. The profile was created by the system's own owner-occupier flow
2. Same Company
3. Same email
4. The owner-occupied label is present

Any one missing → two Persons, logged as a candidate pair for a later admin merge.

**One interaction you did not connect.** Condition 3 matches on email — and Q0.7 establishes that
some emails are fabricated. **If the email matches the placeholder pattern, do not link.** Log it
as a candidate instead. Matching two records on an address that staff invented is precisely the
guess ADR-003 forbids.

**On a login linked to several tenant profiles — I am changing your fallback.** Your option A
links the User to the most recently active profile. That is a guess at identity, and the Unit
History screen will later print a name next to it. **Leave the User unlinked, and log it.** A
login with no Person still signs in perfectly well in Phase 0, because nothing reads Person for
authentication yet. Resolve them in Phase 1 with a small admin screen that shows the candidates
and lets a human choose. An unlinked record is visibly incomplete; a wrongly linked one is
invisibly wrong.

### Q0.10 — What a change of Owner does to the Mandate

**Decision: A, with the note promoted to a field.**

A change of Owner ends the current Mandate and opens a new one, copying the fees across. The
backfill creates one closed Mandate per past ownership period plus the open one. This is the only
option consistent with "roles are effective-dated", and the only one that keeps a payout
traceable to the right Owner across a sale. ADR-007 already rejected the same loss of history for
fees; it should not be accepted here for ownership.

**The change I am making.** You propose that backfilled closed Mandates carry today's fees "with
a note saying so". A note in a migration log is not visible to anyone who later reads the record,
and these are financial terms attached to historical periods. Someone will eventually use them to
reconstruct what an Owner was owed in 2024 and be confidently wrong.

Put it in the data: **`fees_are_assumed: true`** on every backfilled closed Mandate, defaulting
to false. Then any report, statement or audit that touches historical fees can exclude or flag
them, and the uncertainty travels with the record instead of living in a file nobody opens.

### Q0.11 — Where a Person's details live after the backfill

**Decision: A, with your classification.** Move the identity details to Person using ADR-005's
sequence — copy, repoint readers and writers, prove the move, then drop the old fields in a
separate commit. B is two sources of truth, which is the specific failure the shared core exists
to prevent. C defers the thing Phase 0 is for.

Your classification is right as it stands:

- **To Person:** name, title, gender, email, phone, ID type and number, passport, nationality,
  birth date, photo
- **Stays on Tenant:** emergency contact, references, occupation, employer, notes
- **Login keeps:** its email and name, for sign-in

**One rule to state explicitly in the ADR**, or someone will "fix" it later: **`User.email` is a
sign-in identifier and `Person.email` is a contact address. They are allowed to differ, and
neither syncs to the other.** They answer different questions — who is logging in, and where do
we write to this person. Treating the difference as drift and reconciling them will break one or
the other.

### Q0.12 — Existing Companies' Entitlements, and who uses the switches

**Decision: A.** Every active Company gets a Property Management Entitlement dated from its
creation, whatever business type is recorded against it. In Phase 0, switching PM off reuses the
existing whole-company read-only lock; the full ADR-008 wind-down comes with Phase 1.

B would build new enforcement through every PM service during a phase whose defining constraint
is that behaviour does not change. Reusing the lock that already exists is both less risk and,
for the only-module case, behaviourally identical.

**On who flips the switches: platform staff only, and this is not a Phase 0 convenience — it is
the design.** Part 8 of the plan sets out four layers. Layer 1, *has this company bought the
module*, belongs to Sukaan. Layer 2, *may this user enter the module*, belongs to the company's
own administrator. A company administrator must never be able to grant their own company a
module it has not paid for. Build the console that way now; it does not get easier later.

**A commercial note, not an engineering one.** The Companies recorded as "Real Estate" or
"Developer" that are all using Property Management today are the first prospect list for the
Real Estate module. Worth a separate report for the human rather than discarding the field.

---

## 3. The six held back — three are pulled forward

| # | Item | Decision |
|---|---|---|
| 13 | Unit's Building optional | **Pull into Phase 0** |
| 14 | Address as its own core record | **Pull into Phase 0** |
| 15 | Soft-deleted records in the backfills | **Pull into Phase 0** |
| 16 | Company admins' implicit Role Assignments | Phase 1, as you proposed |
| 17 | Unit Event types in the backfill | Builder's call, with a rule below |
| 18 | Commit order | Accepted, with one change |

**13 — make Building optional now.** Plots in Phase 3 have no building. Relaxing a required field
is backward-compatible and costs nothing while no record uses the relaxation: the schema permits
null, no data is null, no code path changes. Doing it in Phase 3 means a migration on a far
larger collection at a far worse moment. Leave the unit-kind question (apartment, shop, plot) to
Phase 3 — only the Building requirement moves now.

**14 — Address becomes its own core record.** Mandate §6 lists Address among the things moving to
core, so this is already decided rather than open. It also earns its keep immediately: a Building
and all its Units share one address today, stored repeatedly.

**15 — include soft-deleted Ownerships, Tenants and Leases in the backfills,** carrying their
deleted flag across. If they are skipped, restoring a record from the recycle bin produces a
Tenant with no Person — a live defect introduced by an omission in a migration. The recycle bin
is an existing feature and must keep working.

**17 — the rule.** Write the minimum set of Unit Events needed to reconstruct the existing Unit
History screen exactly, and no more. Phase 0 is not the place to enrich history; a richer event
set that nothing reads is unverifiable.

**18 — move the architecture test earlier.** Your order is: harness → new collections → backfills
→ repointing → field drops → architecture test → console → rename.

Put the architecture test **immediately after new collections**, before any backfill or
repointing. It is a guard rail, not a certificate. Running it at the end tells you whether you
broke the rule; running it from the start stops you breaking it, across every commit in between —
which is the riskiest stretch of the whole phase.

With Q0.6 answered as B, the rename leaves Phase 0 entirely. Revised order:

> harness → new collections → **architecture test** → backfills → repointing → field drops →
> console

---

## 4. Facts needed from management

These four are the only things in this round that a human must supply. Each has a default so
nothing stops.

| # | Question | Needed for | If unanswered |
|---|---|---|---|
| 4.1 | Does any real Owner or Tenant deal with more than one client Company on Sukaan today? | Q0.7 | Assume no. Decision A stands either way; this only tells us how many people are affected. |
| 4.2 | Do some Owner logins have made-up emails, and is there a recognisable pattern — a shared domain, or a phone number used as an address? | Q0.7, Q0.9 | Copy emails as-is into Person and flag none. Both decisions stand; the hardening simply does not fire. |
| 4.3 | Are Units with no Owner recorded genuinely the Company's own, or were their Owners never entered? | Q0.8 | Treat as never entered. Every such Mandate carries `origin: backfill_assumed`. |
| 4.4 | Does anything outside this repository read the database by collection name — reporting, BI, backup or restore scripts? | Q0.6 | Assume yes. Decision B stands and the rename waits for Phase 1. |

4.4 is the only one that would change a decision rather than a detail.

---

## 5. What to do with this file

1. Record each answer as an ADR in `docs/decisions/`, naming the question it answers.
2. Amend ADR-007 (head office is a label, not ownership) and ADR-013 ("PDF bytes" means the data
   the PDF is drawn from).
3. Put §0.2 in front of the human now, separately, before any Phase 0 work begins.
4. Place the five specification PDFs in `docs/spec/`.
5. Proceed. Nothing in Phase 0 is blocked by §4.
