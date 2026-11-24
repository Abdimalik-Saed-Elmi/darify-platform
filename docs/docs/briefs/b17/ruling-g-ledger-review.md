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

---

# Re-check, Saturday 14 November 2026: the six fixes

Read of `git diff 30eb20a..c5fd373` in the same worktree, now at `c5fd373`: `23a902f` (F2, F5, F10 and their tests), `9e583f0` (F1, F3 and their tests), `c5fd373` (the two existing tests re-pinned). Twelve files, 495 insertions. Again nothing compiled, run, installed or served; no port, no MongoDB, no run slot; the API tree is unchanged apart from the checkout.

## Verdict on the re-check

**LAND.** Five of the six are closed, the sixth (F6) is closed in substance with one small gap. The fixes did not open a money hole. Two things the owner should be told, neither of which should hold the land:

- **N1 (report to the owner, not a defect).** The F2 fix makes the payment role guard **unreachable**. `paymentCreateSchema.invoiceId` is required — "Every Payment is recorded against an Invoice (ADR 0001)" (`validation/admin/financial/FinancialValidation.ts:252-253`) — so `invoice` is never null at `PaymentController.ts:538`, and the new trigger `!invoice && body.unitId` can never be true. The money outcome is strictly safer than the ruling asked (the mismatched unit is now refused always, not only when it is outside the role), but the first of the two doors the owner named by hand now answers 400 "Unit does not match invoice", never the role sentence he asked for. My own F2 recommendation led here, and I did not notice the schema when I wrote it; it is mine to own.
- **N2 (Medium, new).** `feeWriteRaisesCharge` is defeated by duplicate fee names, which lets a write raise a charge while looking like a lowering.

## F1 — closed

`InvoiceController.ts:911-921` (the condition), `:923-925` (the call), `:983-986` (the 409 arm). The guard is the first statement in the existing transaction, on `nextUnitId` and the resulting period, and the `.catch()` at `:977` rethrows it to the arm. The test at `pm-role-invoice.b20.test.ts:112-118` shows the 409 and the invoice unchanged.

I worked the narrowing for a way through and did not find one. `rentPlacementChanged` tests **resulting** values, not which fields were sent, so every route to a higher rent is caught: `rentAmount`, the `totalAmount` alias, `includeRent` flipped on, and a deposit-only invoice given rent all resolve through `resolveInvoiceAmounts` into `nextRentAmount` before the comparison. Moving either period date by any amount trips it; moving the unit trips it; adding back rent is impossible because `rentPeriods` is not in `invoiceUpdateSchema` and a multi-period invoice is refused outright at `:806-812`. What is deliberately not judged — a note, a due date, a tenant, Waafi, a rent reduction, an unchanged re-save — places nothing new, and `periodStartDate`/`periodEndDate` are non-nullable in the schema (`prisma/schema.prisma:2010-2011`), so the three `.getTime()` calls cannot throw.

One small imprecision, Low: the comparison uses `existing.rentAmount ?? 0`, but `rentAmount` is `Float?` and `invoiceChargeAmounts` (`services/financial/charges.ts:80-83`) reads rent out of `totalAmount` on legacy rows where it is null. On such an invoice every structural edit — a `rentPeriod` change, say — counts as "raising" and is judged. It errs safe and only on a role-less unit. One-word fix if it ever bites: compare against `invoiceChargeAmounts(existing).RENT`.

## F2 — closed, with N1 as its consequence

`PaymentController.ts:502-506` refuses the mismatch with 400 and the bulk path's own words, before the manager check — correct placement, since the invoice's building was already access-checked at `:492` and nothing is done in that branch. I re-traced the whole rent-posting set: `recordPaymentInBooks` posts owner rent on `payment.unitId ?? invoice.unitId`, and after this change `payment.unitId` written by `createPayment` can only be null or the invoice's own unit; `createBulkPayments` already refused the mismatch; the Waafi, deposit-settlement and reservation writers all use `invoice.unitId`; no code anywhere writes `unitId` on an existing payment (the three `financialPayment.update`/`updateMany` sites write charge fields, deletion and refund status only). So `fixPaymentSplit` can no longer move rent onto a unit the create-time guard skipped. The old `allocation.RENT > 0` term is gone from the trigger, which is also safer: a zero-rent allocation can no longer skip it, and `amount` is `.positive()`, so there is no zero-payment edge.

Two residues:

- **Low.** A payment row written **before** this change that already carries a mismatched unit is still unjudged on re-split (`payment-split.service.ts:190` has no role check). Only `createPayment` could ever have produced one. If any exist, the alternative I offered still covers them: guard inside `fixPaymentSplit` on `payment.paidAt` when `unitId !== invoice.unitId` and `split.RENT > 0`. A count of such rows in the live data would settle whether it is worth doing.
- **Incidentally closed: my F7.** A typed unit must now equal the invoice's unit, and the invoice is already scoped to the company, so a foreign or nonsense `body.unitId` can no longer reach the guard or the books.

For N1 itself I recommend keeping the guard — it is correct, it is the rule stated once, and it will protect an import or a no-invoice route the day one is added — and adding one line to the header of `rent-payment-unit.service.ts` saying that POST /payments cannot reach it today because the schema requires an invoice, so no later reader mistakes it for the live defence. The builder's own test header already says this honestly (`pm-role-payment.b20.test.ts:11-14`); it belongs in the service and in the report to the owner, not only in a test comment. **The load-bearing defence for rent after this batch is the invoice guard, at create and now at edit.**

## F3 — closed

`invoiceCalendarDay` (`FinancialValidation.ts:44-62`) on both period fields, create and update. Reading the date **as written** in an offset string is the right choice and is safe in both directions I was asked about:

- For the guard: the stored value is now always UTC midnight, so `utcDayOf` is the identity and the judged window can no longer shift.
- For `rent-postings.service.ts:104,126`: UTC midnight reads as the same calendar date in every zone east of UTC, and `isSupportedCompanyTimeZone` forbids west-of-UTC companies. The handover rule and the Property Management rule now agree on the same stored field, which was the actual defect.
- `.optional()` still short-circuits `undefined` on the update schema, as the test pins. An impossible date is refused.

Three residues, all Low. First, the validity check tests the month and the day but not the year, unlike the codebase's own `dateLabelFromKey` (`utils/business-timezone.ts:113-119`): `Date.UTC` maps years 0-99 to 1900-1999, so `"0026-11-01"` is silently accepted as 1926. One `&&` closes it: `day.getUTCFullYear() === Number(m[1])`. Second, nothing normalises rows already stored, and `utilities[].periodStart`/`periodEnd` are still `z.coerce.date()` while a utility-only invoice stores their span as its own period (`InvoiceController.ts:452-459`); so a non-midnight period can still exist on an invoice, and `updateInvoice` would carry it into the guard through the `existing.*` fallback. The cheap, safe fix is `utcDayOf` on the two fallbacks in the guard call rather than changing the utility fields, whose stored values feed the partial unique index. Third, `dueDate` on the same response still carries zod's old phrasing while the two period fields now say "Date is not valid" — one response, two phrasings for the same kind of fault. Cosmetic.

## F5 — closed in principle; **N2 (Medium)**: duplicate names defeat it

`feeWriteRaisesCharge` (`areas/pm/mandate/unit-fee-settings.service.ts:52-63`) is read per charge, the comparison happens before `ensureOpenMandate` so a refusal still opens no Mandate, and the cases I asked for are right: lowering, clearing, setting 0 and an all-zero first write are allowed; a raise, a first positive fee and a kind change are refused. The kind rule is sound — a percentage and a fixed amount cannot be ordered, so treating the change as a raise is the only safe reading, and an operator who wants out can write 0, which is allowed. A soft-deleted stored row reads as `null`, so re-adding a fee counts as a raise: correct under ADR-040 H6.

**N2.** `namedFeesOf` keeps a list and matches with `before.find(o => o.name === fee.name)`, so it compares each new fee against the **first** stored fee of that name and never counts how many there are. `additionalFeeSchema` allows 50 entries with no uniqueness on `name`, and `parseAdditionalFees` (`services/owner-ledger.service.ts:30-43`) posts one `OTHER_FEE` row per entry with no de-duplication. So, on a unit outside the role, stored `[Cleaning FIXED 50]` → write `[Cleaning FIXED 50, Cleaning FIXED 50]` raises nothing by this test and doubles what the owner is charged on every rent payment; `[Cleaning 50]` → `[Cleaning 40, Cleaning 40]` reads as a lowering and raises the charge by 30. That is exactly "a write that raises a charge while looking like a lowering". Smallest fix: fold both sides into a map keyed by name, summing the values, and compare per name — and, independently of this ruling, refuse duplicate names in `additionalFeeSchema`, since two fees of one name are a data fault that also reads as two identical lines on the Owner Ledger.

One note, not a defect: an all-zero write on a role-less unit is allowed and therefore opens a Management Mandate through `ensureOpenMandate`. Every live unit has one anyway (ADR-023) and no money moves.

## F10 — closed

Nothing needed changing; `pmUnitsPhrase` was already the lease's own mechanism. All three refusals are now pinned by a test that seeds a unit with no number and asserts the sentence begins "This unit is not in Property Management…". That is the right resolution of the finding.

## F6 — closed in substance, one gap

Verified by reading, not by running:

- **Business day vs UTC day:** `rent-payment-unit.b20.test.ts` now has 22:00Z on 30 September refused (01:00 on 1 October in Mogadishu, a role that ended that day), 20:59Z accepted, and 22:00Z on 9 August accepted against a role that began on the 10th. These genuinely fail if `businessDateOf` is swapped for `utcDayOf`, at both ends. Closed.
- **The inclusive last day:** 30-30 September and 1-30 September accepted, 1 September-1 October and 1-1 October refused, against a role whose exclusive `effectiveTo` is 1 October. That pins the boundary to the day, which is what was missing. Closed.
- **The rolled-back claim:** asserted on all three guards (`unitLettingGuard` empty after a refusal), which is what makes "Nothing was changed." a tested statement rather than a sentence. Closed.
- **The handlers:** the two new files use the `receipt-number-typed.rc1.test.ts` harness and cover the 409, the code, the sentence, no invoice written, no guard row, the deposit-only pass-through, the PUT that adds rent, and the note edit that must not be refused. Closed.
- **The gap, Low.** No test makes the **fee-settings** guard's day matter. `pmScopeToday` is still unpinned there, so a regression to `utcDayOf(new Date())` on that one guard would pass everything. Two lines: set the clock to 2026-08-09T22:00:00Z and assert flat 7, whose role begins on 10 August, is accepted. I would also like a handler case for a PUT that moves the **unit** and one that moves the **period**, since those are two of the three arms of `rentPlacementChanged` and only the rent arm is covered.

## The two existing tests, and the 19%

- **Re-pinning the two route messages: right.** The fixture moves exactly two strings out of 448 routes, same 400, same body shape, same field names; only zod's internal phrasing for an invalid date changed, and the new text is better English than "Invalid input: expected date, received Date". I read this as outside ADR-018's freeze, which is about the shape and meaning of a response, not about the wording zod emits for a malformed field. The evidence that nothing else moved is the characterisation itself.
- **The 30 s timeout: right in kind, generous in size.** Raising a timeout with the measured numbers written into the file is more honest than trimming the test, and a forced five-retry conflict crossing a 5 s default under full-suite load is a harness fact. I would have set 15 s: still four times the measured 3.5 s, but a real tenfold regression would then fail instead of passing at 29 s. Not worth a round trip on its own.
- **The 19% is not a performance finding.** In that test's world no `pmBuildingAttachment` is seeded, so the guard is **two reads and no writes** per attempt — ten extra in-memory reads across the five retries. Half a second for ten `findMany`s on a fake cannot be a per-query cost; it is `FakePrisma`'s per-transaction deep copy of every collection, or machine noise. It says nothing about MongoDB. The real question it gestures at is worth one line to the owner, separately: the guards add up to two reads and, in a ticked building, two writes to the unit's letting-guard document inside **every** rent-money transaction, and that document is now also written by the fee-settings screen and by every hand-made rent invoice, so it is a hotter contention point than Brief 19 designed it to be. Nobody has measured that against a database. Measure it before go-live; do not infer it from this number.

## What my verdict depends on the un-run suites showing

I am relying on the reported gates (tsc clean, 2349 passed with the 39 new tests, business-day zones 81/81) and I cannot verify them. Beyond that, the live MongoDB suites and the golden master must show:

1. **The letting-guard claim really rolls back in MongoDB.** `FakePrisma` models a conflict with a version counter, not with MongoDB's rules, and `claimOwnerChargeUnit` performs the guard document's first insert *inside* the writer's transaction, against the instruction in `unit-letting-guard.ts:24`. Three refusal sentences now say "Nothing was changed." on the strength of that rollback.
2. **No golden-master figure moves.** The period normalisation only touches newly written rows, so the baseline should be untouched; what I want to see confirmed is that no invoice response round-trips `periodStartDate`/`periodEndDate` differently (ADR-018) and that no fixture other than the two re-pinned strings shifts.
3. **The retrying writers still commit once** under a real write conflict with the guard inside the retried transaction — one invoice, one receipt number, one guard row, no duplicates.
4. **Nothing in the demo seed refuses.** It writes no period rows and uses `createFeeSettingsUnderMandate`, so it should not; a run confirms it.

If those four come back clean, nothing in this re-check changes the verdict. If 1 or 3 does not, it is Brief 19's arrangement that is in question, not this batch.

---

# Ruling J: review, Saturday 14 November 2026

Read of `git diff eca8775~1..46cc234` in the same worktree, now at `46cc234`: `b099734` (ruling J), `d3f0a84` (a direct test for the unreachable payment guard), `46cc234` (two robustness fixes, the integrator's). Five files, 311 insertions. Nothing compiled, run, installed or served; no port, no MongoDB, no run slot; the API tree is unchanged apart from the checkout.

The ruling: "let an invoice trust a running lease the way a payment trusts its invoice. Do not widen it beyond that."

## Verdict

**LAND.** The exception is built the narrow way the owner asked, and I could not find a way to use it to place rent on a flat the company does not manage. The structure is the reason it holds: the role is read first and **only a refusal** is looked at again, so every way the predicate answers "in" for a reason other than a role in force (no period rows, a building with no period, a unit that is not a live unit of a ticked building) is unreachable from inside the exception — the refusal itself proves none of them applies. The lease is re-read against the invoice's own unit and company inside the guard rather than trusted from the controller, and the period must lie wholly inside the lease. `d3f0a84` is the right answer to N1 and I would keep it exactly as written.

One thing the owner should hear, which is not a code defect (**J1**): the state this exception lifts cannot arise through the supported routes, while the contradiction he is most likely seeing on screen is its mirror image, which ruling J deliberately does not touch.

## 1. Can the exception put rent on a flat the company does not manage?

No, on four independent counts, each of which I tried to break.

- **The lease must be the invoice's own unit's.** `rent-invoice-unit.service.ts:58` queries `{ id, companyId, unitId: args.unitId, isDeleted: false }`. Naming another unit's perfectly good running lease lifts nothing, and so does another company's; both are tested. The guard does not rely on the controller having checked this, which is right — and the controller does check it anyway, on create at `InvoiceController.ts:370-382` (`unitId: body.unitId`) and on edit at `:869-882` (`unitId: nextUnitId`).
- **The edit path cannot be used to carry a lease onto another flat.** Moving an invoice to `out1` fails at the controller's lease lookup with 400 "Lease not found", whether the old lease is left in place or named explicitly; the handler test pins both and asserts the invoice is unchanged. To lift a refusal on flat X you must have a qualifying lease *on flat X*, which is the ruling.
- **A partly overlapping period lifts nothing.** `:69-70` requires `periodStart >= leaseFirst` and, when there is an end date, `periodEnd <= endDate`; otherwise the refusal stands whole. Not splitting the period is the right call for "narrowly": a manager who wants the covered part can invoice the covered part, and the uncovered part stays refused.
- **"Began inside the role" cannot be satisfied by an absence.** Because the exception runs only after a refusal, the unit is already known to be live and in a ticked building, so `unitIdsOutsidePm(..., leaseFirst, [unitId])` returning empty can only mean a role row was in force on that day. That is the single most important property of this design and it is worth keeping in the file comment.

The one place the exception is **wider than the automatic makers**, and it is informational rather than a defect (**J4, Low**): an open-ended lease (`endMs === null`) places no upper bound, so a hand-made invoice for a period years ahead is lifted, where `auto-invoice` bills the period containing today and the bulk run walks from the lease's start to the selected period. An in-role unit can already be invoiced that far ahead, so this creates no new class of document; I note it only because for an in-role unit a role with a future end date *would* have bounded it, and here nothing does.

Two things still standing behind the exception, which I checked rather than assumed: the handover rules (`assertInvoiceRentGoesToLiveOwner`, `rent-postings.service.ts:118`) are untouched, so rent for a period before a sale is still refused at the money; and the duplicate-period refusal is untouched.

## 2. Is "began while the unit held the role" read on the right day, the right way?

Yes, both.

- **The day.** `leaseFirst = utcDayOf(lease.startDate)` (`:68`), the same reading `lease.service.ts:283` uses when it judges a new lease's days. A lease date is a calendar day label, not an instant, so `utcDayOf` is correct here exactly as `businessDateOf` is correct for `paidAt`. The two conventions in this batch are now consistently applied by the kind of the input.
- **The way.** A single day, with no `through`. That is the only reading that works: asking for the role across the lease's whole span would be the lease-creation test, which the lease already passed when it was written, and it would refuse precisely the case the ruling is about. Re-testing only the first day is the weaker half of the creation test, deliberately and correctly.
- **`endDate` only, never `moveOutDate`:** right, and narrower than the alternative in the only direction it differs. `leaseBilledLastDay` (`lease.service.ts:90`) takes the *later* of the two on purpose, as a cautious reading for edits; taking `endDate` alone here matches what the rent run actually bills (`auto-invoice.service.ts:70` selects on `endDate`) and can only ever lift fewer days, never more.
- **The builder's third claim — "a lease that began outside the role can exist, so the check is live" — is true, and I can name the route.** `attachPmBuilding` dates each unit's role from the tick (`building-attachment.service.ts:245`), and `changePmBuildingUnits` refuses a unit change dated before the building's period began, so a building ticked in after its leases were written has roles dated later than those leases for ever. That is not a hypothetical; it is the normal shape of a go-live. See J1.

## 3. ACTIVE and PENDING

**PENDING belongs.** It is not a judgement call between two defensible readings; two independent places in the codebase already hold that a PENDING lease is an agreed service on that unit:

- `bulk-invoice-generate.service.ts:238` bills `status: { in: [ACTIVE, PENDING] }`, and its cursor walks from the lease's start collecting uninvoiced past periods as arrears, so the automatic maker will bill a PENDING lease for exactly the days in question. Matching it is the ruling ("the automatic run is honouring a rule we both accept").
- `openLettingsOfUnits` and `lettingsOnUnits` (`building-attachment.service.ts:158, 200`) both count ACTIVE **and** PENDING as a letting, and both **refuse to take a unit out of Property Management** while one exists. The system already says, in the place where it matters most, that a PENDING lease is a service the company has agreed to.

Excluding PENDING would have made the hand screen stricter than the bulk run and stricter than the detach guard, which is the asymmetry the ruling exists to remove. The residual is small and correctable: a PENDING lease that is later cancelled leaves invoices raised under the exception — but they are documents, cancelled and reversed like any other, and the bulk run would have raised the same ones. `auto-invoice` billing ACTIVE only is the odd one out of the three, and that difference predates this ruling.

Two small notes, neither worth changing: the bulk run also requires an active PRIMARY tenant and `isArchived: false`, where the exception requires only the latter (the invoice carries its own `tenantId`, chosen by the user, so the tenant test has no bearing on the role); and `lease.isArchived === true` at `:61` reads a `Boolean @default(false)` column, so the `=== true` form is exact in production.

## 4. Does anything change what the automatic run does?

**No.** The diff touches `InvoiceController.ts` (two call sites), `rent-invoice-unit.service.ts` and three test files, and nothing else. Neither `auto-invoice.service.ts` nor `bulk-invoice-generate.service.ts` imports or calls `guardRentInvoiceUnit`, directly or transitively — they were never judged by the role and still are not. The exception is strictly a narrowing of a refusal that exists only on the hand path, so by construction it can only let through what the runs already produce.

## 5. The tests — what would pass that should not

The service-level set is thorough and the refusal cases are all pinned: no lease named, a lease that began after the role ended, one that began before the role did, a period past the lease's end (with the 15th/16th boundary), a period before the lease's start, each non-billable status, archived, deleted, another unit's, another company's, a lease that does not exist, a unit that never held a role, and "nothing changes inside the role or in a building with no period". I tried to find a case among them that passes for the wrong reason and did not.

Three gaps, all Low:

- **J2 — the two tests that prove the ruling assert almost nothing.** `pm-role-invoice.b20.test.ts` uses `notRoleRefused`, which is `expect(status === 409 && code === CODE).toBe(false)` — **a 500 passes it**. That is exactly the failure mode the integrator hit during this very integration. So "creates rent for November on the running lease (not refused)" and "an edit that raises the rent … (not refused)" would both pass if the handler had blown up, and neither asserts that an invoice was written or that the rent changed. The positive half of ruling J is therefore the least-tested thing in the batch. Fix: assert `201` and one invoice row, `200` and `rentAmount: 400`, and tighten `notRoleRefused` to also require `status < 500`. Three lines, and it retires a whole class of silent pass. The same weakness sits on the older "deposit-only invoice (not refused)" case.
- **J3 — the integrator's own fix is untested, and its cause is still live one layer up.** Nothing seeds a lease with an unreadable `startDate` or `endDate`, so `:64-67` and the `try`/`catch` at `:96-98` are both unexercised; a refactor could reintroduce `utcDayOf(undefined)` and every test would stay green. More to the point, `Lease.startDate` is non-nullable in the schema, so the row that broke the three handler tests cannot exist in production — the real defect was in the fixtures, and the identical `.getTime()` pattern is still unprotected one layer up, at `InvoiceController.ts:915-918`, which reads `existing.periodStartDate.getTime()` and `existing.periodEndDate.getTime()`. There the database's non-null guarantee is the only protection, and `FakePrisma({schema: true})` does not fill required DateTimes, so the next handler test that seeds an invoice without period dates will produce a 500 that `notRoleRefused` happily accepts. I would not add a second defensive guard to the controller; I would complete the fixture helper and tighten the assertion.
- A test that the lookup failure leaves the 409 standing would be worth having, but `FakePrisma.failOn` throws from `create` only, so there is no cheap way to make `lease.findFirst` fail. Worth saying in the file rather than leaving it looking untested by oversight.

## The two robustness fixes (`46cc234`) — the right shape

Yes, both. Failing closed is the only correct direction for a guard whose job is to refuse: a lease whose days cannot be read proves nothing, so it lifts nothing; and a failure while *reading* the exception leaves the original refusal standing, logged. The ordering is right too — the lift is attempted only inside the `catch`, so the normal path is untouched and the slow path cannot change a 409 into a 500. I would keep both.

**On "can anything else here replace a refusal with a different answer":** two, both pre-existing and both Brief 19's rather than this batch's, now worth naming since the question has been asked.

1. `claimOwnerChargeUnit` runs **before** the rule and can raise `UnitLettingConflict` (code `P2034`). The runner retries five times; if all five lose, it propagates, and neither controller's catch recognises it — the client gets a 500 where the honest answer is "the unit was being changed at the same moment, try again" (the error's own message says exactly that). One arm in each catch would fix it.
2. `namePmUnits` runs **after** the decision to refuse, to put the unit's number in the sentence. It is a second read; if it fails, a correct 409 becomes a 500. Wrapping it so the refusal falls back to "This unit" would make the refusal unconditional, which is what a refusal should be.

## J1 — what the owner should be told (Medium; a scope finding, not a defect)

**The state ruling J lifts cannot be produced through the supported routes.** A role is ended in exactly two places — `changePmBuildingUnits` (`building-attachment.service.ts:297`) and `endPmBuilding` (`:333`) — and both run `openLettingsOfUnits` first (`:280`, `:327`), which refuses while the unit has an **ACTIVE or PENDING lease**, an unpaid invoice, or an owner balance not paid out. Nothing else writes `RentalUnit` (the handover listener only attaches or continues; no script backfills it). So "the role ended while a lease that began inside it is still running" cannot be reached by ticking, untickings, a handover, or a lease edit — a lease cannot be created or reactivated on a role-less unit either, because `assertUnitMayBeLet` refuses it.

That does not make the work wasted: it is correct, it matches the automatic makers exactly, it costs one read on a path that has already refused, and it removes a real inconsistency from the code even if today only imported or pre-guard data could show it. But it should be recorded as defensive, like the payment guard in N1, and `d3f0a84`'s honesty about that is the right precedent — ruling J's exception deserves the same sentence in its own file comment.

**And the contradiction the owner is most likely seeing is the mirror case, which J correctly does not touch.** A lease that began *before* its unit's role did — the normal shape after a building is ticked in mid-period, since roles are dated from the tick and a unit change cannot be back-dated before the building's period began — gets no lift: `unitIdsOutsidePm` on the lease's first day finds no role, so the refusal stands. The batch tests this as refused, which is faithful to "do not widen it beyond that". Meanwhile the bulk run walks from the lease's start and bills those same periods as arrears with no role check at all. So the owner's own sentence — "the automatic run is honouring a rule we both accept, and the hand screen is ignoring it" — applies word for word to a case that is reachable today and that ruling J leaves open. That is the still-open half of F4 from the first review. It is his call, not the builder's, and the builder was right not to take it.

## What this depends on the un-run suites showing

Unchanged from the re-check above, plus one: that no live lease row has a `startDate` the guard cannot read (the schema forbids it, so this is a check on the data, not the code), and that the golden master is untouched — ruling J can only turn a 409 into a success on the hand path, so no existing figure should move.

