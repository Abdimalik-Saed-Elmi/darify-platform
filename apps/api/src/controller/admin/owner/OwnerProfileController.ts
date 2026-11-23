import { Request, Response } from "express";
import { ensureOwnerPerson } from "@/areas/core/person.service";
import type { Prisma } from "@prisma/client";
import { LeaseStatus, UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitPlaceKey, unitPlaceNamer } from "@/utils/unit-place";
import { readRentalProfile, readRentalProfiles, rentalValuesFor, writeRentalFields } from "@/areas/pm/rental-profile/rental-profile.service";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  denyIfManagerBuildingDenied,
  managerBuildingIdFilter,
} from "@/utils/manager-scope";
import { deriveOccupancy, occupancyWire, type Occupancy } from "@/utils/occupancy";
import { getOwnerBalance } from "@/services/owner-ledger.service";
import { ensureOwnerTenantProfile } from "@/services/owner-tenant-profile.service";
import {
  resolveServiceChargeRate,
  serviceChargeRateUnitSelect,
  withServiceChargeOverride,
} from "@/services/service-charge-rate.service";
import { tenantWithUserSelect } from "@/utils/tenant-payload";
import { ownerServiceChargeTotals } from "@/services/owner-invoice/owner-invoice.service";
import {
  ownerProfileUnitsQuerySchema,
  ownerUnitServiceChargeSchema,
} from "@/validation/admin/owner/OwnerFinanceValidation";
import { ACTIVE_MANDATE_FEE_ROW_WHERE } from "@/areas/pm/mandate/mandate.service";

/**
 * Owner profile endpoints (issue 02): stat cards, per-Building counts, and the
 * server-paginated Units tab. Building managers (the manager router mounts
 * Owner.Routes too) only see Units in their assigned Buildings.
 */

type ActorRequest = Request & {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
};

async function findOwner(ownerId: string, companyId: string) {
  return prisma.user.findFirst({
    where: {
      id: ownerId,
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
    },
    select: {
      id: true,
      name: true,
      email: true,
      phone: true,
      isActive: true,
      createdAt: true,
    },
  });
}

/**
 * Active Ownerships of this Owner, narrowed to the manager's Buildings (and an
 * optional requested Building). Returns null after responding 403.
 */
function activeOwnershipWhere(
  req: Request,
  res: Response,
  companyId: string,
  ownerId: string,
  requestedBuildingId?: string | null,
): Prisma.OwnershipWhereInput | null {
  const scoped = managerBuildingIdFilter(req, requestedBuildingId || null);
  if ("denied" in scoped) {
    denyIfManagerBuildingDenied(req, res, requestedBuildingId ?? null);
    return null;
  }
  return {
    companyId,
    ownerId,
    isDeleted: false,
    isActive: true,
    unit: {
      isDeleted: false,
      ...(scoped.value !== undefined ? { buildingId: scoped.value } : {}),
    },
  };
}

const activeLeaseSelect = {
  where: { isDeleted: false, status: LeaseStatus.ACTIVE },
  orderBy: { startDate: "desc" as const },
  take: 1,
  select: { occupantType: true },
};

/*
 * ONE OCCUPANCY PATH (the owner, 23 November 2026, 17:00 section 1). `rented` is this response's
 * existing name for its one occupied figure and it now counts every Unit with a running Lease; it is
 * not renamed, because a rename is a new key and that is the owner's call, not this controller's.
 *
 * REVERSED 23 November 2026, after an independent review, and the reversal is the point of this
 * comment. It used to say `ownerOccupied` was gone "not kept at zero: a key that can only ever say 0
 * tells a screen the concept still exists". That was a style preference overriding an accepted ADR.
 * **The key stays at 0.** This is a frozen response (ADR-018) and the proof that no screen changed is
 * that the JSON is identical - and the key has ALWAYS emitted 0, because there are zero
 * owner-occupied rows in any database. Removing it bought tidiness and broke the owner page, which
 * computes `rented + ownerOccupied` and rendered **NaN** in its Occupied/Vacant card. The key goes
 * when the web app moves, in one cutover, which is where ADR-018 always said it would go.
 */
type OccupancyCounts = {
  total: number;
  /** Units with a running Lease (occupied). */
  rented: number;
  /** Always 0. Kept so the frozen response and the screens that add it up are unchanged. */
  ownerOccupied: number;
  vacant: number;
};

function emptyCounts(): OccupancyCounts {
  return { total: 0, rented: 0, ownerOccupied: 0, vacant: 0 };
}

function addOccupancy(counts: OccupancyCounts, occupancy: Occupancy) {
  counts.total += 1;
  if (occupancy === "OCCUPIED") counts.rented += 1;
  else counts.vacant += 1;
}

/** GET /owners/:ownerId/summary — stat cards + Units grouped by Building. */
export const getOwnerSummary = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownerId } = req.params;
    const owner = ownerId ? await findOwner(ownerId, companyId) : null;
    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }

    const where = activeOwnershipWhere(req, res, companyId, owner.id);
    if (!where) return;

    const [ownerships, balance, billing] = await Promise.all([
      prisma.ownership.findMany({
        where,
        select: {
          unit: {
            select: {
              id: true,
              propertyId: true,
              building: { select: { id: true, name: true } },
              leases: activeLeaseSelect,
              ...serviceChargeRateUnitSelect,
            },
          },
        },
      }),
      getOwnerBalance(owner.id, companyId),
      ownerServiceChargeTotals({
        companyId,
        ownerId: owner.id,
        scope: req.managerScope?.buildingIds ?? null,
      }),
    ]);

    // One active Ownership per Unit is the invariant; dedupe defensively.
    const seen = new Set<string>();
    const totals = emptyCounts();
    const byBuilding = new Map<
      string,
      { id: string | null; name: string } & OccupancyCounts
    >();
    const place = await unitPlaceNamer(prisma, ownerships.map((o) => o.unit));
    let monthlyServiceCharge = 0;
    let unitsWithoutRate = 0;

    // Phase 0 step 9 (ADR-005): the Management Charge override comes from the pm RentalProfile.
    for (const unit of await withServiceChargeOverride(prisma, ownerships.map((o) => o.unit))) {
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      const occupancy = deriveOccupancy(unit.leases[0] ?? null);
      addOccupancy(totals, occupancy);
      const placeKey = unitPlaceKey(unit);
      let bucket = byBuilding.get(placeKey);
      if (!bucket) {
        // The Building row as selected (id, name), or a Property group for a Unit with no Building.
        bucket = { ...(unit.building ?? { id: null, name: place(unit) }), ...emptyCounts() };
        byBuilding.set(placeKey, bucket);
      }
      addOccupancy(bucket, occupancy);
      const rate = resolveServiceChargeRate(unit);
      if (rate.amount == null) unitsWithoutRate += 1;
      else monthlyServiceCharge += rate.amount;
    }

    const buildings = Array.from(byBuilding.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    );

    return res.status(200).json({
      success: true,
      data: {
        owner,
        balance,
        units: totals,
        buildings,
        serviceCharge: {
          monthlyTotal: Math.round(monthlyServiceCharge * 100) / 100,
          unitsWithoutRate,
          // Balance still owed on unpaid Owner Invoices.
          outstanding: billing.outstanding,
          openInvoices: billing.openInvoices,
          // Owner Invoice Payments (not cancelled) dated this calendar year.
          paidThisYear: billing.paidThisYear,
        },
      },
    });
  } catch (error) {
    logger.error("Error fetching owner summary:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch owner summary",
    });
  }
};

/** GET /owners/:ownerId/units?page&limit&search&buildingId — Units tab. */
export const listOwnerUnits = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = ownerProfileUnitsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }
    const { page = 1, limit = 10, search, buildingId } = parsed.data;

    const { ownerId } = req.params;
    const owner = ownerId ? await findOwner(ownerId, companyId) : null;
    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }

    const base = activeOwnershipWhere(req, res, companyId, owner.id, buildingId);
    if (!base) return;

    const where: Prisma.OwnershipWhereInput = search
      ? {
          AND: [
            base,
            {
              OR: [
                {
                  unit: {
                    unitNumber: { contains: search, mode: "insensitive" },
                  },
                },
                {
                  unit: {
                    building: {
                      name: { contains: search, mode: "insensitive" },
                    },
                  },
                },
              ],
            },
          ],
        }
      : base;

    const [rows, totalItems] = await Promise.all([
      prisma.ownership.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: [
          { unit: { building: { name: "asc" } } },
          { unit: { unitNumber: "asc" } },
        ],
        select: {
          id: true,
          startDate: true,
          unit: {
            select: {
              id: true,
              unitNumber: true,
              floorNumber: true,
              unitType: true,
              building: { select: { id: true, name: true } },
              ...serviceChargeRateUnitSelect,
              unitTypeCatalog: {
                select: { id: true, name: true, serviceChargeRate: true },
              },
              feeSettings: {
                // Phase 0 step 8: the live row of the Unit's open Mandate (one row per Mandate now).
                where: ACTIVE_MANDATE_FEE_ROW_WHERE,
                take: 1,
                select: {
                  id: true,
                  serviceFeeType: true,
                  serviceFeeValue: true,
                  additionalFees: true,
                  isDeleted: true,
                },
              },
              leases: {
                ...activeLeaseSelect,
                select: {
                  id: true,
                  occupantType: true,
                  tenants: {
                    where: { isDeleted: false, isActive: true },
                    select: {
                      role: true,
                      tenant: { select: tenantWithUserSelect },
                    },
                  },
                },
              },
            },
          },
        },
      }),
      prisma.ownership.count({ where }),
    ]);
    // Phase 0 step 9 (ADR-005): the Management Charge override comes from the pm RentalProfile.
    const rentals = await readRentalProfiles(prisma, rows.map((r) => r.unit.id));

    const data = rows.map((row) => {
      const unit = { ...row.unit, serviceChargeOverride: rentalValuesFor(rentals, row.unit.id).serviceChargeOverride };
      const lease = unit.leases[0] ?? null;
      const occupancy = deriveOccupancy(lease);
      // Every running Lease shows its tenant. An owner-occupied Unit used to show none; the Owner
      // living in his own Unit is now that Lease's tenant and is listed as one (the owner, 23 November 2026, 17:00 section 1).
      const leaseTenant = lease
        ? lease.tenants.find((t) => t.role === "PRIMARY") ?? lease.tenants[0]
        : undefined;
      const tenant = leaseTenant?.tenant ?? null;
      const fee = unit.feeSettings[0];
      return {
        ownershipId: row.id,
        startDate: row.startDate,
        unit: {
          id: unit.id,
          unitNumber: unit.unitNumber,
          floorNumber: unit.floorNumber,
          building: unit.building,
          unitType: unit.unitTypeCatalog?.name ?? unit.unitType ?? null,
        },
        // The WIRE word (occupancyWire): a frozen response, and the web app keys its labels off it.
        occupancy: occupancyWire(occupancy),
        leaseId: lease?.id ?? null,
        tenant: tenant
          ? {
              id: tenant.id,
              name:
                tenant.displayName || tenant.user?.name || tenant.contactEmail || "Tenant",
              phone: tenant.contactPhone || tenant.user?.phone || null,
            }
          : null,
        feeSettings:
          fee && !fee.isDeleted
            ? {
                id: fee.id,
                serviceFeeType: fee.serviceFeeType,
                serviceFeeValue: fee.serviceFeeValue,
                additionalFees: fee.additionalFees,
              }
            : null,
        serviceCharge: {
          ...resolveServiceChargeRate(unit),
          override: unit.serviceChargeOverride ?? null,
          unitTypeRate: unit.unitTypeId
            ? unit.unitTypeCatalog?.serviceChargeRate ?? null
            : null,
        },
      };
    });

    return res.status(200).json({
      success: true,
      data,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    logger.error("Error listing owner units:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list owner units",
    });
  }
};

/**
 * PUT /owners/:ownerId/units/:unitId/service-charge — set or clear the Unit's
 * Owner Service Charge override (`serviceChargeOverride: null` falls back to
 * the Unit Type rate). Never touches Owner Invoices already issued.
 */
export const setOwnerUnitServiceCharge = async (
  req: ActorRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = ownerUnitServiceChargeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { ownerId, unitId } = req.params;
    const owner = ownerId ? await findOwner(ownerId, companyId) : null;
    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }

    const ownership = await prisma.ownership.findFirst({
      where: {
        companyId,
        ownerId: owner.id,
        unitId,
        isDeleted: false,
        isActive: true,
        unit: { isDeleted: false },
      },
      select: {
        unit: {
          select: {
            id: true,
            unitNumber: true,
            buildingId: true,
          },
        },
      },
    });
    if (!ownership) {
      return res.status(404).json({
        success: false,
        error: "This owner does not own that unit",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, ownership.unit.buildingId)) return;

    const next = parsed.data.serviceChargeOverride ?? null;
    // Phase 0 step 9 (ADR-005): the override is written to the pm RentalProfile by its single
    // writer, which also writes the Unit's ADR-018 mirror column (so Unit.updatedAt moves as before).
    const before = await readRentalProfile(prisma, ownership.unit.id);
    const updated = await prisma.$transaction(async (tx) => {
      const unit = await tx.unit.findUniqueOrThrow({
        where: { id: ownership.unit.id },
        select: { id: true, companyId: true, unitNumber: true, ...serviceChargeRateUnitSelect },
      });
      const rental = await writeRentalFields(tx, unit, { serviceChargeOverride: next });
      return { ...unit, serviceChargeOverride: rental.serviceChargeOverride };
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "UNIT",
      entityId: updated.id,
      oldData: { serviceChargeOverride: before.serviceChargeOverride },
      newData: { serviceChargeOverride: next },
      description: `Set Owner Service Charge override for unit ${updated.unitNumber} to ${
        next == null ? "none (use unit type rate)" : next
      }`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { ownerId: owner.id, module: "owner-service-charge" },
    });

    return res.status(200).json({
      success: true,
      data: {
        unitId: updated.id,
        override: updated.serviceChargeOverride ?? null,
        ...resolveServiceChargeRate(updated),
      },
      message: "Service charge updated",
    });
  } catch (error) {
    logger.error("Error setting unit service charge:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to update service charge",
    });
  }
};

/**
 * POST /owners/:ownerId/tenant-profile — the Owner's own Tenant profile, so he can be named on the
 * Lease of the Unit he lives in.
 *
 * One occupancy path (the owner, 23 November 2026, 17:00 section 1): "even the owner, if he wants to
 * live in his own unit, is handled as a tenant and as nothing else." A Lease names Tenant-profile
 * ids, so without this endpoint the screen's only route to the ruling's own case was to type the
 * Owner in again on the tenant screen — which is how an Owner acquires a second identity (ADR-024).
 *
 * IDEMPOTENT, AND THAT IS WHY IT IS A POST THAT ANSWERS 200 RATHER THAN 201. Asking twice returns
 * the same profile with `created: false`.
 *
 * CORRECTED TWICE ON 23 November 2026, and the second correction retracts the first. Worth reading
 * in order, because the mistake is one this project keeps making and I made it while naming it.
 *
 * It used to end "so a double-submit on the Lease screen CANNOT leave the Owner with two profiles".
 * That was false: the match is check-then-act - `findFirst` on `personId`, then `create` - and two
 * concurrent requests can both find nothing and both create. **A claim the database does not hold is
 * a sentence standing in for a constraint.**
 *
 * MY FIRST FIX WAS TO ADD THE CONSTRAINT: a partial unique index on (companyId, personId). A second
 * reviewer took it apart, and was right on every count:
 *   - **nothing called it.** No up script, no down script, no mongo test, no runtime call - so the
 *     sentence announcing it was itself a sentence standing in for a constraint. I wrote the very
 *     fault I was correcting, in the same paragraph that named it;
 *   - **it could not have worked.** Its `listIndexes` read copied `mandate-index.ts`, whose filter is
 *     plain equality. `src/areas/utility/bill-index.ts` documents at length that **Prisma cannot
 *     deserialise a `listIndexes` reply describing a `$type` partial filter** - it throws
 *     `Unknown tagged value` - so the second `ensure` call would throw and the drop was unreachable.
 *     The one precedent that applied was the one I did not read;
 *   - **and it asserted an invariant this system denies.** ADR-024: "A login linked to several tenant
 *     profiles is left unlinked, and logged." Several profiles for one Person is a state the design
 *     contemplates and handles. The service below says so in its own words - "Several profiles may
 *     legitimately share the Owner's Person (ADR-024 shares the Person; it does not promise one
 *     profile)" - so the index would have rejected legitimate data, and would have broken re-creating
 *     a profile after a soft delete, since its filter ignored `isDeleted`.
 *
 * SO THE INDEX IS GONE AND THIS IS WHAT IS ACTUALLY TRUE. Asking twice returns the first profile:
 * the service matches on `personId` and picks the OLDEST deterministically, so two identical calls
 * put the same tenant on the Lease. The call runs inside `prisma.$transaction`, so the create and
 * the Person link cannot be two steps - a failure between them would leave a profile with no
 * `personId`, which the next call would not find.
 *
 * WHAT IS NOT GUARANTEED, said plainly rather than papered over: two truly concurrent requests can
 * still produce two profiles. That is not corruption here - it is the state ADR-024 anticipates, and
 * the deterministic oldest-first match means the Lease screen keeps answering with the same one.
 * Making it impossible would need a decision about whether one-profile-per-Person is a rule at all,
 * which is ADR-024's to make and not this endpoint's.
 */
export const ensureOwnerTenantProfileEndpoint = async (
  req: ActorRequest,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownerId } = req.params;
    const owner = ownerId ? await findOwner(ownerId, companyId) : null;
    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }

    /*
     * THE OWNER'S PERSON IS MADE BEFORE THE TRANSACTION OPENS, not inside it. `ensureOwnerPerson` is
     * check-then-create, and `person.service.ts` states the rule for exactly this family of helpers:
     * "Inside a transaction MongoDB may answer the second insert with a write conflict instead of a
     * duplicate key; that aborts the caller's transaction... Callers that hold a transaction
     * therefore call this once BEFORE opening it (the HTTP controllers do), so that inside it this is
     * a read."
     *
     * This endpoint did the opposite until a reviewer caught it, 23 November 2026. The cost was
     * narrow and real: the FIRST ever double-submit for an owner who has no Person yet ended in a
     * 500, on the one endpoint whose docstring advertises idempotency. Nothing was written twice -
     * the partial unique index on `core_persons.userId` sees to that - so it was a wrong answer, not
     * corruption. Hoisting it makes the call inside the transaction a read, which is what the
     * convention is for.
     */
    await ensureOwnerPerson(prisma, owner.id);

    const profile = await prisma.$transaction((tx) =>
      ensureOwnerTenantProfile(owner.id, companyId, tx),
    );

    /*
     * Audited only when it CREATED something. An audit line for a lookup that changed nothing is
     * noise in the one record this project sells as true, and a reader cannot tell the two apart
     * once they are both in there.
     */
    if (profile.created) {
      await createAuditLog({
        action: "CREATE",
        entityType: "TENANT",
        entityId: profile.tenantId,
        newData: {
          displayName: profile.displayName,
          personId: profile.personId,
          ownerId: owner.id,
        },
        description: `Created the owner's own tenant profile for ${owner.name}, sharing his Person`,
        ipAddress: req.ip,
        userAgent: req.get("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId,
        metadata: { ownerId: owner.id, module: "owner-tenant-profile" },
      });
    }

    return res.status(200).json({
      success: true,
      data: profile,
      message: profile.created
        ? "Created the owner's tenant profile"
        : "The owner already has a tenant profile",
    });
  } catch (error) {
    logger.error("Error ensuring the owner's tenant profile:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to prepare the owner's tenant profile",
    });
  }
};
