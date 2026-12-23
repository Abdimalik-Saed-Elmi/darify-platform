import type { Prisma, UnitEventOrigin } from "@prisma/client";
import { recordSourceStates } from "@/business/core/unit-history.service";
import { leaseState } from "@/business/core/unit-history-rules";

/**
 * Property Management's side of Unit History (Phase 0 step 7; ADR-012). pm reads its own Leases and
 * hands core the current lease periods on a Unit; core decides which Unit Events to append.
 *
 * Called from pm's `syncUnitOccupancy`, which every Lease writer already calls after every Lease
 * change that can affect a Unit (create, status change, occupant change, unit change or swap,
 * delete). Both Units of a move or swap are synced, so a lease that left a Unit is withdrawn there.
 */
type Db = Prisma.TransactionClient;

export async function syncLeaseHistoryForUnit(db: Db, unitId: string, opts: { now?: Date; origin?: UnitEventOrigin } = {}): Promise<number> {
  const unit = await db.unit.findUnique({ where: { id: unitId }, select: { companyId: true } });
  if (!unit) return 0;
  const leases = await db.lease.findMany({
    where: { unitId },
    select: {
      id: true,
      startDate: true,
      endDate: true,
      terminatedAt: true,
      isDeleted: true,
      tenants: {
        where: { isDeleted: false },
        select: { tenantId: true, tenant: { select: { displayName: true, personId: true } } },
        orderBy: { tenantId: "asc" },
      },
    },
    orderBy: { id: "asc" },
  });
  if (!leases.length) {
    const any = await db.unitEvent.count({ where: { unitId, sourceKind: "LEASE" } });
    if (!any) return 0;
  }
  return recordSourceStates(db, {
    companyId: unit.companyId,
    unitId,
    module: "pm",
    sourceKind: "LEASE",
    rows: leases.map((l) => ({
      ref: l.id,
      state: leaseState({ tenantIds: l.tenants.map((t) => t.tenantId), startDate: l.startDate, endDate: l.endDate, terminatedAt: l.terminatedAt }),
      isDeleted: l.isDeleted,
      personIds: [...new Set(l.tenants.map((t) => t.tenant.personId).filter((p): p is string => !!p))],
      names: l.tenants.map((t) => t.tenant.displayName ?? ""),
    })),
    authorisedByPersonId: null,
    now: opts.now,
    origin: opts.origin,
  });
}

/** For writers that change a Lease's parties without changing Occupancy (adding or removing a co-tenant). */
export async function syncLeaseHistoryForLease(db: Db, leaseId: string): Promise<number> {
  const lease = await db.lease.findUnique({ where: { id: leaseId }, select: { unitId: true } });
  return lease ? syncLeaseHistoryForUnit(db, lease.unitId) : 0;
}
