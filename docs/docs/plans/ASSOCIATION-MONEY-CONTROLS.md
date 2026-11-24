# The four controls over Association money

**Status:** control 1 built 16 November 2026. Control 4 built. **Controls 2 and 3 deferred by the
owner on 16 November 2026, 20:30**, with their numbers recorded below and the design kept.
**Until control 2 exists, no money moves between an Association and the Company at all.**

> "Controls 2 (51h) and 3 (28h): not now. Seventy-nine hours for a door that stays shut either way.
> Record the numbers and keep your description of the approval record in the plan... **That is the
> right shape, and when an association client asks for a management fee, we build it rather than
> invent it that week.**"

This file exists for that last sentence. It is the answer to a request that has not been made yet.

---

## Why these controls and not a database rule

An association's money is not the company's. It belongs to the owners collectively; the company only
holds it. Neither an index nor a build-time test can block a payment, so ADR-045 replaced "enforced
in the database" with four controls, each catching what the one before it can miss (§3.8.1).

## Where each one stands

| | control | state |
|---|---|---|
| 1 | **One writer** for the association's money, enforced by the architecture test | **built 16 November 2026** |
| 2 | The **invariant inside the posting transaction**: a movement out of the Association is matched to an approved authority | **not built — 51 hours** |
| 3 | An **out-of-band re-check** that alarms and shares no code with (2) | **not built — 28 hours** |
| 4 | The **three-way reconciliation**: bank = fund − arrears + owner credit | built (§3.8.2) |

Both estimates are **estimated, not counted**, and control 3 **cannot start until the approval
record of control 2 exists** — there is nothing for it to re-check otherwise.

### Control 1, and the eleven days it did not exist

§3.8.1 claimed control 1 was built from 6 November. It was not. What existed was one writer for
`AssocUnit` and `ParticipationQuota` — the association's **roles and quotas** — and a money-writer
register whose eight models were every one of them Property Management's. **A new writer of
association money was caught by nothing.** The specification said the control was there, so for
eleven days nobody looked.

It is built now: `ASSOC_MONEY_WRITERS` in `src/architecture/money-writers.ts`. A create of `Levy`,
`LevyAllocation`, `LevyPayment` or `LevyRun` outside the association's two money-writing services
fails the build by name, and each of the four sites is on `KNOWN_MONEY_WRITERS` with a written basis
that says what does **not** stand over it. Five planted failures; proved both ways.

**Control 1 is preventive but narrow.** It stops a *new* writer. It says nothing about whether a
payment that writer makes is authorised — that is control 2, and it is the one that is missing.

### Why control 2 was never built

**There is nothing for a payment to be matched against.** Control 2 checks, inside the posting
transaction, that money leaving the association answers to an approved authority to pay. No record of
such an authority exists in the system, and no shape we have fits one. The invariant is cheap; the
record it reads is the work.

---

## The approval record — the shape to build, not to invent that week

This is the content of this file. Someone building control 2 in six months should need nothing else
from here.

**What it is.** An **append-only authority to pay one named payee, up to a ceiling, over stated
dates**, recorded by one person and confirmed by a different one, drawn down by every outflow.

**Fields.**

| field | meaning | may it change? |
|---|---|---|
| association | whose money this authority spends | **never** |
| kind | **fee line**, **reimbursement**, or **resolution** | **never** |
| payee | **one** named party. Not a category, not "the committee", not a list | **never** |
| ceiling | the most that may be paid under it in total, in minor units | **never** — a bigger ceiling is a new authority |
| from / to | the dates between which it may be drawn | **never** |
| recorded by | the person who entered it | **never** |
| confirmed by | a **different** person, who approved it | set once, never changed |
| committee member who signed | the named human on the association's side | **never** |
| reason | why, in a sentence a person can check | **never** |
| drawn | the total paid against it so far | **only upward**, and only by a posting |
| state | open / exhausted / withdrawn | open → exhausted (automatic), open → withdrawn (a decision, with a reason and a name) |

**Append-only** means: nothing above is edited. A mistake is **withdrawn** and replaced, and both
records stay readable. The system can always answer "who authorised this, and who confirmed it".

**Two people, always.** The person who records an authority may not be the person who confirms it.
An authority confirmed by its own author is refused — that is the whole of its value, and the one
rule most likely to be argued away for convenience.

**"Drawn down by every outflow"**, in practice:

- every payment out of the association names exactly one authority;
- inside the **same transaction** as the posting, `drawn + amount <= ceiling`, or the whole posting
  rolls back. Not a check before, not a check after: inside;
- `drawn` never decreases. A refund or reversal is its own movement, and does **not** restore room
  under the ceiling — otherwise the ceiling can be recycled;
- the authority can never go below zero remaining, and `exhausted` is reached, never passed;
- a payment dated outside from/to is refused even if there is room;
- an authority that is `withdrawn` authorises nothing from that moment, and the payments already made
  under it stand.

**What control 3 then does.** Independently, sharing no code with the invariant: re-read every
association outflow in a period, re-add the draws, and alarm on any payment with no authority, any
authority over its ceiling, any authority confirmed by its own author, and any total that disagrees
with the stored `drawn`. It must be able to find a violation that control 2 would have let through —
if it cannot, it is the same check twice.

---

## Until then

**The door is shut.** No money moves between an Association and the Company: no management fee, no
commission, no transfer. §3.3.3 is part of this — it must not be worked around with two unrelated
entries. The owner's instruction to the business of the same evening stands with it: **until Property
Management can be switched off, we do not sell an association-only company.**

**The trigger to build.** When an association client asks for a management fee. Then this gets built
from the shape above, reviewed by someone who did not write it, rather than invented in the week the
client is waiting.

---

*Sources: ADR-045; §3.8.1, §3.8.2, §3.3.3; P2-2 in `PHASE-2-prerequisites.md`;
`docs/briefs/b23/assoc-money-controls-2-and-3-measured.md`; the owner's rulings of
16 November 2026, 18:45 (measure 2 and 3) and 20:30 (build control 1, defer 2 and 3, keep the shape).*
