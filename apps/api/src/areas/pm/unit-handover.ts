import type { Prisma } from "@prisma/client";
import { HandoverRefused, type HandoverTarget, type OwnershipChangeListener } from "@/areas/core/unit-handover";
import { attachRentalUnit, listRentalUnitPeriods } from "@/areas/pm/rental-unit.service";
import { NO_MANDATE_YET, type ManagementMandatePort } from "@/areas/pm/management-mandate.port";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";

/**
 * Property Management's side of the unit handover (brief 8 section I). pm reads only its own
 * records and core: never sales or assoc.
 *
 * Two roles:
 *   - TARGET: the Unit comes into PM. pm's role table (RentalUnit, section F's minimal
 *     pm.rental_unit) attaches from the transfer date through F's attachRentalUnit, or CONTINUES when
 *     the Unit was already in PM while it was for sale (section F's hard part: both roles at once).
 *   - LISTENER on every change of Owner, whatever the target, because a tenanted Unit has a pm Lease
 *     whether it goes to PM or to an association.
 *
 * THE LEASE IS NOT WRITTEN. Not here, not by anything this calls: syncUnitOccupancy writes only the
 * Occupancy caches (Unit.status, Ownership.occupancyType) and appends lease Unit Events if the
 * Lease changed (it did not, so it appends none). The tenant keeps the same Lease, invoices,
 * schedules and receipts; the new Owner inherits the Lease by inheriting the Unit.
 *
 * WHY THE GUARD (ADR-046 M6-Q1 and M6-Q2, with today's code). Today's collection code credits rent
 * to the Unit's ACTIVE Owner at the moment of payment (owner-ledger.service.ts
 * postOwnerRentCollection: known-bugs row 9, reproduced in Phase 0 and fixed in Phase 1). After a
 * change of Owner, rent for a period before the change, collected after it, would go to the buyer;
 * M6-Q1 says it goes to the seller, whose Ownership covers the period. So the handover REFUSES while
 * the Unit has an open Invoice for a period that starts before the transfer date. With that guard,
 * every payment collected after the handover is for a period the buyer owns, and today's code puts
 * it on the right Owner. Likewise a transfer dated before Invoices or Management Charges already
 * issued for later periods is a back-dated change of Owner, which M6-Q2 allows only as a correction
 * that reverses and re-posts; that correction is not built, so it is refused too.
 */
type Db = Prisma.TransactionClient;

const MONEY_EPSILON = 0.005;

/** What blocks a change of Owner on this Unit at `transferDate`, in pm's records. Empty: none. */
export async function ownerChangeBlockers(db: Db, args: { companyId: string; unitId: string; transferDate: Date }) {
  const { companyId, unitId, transferDate } = args;
  const invoices = await db.invoice.findMany({
    where: { companyId, unitId, isDeleted: false, status: { not: "CANCELLED" } },
    select: { id: true, invoiceNumber: true, periodStartDate: true, periodEndDate: true, balance: true, status: true },
    orderBy: { periodStartDate: "asc" },
  });
  const view = (i: (typeof invoices)[number]) => ({
    invoiceNumber: i.invoiceNumber,
    periodStart: i.periodStartDate.toISOString(),
    periodEnd: i.periodEndDate.toISOString(),
    balance: i.balance,
    status: i.status,
  });
  const openBeforeTransfer = invoices.filter((i) => i.periodStartDate < transferDate && i.balance > MONEY_EPSILON).map(view);
  const issuedForLaterPeriods = invoices.filter((i) => i.periodStartDate >= transferDate).map(view);
  const chargeLines = await db.ownerInvoiceLine.findMany({
    where: { companyId, unitId, ownerInvoice: { status: { not: "CANCELLED" }, periodStart: { gte: transferDate } } },
    select: { ownerInvoice: { select: { invoiceNumber: true, periodStart: true } } },
  });
  const managementChargesForLaterPeriods = chargeLines.map((l) => ({
    invoiceNumber: l.ownerInvoice.invoiceNumber,
    periodStart: l.ownerInvoice.periodStart.toISOString(),
  }));
  return { openBeforeTransfer, issuedForLaterPeriods, managementChargesForLaterPeriods };
}

export function makePmHandover(mandate: ManagementMandatePort = NO_MANDATE_YET): { target: HandoverTarget; listener: OwnershipChangeListener } {
  const target: HandoverTarget = {
    module: "pm",
    acceptsJointOwnership: false,
    async check() {
      // Nothing beyond the Unit itself, which the caller has checked: any live Unit can be managed.
    },
    async attach(db, { companyId, unitId, on, context }) {
      const open = (await listRentalUnitPeriods(db, companyId, unitId)).find((p) => p.effectiveTo === null);
      if (open) return { module: "pm", roleKind: "PM_RENTAL_UNIT", ref: open.id, outcome: "CONTINUED" };
      // Section F's role service: its rules, its row, and the ROLE_ATTACHED Unit Event through core.
      const row = await attachRentalUnit(db, { companyId, unitId, effectiveFrom: on, context });
      return { module: "pm", roleKind: "PM_RENTAL_UNIT", ref: row.id, outcome: "ATTACHED" };
    },
  };

  const listener: OwnershipChangeListener = {
    module: "pm",
    async beforeOwnershipChange(db, { companyId, unitId, transferDate }) {
      const b = await ownerChangeBlockers(db, { companyId, unitId, transferDate });
      if (b.openBeforeTransfer.length) {
        throw new HandoverRefused(
          "RENT_OPEN_BEFORE_TRANSFER",
          "The Unit has unpaid Invoices for periods that start before the transfer date. Rent for those periods belongs to the seller (ADR-046 M6-Q1), but a payment recorded after the handover would be credited to the buyer. Settle or cancel them before the handover.",
          { invoices: b.openBeforeTransfer },
        );
      }
      if (b.issuedForLaterPeriods.length || b.managementChargesForLaterPeriods.length) {
        throw new HandoverRefused(
          "BACKDATED_TRANSFER_NEEDS_CORRECTION",
          "Invoices or Management Charges were already issued for periods from the transfer date onward, under the seller. A back-dated change of Owner is allowed only as a correction that reverses and re-posts them (ADR-046 M6-Q2), which is not built yet.",
          { invoices: b.issuedForLaterPeriods, managementCharges: b.managementChargesForLaterPeriods },
        );
      }
    },
    async afterOwnershipChange(db, { companyId, unitId, transferDate, transfer }) {
      // The new Ownership carries the Occupancy cache's default (VACANT); pm's single cache writer
      // fills it from the Unit's Lease, exactly as createOwnershipRecord does after openOwnership.
      const occupancy = await syncUnitOccupancy(unitId, db);
      const m = await mandate.ownerChanged(db, {
        companyId,
        unitId,
        transferDate,
        endedOwnershipIds: transfer.ended.map((o) => o.ownershipId),
        newOwnerships: transfer.began.map((o) => ({ ownershipId: o.ownershipId, personId: o.personId, ownerShare: o.ownerShare })),
        arrearsAssignedToBuyer: [],
      });
      return { occupancy, mandateImplemented: mandate.implemented, mandate: m };
    },
  };

  return { target, listener };
}
