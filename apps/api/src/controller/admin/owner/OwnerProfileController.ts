import { Request, Response } from "express";
import type { Prisma } from "@prisma/client";
import { LeaseStatus, UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import { unitPlaceKey, unitPlaceNamer } from "@/utils/unit-place";
import { readRentalProfile, readRentalProfiles, rentalValuesFor, writeRentalFields } from "@/business/pm/rental-profile/rental-profile.service";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { usePostgres } from "@/lib/db-provider";
import { pageAcrossMissingRelation } from "@/lib/missing-relation-sort";
import {
  denyIfManagerBuildingDenied,
  denyIfManagerOwnerDenied,
  managerBuildingIdFilter,
} from "@/utils/manager-scope";
import { deriveOccupancy, type Occupancy } from "@/utils/occupancy";
import {
  resolveServiceChargeRate,
  serviceChargeRateUnitSelect,
  withServiceChargeOverride,
} from "@/services/service-charge-rate.service";
import { tenantWithUserSelect } from "@/utils/tenant-payload";
import { ownerBalanceForScope, ownerServiceChargeTotals } from "@/services/owner-invoice/owner-invoice.service";
import {
  ownerProfileUnitsQuerySchema,
  ownerUnitServiceChargeSchema,
} from "@/validation/admin/owner/OwnerFinanceValidation";
import { ACTIVE_MANDATE_FEE_ROW_WHERE } from "@/business/pm/mandate/mandate.service";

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

type OccupancyCounts = {
  total: number;
  rented: number;
  ownerOccupied: number;
  vacant: number;
};

function emptyCounts(): OccupancyCounts {
  return { total: 0, rented: 0, ownerOccupied: 0, vacant: 0 };
}

function addOccupancy(counts: OccupancyCounts, occupancy: Occupancy) {
  counts.total += 1;
  if (occupancy === "RENTED") counts.rented += 1;
  else if (occupancy === "OWNER_OCCUPIED") counts.ownerOccupied += 1;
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
    if (await denyIfManagerOwnerDenied(req, res, companyId, owner.id, { orNew: true })) return;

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
      ownerBalanceForScope({
        companyId,
        ownerId: owner.id,
        scope: req.managerScope?.buildingIds ?? null,
      }),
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
    if (await denyIfManagerOwnerDenied(req, res, companyId, owner.id, { orNew: true })) return;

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

    // Ticket 68: the sort crosses Unit's OPTIONAL building, and PostgreSQL's LEFT JOIN NULL
    // sorts opposite to MongoDB's missing relation on both directions (measured; Prisma has
    // no `nulls` for a relation's field - measurement arm P3).
    const skip = (page - 1) * limit;
    const findOwnerships = (ownershipWhere: Prisma.OwnershipWhereInput, slice: { skip: number; take: number }) =>
      prisma.ownership.findMany({
        where: ownershipWhere,
        ...slice,
        // Ticket 70 review: building name + unitNumber is not total (building-less Units, Units in
        // same-named buildings, and two Ownerships of one Unit can tie). With LIMIT/OFFSET in
        // PostgreSQL a top-N sort may split a tie differently per page, so the PostgreSQL arm ends on
        // the Ownership's id (5 Dec: determinism wins). The MongoDB arm sends the orderBy it always sent.
        orderBy: usePostgres
          ? [{ unit: { building: { name: "asc" } } }, { unit: { unitNumber: "asc" } }, { id: "asc" }]
          : [{ unit: { building: { name: "asc" } } }, { unit: { unitNumber: "asc" } }],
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
      });
    let rows: Awaited<ReturnType<typeof findOwnerships>>;
    let totalItems: number;
    if (usePostgres) {
      // Ticket 70: BOUNDED. MongoDB's page is the building-less block (first, ascending) followed
      // by the rest, each already in the same order on both engines - so the two blocks are paged
      // separately in the database and concatenated: at most `limit` rows read, never the whole
      // matching set (ticket 68's post-fetch repartition read every matching Ownership per request).
      // The block predicate is the RELATION (`unit.building: { is: null }`), as the sort's LEFT JOIN sees it.
      const [total, missingCount] = await Promise.all([
        prisma.ownership.count({ where }),
        prisma.ownership.count({ where: { AND: [where, { unit: { building: { is: null } } }] } }),
      ]);
      totalItems = total;
      rows = await pageAcrossMissingRelation({
        skip,
        take: limit,
        missingCount,
        totalCount: total,
        direction: "asc",
        fetchBlock: (block, slice) =>
          findOwnerships(
            { AND: [where, { unit: { building: block === "missing" ? { is: null } : { isNot: null } } }] },
            slice,
          ),
      });
    } else {
      // The MongoDB arm: the one paged query it always ran (same where, skip, take, orderBy, select).
      [rows, totalItems] = await Promise.all([
        findOwnerships(where, { skip, take: limit }),
        prisma.ownership.count({ where }),
      ]);
    }
    // Phase 0 step 9 (ADR-005): the Management Charge override comes from the pm RentalProfile.
    const rentals = await readRentalProfiles(prisma, rows.map((r) => r.unit.id));

    const data = rows.map((row) => {
      const unit = { ...row.unit, serviceChargeOverride: rentalValuesFor(rentals, row.unit.id).serviceChargeOverride };
      const lease = unit.leases[0] ?? null;
      const occupancy = deriveOccupancy(lease);
      const leaseTenant =
        lease && occupancy === "RENTED"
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
        occupancy,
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
