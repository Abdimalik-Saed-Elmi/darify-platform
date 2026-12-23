import type { MoneyWriterSite } from "./money-writers";

/**
 * EVERY PLACE IN `src` THAT CREATES A MONEY RECORD AGAINST A UNIT, and what stands over it.
 *
 * The owner's ruling I (14 November 2026): *"a run-time gate is only called by code that remembers
 * to call it; the pinned check is what catches the writer that forgets."* Eleven money paths were
 * found by accident, one at a time, over weeks. This list is how the twelfth is found on purpose:
 * **a money writer that is not on it fails the build.**
 *
 * THE RULES OF THIS LIST
 *
 *  - A new entry is never added to make a build pass. It is added when somebody can write the
 *    basis truthfully — which guard protects the site, or why it needs none.
 *  - "It already worked" is not a basis. Neither is "existing". The build refuses a basis under
 *    twenty characters, and refuses one that names a guard that does not exist.
 *  - A stale entry fails too, so the list cannot quietly describe code that is gone.
 *  - Six guards exist and are NOT folded onto one shape — the owner ruled that 35 hours for
 *    consistency rather than safety. A basis names the one that applies.
 *
 * WHAT THE LIST SAYS TODAY, read as a whole: six sites are guarded; the two automatic runs are
 * deliberately not (ruling J); five more are downstream of a document that was judged when it was
 * raised; and **three write money against a Unit with no Property Management check anywhere** —
 * the two service-charge sites and the fee row under a mandate. Those three are named here rather
 * than left to be discovered, which is the whole point of pinning them.
 */
export const KNOWN_MONEY_WRITERS: readonly MoneyWriterSite[] = [
  // ---- guarded by one of the six ----
  {
    site: "src/business/pm/invoices/infrastructure/invoice-write-handlers.ts::createInvoice::invoice",
    basis:
      "Guarded by guardRentInvoiceUnit (rulings G, J and K): a hand-made rent invoice is judged on its own days, lifted only by a running lease that covers them.",
  },
  {
    site: "src/business/pm/invoices/infrastructure/invoice-write-handlers.ts::createInvoice::utilityCharge",
    basis:
      "The same handler and the same guard: guardRentInvoiceUnit runs before the invoice and its service lines are written together.",
  },
  {
    site: "src/business/pm/payments/infrastructure/payment-handlers.ts::createPayment::financialPayment",
    basis:
      "Guarded by guardRentPaymentUnit (ruling G): a rent payment typed against a Unit with no invoice is judged on the day it was paid.",
  },
  {
    site: "src/controller/admin/rent/RentScheduleController.ts::createScheduleForLease::rentSchedule",
    basis:
      "Guarded by guardRentScheduleUnit (ruling C): a hand-made rent schedule row is judged on the days of its own period.",
  },
  {
    site: "src/business/pm/mandate/unit-fee-settings.service.ts::saveUnitFeeSettings::unitFeeSettings",
    basis:
      "Guarded by assertFeeSettingsUnitInPm (ruling G), which refuses a write that creates or raises a charge on a Unit outside Property Management, and claims the Unit with claimOwnerChargeUnit.",
  },
  {
    site: "src/services/owner-ledger.service.ts::postOwnerLedgerEntry::ownerLedgerTransaction",
    basis:
      "Its money caller, postOwnerRentCollection, claims the Unit with claimOwnerChargeUnit and reads the role before taking any fee (ruling K). The writer itself is shared by every ledger row, including top-ups and payouts, which are not per-Unit charges.",
  },

  // ---- deliberately not gated: the automatic runs (ruling J) ----
  {
    site: "src/services/financial/auto-invoice.service.ts::autoGenerateInvoicesForCompany::invoice",
    basis:
      "The monthly run, deliberately ungated: ruling J says the automatic makers bill a lease that is still running after its Unit's role has ended, because the service was agreed when the lease began. Recorded in rent-invoice-unit.service.ts.",
  },
  {
    site: "src/services/financial/bulk-invoice-generate.service.ts::createLeaseInvoice::invoice",
    basis:
      "The bulk run, the same ruling J reasoning, and a person chooses each line on the screen before it runs.",
  },
  {
    site: "src/services/financial/bulk-invoice-generate.service.ts::createLeaseInvoice::utilityCharge",
    basis:
      "The same run and the same selection: a service line is created only for a row the person ticked.",
  },

  // ---- downstream of a document that was judged when it was raised ----
  {
    site: "src/business/pm/payments/infrastructure/payment-handlers.ts::createBulkPayments::financialPayment",
    basis:
      "Every payment in the bulk screen is against an invoice, and that invoice was judged when it was raised; the handler refuses a typed Unit that is not the invoice's own.",
  },
  {
    site: "src/services/financial/waafi-invoice-payment.service.ts::finalizeWaafiPayTransaction::financialPayment",
    basis:
      "A gateway payment is always against an invoice that already exists, so the Unit was judged when that invoice was raised; this path records what the provider says happened.",
  },
  {
    site: "src/services/financial/deposit-settlement.service.ts::applyDepositSettlement::financialPayment",
    basis:
      "Settles a deposit held under a lease that was judged when it began; it moves money already held rather than charging the Unit anew.",
  },
  {
    site: "src/services/rent-schedule.service.ts::insertGeneratedSchedules::rentSchedule",
    basis:
      "Generated from a lease, which assertUnitMayBeLet judged over its own days when it was made and again whenever its dates were edited. Ruling C judges the hand-made row instead.",
  },
  {
    site: "src/business/pm/reservation/reservation.service.ts::convertReservation::financialPayment",
    basis:
      "The reservation service calls assertUnitsInPm before a Unit may be held, so the conversion to a lease and its non-cash payment stand on a Unit already judged.",
  },
  {
    site: "src/services/utility/utility-charge.service.ts::invoicePendingUtilityCharges::invoice",
    basis:
      "Raises a service-only invoice from charges that already exist; the judgement belongs to the charge, which is the site below.",
  },

  // ---- the owner-side run ----
  {
    site: "src/services/owner-invoice/owner-invoice.service.ts::createOwnerInvoice::ownerInvoice",
    basis:
      "The owner service-charge run reads the Property Management scope itself with unitIdsOutsidePm, and bills only the Units it returns as inside.",
  },
  {
    site: "src/services/owner-invoice/owner-invoice.service.ts::recordOwnerInvoicePayment::ownerInvoicePayment",
    basis:
      "A payment of an owner invoice that was raised by the run above, so the Units were judged when it was raised.",
  },

  // ---- NO Property Management check anywhere: named, not hidden ----
  {
    site: "src/services/utility/utility-charge.service.ts::recordUtilityCharge::utilityCharge",
    basis:
      "Guarded by assertUtilityChargeUnitInPm (the owner's fifth ruling, 16 November 2026): a service charge is judged on the days of its OWN period, never on today, in ruling C's shape and with its sentence. He ruled it with the reason: \"the question is not whether the water was used; it is whether we are the party entitled to bill for it. Outside the role we are not.\" No running-lease exception, unlike ruling J's invoices - he did not grant one. This was the last unguarded money writer on this list.",
  },
  {
    site: "src/business/pm/mandate/mandate.service.ts::createFeeSettingsUnderMandate::unitFeeSettings",
    basis:
      "NO Property Management check, and NO route reaches it: its only caller is the demo seed. The fee-settings endpoint goes through saveUnitFeeSettings, which is guarded. It is listed because an unguarded writer with no caller is one route away from being an eleventh door, and because a guard nothing reaches is a guard that rots.",
  },

  /* ------------------------------------------------------------------ the Association's money
   * Added 16 November 2026, 20:30 (the owner's ruling 3). These four are the whole of the
   * association's money in `src` today, and every one of them is inside the single writer that
   * §3.8.1 said already existed. The basis names that writer and says plainly what does NOT stand
   * over them, because a basis that implies more protection than there is would be the same fault as
   * the specification's.
   */
  {
    site: "src/business/assoc/levy-run.service.ts::issueLevy::levy",
    basis:
      "assertAssocMoneySingleWriter: inside the association's one money writer. The levy is raised from the budget and the participation quotas, and the amount is apportioned by quota - §3.8.1 control 2, the match to an approved fee line, is NOT built (measured at 51 hours and deferred by the owner on 16 November 2026), so nothing checks this against an authority to charge. Control 4, the three-way reconciliation, finds a discrepancy afterwards.",
  },
  {
    site: "src/business/assoc/levy-run.service.ts::runLevyRun::levyRun",
    basis:
      "assertAssocMoneySingleWriter: inside the association's one money writer. The run is the batch that raises the levies above; it records money only through them, and is listed because the pin is per SITE and a run that began creating rows of its own would otherwise arrive unnoticed.",
  },
  {
    site: "src/business/assoc/levy-payments.service.ts::recordLevyPayment::levyPayment",
    basis:
      "assertAssocMoneySingleWriter: inside the association's one money writer, and behind assertBooksOpenFor, so it cannot post into a period the books have closed. Money arriving is the safer direction - §3.8.1's controls 2 and 3 are about money LEAVING the association - and nothing here can move money out.",
  },
  {
    site: "src/business/assoc/levy-payments.service.ts::recordLevyPayment::levyAllocation",
    basis:
      "assertAssocMoneySingleWriter: inside the association's one money writer, in the same transaction as the levyPayment above. The allocation is how the payment is applied across levies; it moves no money of its own and cannot exceed the payment it belongs to.",
  },

  /* ------------------------------------------------------------------ the utility area's money
   * Added 17 November 2026, found while measuring "Record payment". A utility bill charges a tenant
   * real money and nothing pinned who may create one. No single-writer control is claimed here: §3.8.1
   * demands one writer for an ASSOCIATION's money and nothing demands one for a provider's, so these
   * entries do what the register is for - name the site, and say what does and does not stand over it.
   */
  {
    site: "src/controller/utility/UtilityBillController.ts::createBillRecord::utilityBill",
    basis:
      "No PM guard applies and none should: a utility bill is a SERVICE PROVIDER's charge to a tenant, not the company's charge against a Unit, and the provider has no books here (a UtilityCompany has no accounts and nothing posts a journal entry for a utility bill). What does stand over it: resolveUtilityContext scopes every write to the signed-in provider's assigned companies, and the route is UTILITY_ADMIN only. What does NOT: nothing stops two bills for one unit and one period - measured, and a partial unique index is the fix, with the duplicate count on the first-real-data gates.",
  },
  {
    site: "src/services/utility/bulk-utility-bill.service.ts::createBulkUtilityBillTx::bulkUtilityBill",
    basis:
      "The other direction: the COMPANY's bill from its provider, so it is the company's own expense and not a charge against a Unit - no PM guard applies. WHAT STANDS OVER IT: nothing but the route's own role check. I first wrote that assertBooksOpenFor stood here; it does not. The two calls in that file are on the PAYMENT paths (lines 184 and 260) and the bill-create path has none, upstream included - corrected 17 November 2026 after an independent review proved it at runtime. The consequence is worse than a missing refusal: postJournalEntry is called without strict, so for a bill dated before the Books Start Date the bill is created and its journal entry is SILENTLY SKIPPED - a company expense on the books with no entry behind it. Reported to the owner as a money finding; it is not fixed here, because adding the refusal changes what the bulk path does with money and that is its own change, reviewed on its own.",
  },
  {
    site: "src/services/utility/bulk-utility-bill.service.ts::recordBulkUtilityBillPaymentTx::bulkUtilityBillPayment",
    basis:
      "Paying the company's own provider bill: money out of the company's account, inside the same transaction as its posting, behind assertBooksOpenFor. It is the shape the tenant-facing Record payment does NOT yet have - an amount, a method, a reference, a recorder and a cancel path - and it is the model version (b) would be patterned on.",
  },
];
