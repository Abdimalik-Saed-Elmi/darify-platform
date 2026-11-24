# The review of the move-out settlement — the first one to say "do not land it"

The fourth of the five paths went to a reviewer that had not seen it built. It ran the suite three
times, the type-check, and **fourteen probes of its own through the real termination route**, and its
verdict was: *as it stands I would not land it.* That was the correct verdict, and the reason is the
first finding.

## 1. The fix created the fault it was fixing

Dating the entry by the date the user types is right. It also meant that **a move-out typed before
the Books Start Date posted nothing at all**:

- `postDepositSettlement` calls `postJournalEntry` without `strict` and **discards the result**, so
  the return of `{ status: "SKIPPED", reason: "BEFORE_BOOKS_START" }` goes nowhere. A skip is not a
  failure, so no `PostingFailure` is recorded either.
- The catch-up cannot pick it up: it filters candidates on the same date.
- The Opening Balances cannot either, in the common case: they are confirmed **once**, into one
  entry, and a company that confirmed them months ago and then records a back-dated move-out gets
  nothing from either side.
- And the Owner Ledger row is written **first**, so the Owner is credited 300 with nothing behind it
  in the Book, and Security Deposits Held stays overstated for ever.

Proved through the route, not reasoned about: `HTTP 200`, the owner credited, and zero
`DEPOSIT_SETTLEMENT` entries. **With the old `new Date()` it posted.** So the change turned a posted
entry into a silent nothing — which is the sentence the owner's whole ruling exists to prevent.

It refuses now, and the assertion goes **above** the Owner Ledger write: a refusal after it would
roll back inside the caller's transaction today, but it would also be the same split written again.

**Path 1 had already solved this exact problem on the exact same kind of date, with a hint and a
route-level test. I did not carry it across.**

## 2. A future date, permanent

`terminationDate` is `z.coerce.date()` with no upper bound and nothing downstream checks it. A typo
of 2099 posts a Journal Entry in 2099. Path 1's own comment, three paths earlier, reads:

> *Before this change it did not matter, because the entry was always dated `new Date()`. Now that
> the typed date IS the entry date, a typo of 2099 posts a Journal Entry in 2099.*

Every word applies. **And it is worse here:** `reverseEntry` dates a reversal
`max(requested, original.date)`, so the 2099 entry can never be reversed onto a real day, and
nothing in this system is edited or deleted. The typo would sit in the trial balance for seventy-three
years.

## 3. Keyed off a field, not an event

The candidate asked for *"any Lease of the company with a deduction above zero"* — no status, no
termination date. Both the deduction fields and `moveOutDate` are writable through the ordinary Lease
edit **on an ACTIVE Lease**. So a tenant who had not moved out, with a figure typed into a box, was
listed and posted: Dr 400 Security Deposits Held, Cr 400 Other Income, **for a settlement that never
happened.** The refund block directly below it keys off a cash movement — an event. This keyed off a
number.

And the second half: **the fields were editable after the entry had posted.** The entry is frozen
with the figures it posted, but `changeBooksStartDate` reverses and **re-posts from live data** — so
terminate with damages 300, then edit the field to 900, and moving the start date credits the Owner
900 while their own ledger row still says 300. That is the owner's rule in his words — *the basis
used to calculate a charge is snapshotted onto that charge; historical runs are never recomputed from
live data.* The fields are locked once the entry exists, the mirror of the refund date's lock forty
lines above.

## 4. "The absence is information, not a gap" was overstated

I wrote that no `DAMAGE_DEDUCTION` row means the Unit had no Owner and the Company kept the damages.
The reviewer confirmed the narrow part — **nothing in the repository soft-deletes or re-points such a
row**, so filtering `isDeleted: false` is harmless — and then found the cause of absence I had not
thought of:

**`updateLease` can set a Lease TERMINATED and write its deduction fields without ever reaching
`applyDepositSettlement`.** No settlement runs, no row is written — and the catch-up then books the
Owner's damages as **the Company's income**, with the Owner credited nowhere, ever.

Where the Unit has an active Owner and no row says where the damages went, that is now said out loud
instead of decided.

## 5. Two vacuous passes of mine, and the second is the sharper one

**Nothing in this repository tested `processLeaseTermination`.** `grep -rl processLeaseTermination
--include=*.test.ts` returns nothing. So **deleting the typed-date wiring from the controller left
all 2,714 tests green** — the half of the change I had called the risky half was proved by nothing at
all. The same gap, in the same file, one path after the refund got a route-level test for the same
reason, written after a reviewer said *"the new test never goes through a route."*

**And my first version of that route test passed for the wrong reason.** The fixture held no deposit
— `securityDepositHeld` reads the Payments on the Lease and their charge split, not
`Lease.securityDeposit` — so every case was refused by `settleSecurityDeposit` with *"Deductions
exceed the security deposit held (0.00)"* before it ever reached the books. A case that asserted only
*"400, and nothing was written"* was satisfied by that. **The test written to close a vacuous-pass
finding opened one of its own**, and the fix is the same discipline: assert the reason, not the
status.

## 6. And the ones that were simply right

- **The figure was not the same function as the live one.** Summing then rounding differs from
  rounding each component then summing: cleaning 0.005 plus other 0.005 is **0.02** live and was
  **0.01** here, and a negative component is clamped live and was not. Unreachable through the
  schemas, reachable from imported rows — and "to the cent" was the claim, so it goes through
  `settleSecurityDeposit`.
- **The test had the schema off.** `new FakePrisma()` without `{ schema: true }` ignores
  `select`/`include`, so `lease.unit?.buildingId` was `undefined` in every case and every line posted
  with `buildingId: null`. **A genuinely dropped dimension was invisible to the whole file.**
- **No assertion read a line's `ownerId`**, so damages credited to the wrong Owner left the suite
  green — the fixture has one Owner and only an account total was checked.
- **Case 1 seeded the `DAMAGE_DEDUCTION` row the live path had already written**, and the seeded one
  carried the assertion, so removing the live write entirely still passed — while the comment calls
  that row *"the only record of WHO"*.
- **The `SECURITY_DEPOSITS` block comment**, which two consecutive reviews have now caught being
  wrong in opposite directions: it claimed the settlement before it was a kind, then denied it after
  it became one.

## And one thing the review gave me that I had not claimed

With the entry dated `now`, moving the Books Start Date **later** past a historical move-out reversed
nothing — `entriesBefore(to)` never saw an entry dated today — while re-confirming the Opening
Balances netted the same deduction off the deposit held. **The liability came down twice.** Dating the
entry by the typed date puts it inside `entriesBefore(to)`, so it is reversed and the mirror holds.

That is a better argument for the date change than the one I wrote, and it came from reading
`books-start-change.service.ts` rather than from running it, so it is recorded as a code-read
conclusion.
