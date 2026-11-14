# Ruling G: independent ledger review of the three new money guards

Saturday 14 November 2026. Reviewer: an independent read of `git diff 5340557..30eb20a` in the read-only worktree `C:\dev\sukaan-wt\b20-ledger` (detached at `30eb20a`): `f8af9fd` (the hand-entered rent payment and the fee-settings write), `7dba1bd` (the hand-made tenant rent invoice), `30eb20a` (the architecture-map entry). I did not see the work being made. **Nothing was compiled or run**: the worktree has no `node_modules`, no server was started, no port used, MongoDB was not touched, and `/c/dev/sukaan-wt/.b13-run-slot` was left alone. I changed no file in the API worktree. Paths below are relative to the API's `src/` unless given in full.

The rule under review: **an obligation may not be placed on an owner or a tenant because of a service that was not agreed for those days.** The ruling: "Close both: the hand-entered rent payment and the fee-settings screen check the role, the same way a lease does, with the same refusal sentence."

## Verdict

**LAND WITH FIXES.** Two must land with it:

- **F1 (High).** `updateInvoice` is a fourth door and it is wide open. One PUT puts rent on a role-less unit, or moves a rent invoice onto one, and the payment guard then waves that invoice's rent through by design. The guard that closes it already exists in this batch; it is two lines plus a catch arm.
- **F2 (High).** A re-split (`payment-split.service.ts:190`) can raise rent from zero onto a typed-in unit that the create-time guard skipped, because the guard's trigger is `allocation.RENT > 0` at creation and the re-split happens later.

Then F3 and F4 (Medium) before the next tick of a building that has running leases, and F6 (the tests) in the same pass.

What the batch does, it does carefully. The refusals come first in their transactions, before the invoice number and before the receipt number; the letting guard is claimed before the rule is read; the three sentences are true when they say "Nothing was changed"; the day the payment is judged on is the right one and is reached by the right helper; the invoice's `periodEndDate` is inclusive, which is this codebase's convention, so the builder's uncertainty resolves in favour of what was built. The fee computation could be left untouched for role-less **units**. It cannot for role-less **days**, and that is the one place the stated reasoning has a hole (F4).

---

## 1. Can money still be placed on a unit outside the role?

I traced it from the money outward, not from the diff.

**Every caller of `postOwnerRentCollection`** (`owner-ledger.service.ts:137`, the only code that writes `RENT_INCOME` + `SERVICE_FEE` + `OTHER_FEE`):

| Caller | Unit it posts on | Judged? |
| --- | --- | --- |
| `rent-postings.service.ts:329` (`recordPaymentInBooks`) | `payment.unitId ?? invoice.unitId` | by the new payment guard, when `payment.unitId` is set and is not the invoice's |
| `payment-split.service.ts:190` (`fixPaymentSplit`) | `payment.unitId ?? invoice.unitId` | **no — F2** |

**Every caller of `recordPaymentInBooks`**, i.e. every path that can allocate rent:

- `PaymentController.ts:580` `createPayment` — guarded (see below).
- `PaymentController.ts:902` `createBulkPayments` — needs `invoiceId`, and already refuses `body.unitId !== invoice.unitId` at line 779-785 ("Unit does not match invoice"), so its unit is always the invoice's. Consistent with the batch's premise. Sound.
- `waafi-invoice-payment.service.ts:1192` — the gateway pays an Invoice; `invoice.unitId`. Sound under the premise.
- `deposit-settlement.service.ts:237` — rent settled from the security deposit at move-out; `invoice.unitId`. Sound.
- `reservation.service.ts:571` — the holding-deposit conversion; allocation is `SECURITY_DEPOSIT` only, no rent. Sound.
- `demo-company.ts:717` — the seed; it writes no `pmBuildingAttachment` anywhere (I grepped), so the predicate returns `[]` on the first read and nothing in the demo refuses.

**Every path that creates an Invoice carrying rent:**

- `InvoiceController.ts:497` `createInvoice` — guarded by `guardRentInvoiceUnit` when `amounts.rentAmount > 0`.
- `InvoiceController.ts:891` `updateInvoice` — **not guarded. F1.**
- `auto-invoice.service.ts:124` (the run, reachable by hand at `InvoiceController.ts:1251` as well as by the scheduler, which `known-detached-promises.ts:59` records as not switched on) and `bulk-invoice-generate.service.ts:658` — both lease-driven. These are the legitimate case, and they are better protected than I expected: `openLettingsOfUnits` / `lettingsOnUnits` (`areas/pm/building-attachment.service.ts:155, 199`) make it impossible to tick a building and leave a let unit out, or to take a unit out of Property Management while it has an ACTIVE or PENDING Lease, an unpaid Invoice or an un-paid-out owner balance. So a unit cannot drift out of the role while rent is still running on it. That is what makes the "leave the fee computation alone" argument work. **But it says nothing about days before the role began — see F4.**
- `utility-charge.service.ts:242` — utility-only, no rent. Sound.

**Other owner-ledger and journal writers that carry a unit:** `owner-invoice.service.ts:1010` (the Management Charge run) and `supply-usage.service.ts:207` are already judged; `owner-charge.service.ts:198` (Expense) is already judged; `rent-postings.service.ts:575` posts `DAMAGE_DEDUCTION` at a move-out, which credits the owner out of the tenant's deposit rather than placing an obligation on anyone, and is part of a lease the role rules already protect; `owner-money.service.ts:31, 67` (Top-up, Payout) carry no unit and settle a balance that already exists. None of these is a new door.

**Do I agree the fee computation could be left untouched?** For role-less units, yes, and I would not thread a parameter through `feeSettingsForUnit` (`areas/pm/mandate/mandate.service.ts:188`) or `postOwnerRentCollection` (`owner-ledger.service.ts:185`) on this ruling. `additionalFees` and the Service Fee bite in exactly one place, per rent payment, and closing the doors through which rent reaches a role-less unit is a complete answer for units — once F1 and F2 are closed.

It is **not** a complete answer for days, and the batch's own invoice guard proves it: it refuses, by hand, a rent period that begins before the unit's role began, while `auto-invoice.service.ts:124` creates that same invoice for the same unit and period without a word, and the Service Fee is then taken on it with no day anywhere in the computation. The guards are unit-shaped at the payment, day-shaped at the invoice, and day-blind at the fee. That is F4.

## 2. Are the three dates right?

**The payment: right, and reached the right way.** `paidAt` is an instant (`z.coerce.date()` on a datetime, `FinancialValidation.ts:254`), so `businessDateOf(paidAt, zone)` is the correct reading: a manager in Mogadishu entering the 5th whose browser sends `2026-11-04T21:00:00Z` is judged on the 5th, which is also the day `recordPaymentInBooks` dates the books entry by. The claim in the file header is accurate.

**The invoice: the right convention, but the input is never normalised.** Two separate questions:

- *Is `periodEndDate` inclusive?* **Yes.** `leaseAnchoredPeriod` (`utils/lease-period.ts:115-125`) sets `periodEnd = startOfDay(subDays(nextStart, 1))` — the day before the next period starts. `leaseLastDay` (`areas/pm/reservation/reservation-rules.ts:181`) and `leaseBilledLastDay` (`lease.service.ts:90`) are inclusive last days and are what the lease guard passes as `through`. A role's `effectiveTo` is exclusive, and `inForceOn` tests `effectiveTo > last` (`areas/pm/pm-unit-scope.ts:66`). So `through = utcDayOf(periodEndDate)` is right, and the builder's hunch was correct. The flat-8 test (role `effectiveTo` 1 October, period 1-30 September accepted) is consistent with that.
- *Is `utcDayOf` the right helper?* For a calendar date, yes, and it matches the two existing span guards: the lease uses `utcDayOf(startDate)`/`leaseLastDay` and the reservation uses `holdFrom`/`holdUntil`. So there is **no inconsistency of principle** between the payment (an instant, read through the zone) and the invoice (calendar dates, read by their UTC parts). The real defect is narrower and is F3: unlike the reservation, which normalises its input through `parseCalendarDay` (`reservation-rules.ts:137`), nothing normalises `periodStartDate`/`periodEndDate`, and the same stored field is read as a different day two lines away.

**The fee settings: right.** No effective date is in the request, `on` is omitted, `pmScopeToday` reads `businessDateOf(now, companyTimeZone)` after a period is found. Today in the company's zone is the only defensible answer for a setting that takes effect now.

## 3. False refusals

I worked the list given to me.

- **A late payment on a running lease.** Not refused. With an invoice and no `unitId`, or with `unitId === invoice.unitId`, the guard does not fire; with no invoice, it is judged on `paidAt`, and the flat-8 test pins that a payment dated inside the role's days is accepted though the unit is outside the role today. Correct.
- **A payment whose unit legitimately differs from the invoice's.** I could not construct a legitimate one: the money either belongs to the invoice's unit or the invoice is the wrong one. The bulk path has refused this outright for longer than this batch. Treating it as hand-entered is right; I would go further and refuse it (that is also the fix for F2).
- **A building with no Property Management period.** Not refused, and nothing at all is written: `claimOwnerChargeUnit` returns after one read when the company has no period rows, and after two when the unit's building has none (`owner-charge.service.ts:75-79`); `unitIdsOutsidePm` returns `[]` after one read. A unit with no building (ADR-028) is also treated as in, in both functions. Tested in all three files. Correct by design.
- **Deposit-only, utility-only, zero-rent.** Not refused. `amounts.rentAmount > 0` is the gate, and `invoiceCreateSchema` already refuses `includeRent` with rent ≤ 0, so there is no path where rent is billed but the gate is false. Correct — though untested at the handler (F6).
- **A correction or re-split of an old payment** (`payment-split.service.ts:190`). Not refused — and that is both right and the hole F2 describes. A reversal (`reverseOwnerRentCollection`, `owner-ledger.service.ts:~232`) only soft-deletes rows and is not judged. Correct.
- **The demo seed.** `createFeeSettingsUnderMandate` is untouched and is what `demo-company.ts:431` and `:1398` call; the seed writes no period rows. It does not start refusing. Confirmed.

Two false refusals I did find are F4 and F5 below.

## 4. Transaction and idempotency correctness

Sound, with one small note.

- **Claimed inside the writer's own transaction, scope re-read with `tx`.** All three call `claimOwnerChargeUnit(tx, ...)` then `assertUnitsInPm(tx, ...)`. `assertUnitsInPm` takes `db: unknown` and passes it down, so the `tx` really is what reads `pmBuildingAttachment`, `unit` and `rentalUnit`. This matches `owner-charge.service.ts:193-194` and `supply-usage.service.ts`.
- **The refusal comes before any number is taken or row written.** In `createPayment` the guard is the first statement in the transaction, ahead of `resolveReceiptNumber` (`PaymentController.ts:537-541`): a refused payment consumes no receipt number. In `createInvoice` it is ahead of `generateInvoiceNumber` (`InvoiceController.ts:492-496`): no invoice number is consumed. Nothing is written before either transaction opens — `prepareUtilityCharge` is read-only, and `resolveNewPaymentAllocation` is read-only.
- **Retries.** `withCashAndBankTransaction` (`cash-and-bank-posting.service.ts:232-246`) retries only on `isRetryableWriteConflict` and only by re-running the whole closure on a fresh snapshot, so no guard row, receipt number or invoice number can be duplicated, and `UnitNotInPropertyManagementError` (which carries no `P2034`) propagates on the first attempt. In `createInvoice` the `.catch()` at line 703 rethrows anything that is not a utility-period collision, so the refusal reaches the handler's catch. In `createPayment` the `UnitNotInPropertyManagementError` arm sits ahead of `cashAndBankRuleMessage` and `isReceiptNumberTaken`, so it cannot be mapped to 400 or to the receipt-number 409.
- **The fee-settings PUT's new transaction.** The owner-occupied check (`UnitFeeSettingsController.ts:91-102`) is unchanged and still before the write; the audit row is still written after the write, still with the pre-write `existing` as `oldData`, which the service now returns for that purpose. Nothing about either changed. The transaction is a genuine improvement: `ensureOpenMandate` → `syncMandatesForUnit` writes Mandates and a Unit Event, and those now roll back with the fee row instead of being left behind. `saveUnitFeeSettings` is idempotent under retry because it re-reads `existing` inside the transaction.
- **Note (F11).** `ensureUnitLettingGuard` is documented as "outside any transaction… so inside the transaction the write is always an update of an existing document, which is what reliably conflicts" (`areas/pm/reservation/unit-letting-guard.ts:24, 51`). `claimOwnerChargeUnit` calls it inside the transaction. On a unit's very first use the insert happens in-transaction and a concurrent first use degrades to a duplicate key, swallowed, then `claimUnitLetting`'s `updateMany` counts 0 and raises `UnitLettingConflict` (code `P2034`), which the runner retries. That is Brief 19's existing arrangement, not this batch's, and it ends in the right place. Worth one line in the file comment.

## Findings

### F1 (High) — `updateInvoice` is a fourth door, unguarded

`controller/admin/financial/InvoiceController.ts:606-619` (the structural keys), `:891-936` (the write).

A PUT may change `unitId`, `rentAmount`, `periodStartDate` and `periodEndDate` while the invoice has no payments; `unitId` is only frozen once payments exist (`:632-638`). Nothing reads the Property Management role.

The sequence: issue a deposit-only or utility-only invoice on role-less unit X (the new create guard does not fire, rent is 0) → PUT `{ includeRent: true, rentAmount: 1000, periodStartDate, periodEndDate }` → a rent invoice now stands on X. Or: issue a rent invoice on in-role unit Y → PUT `{ unitId: X }` → the rent invoice now stands on X. Either way `syncInvoiceBooksNow` posts the receivable on the owner side, and any later payment reaches `postOwnerRentCollection` on X with the Service Fee, **and the new payment guard deliberately does not judge it** (`PaymentController.ts:533-534`: rent on the invoice's own unit is not judged, on the stated ground that an invoice came from a lease that was judged). The premise the payment guard rests on is exactly what this PUT breaks.

Smallest fix: inside the transaction already at `:891`, when `nextRentAmount > 0` and any of `body.unitId`, `body.rentAmount`, `body.includeRent`, `body.periodStartDate`, `body.periodEndDate` was sent, call
`await guardRentInvoiceUnit(tx, { companyId, unitId: nextUnitId, periodStartDate: nextPeriodStart, periodEndDate: nextPeriodEnd })`,
and add the `UnitNotInPropertyManagementError` arm to the catch at `:966` — today that error would be logged and answered 500, not 409.

### F2 (High) — a re-split can raise rent onto a unit the create-time guard skipped

`services/financial/payment-split.service.ts:186-200`; trigger at `controller/admin/financial/PaymentController.ts:533-534`.

The guard's trigger is `allocation.RENT > 0` **at creation**. The re-split moves the rent part afterwards and posts `postOwnerRentCollection` on `payment.unitId ?? invoice.unitId` with no role check (`assertResplitKeepsOwner` only tests a handover).

The sequence: an invoice on unit Y bills rent 300 and water 50 → record a payment of 50 with `unitId: X` (a role-less unit in a ticked building) and `allocatedWater: 50`, so `allocation.RENT === 0`, the guard is skipped, and the payment is stored carrying `unitId: X` → PUT the re-split to `{ RENT: 50, WATER: 0 }`; `overpaidCharges` is satisfied because the invoice bills 300 of rent → rent and the Service Fee are posted on X's owner. No privileged access and no unusual data is needed.

Smallest fix: in `createPayment`, refuse `body.unitId !== invoice.unitId` outright, as `createBulkPayments` already does at `PaymentController.ts:779-785` ("Unit does not match invoice"). Then `payment.unitId` is always null or the invoice's unit, the re-split can never move rent to another unit, and the new guard is left covering only the case it was written for (rent typed in with no invoice). That is one refusal, consistent with the same controller, and it shrinks the guard's surface instead of widening it. (If the mismatch must stay allowed, the alternative is to call `guardRentPaymentUnit(tx, { companyId, unitId, paidAt: payment.paidAt })` in `fixPaymentSplit` when `unitId !== invoice.unitId` and `split.RENT > 0` — but only then, so an ordinary correction is never refused.)

### F3 (Medium) — the invoice's period dates are never normalised, and the same field is read as two different days

`services/rent-invoice-unit.service.ts:24-25`; `validation/admin/financial/FinancialValidation.ts:57-58`.

`periodStartDate`/`periodEndDate` are `z.coerce.date()` with no day normalisation, and `createInvoice` stores the coerced instant verbatim (`InvoiceController.ts:529-530`). Companies are never west of UTC (`isSupportedCompanyTimeZone`), so for any value that is not UTC midnight, `utcDayOf(x)` is one day **earlier** than `businessDateOf(x, zone)`. Two consequences:

- The judged window shifts one day back at both ends. A role beginning on the period's first day is then refused (honest money refused), and a role whose `effectiveTo` equals the period's last day is then allowed (one day of rent outside the role invoiced, with its fee).
- The same stored field is read two ways. `rentOwnerForInvoice` (`rent-postings.service.ts:104`) and `assertInvoiceRentGoesToLiveOwner` (`:126`) read `invoice.periodStartDate` as `businessDay(…, tz)`. The handover rule and the Property Management rule can therefore disagree about which day the period starts, on the same invoice.

Whether this fires depends on what the web client sends; I could not check that from the API worktree. Smallest fix: normalise both dates in `invoiceCreateSchema` and `invoiceUpdateSchema` the way `parseCalendarDay` (`reservation-rules.ts:137`) does — a `"YYYY-MM-DD"` string or a Date to UTC midnight. That fixes the stored row, the handover rule and the new guard at once, and it is a smaller change than touching the guard.

### F4 (Medium) — days before the role began: refused by hand, created by the run, and billed a fee either way

`services/rent-invoice-unit.service.ts:21-27` against `services/financial/auto-invoice.service.ts:124` and `services/financial/bulk-invoice-generate.service.ts:658`.

The predicate's rule 3 is that a building with any period row counts on every day, and before the period's first day no unit of it is in. So the moment a building with running leases is ticked in mid-period, every hand-made rent invoice whose period starts before the tick date is refused — the batch's own test asserts this for flat 7 and 15 July to 14 August. The lease itself is not refused, because the lease guard only runs at create and edit. And the same invoice, for the same unit and the same period, is created without a word by the rent run and by the bulk generator, both of which a manager can trigger from the UI. So the system refuses on one screen what it produces on another, and in both cases the Service Fee is then taken on days for which no role existed, because the fee computation has no day in it.

This is the hole in "shutting the doors stops rent reaching a role-less unit": it stops role-less **units**, not role-less **days**. The remedy the refusal sentence names is also not quite available — see F9.

I do not think the right fix is to make the fee day-aware on this ruling. The smallest fix that removes the contradiction is to let the invoice guard trust a lease the way the payment guard trusts an invoice: when `body.leaseId` is given and that Lease is ACTIVE or PENDING on the unit and covers the period, do not judge (the open-lettings refusal in `building-attachment.service.ts:155` already guarantees such a unit cannot be out of Property Management). Otherwise judge the invoice's own days as built. That is one condition, and it makes the hand screen agree with the run. **This one needs the owner's word**, because it trades a day-exact refusal for consistency, and it is his rule.

### F5 (Medium) — the fee-settings guard shuts the only screen that can lower a fee, while the fee keeps being taken

`areas/pm/mandate/unit-fee-settings.service.ts:17-27`.

The guard is judged on today and refuses any write, including one that sets every fee to zero. The fee computation was deliberately left alone, so a unit outside the role today whose rent is still arriving (an invoice issued before its role ended, a payment on it) still has its Service Fee taken from the live row. The screen that would correct a mistyped rate, or zero it, now answers 409. The system keeps charging and refuses the correction.

The reachable set is narrow, because the open-lettings refusal stops a unit leaving the role while it has an unpaid invoice or an un-paid-out owner balance. It is not empty: a role whose start date was later corrected (`rental-unit.service.ts:53`), or a unit that was never attached in a ticked building but carries an old fee row, both land here.

Smallest fix: refuse only a write that creates or raises a charge. Accept one that sets `serviceFeeValue` to 0 with no additional fees, with the same code and a sentence that says so. That keeps the ruling ("an obligation may not be placed") and stops the screen trapping an owner at a wrong rate.

### F6 (Medium) — the tests assert what they claim, but three faults would pass

All three files do test the thing named, and `FakePrisma.runner.$transaction` (`test-support/fake-prisma.ts:350-372`) really does discard the snapshot when the work throws, so "writes no fee row" is a genuine rollback assertion and not just an ordering accident. The date-source tests discriminate properly: `rent-payment-unit.b20.test.ts` would fail if the implementation used today, and `rent-invoice-unit.b20.test.ts` would fail if `through` were ignored. Nothing passes vacuously. What is missing:

1. **No test distinguishes `businessDateOf` from `utcDayOf`.** Every `paidAt` is at 10:00Z, which is the same date in UTC and in Africa/Mogadishu. Replacing `businessDateOf(paidAt, tz)` with `utcDayOf(paidAt)` would pass every test in the batch — and that is the one thing the payment guard gets right that is worth protecting. Add: role from 5 November, `paidAt = 2026-11-04T21:30:00Z` (the 5th in Mogadishu) must be **accepted**. The same case is missing for the fee-settings guard: no test makes today's zone matter, so `pmScopeToday` is unpinned there too.
2. **The inclusive/exclusive boundary of `through` is not pinned** — the very thing the builder was unsure about. The refusal test overshoots the role's end by fifteen days, so an off-by-one that treated `periodEndDate` as exclusive would pass both the accept and the refuse case. Add: role `effectiveTo` 1 October, period 1-30 September accepted (already there) **and** period 1 September to 1 October refused.
3. **No test asserts the letting-guard claim is rolled back on a refusal**, which is the "Nothing was changed." claim. One line after the flat-1 refusal: `expect(db.all("unitLettingGuard")).toEqual([])`.

On the untested controller wiring: the worry is smaller than stated, because a handler-level harness for `PaymentController` already exists — `controller/admin/financial/receipt-number-typed.rc1.test.ts` calls `createPayment` through a `call()` helper over `FakePrisma`, and its `row()` sends no `unitId`, so the new guard is inert there and those tests still pass. Extending that file with a `unitId`, a seeded `pmBuildingAttachment` and an assertion on `{ status: 409, code: "UNIT_NOT_IN_PROPERTY_MANAGEMENT" }` is cheap, and it is the only place the `handEnteredRentUnitId` expression at `PaymentController.ts:533-534` — the ruling's actual rule — is testable at all. It has no coverage today: a regression that dropped the `!invoice ||` or flipped the `!==` would be invisible. The same is true of `amounts.rentAmount > 0` in `InvoiceController.ts:493`. I would not block the land on it, but I would not leave it for a later brief either.

### F7 (Low) — `body.unitId` on a payment is never checked to be a live unit of the company

`controller/admin/financial/PaymentController.ts:500-502`.

`denyIfManagerUnitDenied` only acts when `req.managerScope` is set, and checks the building, not the company (`utils/manager-scope.ts:172-186`). So an admin may name any unit id. `unitIdsOutsidePm` filters units by `companyId` and `isDeleted: false`, finds none, and answers `[]` — "in Property Management" — while `postOwnerRentCollection` looks the ownership up by `{ unitId, companyId }` without testing the unit's deletion, so a **soft-deleted** unit of the company in a ticked building takes rent and a fee with the guard silently satisfied. Pre-existing, inherited rather than created by this batch. Smallest fix: validate `body.unitId` as a live unit of the company in `createPayment`, as `createInvoice` already does for its unit.

### F8 (Low) — `periodEndDate` before `periodStartDate` is not refused for rent

`validation/admin/financial/FinancialValidation.ts:83-96` checks the ordering for each utility period but not for the rent period. With `through < on`, `inForceOn` falls back to `const last = … : on` (`pm-unit-scope.ts:65`) and silently judges one day instead of the span. Nothing is placed wrongly, but the guard quietly weakens. Smallest fix: add the ordering check to the `superRefine` — it also protects the invoice row itself.

### F9 (Low) — "Add the unit to Property Management… for that day first" is not actionable for a past day

`rent-payment-unit.service.ts:25-26`, `rent-invoice-unit.service.ts:26-27`.

`changePmBuildingUnits` refuses a unit change dated before the building's period began (`building-attachment.service.ts:CHANGE_BEFORE_ATTACHMENT`), and `attachPmBuilding` dates a unit's role from the building's `effectiveFrom`. So for a payment or a period that falls before the building was ticked in, the reader cannot do what the sentence tells them to do on the building's page; the only route is the start-date correction (`rental-unit.service.ts:53`), which is a correction of a typo, not an addition. The sentence names the unit and ends correctly, so it meets the letter of the standard, but it over-promises. This is the message half of F4; fix the two together.

### F10 (Low) — the sentence stops naming the unit when `unitNumber` is null

`pmUnitsPhrase` (`pm-unit-scope.ts:143-147`) falls back to "This unit is", which all three new sentences inherit. Pre-existing and shared with the lease and reservation refusals; worth knowing that the "must name the unit" rule has this one exit.

### F11 (Low) — the fee-settings save now writes a money-path document

`claimOwnerChargeUnit` means a fee-settings PUT now bumps the unit's letting guard, so it can lose a write conflict to a concurrent lease create or reservation (both retry, so nothing is lost) and, on a unit's first use, performs the guard's insert inside a transaction, against that file's own instruction. Correct by Brief 19's rule and harmless in effect; see the note under section 4.

**Carried over unchanged, out of scope:** `saveUnitFeeSettings` reproduces the old controller's `findFirst({ mandateId: mandate.id })` + create, so a live fee row stranded on a closed Mandate still leads to a second live row and then to `FeeTermsStrandedError` on every rent payment for that unit (`mandate.service.ts:194-195`). Identical to the code it replaced, byte for byte in behaviour. Not this ruling's business.

## The refusal sentences

All three name the unit (F10 aside), say what to do and end "Nothing was changed."

| Guard | "Nothing was changed." true? |
| --- | --- |
| payment | **Yes.** The guard is the first statement in the transaction; the letting-guard write rolls back with it; no receipt number is consumed. |
| invoice | **Yes.** Ahead of `generateInvoiceNumber`; the `.catch()` rethrows it; no invoice number is consumed. |
| fee settings | **Yes.** Ahead of `ensureOpenMandate`, so no Mandate, Unit Event or fee row; the audit row is only written after a commit. |

The instruction is sound for a present-day refusal and over-promises for a past day (F9). The payment's and the invoice's sentences differ from the lease's in the right place: each names the day or the days it judged.

## The architecture-map entry (`30eb20a`)

`architecture/code-area-map.ts:127-128` maps the two new `src/services/rent-*-unit.service.ts` files to `pm`, immediately after `src/services/owner-charge.service.ts`, which is the same kind of file with the same imports and the same callers. Consistent and correct. `areas/pm/mandate/unit-fee-settings.service.ts` is covered by its folder. The entry is a one-line fact and I have nothing against it.

## What I could not check without running anything

- **Nothing was compiled and no test was run.** I could not confirm the three new tests pass, nor that `FakePrisma`'s schema carries `pmBuildingAttachment`, `rentalUnit`, `unitLettingGuard` and `unitFeeSettings` with the fields the worlds seed. I read them as source.
- **The compiler would not catch a wrong client.** `assertUnitsInPm(db: unknown, …)` and `assertFeeSettingsUnitInPm(db: unknown, …)` take `unknown`, so passing the global `prisma` instead of `tx` is a type-correct mistake. I verified by reading that all three pass `tx`.
- **F3's trigger is in the web client**, which is not in this worktree. Whether `periodStartDate`/`periodEndDate` arrive as `"YYYY-MM-DD"`, as UTC midnight, or as an offset-bearing ISO timestamp decides whether F3 fires in practice. Worth one look at the invoice form before deciding F3's priority.
- **MongoDB's behaviour** for the insert-then-update of a letting guard document inside one transaction (F11) is reasoned from the file's own comments and the retry path, not observed.
- I did not attempt to reproduce F1 or F2 against a database. Both are read from the code and from the schemas that admit the fields; each is a two-request sequence a manager can make from the existing screens.
