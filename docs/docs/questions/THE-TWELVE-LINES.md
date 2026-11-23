# The twelve lines — brought to you, not fixed

**24 November 2026.** Your escalation of 00:35 §2: *"if the fourth review finds another defect in
those same twelve lines, **stop and bring me the twelve lines themselves.** Three rounds of real
defects in one place is no longer a code-quality problem — it is the design asking a question nobody
has put to me. I will read the lines and rule the shape, rather than you fixing a fourth symptom."*

**The fourth review found two more. I have stopped. Nothing is fixed, nothing is landed, and AA stays
on its own branch.** I verified both findings myself against the source before accepting them.

---

## The lines, as they stand (`src/areas/pm/unit-handover.ts:198-225`)

```ts
  const INHERITABLE_STATUSES = ["ACTIVE", "PENDING", "RENEWED"] as const;

  const zeroRentInherited = (
    await db.lease.findMany({
      where: {
        companyId,
        unitId,
        isDeleted: false,
        rentAmount: { lte: MONEY_EPSILON },
        status: { in: [...INHERITABLE_STATUSES] },
      },
      select: { id: true, startDate: true, endDate: true, moveOutDate: true, terminatedAt: true, rentAmount: true },
    })
  )
    .filter((l) => {
      // pm's own rule for a lease's last day, plus the early-termination date. The earliest wins:
      // a tenant who has moved out has stopped, whatever the contract end still says.
      const lastDay = l.moveOutDate ?? l.endDate ?? null;
      const closers = [lastDay, l.terminatedAt].filter((d): d is Date => !!d).map((d) => businessDay(d, tz));
      return closers.length === 0 || closers.sort()[0]! >= transferDay;
    })
```

They answer one question: **is this unit carrying a lease the buyer will inherit at zero rent?**

---

## The four rounds, in one table

| round | what the filter said | what was wrong |
|---|---|---|
| 1 | `notIn ["PENDING","CANCELLED"]` | refused sales on leases already terminated; and missed its own harm, because PENDING is the schema default |
| 2 | `notIn ["CANCELLED","RENEWED"]` + dates | RENEWED means *still running* here, so one dropdown evaded it; EXPIRED with no date still refused the sale |
| 3 | `in ["ACTIVE","PENDING","RENEWED"]` + earliest closing date | **a `moveOutDate` on a RUNNING lease now lets it through**; and an ended status with a *future* date never reaches the date test |
| 4 | — | not attempted. This page instead |

---

## Why I think it is the design and not my carelessness

**pm has two different "last day" rules, and I used the wrong one — in a money path.**
`src/services/lease.service.ts:77-91` says so in as many words:

> *"no end date: open-ended (null), **WHATEVER the move-out date says** … otherwise **the later** of
> the end date and the move-out date. … **This is NOT `leaseLastDay`** (`moveOutDate ?? endDate`),
> which is the **reservation hold's** reading of the days a tenant is in the Unit."*

My comment calls `leaseLastDay` *"pm's own rule"*. It is pm's — it is just the **hold's** rule, not
the **money** rule, and the money rule takes **the later** where I took **the earliest**.

**And pm already answers this exact question, 500 lines away in the same file's area**
(`src/areas/pm/building-attachment.service.ts:756-759`):

```ts
const over = l.status === "TERMINATED" || l.status === "EXPIRED";
const ended = l.moveOutDate ?? l.terminatedAt ?? null;
const last = l.endDate ? (l.moveOutDate && l.moveOutDate > l.endDate ? l.moveOutDate : l.endDate) : over ? ended : null;
```

A date closes an open-ended lease **only if the status says it is over**. My filter inverts both
halves: it lets a date close a running lease, and it lets a status close a lease whose dates say it
has not stopped.

**Worst of all, this same mistake was already found and fixed in a money path in this repository**
(`src/services/financial/pm-books-adapter.ts:683-697`):

> *"A LEASE THAT HAS ACTUALLY ENDED, not merely one with a number in a field. … both deduction fields
> and `moveOutDate` are **writable through the ordinary Lease edit on an ACTIVE Lease, so a tenant who
> had not moved out was listed and posted: a settlement that never happened.** … **The Lease having
> ENDED is the event. The DATE is a separate question.**"*

I walked into a lesson this codebase had already written down, because I took review 3's
recommendation without testing its premise. Review 3 said *"a tenant who had moved out still blocked
the sale"* — but on this codebase's terms a `moveOutDate` **does not end a lease**;
`processLeaseTermination` does, setting the status and the end date together.

---

## The question I think the design is actually asking

**Four readings of "this lease is over" coexist in pm, and nothing makes them agree:**

| reading | where | what it means |
|---|---|---|
| `leaseBilledLastDay` | `lease.service.ts:91` | the later of end and move-out; null means for ever — **the money rule** |
| `leaseLastDay` | `reservation-rules.ts:185` | `moveOutDate ?? endDate` — **the hold's** rule |
| `ENDED_LEASE_STATUSES` | `lease.service.ts:717` | TERMINATED, CANCELLED, EXPIRED — **the status** rule |
| `status === "ACTIVE"` | `occupancy.ts:45`, `lease.service.ts:226`, `building-attachment.service.ts:270` | **occupancy, double-let and letting** all read ACTIVE only |

That last row is the part I cannot fix inside twelve lines. My filter now treats **RENEWED** as
running — and the reviewer checked: with a RENEWED lease, occupancy reports **VACANT**,
`countActiveLeasesOnUnit` would permit a **second** active lease on the same unit, and
`openLettingsOfUnits` would let the unit lose its PM role *"so its rent and Service Fee would go on
while everything else stopped"*. So either my filter is too wide, **or those five are live defects**.
A fifth patch to these twelve lines picks one of those silently. That is your call, not mine.

**What I would ask you to rule:** is there **one** named answer to "has this lease ended?" that pm
uses everywhere — and if so, is it the money rule (`leaseBilledLastDay` + an `over` status, as
`building-attachment.service.ts` already does), with `occupancy.ts` and the double-let check brought
to it? Or is RENEWED genuinely not a running lease, in which case the dropdown evasion needs closing
somewhere other than here?

---

## What else the fourth review found in these lines, so you have all of it

- **A comment claims the buyer is told the rent.** It is not: `readTenancyDisclosure` carries no
  `rentAmount` in this tree. ADR-012 is amended (`adc518f`) and the **code half is not written** —
  that is honest work outstanding, but the sentence asserting it is done is a false claim, and it is
  the **fourth** instance of that fault, inside the commit that fixed three.
- **`INHERITABLE_STATUSES` is a hand-written copy** of the complement of the existing
  `ENDED_LEASE_STATUSES`. Two lists that must agree, in two files, with no link and no test.
- **A comment above the five refusals says "the four above are about money already in the books"** —
  but `unbilledBeforeTransfer` is by definition money *not* invoiced. Same family as the "LAST of the
  refusals" comment round 3 caught.
- **The suite's weight is four assertions, not eleven**: seven of the eleven cases would still pass
  if the filter returned nothing at all. They are legitimate controls; they are not proof.

## What is NOT in doubt

The reviewer checked and confirmed clean: the refusal is genuinely last of five and its ordering
comment is now true; the status set is the exact complement of `ENDED_LEASE_STATUSES` and no status is
wrongly *included*; the `>= transferDay` boundary agrees with all four siblings; a lease starting
after the transfer correctly blocks; no case passes for an unrelated refusal; soft-delete,
other-unit, building-attachment-loop and after-the-handover are all genuinely closed; the schema docs
are self-consistent; characterisation is 2/2 with one route added and zero bodies changed; the
handover suite really runs — **42 passed, 0 skipped**; architecture 35/35.
