# L4: the double-let, and the question "running" turned out to be hiding

**24 November 2026.** Built on `spike/b25-lease-predicates`, off `origin/phase-0/boundaries`
`324c21cc`. The defect is real, the fix is small, and building it found that **"not ended" and
"running" are not the same set** — which the ruling's own wording does not settle.

---

## The defect, pinned by a failing test first

`countActiveLeasesOnUnit` filtered on one status:

```ts
where: { unitId, status: LeaseStatus.ACTIVE, isDeleted: false, ... }
```

`LeaseStatus` has six values: `PENDING ACTIVE EXPIRED TERMINATED RENEWED CANCELLED`. A **RENEWED**
lease is running and was invisible to this count, so a second lease was permitted onto a unit that
already had one. The owner: *"two tenants, one flat, both holding a contract the software issued."*

`src/services/lease-running-statuses.test.ts` was written first and went red on exactly that: a
RENEWED lease counted 0, and an ACTIVE plus a RENEWED lease on one unit counted 1 instead of 2.
Six of its thirteen cases were red before the change and all thirteen are green after.

## L1 and L2, built as ruled

Two named sets, each carrying the sentence naming the question it answers, exported from
`lease.service.ts`:

- **`ENDED_LEASE_STATUSES`** — *has this lease ended?* Status only: `TERMINATED`, `CANCELLED`,
  `EXPIRED`. The date says *when*, never *whether*. Money reads this one.
- **`RUNNING_LEASE_STATUSES`** — the **computed complement**, `Object.values(LeaseStatus)` minus the
  ended set. Never a second hand-written list, which is what L2 forbids and what let
  `status === "ACTIVE"` become a stand-in for "running" in the first place.

The partition test asserts every one of the six statuses is in **exactly one** of the two sets, and
that their sizes sum to the enum's, so a status added next year cannot land in neither.
`INHERITABLE_STATUSES` does not exist in either repository — nothing to delete.

---

## The question the ruling does not settle: is a PENDING lease running?

Making the guard count the complement of *ended* makes it count **PENDING** as well as RENEWED. That
broke **8 tests in one file** — `src/areas/pm/reservation/reservation-lease-hold.test.ts`, under the
describe *"ledger review F1: a change of a Lease's parties meets the hold"* — all with
`Unit already has an active lease`. Those tests seed a PENDING lease on the held unit and then create
the reserving person's own lease on that unit, and they pin **already-reviewed** behaviour.

**And the codebase already answers the question two different ways, deliberately:**

| guard | its question | its set |
|---|---|---|
| `countActiveLeasesOnUnit` | may another lease be let here? | was `ACTIVE` only |
| `openLettingsOfUnits` | may this unit leave Property Management? | `{ in: ["ACTIVE", "PENDING"] }`, with a user-facing reason `ACTIVE_OR_PENDING_LEASE` |

So PENDING **does** block a unit leaving PM and **does not** block a lease being created. Both may be
right: a draft lease should stop the unit being detached, and need not stop a replacement draft being
written. The rulings of 05:45 and 09:55 name **RENEWED** and never mention PENDING.

**So the change that landed counts the statuses that put a tenant in the unit — `ACTIVE` and
`RENEWED` — and leaves PENDING exactly as it was.** It fixes the defect that was ruled, changes no
reviewed behaviour, and the set is derived (running, minus the one status whose treatment is
unruled) rather than typed as a third list, with the partition test covering all three sets.

**For the owner, and it is a small question with a sharp edge:** *should a PENDING lease block a
second lease on the same unit?* If yes, those 8 reviewed cases are a latent double-let of the same
family — a PENDING lease can be activated later, and two drafts on one unit means whichever is
activated second is the double-let. If no, the guard is now correct and `openLettingsOfUnits`'s
stricter set is right for its own narrower question. **Nothing here guesses.**

---

## And L4's "five places" is wider than five

The ruling says *"`status === "ACTIVE"` as 'running' — a defect in all five places"*. Measured on
`324c21cc`, excluding tests:

- **59 sites across 34 files** read `LeaseStatus.ACTIVE`, `status: "ACTIVE"` or
  `status === "ACTIVE"`.
- **13 of those files ask an occupancy question** and so each needs a verdict:
  `BuildingController.ts`, `LeaseController.ts`, `UnitAssignmentController.ts`,
  `UnitCompanyController.ts`, `lease-auto-expire.job.ts`, `lease-expiry.job.ts`,
  `lease.service.ts`, `ownership-occupancy.service.ts`, `lease-analytics.service.ts`,
  `occupancy-vacancy.service.ts`, `occupancy.service.ts`, `sms-building-resolve.service.ts`,
  `utility-unit.service.ts`.

Not all 59 are defects — `LeaseController.ts:1184`'s `if (existing.status !== LeaseStatus.ACTIVE)`
is a legitimate state check, not an occupancy question. But the count that matters is the 13, and
the three changes L4 asks for cover the three the ruling names. **The new standing rule applied to
the ruling itself: a rule's reach is a measurement, and this one reaches further than five.**

The two remaining sites the ruling names — the vacancy read and `openLettingsOfUnits` dropping the
PM role — are L4's second and third changes, each with its own reviewer, and are not in this
change.

---

# N2 / T2 — answered: a DIFFERENT person. They are a latent double-let

**Measured 24 November 2026 on `origin/phase-0/boundaries` `324c21cc`**, read out of
`src/areas/pm/reservation/reservation-lease-hold.test.ts`'s own `setup()` rather than inferred.

The owner's question: *"does the PENDING lease belong to the same person who is reserving?"*

**No.**

| | |
|---|---|
| the PENDING lease on the held unit | `lease(L_PENDING, HELD_UNIT, T2, "PENDING", "2026-11-15")` — tenant **`T2`** |
| who `T2` is | the seed loop `[[P1, T1, "Ayaan Prospect"], [P2, T2, "Hodan Other"], [P3, T3, "Cali Third"]]` → **`P2`, "Hodan Other"** |
| who is reserving | `hold()` → `createReservation({ …, personId: P1, … })` → **`P1`, "Ayaan Prospect"** |
| and the file says it in words | line 60: *"and **Hodan's** PENDING lease on the held Unit, made before the hold."* |

So **Hodan holds a PENDING lease on unit 305 running from 2026-11-15**, and the cases then create a
second lease on unit 305 — `ownLeaseWithCoTenant`: Cali PRIMARY, Ayaan co-tenant, from 2026-11-20.
Nothing ends Hodan's lease. **Both would activate: two tenants, one flat, with a delay.**

By the owner's ruling of 13:30 §2 this is settled without a further decision: *"A different person —
they are a latent double-let of exactly the family L4 is about, and they go red and get fixed."*

**What this changes about the first commit.** `3bb4cab` left PENDING out of the guard precisely
because these cases were reviewed and it would not change reviewed behaviour on its own author's
verdict. That was the right reason and the wrong answer, and the measurement is why: the reviewed
behaviour was itself the defect. The guard takes PENDING under N3's third predicate
(`blocksLetting` = ACTIVE + RENEWED + PENDING), and these cases go red and are fixed rather than
accommodated.

**Not a judgement about the hold.** The reservation rules are not in question — a held unit is
correctly lettable to the reserving person. What is wrong is that an unrelated person's PENDING
lease on the same unit does not stop a second lease being written over it.
