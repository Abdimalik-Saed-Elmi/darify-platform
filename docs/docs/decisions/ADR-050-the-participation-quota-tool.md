# ADR-050 — The Participation Quota tool: three bases, an integer snapshot, and one open rule

**Date:** 2026-11-18
**Status:** accepted, the remainder rule included. **The owner ruled on 18 November 2026 at 20:15:
largest-remainder, with the tie-break named** — see "The rule, as ruled" below. Built as stage one; not landed at the
time of writing.
**Answers:** the owner's ruling of 18 November 2026, 14:00 §4 and 15:25 §4.
**Amends:** `CONTEXT.md`'s **Participation Quota** entry and **ADR-042**'s description of it — both
still say "by floor area, by **title-deed area** or by a fixed share value", and none of that is what
exists. See "What the old wording got wrong".

---

## The principle, in his words

> **Never ask a person for a percentage. Ask for the thing the percentage is computed from.**

Before this, a person was asked for a percentage per Unit and told to make them total 10000. *"Nobody
can estimate that, so it is done by hand and it fights back."*

## The three bases

| Basis | The number the person gives | Where it comes from |
|---|---|---|
| **AREA** | nothing — the Unit's recorded size | `Unit.sizeSqm`, or `sizeSqft` converted to square metres |
| **EQUAL** | nothing | every Unit weighs the same |
| **VALUE** | the Unit's worth, typed | typed per Unit, snapshotted; **no field is added to `Unit`** |

**AREA refuses by name** when a Unit on the schedule has no recorded size, and a negative recorded
size is refused as wrong rather than falling through to the other measure. A silent zero would hand
that owner a free ride paid for by his neighbours. **VALUE refuses** a missing, zero or negative
figure.

**There is no title-deed-area basis**, and "equal shares" — which is in neither of the two documents
this ADR amends — is one of the three.

## The computation

Integer **thousandths** throughout: each figure is scaled by 1000 and rounded, then apportioned by
**BigInt floor division**, so no float enters the arithmetic. Every Unit takes the floor of its exact
share and the leftover is assigned once. **The sum is always exactly 10000** — an independent reviewer
wrote thirteen adversarial cases against it, including 10,001 equal Units where every floor is zero,
and could not break it.

A share that rounds to **0 basis points** (one square metre beside 20,001) **cannot be saved by any
door**. Whether a Unit may legitimately hold no share is a separate open question: the request schema
once said zero was allowed while the service refused it, the service won, and the contradiction is
recorded rather than settled.

## The snapshot: `ParticipationQuota.basisInputThousandths`

A `BigInt?` holding the integer the apportionment actually divided by. Three decisions in one field:

- **Snapshotted, not re-read.** A Unit's area may be corrected later and a saved schedule must not
  move with it — the same rule that snapshots the basis onto a levy.
- **Integer, not `Float`.** It was a `Float` for three hours. ADR-010 says no new money field in
  `assoc`, `sales` or `books` is a `Float`, and on the VALUE basis this holds the figure a person
  typed for a Unit's worth, which is money. No figure was ever wrong — the arithmetic was already
  integer — but the stored snapshot is what a future audit re-derives from, and it would have cost a
  migration once rows existed.
- **`BigInt`, not `Int`, and the reason is the client's currency.** A Prisma `Int` on MongoDB is
  32-bit, which capped a Unit's VALUE at **2,147,483.647**. Survivable in dollars and useless in
  Somali shillings, where a hundred-thousand-dollar flat is about **57,000,000** — so the basis the
  owner asked for would have refused the buildings it was built for.

It is returned to a screen as a plain `Number`, through one helper that **throws rather than rounds**
if a stored value ever exceeds a safe integer. An input above 1e12 is refused by name, which is a
claim about the arithmetic staying exact, not about the column's width.

`basis` records which of the three was used. **Null on every row written before the tool existed**,
which reads as "entered by hand" and is the honest answer for them.

## One balanced save, and the computation is never a bypass

Quotas are written as a whole schedule covering every attached Unit, with one `effectiveFrom` — a
change writes a new version and closes the old rows, which was already true before this work. The
computed schedule still goes through `quotaScheduleFailures` **and** the existing post-write re-read
that re-proves the sum. The convenience of being asked for areas instead of percentages does not buy
a way past the rule, and a planted bypass reddens four tests.

**The preview writes nothing**, and runs the save's own refusals so that a screen cannot show figures
the save would reject — including another company's Unit, a soft-deleted Unit, and a Unit on another
Property.

## The rule, as ruled: who takes the rounding remainder

**This is a money rule — it permanently sets one owner's share — and it is with the owner.** Nothing
is landed on it.

His words were *"The remainder goes **somewhere** — the largest unit, or the first — and the screen
says which. Never silently: the owner who gets it is a person."* Built faithfully: the whole leftover
goes to the largest Unit, first among ties, ordered numerically by unit number then by id, with the
holder deterministic through all four doors.

**What the words did not anticipate is the size of the leftover.** It is up to (units − 1) points:

| Equal units | Each gets | Left over | The holder gets | He pays |
|---|---|---|---|---|
| 3 | 3333 | 1 | 3334 | 0.03% more |
| 7 | 1428 | 4 | 1432 | 0.3% more |
| **70** | **142** | **60** | **202** | **42% more** |

Verified independently twice. On a 100,000 annual budget that holder pays about **600 a year** more
than an identical neighbour, every year, for the life of the schedule.

**Option A, built first and now gone:** one holder took the whole leftover, `tookRemainder` true on
exactly one row, a post-write check refusing more than one.

**Option B, recommended and RULED:** largest-remainder — the leftover handed out one point at a time
to the largest fractional parts. The worst unfairness is **one basis point**. `tookRemainder` now means
"took one of the leftover points"; several rows carry it, exactly as many as there were points, and the
screen names all of them. His *"the screen says which"* survived, and now says which **units**.

**THE OWNER RULED AGAINST HIS OWN EARLIER WORDING AND ASKED FOR THE REASON TO BE RECORDED HERE**, not
only in a note:

> *"I wrote 'three equal units give 3333 x 3 = 9999, the remainder goes somewhere' — and I legislated
> from the only case I had pictured. Seventy flats is not an exotic association; it is a normal
> building in Mogadishu. **A man paying 42% more levy than his neighbour because he was first in a
> list is not a rounding detail, it is a bill he would be right to refuse.**"*

**And he added the part that bites later: the tie-break must be deterministic and named.** Equal
fractional parts are the *common* case in an equal-share building — seventy units with identical
fractions and sixty points to hand out — so the order is **unit number, ascending**, stated in the
response and on the screen. His reason: *"a figure that moves between two identical saves is a figure
nobody can defend in front of an owner."* The rule code is
`LARGEST_REMAINDER_TIES_BY_UNIT_NUMBER_ASCENDING`, and the preview returns `remainder.units` — every
Unit that took a point — in that order, with a sentence naming the rule.

**The precedent inside this system argues for B, and the closest one answers the follow-up question
before it is asked.** `src/areas/core/ownership-shares.ts` apportions a **standing** share - the
split of a jointly owned Unit - *"by largest remainder with ties to a RECORDED designated holder"*,
which is Option B exactly. And its own header says why such a share must **not** also rotate:

> *"a standing share is a fact of record ... It never rotates: a rotating share would be an ownership
> percentage that changes with no transaction behind it."*

It draws the distinction explicitly against `src/utils/apportion.ts`, which **does** rotate, because a
levy run is a **periodic** apportionment rather than a standing fact.

A Participation Quota is a standing fact. So the only question that ever needed the owner was **spread
or single holder** — *"rotate as well?"* was already answered no by the system's own reasoning, and an
earlier draft of this ADR cited only the rotating precedent, which invited two questions where one was
open. (A reviewer caught that.) The implementation now calls
`standingSharesWithDesignatedHolder` itself rather than restating its arithmetic.

**It is not silent either way.** The preview returns the holder, the points, the percentage, the rule
code and a sentence. One caveat for whoever reads it: the sentence sizes the remainder **against the
whole** ("0.6%"), never against the holder's own share ("42% more than his neighbour"). The API
returns the materials for that sentence and never says it.

## Taken on the recommendation: "unit number ascending" means one thing

**The tie-break's comparator is unified on `compareUnitNumbers(a, b) || id ascending`.** The owner named
the tie-break - *"order by unit number, ascending, and say so in the response and on the screen"* - and
a review found the phrase meant **three** different things in this system:

| where | comparator |
|---|---|
| the tie-break, `association.service.ts:166` | `String(n).localeCompare(…, "en", { numeric: true })` then id |
| the read side that carries `tookRemainder` to the screen, `:583` | the same, but locale **`undefined`** and **no id fallback** |
| the house order on 30+ screens, `src/utils/unit-order.ts` | `compareUnitNumbers` - letter-prefixed numbers **before** digit-prefixed, no id fallback |

**The decision, and why it is safe.** The two comparators disagree on exactly two classes of input:
letter-prefixed numbers (`G01` before `101`) and case-folding (`a1` vs `A1`). Over **193,600 ordered
pairs of all-numeric unit numbers there were zero disagreements**, so in a normal building **no owner's
figure moves**. `compareUnitNumbers` is the order a person actually sees, so it is the one the stated
rule must mean. The read-side sort's `locale: undefined` was a defect on its own account - a
host-dependent order on the path that shows a person his own levy.

**Two constraints the unification must respect, and the second is not a loose end.**

1. **`compareUnitNumbers` has no id tie-break** - `compareUnitNumbers("5", "5") === 0`. Substituting it
   naively would **delete** the determinism the ruling asks for in the two-Buildings-one-number case, so
   the rule is `compareUnitNumbers(a, b) || idAscending`, never `compareUnitNumbers` alone.
2. **The screen's canonical order groups by Building first; the tie-break is flat.** So in a
   multi-Building association the comparator now agrees while the rendered order still interleaves.
   **That is the ruling, not an oversight** - his words were "unit number, ascending", not "Building
   then unit number" - and it is written down here rather than quietly closed, because the next person
   to notice it will otherwise read it as a bug.

## What the old float divisor could and could not do

Recorded because the two halves are both true and only one is obvious. `ownership-shares.ts` summed the
parts as a **float** before dividing, which above 2^53 gave a silently wrong divisor - and never threw,
because a float sum of integers stays integer-valued even when rounded, so `BigInt()` accepted it.

**It never produced a wrong bill.** The function floors with its divisor and then distributes
`10000 - sum(floors)`, so **the schedule always still summed to exactly 10000**, and across 200,000
random constructions the basis-point figures never differed. What went wrong was **who was named**: a
Unit holding an exact share was marked as having taken a leftover point that nobody dropped. A false
audit record, not a false figure.

**And under the count check this ADR describes, that same state is now a save that is refused outright**
- six rows marked against a recomputed leftover of five. So the defect went from invisible to impossible
rather than from wrong to right.

**The reach was wider than the quota tool.** `parts` has no upper bound anywhere -
`UnitHandoverValidation.ts` is `z.number().int().positive().optional()` with no `.max` - so the inexact
sum was reachable through the handover door as well. The guarantee rests on the arithmetic of the 2^53
boundary, **not** on parts being small, and that distinction is load-bearing the day a third caller
appears.

## One residue in a developer database, owed nothing

A dev database that ran the three hours when the column was `basisInput Float?` keeps rows with
`basis` set and `basisInputThousandths` absent - a row that says "AREA" with no figure behind it.
**Nothing has landed, so no migration is owed**; it is recorded here only so that nobody meeting such
a row later takes it for a defect in the shipped code.

## Stage two, deliberately not built

**Effective-dating a quota change against levies already raised.** Levies already raised are safe
today — a levy run reads the quotas in force on the period's first day and snapshots the basis points,
the owner weight and the amounts onto each levy, and an interrupted run resumes from the stored plan,
so nothing re-apportions history. What is missing is the **forward** half: nothing stops a new schedule
taking effect on a past day inside a period already levied, which leaves the as-of view disagreeing
with what the levies carry.

## What the old wording got wrong

`CONTEXT.md` and ADR-042 both describe a Participation Quota as set *"by floor area, by title-deed
area or by a fixed share value"*. Reserved before anything was built, and now wrong in two ways:
**there is no title-deed-area basis**, and **equal shares** — one of the three — appears in neither.
Both are amended to point here.
