# Un-record: the list, for your ruling

Phase 2, item one. *"Report before building, as its own item: the full list of record types a
person can create today, each marked correctable, withdrawable or neither. I will rule on the list,
not on a description of it."* Surveyed from the code on 15 November 2026 — every POST and PUT under
`src/routes/**`, every DELETE route, every `isDeleted` field, every reversal, every required
reason. **Nothing was built.**

## How to read it

- **Correctable** — a correcting record stands beside the original and both stay visible. The books
  already do this (`syncJournalEntry` reverses on the original's own date and posts again). This is
  the pattern you told me to follow rather than invent a second one.
- **Withdrawable** — a status marks it void and it stays on the screen: CANCELLED, VOIDED,
  WITHDRAWN, TERMINATED, soft-deleted-but-listed.
- **Neither** — nothing can be done to it by anybody through any route.

Each row says what is true **today**, and then what I would propose. **The proposal is mine; the
ruling is yours.**

---

## 1. Your three, first

### A photograph — **neither**, and it holds a login hostage

There is **no delete route for a document, a building image, a unit image, a gallery item, a
tenant's paper or a lease paper. Not for anyone.** `Document.isDeleted` exists and **nothing in the
system ever sets it**. The only removal is the whole-company purge script.

And it reaches further than the photograph: **any login that has ever uploaded one can never be
removed**, because the platform delete refuses while a document row exists — and that refusal
answers **500**, not a readable sentence. The same is true of a company.

*Proposed: deletable, because a photograph uploaded by mistake is exactly your "nothing has ever
depended on the record" case — with the reason required, and with the two 500s turned into
refusals a person can read.*

### A unit history entry — **neither**, except one kind

`UnitEvent` is written as a side effect inside the transaction of the thing it describes, and the
schema says it plainly: *"nothing deletes it"*. There is no update, delete or soft-delete anywhere.

**One correction path exists and it is excellent** — `recordUnitRoleCorrection` carries who, when,
from what, to what and why, exactly as you ruled on 13 November. **But exactly one route reaches
it**: changing the start date of a building's Property Management period. Nothing can correct an
ownership event, a lease event, a role attached or detached, a title event or a double-sale event.

*Proposed: correctable, by extending the correction row that already exists to the other event
kinds — not by deleting anything, ever.*

### A person — **neither**

`POST /admin/persons` creates one. There is **no PUT, no PATCH, no DELETE**. A Person created and
never attached to anything — your own example — has no removal path and no edit path at all. The
helper written for it, `setPersonDeleted`, has **zero callers**: it is dead code.

A Person only disappears as a side effect of deleting its Tenant. For an owner it deliberately does
not, on your own R10-B4(a) ruling: *"A Person is never deleted by a login deletion."*

*Proposed: a standalone Person with nothing attached — deletable with a reason. A Person named in
any history event, reservation, deal or title — withdrawable only, never deleted, because the
history names them.*

---

## 2. Money that can already be corrected — the pattern to copy

Sixteen money paths already take a required free-text reason and leave a correcting record. **This
is the shape; it does not need designing, only extending.**

| Record | Today |
|---|---|
| a rent payment | correctable (reason required), withdrawable, soft-deletable |
| a rent bill (invoice) | correctable, withdrawable (CANCELLED); **delete is refused, by name** |
| a bill the company paid (expense) | correctable (reason required), withdrawable |
| a bill to an owner, and its payment | correctable (reason required), withdrawable |
| a supplier's bill, and its payment | correctable (reason required), withdrawable |
| a bulk water/power bill, and its payment | correctable, withdrawable |
| a hand-written book entry | correctable by reversal (reason required) |
| a levy payment | correctable (reason required), withdrawable |
| a transfer between accounts | correctable (undo), withdrawable |
| a shop sale | correctable (reason required), withdrawable (VOIDED) |
| a salary advance | correctable, withdrawable |
| a tenancy agreement | correctable (termination, reason required), withdrawable |

**One hole in this block:** a shop sale that "touched nothing" is **soft-deleted directly, skipping
both the void and the reason**.

---

## 3. Money that cannot be undone at all — the block I would rule on first

Every one of these writes a journal entry. Every one is **neither**: no correction, no
cancellation, no delete, by anybody.

| Record | What it is | What it writes |
|---|---|---|
| **an owner top-up** | money an owner put in | owner ledger credit + a cash movement + a journal entry |
| **an owner payout** | money paid out to an owner | the same, outbound |
| **a tenant's shop-account payment** | a tenant settling a shop debt | a journal entry |
| **a supply used** | stock consumed on a job | a journal entry |
| **stock written off** | an adjustment | a journal entry |
| **stock received** | a stock-in | a journal entry (only its *cost* can be corrected) |
| **one unit's levy**, and **the levy run** | an association charge | a journal entry in the association's book |
| **a payslip** | what a person was paid | — |

**An owner top-up typed for the wrong owner, or twice, cannot be undone today by anyone.** That is
the sharpest case on this page, and it is money that has physically moved.

*Proposed: all correctable, by the reversal pattern in section 2 — reason required, original
stays, correcting record beside it.*

---

## 4. History that cannot be corrected

| Record | Today |
|---|---|
| one owner in a chain of title | neither |
| a piece of title evidence | neither (and its file is a Document, also unremovable) |
| a deal paper | neither |
| a message sent to someone (e-mail, SMS, batch) | neither |
| a unit excluded from a levy | neither |
| a reservation | withdrawable (refunded/forfeited) — **but no reason is captured** |
| a levy run | neither |

*Proposed: correctable where it is a claim about the world (a title link, an exclusion);
withdrawable where it is a record of an act (a message was sent — it cannot be unsent, so it can
only be marked as sent in error). A message must never be deletable.*

---

## 5. Records that can be deleted today with no reason recorded

Thirty-odd routes soft-delete a building, a unit, a unit type, a facility, a repair request, an
ownership, a tenant, an owner, a staff login, a named occupant, a rent period, a service bill, an
account, a payment method, a supplier's catalogue entries, a supply, a shop product, a staff
member, a job title, an allowance, a deduction, a salary structure, a payroll run. Each records
**who and when** in the audit log.

**None of them records why, and none of them can**: the audit log has **no reason column at all**.

*Proposed: a required reason on every removal, which needs one new field — see section 7.*

Two are **hard** deletes, where the row goes for ever: **one person's pay line**, and an **e-mail
template**. An expense is hard-deleted too, but only while it is outside the books.

---

## 6. Against your rule "nothing is removable in bulk"

Two cascades exist today:

- **deleting a tenancy agreement** soft-deletes its named occupants and its rent periods in one
  sweep;
- **cancelling a levy payment** cascades across its allocations.

Both are defensible — they are the parts of one record, not many records — but they are bulk by the
letter of your rule, so you should decide rather than discover.

---

## 7. The two things your rules need before any of this is built

1. **There is nowhere to put a "why".** Your rule is *every removal leaves who, when, and why, and
   the why is a required sentence*. The audit log has no reason field. Sixteen money paths carry
   their own reason columns; every other removal in the system has nowhere to record one. **That is
   one schema field and one plumbing pass**, and it must land before the first "required reason"
   screen, or the sentence has nowhere to go.
2. **Two refusals answer 500** — the login that uploaded a document, and the company that has one.
   A refusal is an answer; these read as crashes. They are on Phase 4's list too.

---

## 8. What I would ask you to rule, in four lines

1. **Section 3** — correctable by reversal, reason required? (The owner top-up is the urgent one.)
2. **A photograph** — deletable with a reason when nothing points at it, withdrawable otherwise?
3. **A unit history entry** — extend the correction row you already have to every event kind?
4. **The reason field** — one new audit field, required on every removal, before any of the above?

Nothing is built, and nothing will be, until you have ruled on these four.
