import type { Prisma } from "@prisma/client";
import prisma from "@/lib/prisma";
import { pickActiveLease } from "@/utils/occupancy";
import { securityDepositHeld } from "@/services/financial/deposit-settlement.service";

/**
 * pm's answer to "is this Unit sold subject to a tenancy, and until when?" (brief 8 F, the hard part).
 *
 * Occupancy is a pm-only fact (ADR-005: no module other than pm may ask core whether a Unit is
 * occupied), and sales may not read pm (ADR-041(c)). So sales never asks. The composition root
 * (src/routes/admin/sales/**) calls this function and hands the plain value to the sales listing as
 * an injected reader; neither area imports the other.
 *
 * It reuses pm's own occupancy rule (utils/occupancy.ts: the Unit's active Lease, latest start wins)
 * and discloses the least a buyer needs (ADR-012 visibility: no tenant, rent or arrears):
 *   subjectToTenancy  the Unit has an active Lease. ONE OCCUPANCY PATH (the owner, 23 November
 *                     2026, 17:00 section 1): an owner-occupier's Lease used to be left out here
 *                     ("the seller is the occupier"). An Owner living in his own Unit is now that
 *                     Lease's tenant and nothing else, the handover passes his Lease to the buyer
 *                     like any other, and so the buyer is told of it like any other;
 *   tenancyEndsOn     its contract end, null when open-ended or when there is no tenancy.
 * Read-only.
 */

type Db = Prisma.TransactionClient;

export type TenancyEncumbrance = { subjectToTenancy: boolean; tenancyEndsOn: Date | null };

/**
 * Brief 9 B1, round 6 R6-LR-I-1: what the handover discloses to BOTH parties about a running
 * tenancy, so the deposit (held by the Company for the Tenant, with no Owner dimension) and the
 * move-out deduction (which stays with the Owner at move-out, R6-LR-I-1 (a)) are priced into the sale.
 * The same occupancy rule as readTenancyEncumbrance, plus whether a Security Deposit is HELD on that
 * Lease, by pm's own rule (securityDepositHeld: the deposit share of its Payments, less any applied
 * to rent). Booleans and a date only: no tenant, no amount, no rent, no arrears (ADR-012 visibility).
 * Read-only. Handed to core by the composition root (src/routes/admin/unit/UnitHandover.Routes.ts).
 */
export type TenancyDisclosure = { subjectToTenancy: boolean; depositHeld: boolean; leaseEndsOn: string | null };

export async function readTenancyDisclosure(db: Db, unit: { companyId: string; unitId: string }): Promise<TenancyDisclosure> {
  const leases = await db.lease.findMany({
    where: { unitId: unit.unitId, companyId: unit.companyId, status: "ACTIVE", isDeleted: false },
    select: { id: true, status: true, isDeleted: true, startDate: true, endDate: true },
  });
  const active = pickActiveLease(leases);
  if (!active) return { subjectToTenancy: false, depositHeld: false, leaseEndsOn: null };
  const held = await securityDepositHeld(unit.companyId, active.id, db);
  return { subjectToTenancy: true, depositHeld: held > 0, leaseEndsOn: active.endDate ? active.endDate.toISOString() : null };
}

export async function readTenancyEncumbrance(unit: { companyId: string; unitId: string }, db: Db = prisma): Promise<TenancyEncumbrance> {
  const leases = await db.lease.findMany({
    where: { unitId: unit.unitId, companyId: unit.companyId, status: "ACTIVE", isDeleted: false },
    select: { status: true, isDeleted: true, startDate: true, endDate: true },
  });
  const active = pickActiveLease(leases);
  if (!active) return { subjectToTenancy: false, tenancyEndsOn: null };
  return { subjectToTenancy: true, tenancyEndsOn: active.endDate ?? null };
}
