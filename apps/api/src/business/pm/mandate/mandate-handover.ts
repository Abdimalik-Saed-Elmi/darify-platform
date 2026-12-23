import { DEFAULT_PERIOD_APPORTIONMENT } from "@/business/core/ownership-period";
import type { ManagementMandatePort } from "@/business/pm/management-mandate.port";
import { activeMandateForUnit } from "./mandate.service";

/**
 * The Management Mandate as a Unit handover needs it (#210; the port is business/pm/management-mandate.port.ts).
 *
 * IT WRITES NOTHING. Core's transferOwnership publishes the buyer's new Ownership to the Ownership observers inside the
 * handover's transaction, as openOwnership does, and this area's observer (mandate.service.ts, registered when it is
 * imported, which this file does) closes the seller's Mandate with its fee terms frozen, opens the buyer's and moves
 * the live fee row to it. One rule for every change of Owner. This reads back what that left, for the handover's answer
 * and its audit row.
 */
export const MANAGEMENT_MANDATE: ManagementMandatePort = {
  implemented: true,
  async ownerChanged(db, { companyId, unitId, transferDate, endedOwnershipIds, newOwnerships }) {
    // The seller's Mandate; or, when the Company itself was the seller, the Company's own, closed on the transfer day.
    const ended = await db.managementMandate.findMany({
      where: {
        companyId,
        unitId,
        isActive: false,
        isDeleted: false,
        endDate: transferDate,
        ownershipId: endedOwnershipIds.length ? { in: endedOwnershipIds } : null,
      },
      select: { id: true },
      orderBy: { id: "asc" },
    });
    const open = await activeMandateForUnit(db, unitId, companyId);
    // Joint buyers (#228): the open Mandate is still the seller's, so none was opened.
    const followsABuyer = !!open && newOwnerships.some((o) => o.ownershipId === open.ownershipId);
    return {
      endedMandateIds: ended.map((m) => m.id),
      openedMandateId: followsABuyer ? open.id : null,
      periodApportionment: open?.periodApportionment ?? DEFAULT_PERIOD_APPORTIONMENT,
    };
  },
};
