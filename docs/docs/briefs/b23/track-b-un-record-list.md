# Track B — Un-record: every record type, marked

For the owner, 16 November 2026. Asked for at 15:40: *"the list of every record type, each marked
correctable / withdrawable / neither. The list comes to me BEFORE a line is written."*

**Nothing was built and no source file was changed.** This is a reading of the code as it stands in
the API worktree `C:\dev\sukaan-wt\b15-int`, branch `spike/b19-int`, schema `prisma/schema.prisma`
(144 models).

## How to read it

The three words are used exactly as you defined them:

- **correctable** — edited in place after the fact.
- **withdrawable** — not edited; taken back by an explicit act, and the original stays readable.
- **neither** — no edit and no way back.

Each row carries **one** word: the strongest thing the code does to that record today. Where a
record is both (an invoice can be edited *and* cancelled) the note says so.

Two qualifications are used throughout:

- **"hidden"** means the way back is a soft delete (`isDeleted: true`): the row leaves every list.
  That fails your definition of withdrawable on the point that matters — *the original stays
  readable*. A bare soft delete is never what earns a row the word "withdrawable" here. Master data
  that can be edited is marked correctable and its soft delete is named in the note.
- **"no reason"** means the act takes no sentence from the person. Where one is required, the note
  says **reason required**.

All paths are relative to `src/` in that worktree. Every mechanism was found by locating the writer
— all 761 `create/update/delete` calls in non-test `src` and all 372 POST/PUT/PATCH/DELETE route
registrations — not by reading a model's name. Cancel, void, reverse, revoke and delete handlers
were read. The plain edit handlers for master data (building, unit, tenant, owner, staff and
catalogue rows) were located and their refusals checked, not read field by field.

This supersedes the marking in `docs/plans/UN-RECORD-the-list.md` (15 November), which used the
words differently ("correctable" there meant "a correcting record stands beside it"). Two things on
that list have since been fixed and are marked accordingly here: an invoice cancellation now
requires a reason (`controller/admin/financial/InvoiceController.ts:1022-1028`), and the two
platform refusals that answered 500 now answer 409 with a sentence
(`controller/global/company/CompanyController.ts:597-600`,
`controller/global/user/UserController.ts:331-334`).

**The count: 119 record types** (rows in section 5). **45 correctable, 34 withdrawable, 40
neither.** Of the 40, 21 are right as they are (history that must not move) and 19 are gaps.
Section 3 runs to 20 rows rather than 19 because it also names four records whose row carries
another word but which become "neither" at a certain point — a paid pay line, a closed sale, a
settled holding deposit, and a unit history entry of any kind but one — and groups the levy run
with its levies.

Of the 34 withdrawable, **18 take a required reason**; the other 16 are taken back by a date or a
status with no sentence asked for.

---

# 1. Money whose way back destroys or hides the record

**No posted money record has a hard delete as its *only* way back.** That is real and worth
saying: invoices refuse deletion by name, and every cancellation in the rent, supplier, utility and
levy paths goes through the books. But seven money records have a way back that erases or hides
what happened, and one of them leaves the books wrong.

| # | Record | What the code does | Where |
|---|---|---|---|
| **1** | **A payroll run** | **"Delete" marks it CANCELLED and hides it with no check of its state.** A run whose salaries were already *paid* can be deleted: the cash stays out of the account, the salary journal entries stay posted, nothing is reversed, no reason is taken — and the payslips vanish from the list, because the list leaves out payslips of a deleted run. Editing a processed or paid run is refused (`:487-494`); deleting one is not. **The worst thing on this page: money that left the bank, with no screen that shows it.** | `controller/admin/hrm/PayrollController.ts:972-988` (delete, no guard); `:933` (payslips filtered out); `services/hrm/payroll-money.service.ts:30` (the payment that is not undone) |
| 2 | An expense | After it is cancelled (properly, with a reason), an admin can delete it **permanently**: the row and its reason are erased. The reversed journal pair stays in the books pointing at a record that no longer exists. No reason taken. | `services/financial/expense-delete.service.ts:65`; route `routes/admin/expense/Expense.Routes.ts:33` |
| 3 | A shop sale | After it is voided (properly), "remove" hides it from every list "for good". A sale judged to have "touched nothing" is hidden **without the void and without a reason**. | `controller/admin/pos/PosController.ts:656-678` (the skip at `:672-678`) |
| 4 | A transfer between accounts | The books are reversed correctly, but the transfer is then hidden and the reason stored is the fixed words "Transfer deleted". Nobody is asked why. | `controller/admin/financial/BankDepositController.ts:132`; `services/books/event-postings.service.ts:111-135` |
| 5 | A salary advance | The unrecovered cash comes back and the return is posted — then the advance is hidden. No reason. | `controller/admin/hrm/AdvanceController.ts:153`; `services/hrm/payroll-money.service.ts:151-185` |
| 6 | A cash or bank account | Hidden with **no check that it is empty or unused**, no reason, no audit line. Only an association's account is protected. An account holding money can leave the Cash & Bank list while the ledger still carries its balance. | `controller/admin/financial/AccountController.ts:259-295` (the one guard ends at `:288`) |
| 7 | An owner's statement lines (rent share, fees, owner charge) | When the payment or expense behind them is cancelled, the lines are **hidden and every later running balance is rewritten**, rather than a counter-line being added. The payment itself stays visible as cancelled, so the trail survives — but not on the owner's statement. | `services/owner-ledger.service.ts:317-336`, `:345`; `services/owner-charge.service.ts:174` |

Two more that belong beside these:

- **The audit log can itself be hidden**, one line at a time, by platform staff
  (`controller/global/audit/AuditLogController.ts:433-436`, route `routes/global/auditRoutes.ts:20`).
  The record of who removed what is removable.
- **A draft pay line is hard-deleted**, and its payslip goes with it by cascade
  (`controller/admin/hrm/PayrollController.ts:897`; `prisma/schema.prisma:2653`). Draft only, so no
  money has moved — but with the expense above it is one of the two true hard deletes of a
  business record that a company user can reach.

---

# 2. Correctable records that a money figure depends on

An edit here moves a balance, a bill or a split. **None of these takes a reason**, except where
said.

| # | Record | What an edit moves | Where | What protects it today |
|---|---|---|---|---|
| 1 | A rent invoice | Its amounts, charges, period, tenant. The journal entry is reversed and posted again — so the books show the change, but with no stated reason, and the invoice itself shows only its new figures. | `controller/admin/financial/InvoiceController.ts:561`; re-post `:968` | Refused when cancelled (`:597`); total cannot go below what was paid (`:779`); tenant, unit and lease locked once paid |
| 2 | An expense | Its amount, account, owner charge. Cash difference, owner charge and journal entry all re-posted. | `controller/admin/expense/ExpenseController.ts:759`; `:947` | Refused when cancelled (`:788`) |
| 3 | A tenancy agreement | Rent, security deposit, dates. Every later invoice is raised from these. | `controller/admin/lease/LeaseController.ts:433` (`:500-503`) | Termination needs a reason (`:490`) |
| 4 | A rent period | Its dates and amount — what the next invoice says. | `controller/admin/rent/RentScheduleController.ts:220` | A period already paid through its invoice is locked (`:247`) |
| 5 | **A unit's fee terms** | The management fee and named fees — **the owner's share of every later rent payment.** Overwritten in place: the old figure is kept nowhere. | `areas/pm/mandate/unit-fee-settings.service.ts:71` (the overwrite at `:98`) | Refused outside Property Management when it raises a charge (`:87`) |
| 6 | **Who owns a unit** | Dates and shares — the rent split between co-owners and the levy apportionment. | `controller/admin/unit/OwnershipController.ts:179`; `areas/core/ownership.service.ts:82` | Leaves a CORRECTION entry in the unit's history (`:94`) — but no reason |
| 7 | An account's opening balance | The account's balance and its opening journal entry. | `controller/admin/financial/AccountController.ts:199`; `services/books/account-opening.service.ts:113` | Re-posted through the books |
| 8 | A ledger account's opening figure | The opening entry. | `services/books/accounting.service.ts:53` | Re-posted |
| 9 | The cost of stock received | Set once where missing; **every usage and every shop sale drawn from that batch is re-posted.** | `services/stock/stock.service.ts:566`; `services/shop/shop-postings.service.ts:84` | Only a *missing* cost can be set, once |
| 10 | How a payment is split across charges | Which income lines the money is counted under. | `services/financial/payment-split.service.ts:145`; route `routes/admin/accounting/Accounting.Routes.ts:49` | — |
| 11 | A draft payroll run and its lines | What will be paid. | `controller/admin/hrm/PayrollController.ts:465`, `:511` | Draft only (`:84`, `:487`) |
| 12 | Which plan version a company is on | What the company pays. | `services/subscription-plan.service.ts:248`; route `routes/global/plansRoutes.ts:47` | Deliberate by design; no reason taken |

**Three that are done right, for contrast** — each a correction with a reason that leaves the old
figure readable:

- **A deal's deposit** — a `DEPOSIT_CORRECTED` event with before, after, who, when and why; the
  cash and the liability move by the difference (`areas/sales/deal.service.ts:576`).
- **The system start date** — reason required, entries reversed by name
  (`services/books/books-start-change.service.ts:90`, `:98`).
- **A plan's price** — never edited; a new version is appended with a reason, and existing
  companies stay on the version they bought (`services/subscription-plan.service.ts:195`).

---

# 3. "Neither" that should be withdrawable — yours to rule on

Every money row here writes a journal entry or moves cash, and **nothing in the code can take it
back**: no cancel, no reversal, no edit. I listed every caller of `reverseJournalEntry` and
`syncJournalEntry`; none of these sources has one.

### Money

| # | Record | Why it matters | Where it is written |
|---|---|---|---|
| **1** | **An owner top-up** | Typed against the wrong owner, or twice, it cannot be undone by anyone. Cash moved, owner credited, journal posted. | `services/financial/owner-money.service.ts:35-56`; route `routes/admin/owner/Owner.Routes.ts:29` |
| **2** | **An owner payout** | The same, outbound: money recorded as paid to an owner. | `services/financial/owner-money.service.ts:71-93`; route `Owner.Routes.ts:30` |
| 3 | A paid salary line, and its payslip | Paid to the wrong person or for the wrong amount: no reversal. (And see section 1 row 1 — the run can be hidden instead.) | `services/hrm/payroll-money.service.ts:30`; `controller/admin/hrm/PayrollController.ts:565` |
| 4 | A levy run, and each unit's levy | A run issued against the wrong period or wrong quotas bills every owner and cannot be cancelled. The budget behind it also locks the moment the run exists. | `areas/assoc/levy-run.service.ts:631`; lock at `:205-210` |
| 5 | A tenant's payment on a shop account | Journal entry, no way back. `isDeleted` exists on the row and nothing ever sets it. | `services/shop/shop-account.service.ts:152` |
| 6 | Stock received | Only a missing cost can be filled in; a receipt typed with the wrong quantity cannot be undone. | `services/stock/stock.service.ts:387` |
| 7 | A supply used | Journal entry, no reversal. | `services/stock/supply-usage.service.ts:156` |
| 8 | A stock write-off | Journal entry, no reversal. The only remedy is a second adjustment the other way, which says nothing about the first. | `services/stock/stock.service.ts:664` |
| 9 | A deposit settlement or deposit refund at the end of a tenancy | Posted when the tenancy is terminated; a termination cannot be un-done and neither can the settlement. | `services/financial/rent-postings.service.ts:550`, `:616` |
| 10 | The outcome of a holding deposit (refunded / forfeited) | Final, and **no reason is taken**. A reservation forfeited by mistake stays forfeited. | `areas/pm/reservation/reservation.service.ts:421`, `:630` |
| 11 | A closed or forfeited sale | Final once closed; the deposit correction is refused from that point (`:586`). Your four real-estate rulings land here — the take-back should be designed with them, not after. | `areas/sales/deal.service.ts:463`, `:502` |
| 12 | A subscription payment marked paid | Platform staff mark it paid; nothing un-marks it. `CANCELLED` exists as a status and no person can reach it. | `services/platform-payment.service.ts:126`; route `routes/global/billingRoutes.ts:25` |
| 13 | A membership period | Extending a company's membership appends a period; a wrong extension cannot be withdrawn. | `services/membership.service.ts:54`, `:106` |

### History and papers

| # | Record | Why it matters | Where |
|---|---|---|---|
| 14 | A document or photograph | No delete or edit route for anyone. `Document.isDeleted` exists and nothing sets it: there is no `update` or `delete` on a document anywhere in the code. | `areas/core/document/document.service.ts:60` |
| 15 | A person | Created by `POST /persons`; **no edit and no removal.** `setPersonDeleted` still has no caller. A name typed wrongly on a standalone person stays wrong. | `routes/admin/person/Person.Routes.ts:13-16`; `areas/core/person.service.ts:95` |
| 16 | One owner in a chain of title | Add-only. It is read by the double-sale check, so a wrong link weakens that check silently. | `areas/sales/title/title-chain.service.ts:305` |
| 17 | A piece of title evidence | Add-only, and its file is a document (row 14). | `areas/sales/title/title-chain.service.ts:430` |
| 18 | A deal paper | Add-only. | `areas/sales/deal.service.ts:722` |
| 19 | A unit excluded from a levy | Reason required to record it, then *"never edited or deleted"*. An exclusion recorded for the wrong unit cannot be lifted. | `areas/assoc/levy-run.service.ts:339` |
| 20 | A unit history entry, other than a Property Management start date | The correction row exists and is exactly what you ruled on 13 November — but only two callers reach it, both for a PM start date. An ownership, lease, title or sales entry has no correction. | `areas/core/unit-history.service.ts:279`, `:352`; callers `areas/pm/rental-unit.service.ts:68`, `areas/pm/building-attachment.service.ts:744` |

### Editable, but can never be retired

Marked correctable in the full table, listed here because there is no way to close them:

- **An association** — amendable (`areas/assoc/association.service.ts:168`), never closable.
  `isDeleted` exists and nothing sets it.
- **A chain of title** — location editable (`areas/sales/title/title-chain.service.ts:219`), never
  withdrawable.
- **A supplier** (`services/supplier/supplier.service.ts:83`) and **a unit of measure**
  (`controller/admin/inventory/UnitsOfMeasureController.ts:45`) — no removal of any kind.

---

# 4. Where the system already does it well — the pattern to apply

Five shapes exist today. Each is complete: an explicit act, a date, a person, a required sentence,
and the original left readable.

1. **Cancel with a reason, reverse in the books, stay listed.** The row keeps `cancelledAt`,
   `cancelReason`, `cancelledById`; the journal entry is reversed by `reverseJournalEntry`
   (`services/books/books.service.ts:651`), which never deletes. Used by: a rent payment, an
   expense, an owner invoice and its payment, a supplier bill and its payment, a bulk utility bill
   and its payment, a levy payment, and (reason on the journal entry only) a rent invoice. **Ten
   record types. This is the shape for section 3's money rows.**
2. **An append-only cancellation row.** The budget is never touched; one `AssocBudgetCancellation`
   row says who, when and why, unique per budget (`areas/assoc/levy-run.service.ts:191`).
3. **Revoke as its own record.** A company override keeps its original reason and gains
   `revokedAt`, `revokedById`, `revokedReason` — *"taking a discount away is a decision too"*
   (`services/company-override.service.ts:131`).
4. **Never edit, always append.** An entitlement change appends an `EntitlementChange` with a
   required reason (`areas/platform/entitlements/entitlement.service.ts:100`, `:111`); a plan price
   appends a version; association quotas, shared parts and committee members are ended by date and
   re-added, never edited (`areas/assoc/association.service.ts:197`,
   `areas/assoc/building-attachment.service.ts:390`, `:417`).
5. **A correction that says it is a correction.** `recordUnitRoleCorrection` writes who, from what,
   to what and why, and leaves the original entry as written
   (`areas/core/unit-history.service.ts:279`); the deal deposit correction does the same for money
   (`areas/sales/deal.service.ts:576`).

**What is missing is not a design. It is reach**: shape 1 does not reach thirteen money records,
shape 5 does not reach most history, and thirty-odd soft deletes use none of them.

---

# 5. The full table

"Right" in the note = history that should not move. "Gap" = see section 3.

## Money

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Rent invoice (`Invoice`) | **withdrawable** | Cancel: `controller/admin/financial/InvoiceController.ts:992`, route `routes/admin/financial/Financial.Routes.ts:115`; books `services/financial/rent-postings.service.ts:167` | **Reason required** (`:1022-1028`, since 16 Nov). Refused while it has payments (`rent-postings.service.ts:231`). Delete refused by name (`:1068`). Also editable — section 2 row 1. The reason is stored on the reversing journal entry, not on the invoice: `Invoice` has no `cancelReason` column |
| Rent payment (`FinancialPayment`) | **withdrawable** | Cancel: `controller/admin/financial/PaymentController.ts:972`; `services/financial/payment-delete.service.ts:57`; books `services/financial/rent-postings.service.ts:433` | **Reason required** (`:998-1004`). Stays listed as cancelled. No edit route. A gateway payment is refunded instead (`:1141`, books `:493`), its reason defaulting to "Refunded" |
| How a payment is split | **correctable** | `services/financial/payment-split.service.ts:145`; route `routes/admin/accounting/Accounting.Routes.ts:49` | Money depends — section 2 row 10 |
| Expense (`Expense`) | **withdrawable** | Cancel: `controller/admin/expense/ExpenseController.ts:1004`, route `routes/admin/expense/Expense.Routes.ts:32`; books `services/financial/expense-money.service.ts:115` | **Reason required** (`:1026-1030`). Also editable (section 2 row 2). **Then permanently deletable — section 1 row 2** |
| Expense category | **correctable** | Edit `controller/admin/expense/ExpenseController.ts:230`; hide `:285` | Hide refused while expenses use it (`:302`). No reason |
| Cash or bank account (`Account`) | **correctable** | Edit `controller/admin/financial/AccountController.ts:138`; hide `:259` | **Section 1 row 6**: hidden with no balance check |
| An account's opening balance | **correctable** | `controller/admin/financial/AccountController.ts:199`; `services/books/account-opening.service.ts:113` | Money depends — section 2 row 7 |
| Payment method | **correctable** | Edit `controller/admin/financial/PaymentMethodController.ts:64`; hide `:104` | No reason, no audit |
| Transfer between accounts (`BankDeposit`) | **withdrawable** | Undo: `controller/admin/financial/BankDepositController.ts:132`; `services/books/event-postings.service.ts:111` | Books reversed. **Then hidden, with a fixed reason — section 1 row 4** |
| Cash movement (`AccountTransaction`) | **neither** | none today — written only by the cash-and-bank poster | Right. A reversal is a new row |
| Meter reading / service charge (`UtilityCharge`) | **neither** | Hide while unbilled only: `controller/admin/financial/UtilityChargeController.ts:366`; `services/utility/utility-charge.service.ts:529` | No edit. Once billed, the way back is cancelling the invoice; a wrong reading on a billed charge cannot be corrected on the charge. No reason |
| Owner top-up (`OwnerLedgerTransaction`) | **neither** | none today | **Gap — section 3 row 1** |
| Owner payout (`OwnerLedgerTransaction`) | **neither** | none today | **Gap — section 3 row 2** |
| Owner statement lines written by the system (rent share, fee, owner charge) | **withdrawable** | With their payment or expense: `services/owner-ledger.service.ts:317`; `services/owner-charge.service.ts:174` | By hiding, and rewriting running balances — section 1 row 7 |
| Owner invoice (`OwnerInvoice`, with its lines) | **withdrawable** | `services/owner-invoice/owner-invoice.service.ts:839`; route `Financial.Routes.ts:166`; books `services/books/owner-postings.service.ts:40` | **Reason required** (`:847`). Stays listed. The pattern |
| Owner invoice payment | **withdrawable** | `services/owner-invoice/owner-invoice.service.ts:1087`; route `Financial.Routes.ts:175`; books `owner-postings.service.ts:86` | **Reason required** (`:1095`). Its owner-statement line is hidden (`:1139`) |
| Supplier bill | **withdrawable** | `services/supplier/supplier-bill.service.ts:373`; route `routes/admin/supplier/SupplierAccount.Routes.ts:20` | **Reason required** (`:378`). The pattern |
| Supplier payment / payout | **withdrawable** | `services/supplier/supplier-bill.service.ts:340`; route `SupplierAccount.Routes.ts:21` | **Reason required** (`:345`) |
| Bulk utility bill | **withdrawable** | `services/utility/bulk-utility-bill.service.ts:292`; route `routes/admin/utility/BulkUtilityBill.Routes.ts:21` | **Reason required** (`:297`) |
| Bulk utility bill payment | **withdrawable** | `services/utility/bulk-utility-bill.service.ts:249`; route `BulkUtilityBill.Routes.ts:18` | **Reason required** (`:254`) |
| Hand-written journal entry | **withdrawable** | `services/books/accounting.service.ts:823`; route `routes/admin/accounting/Accounting.Routes.ts:58` | **Reason required** (`:831`). The pattern |
| Automatic journal entry and its lines | **neither** | none directly — reversed only through its source record (`services/books/books.service.ts:651`) | Right. Entries are never edited or deleted |
| Ledger account | **correctable** | `services/books/accounting.service.ts:332`; opening figure `:53` | Built-in accounts cannot be deactivated (`:361`). Opening figure: section 2 row 8 |
| Confirmed opening balances | **withdrawable** | Re-open: `services/books/opening-balances.service.ts:621`; route `Accounting.Routes.ts:61` | **Reason required** (`:628`) |
| System start date (`BooksSettings`) | **correctable** | `services/books/books-start-change.service.ts:90`; route `Accounting.Routes.ts:44` | **Reason required** (`:98`). A correction done right |
| Deposit settlement / refund at tenancy end | **neither** | none today | **Gap — section 3 row 9** |

## Property management

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Building | **correctable** | Edit `controller/admin/building/BuildingController.ts:633`; hide `:854` | Hide refused while it has units, staff or repairs (`:883-901`). No reason |
| Unit | **correctable** | Edit `controller/admin/building/BuildingUnitController.ts:874`; hide `:1008` | Hide checks ownerships and repairs only (`:1033-1044`) — **not tenancies or invoices** |
| Unit type | **correctable** | `controller/admin/unit-type/UnitTypeCompanyController.ts:320`; hide `:414` | No reason |
| Facility | **correctable** | `controller/admin/facility/FacilityCompanyController.ts:253`; hide `:338` | No reason |
| Repair request | **correctable** | Hide `controller/admin/maintenance/MaintenanceCompanyController.ts:399`; also `controller/admin/building/BuildingMaintenanceController.ts:424` | Its cost becomes an expense, which has its own way back |
| A building in Property Management (`PmBuildingAttachment`, with each unit's `RentalUnit`) | **withdrawable** | End: `areas/pm/building-attachment.service.ts:318`; route `routes/admin/building/PmBuildingAttachment.Routes.ts:15` | Ended by date, never deleted. Refused while lettings are open (`:328`). **Its start date is correctable with a required reason** (`:673`, `:422`), leaving a correction in the history — the pattern |
| Who owns a unit (`Ownership`) | **correctable** | `controller/admin/unit/OwnershipController.ts:179`; `areas/core/ownership.service.ts:82`; hide `OwnershipController.ts:261` | **Money depends — section 2 row 6.** A sale handover ends and opens rows by date (`ownership.service.ts:180`) |
| Management agreement (`ManagementMandate`) | **neither** | none directly — mirrors Ownership: `areas/pm/mandate/mandate.service.ts:61` | Right; it follows the ownership |
| A unit's fee terms (`UnitFeeSettings`) | **correctable** | `areas/pm/mandate/unit-fee-settings.service.ts:71`; route `routes/admin/owner/UnitOwnerExtras.Routes.ts:17` | **Money depends, no history — section 2 row 5** |
| Tenant | **correctable** | Edit `controller/admin/tenant/TenantController.ts:735`; hide `:1022` | Hide refused only for an active tenancy (`:1054`) — a tenant with unpaid invoices from an ended one can be hidden |
| Tenancy agreement (`Lease`) | **withdrawable** | Terminate: `controller/admin/lease/LeaseController.ts:1088`, route `routes/admin/lease/Lease.Routes.ts:20`; `services/lease.service.ts:656`. Archive `:968` | **Reason required** to terminate. Also editable (section 2 row 3). "Delete" hides it with its occupants and rent periods (`:896`, `:930-942`): refused with payments (`:921`), **allowed with unpaid invoices**. A termination cannot be un-done |
| Named occupant (`LeaseTenant`) | **correctable** | Edit: route `routes/admin/lease/LeaseTenant.Routes.ts:16`; hide `controller/admin/lease/LeaseTenantController.ts:286` | The primary tenant cannot be removed (`:307`) |
| Rent period (`RentSchedule`) | **correctable** | `controller/admin/rent/RentScheduleController.ts:220`; hide `:335`; regenerate `services/rent-schedule.service.ts:357` | Section 2 row 4. Paid periods locked |
| Holding reservation (`Reservation`) | **withdrawable** | Refund `areas/pm/reservation/reservation.service.ts:421`; forfeit `:630`; convert `:489`; routes `routes/admin/lease/Reservation.Routes.ts:9-12` | Stays visible with its outcome. **No reason required; the outcome is final — section 3 row 10** |
| Reservation event | **neither** | none — append-only | Right |
| Document / photograph (`Document`) | **neither** | none today | **Gap — section 3 row 14** |
| Unit history entry (`UnitEvent`) | **neither** | none, except a PM start date: `areas/core/unit-history.service.ts:279`, `:352` | Right that it is never deleted. **Gap that only one kind can be corrected — section 3 row 20** |
| Which staff look after a building (`StaffAssignment`) | **correctable** | `controller/admin/user/CompanyUsers.Controller.ts:242-292` | Replaced when the user's buildings are edited |

## Association

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Association | **correctable** | `areas/assoc/association.service.ts:168`; route `routes/admin/association/Association.Routes.ts:37` | Cannot be closed — section 3 |
| A building in an association (`AssocBuildingAttachment`) | **withdrawable** | End `areas/assoc/building-attachment.service.ts:454`; route `Association.Routes.ts:34` | Ended by date. Details editable (`:367`) |
| Shared part | **withdrawable** | `areas/assoc/building-attachment.service.ts:390` | *"Ended by date, never edited or deleted."* No reason |
| Committee member | **withdrawable** | `areas/assoc/building-attachment.service.ts:417` | Ended by date. No reason |
| A unit's membership and its quota (`AssocUnit`, `ParticipationQuota`) | **withdrawable** | `areas/assoc/association.service.ts:197` (`:237`, `:255`) | Old schedule ended by date, new one appended; refused unless the quotas total 100%. **Levy apportionment depends on it — and it is done right.** No reason |
| Budget (`AssocBudget`, with its months) | **withdrawable** | `areas/assoc/levy-run.service.ts:191`; route `routes/admin/assoc/Levy.Routes.ts:25` | **Reason required** (`:194-197`). The pattern. **Locks for ever once a levy run exists** (`:205`) |
| Budget cancellation | **neither** | none — one per budget, append-only | Right |
| Levy run | **neither** | none today | **Gap — section 3 row 4** |
| One unit's levy | **neither** | none today | **Gap — section 3 row 4** |
| Unit excluded from a levy | **neither** | none today | **Gap — section 3 row 19** |
| Levy payment (with its allocations) | **withdrawable** | Cancel `areas/assoc/levy-payments.service.ts:318`; correct `:383`; route `routes/admin/assoc/LevyPayment.Routes.ts:20` | **Reason required.** Stays listed as cancelled; journal reversed (`:368`). The pattern. There is no bare cancel route: "correct" cancels and optionally replaces |
| Levy re-opening | **neither** | none — written by the cancel | Right |
| Reconciliation run | **neither** | none — settled by a resolution, not removed | Right |
| Reconciliation resolution | **neither** | none — append-only, `areas/assoc/reconciliation.service.ts:293` | Right. Reason required to record it |

## Real estate

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| A building in sales (`SalesBuildingAttachment`) | **withdrawable** | End `areas/sales/building-attachment.service.ts:244`; route `routes/admin/sales/Sales.Routes.ts:31` | Ended by date |
| A unit in sales inventory | **withdrawable** | Detach `areas/sales/inventory-item.service.ts:56`; route `Sales.Routes.ts:25` | Refused while a listing is open (`:63`) |
| Listing | **withdrawable** | Withdraw `areas/sales/listing.service.ts:131`; route `Sales.Routes.ts:39` | Price and notes editable while the state allows (`:108`). No reason |
| Deal | **withdrawable** | Withdraw `areas/sales/deal.service.ts:435`; fall through `:440`; forfeit `:463`; routes `routes/admin/sales/Deal.Routes.ts:27-29` | A held deposit is refunded through the books. The note is optional. **Its deposit is correctable with a required reason** (`:576`). **Once closed: neither — section 3 row 11** |
| Deal event | **neither** | none — append-only | Right |
| Deal paper | **neither** | none today | **Gap — section 3 row 18** |
| Chain of title | **correctable** | `areas/sales/title/title-chain.service.ts:219`; route `routes/admin/sales/Title.Routes.ts:30` | Each edit is written to the unit's history with before and after — done right. Cannot be withdrawn |
| One owner in the chain (`TitleLink`) | **neither** | none today (the system ends a link when a sale closes, `:374`) | **Gap — section 3 row 16** |
| Title evidence | **neither** | none today | **Gap — section 3 row 17** |
| Double-sale hold | **withdrawable** | Resolve `areas/sales/double-sale.ts:890`; route `Title.Routes.ts:39` | A note of a minimum length, a date and a named person required. Once, and final. Cannot be cleared by a party to the deal |

## Platform

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Company | **correctable** | Edit: route `routes/global/index.ts:59`; active switch `:63`; hard delete `controller/global/company/CompanyController.ts:568` | Delete refused while it holds a building, unit, ownership, facility, unit type or document (`:581-602`). What a change of currency or time zone does to existing figures was not examined |
| Company settings (general, PDF, SMS, WhatsApp, payment gateway) | **correctable** | The settings controllers under `controller/settings/` and `controller/admin/setting/` | Overwritten in place. Not read handler by handler |
| Subscription plan | **withdrawable** | Retire `services/subscription-plan.service.ts:269`; un-retire `:283`; routes `routes/global/plansRoutes.ts:44-45` | Name and description editable (`:180`) |
| Plan price version | **neither** | none — appended by `services/subscription-plan.service.ts:195` | Right. The pattern: a price is a version |
| Which version a company is on | **correctable** | `services/subscription-plan.service.ts:248`; route `plansRoutes.ts:47` | Money depends — section 2 row 12 |
| Feature definition | **correctable** | `services/subscription-plan.service.ts:299`; remove `:313` | Removing one hard-deletes its row in every plan (`:316`) |
| Company override (discount, grant) | **withdrawable** | Revoke `services/company-override.service.ts:131`; route `routes/global/overridesRoutes.ts:18` | **Reason required, on the grant and on the revocation.** The pattern |
| Entitlement (a module switched on or off) | **withdrawable** | `areas/platform/entitlements/entitlement.service.ts:100`; route `routes/global/entitlementRoutes.ts:11` | **Reason required** (`:111`). Every change appends a row |
| Entitlement change | **neither** | none — append-only | Right |
| A user's module access | **correctable** | `areas/platform/entitlements/user-module-access.service.ts:78` | Overwritten; reason optional |
| Membership period | **neither** | none today | **Gap — section 3 row 13** |
| Subscription payment (`PlatformPayment`) | **neither** | none today | **Gap — section 3 row 12** |
| Promo code | **correctable** | Edit `services/promo-code.service.ts:143`; deactivate `:158` | Deactivation hides it |
| Promo code use | **neither** | none | Right |
| E-mail template (company and platform) | **correctable** | Hard delete `services/integration/email-template.service.ts:531`; `services/integration/platform-email-template.service.ts:365` | Built-in templates cannot be deleted; "restore default" exists |
| Platform integration settings | **correctable** | Routes `routes/global/integrationSettingsRoutes.ts:25-40` | Overwritten in place |
| Audit log entry | **neither** | Hide only: `controller/global/audit/AuditLogController.ts:433` | Right that it cannot be edited. **Wrong that it can be hidden — section 1** |

## People

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Person | **neither** | none today | **Gap — section 3 row 15** |
| Staff login (`User`) | **correctable** | Hide `controller/admin/user/CompanyUsers.Controller.ts:1019`; branch `controller/admin/branch/BranchUsers.Controller.ts:417`; platform hard delete `controller/global/user/UserController.ts:308` | Hard delete refused while it uploaded documents (`:326-335`) — and a document can never be removed, so such a login can never be deleted |
| Owner (a `User`) | **correctable** | Edit `controller/admin/owner/OwnerController.ts:329`; hide `:419` | Hide refused while units are owned (`:442`). The Person behind an owner is deliberately kept. **An owner with a balance and no current unit can be hidden** |
| Invitation to set a password | **withdrawable** | Superseded by a new one: `areas/platform/onboarding/user-invitation.service.ts:86` | System-managed |

## Stock, shop and HR

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Supplier | **correctable** | `services/supplier/supplier.service.ts:83`; route `routes/admin/supplier/Supplier.Routes.ts:16` | Never retirable — section 3 |
| Unit of measure | **correctable** | `controller/admin/inventory/UnitsOfMeasureController.ts:45` | Never retirable — section 3 |
| Supply category | **correctable** | `controller/admin/inventory/InventoryController.ts:204`; hide `:262` | No reason |
| Supply item | **correctable** | `controller/admin/inventory/InventoryController.ts:705`; hide `:834` | Hidden with no check of stock on hand |
| Stock received (`StockBatch`, and the older receipt rows) | **neither** | none today, except a missing cost: `services/stock/stock.service.ts:566` | **Gap — section 3 row 6.** Cost fill-in: section 2 row 9 |
| Supply used (`InventoryUsage`) | **neither** | none today | **Gap — section 3 row 7** |
| Stock write-off (`StockAdjustment`) | **neither** | none today | **Gap — section 3 row 8** |
| Stock drawn from a batch (`StockBatchDraw`) | **neither** | none — written by the system; returned when a sale is voided (`services/stock/stock.service.ts:511`) | Right |
| Shop product category | **correctable** | `controller/admin/pos/ProductController.ts:132`; hide `:190` | No reason |
| Shop product | **correctable** | `controller/admin/pos/ProductController.ts:564`; hide `:703` | No reason |
| Shop sale (with its lines) | **withdrawable** | Void `controller/admin/pos/PosController.ts:700`; `services/shop/shop-account.service.ts:226`; route `routes/admin/pos/Pos.Routes.ts:26` | **Reason required**; stock back, money back, journal reversed; stays listed as voided. **Then removable from every list — section 1 row 3** |
| Tenant's shop-account payment | **neither** | none today | **Gap — section 3 row 5** |
| Job title | **correctable** | `controller/admin/hrm/DesignationController.ts:97`; hide `:150` | No reason |
| Allowance | **correctable** | `controller/admin/hrm/AllowanceController.ts:97`; hide `:150` | No reason |
| Deduction | **correctable** | `controller/admin/hrm/DeductionController.ts:97`; hide `:150` | No reason |
| Salary structure (with its allowance and deduction rows) | **correctable** | `controller/admin/hrm/SalaryStructureController.ts:184`; hide `:274` | Child rows are replaced wholesale on every edit (`:41-44`). Feeds draft payroll only |
| Staff member (`Employee`) | **correctable** | `controller/admin/hrm/EmployeeController.ts:319`; hide `:512` | No reason, no audit |
| Salary advance | **withdrawable** | `controller/admin/hrm/AdvanceController.ts:153`; `services/hrm/payroll-money.service.ts:151` | Cash back and posted. **Then hidden, no reason — section 1 row 5.** No edit |
| Payroll run | **correctable** | Edit while draft `controller/admin/hrm/PayrollController.ts:465`; "delete" `:972` | **The worst defect on this page — section 1 row 1** |
| Pay line | **correctable** | Edit while draft `controller/admin/hrm/PayrollController.ts:511`; hard delete while draft `:872` | **Once paid: neither — section 3 row 3** |
| Payslip | **neither** | none today | **Gap** with the pay line (section 3 row 3). Deleted by cascade with a draft line |
| Utility provider (`UtilityCompany`) | **correctable** | `controller/admin/utility/UtilityCompanyController.ts:430`; hide `:560` | Its logins are hidden with it |
| Utility customer | **correctable** | `controller/utility/UtilityCustomerController.ts:164`; hide `:220` | No reason |
| Utility provider's bill (`UtilityBill`) | **withdrawable** | `controller/utility/UtilityBillController.ts:704`; route `routes/utility/index.ts:77` | Marked CANCELLED and stays. **No reason, no audit.** Also editable (`:410`). Not in the company's books |

## System

| Record type | Mark | The mechanism, with file:line | Note |
|---|---|---|---|
| Message sent (`OutboundMessage`) | **neither** | none | Right: a message cannot be unsent. Nothing can mark one "sent in error" |
| Bulk SMS and each SMS | **neither** | none | Right |
| Notification and its delivery | **neither** | none | Right |
| Invoice reminder sent | **neither** | none | Right |
| Gateway transaction (tenant and platform) | **neither** | none; a refund is its own act (`controller/admin/financial/PaymentController.ts:1141`) | Right |
| Posting failure alarm | **neither** | none | Right. An alarm that could be deleted would not be one |

**Left out, in one line:** pure joins and child rows covered by their parent's row
(`SubscriptionPlanFeature`, `SalaryStructureAllowance`, `SalaryStructureDeduction`,
`PosSaleLineItem`, `OwnerInvoiceLine`, `LevyAllocation`, `AssocBudgetMonth`, `JournalLine`), mirrors
kept in step by the system (`Property`, `Address`, `RentalProfile`), counters and guards
(`DocumentNumberCounter`, `PosSaleCounter`, `UnitLettingGuard`, `BooksRepostGuard`, `AlarmSeen`),
webhook and demo plumbing (`WaafiPayWebhookEvent`, `ScheduledDemoMessage`), and the utility
provider's own settings rows.

---

# 6. What I could not establish

- **Whether a real payroll run has ever been deleted after payment.** The code allows it; I read
  no data and ran nothing. If the live client has done it, there is cash out of an account with no
  visible record.
- **What a change of a company's currency or time zone does to figures already recorded.** Not
  examined.
- **The plain edit handlers for master data** were located and their refusals checked; I did not
  read every field they accept. If one of them writes a money field I have not listed, it is
  missing from section 2.
- **Nothing here was run.** Every claim is from reading the code; no test was written to prove a
  defect, so section 1 row 1 in particular is a reading, not a reproduction.

Built by one agent working alone, on Claude Fable 5.2 (`claude-fable-5-2`); not reviewed by a second agent.
