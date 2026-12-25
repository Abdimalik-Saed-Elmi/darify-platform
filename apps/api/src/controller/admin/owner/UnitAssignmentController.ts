import { changeOwnership } from "@/business/core/ownership.service";
import { Request as ExpressRequest, Response } from "express";
import type { Prisma } from "@prisma/client";
import { LeaseStatus, UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import {
  BUILDING_ADDRESS_ID_SELECT,
  rebuildBuildingAddressFields,
} from "@/business/core/address/building-address-compat";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { usePostgres } from "@/lib/db-provider";
import { pageAcrossMissingRelation } from "@/lib/missing-relation-sort";
import { assertUnitInCompany } from "@/utils/unit-access";
import { denyIfManagerBuildingDenied, denyIfManagerOwnerLinkDenied, managerBuildingIdFilter, managerUnitIdsOutsidePm, ownerLedgerRowsFor } from "@/utils/manager-scope";
import {
  createOwnershipRecord,
  getActiveOwnershipForUnit,
} from "@/services/ownership-creation.service";
import {
  inferOccupancyType,
  ownershipOccupancyWhere,
  reconcileOwnershipOccupancy,
} from "@/services/ownership-occupancy.service";
import { syncUnitOccupancy } from "@/services/unit-occupancy.service";
import { readRentalProfile, readRentalProfiles, rentalValuesFor } from "@/business/pm/rental-profile/rental-profile.service";
import { deriveOccupancy, unitStatusCache } from "@/utils/occupancy";
import { ownerBalanceForScope } from "@/services/owner-ledger.service";
import { tenantWithUserSelect } from "@/utils/tenant-payload";
import {
  ownerBulkAssignSchema,
  unitAssignmentListQuerySchema,
  unitAssignmentUpsertSchema,
} from "@/validation/admin/owner/OwnerFinanceValidation";
import { ACTIVE_MANDATE_FEE_ROW_WHERE } from "@/business/pm/mandate/mandate.service";
import { AppError } from "@/utils/errors";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

const leaseTenantInclude = {
  where: { isDeleted: false, isActive: true },
  take: 3,
  orderBy: { role: "asc" as const },
  select: {
    id: true,
    role: true,
    tenant: { select: tenantWithUserSelect },
  },
};

function mapFeeSettings(
  fee:
    | {
        id: string;
        serviceFeeType: "PERCENTAGE" | "FIXED";
        serviceFeeValue: number;
        additionalFees: unknown;
        isDeleted: boolean;
      }
    | null
    | undefined,
) {
  if (!fee || fee.isDeleted) return null;
  return {
    id: fee.id,
    serviceFeeType: fee.serviceFeeType,
    serviceFeeValue: fee.serviceFeeValue,
    additionalFees: fee.additionalFees,
  };
}

/**
 * `outsidePm` (Brief 17): a manager's Units outside Property Management, left out of every total.
 * Empty (an administrator, or no Building with a Property Management period) adds no clause.
 */
async function assignmentMeta(
  companyId: string,
  buildingId?: string | { in: string[] },
  outsidePm: string[] = [],
) {
  const unitScope: Prisma.UnitWhereInput = {
    companyId,
    isDeleted: false,
    ...(buildingId !== undefined ? { buildingId } : {}),
    ...(outsidePm.length ? { id: { notIn: outsidePm } } : {}),
  };
  const ownershipScope: Prisma.OwnershipWhereInput = {
    companyId,
    isDeleted: false,
    isActive: true,
    ...(outsidePm.length ? { unitId: { notIn: outsidePm } } : {}),
    ...(buildingId !== undefined
      ? { unit: { buildingId, isDeleted: false } }
      : {}),
  };
  // Occupancy of owned Units is derived from their active Lease.
  const byOccupancy = (value: string) => ({
    AND: [ownershipScope, ownershipOccupancyWhere(value)],
  });

  const [assigned, rental, ownerOccupied, vacant, totalUnits] =
    await Promise.all([
      prisma.ownership.count({ where: ownershipScope }),
      prisma.ownership.count({ where: byOccupancy("RENTED") }),
      prisma.ownership.count({ where: byOccupancy("OWNER_OCCUPIED") }),
      prisma.ownership.count({ where: byOccupancy("VACANT") }),
      prisma.unit.count({ where: unitScope }),
    ]);

  return {
    assigned,
    rental,
    ownerOccupied,
    vacant,
    unassigned: Math.max(totalUnits - assigned, 0),
    totalUnits,
  };
}

/** GET /unit-assignments — units with ownership (recent) or unassigned */
export const listUnitAssignments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = unitAssignmentListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      buildingId,
      occupancyType,
      unassignedOnly,
      assignedOnly,
      page = 1,
      limit = 20,
    } = parsed.data;
    const skip = (page - 1) * limit;

    const buildingFilter = managerBuildingIdFilter(req, buildingId);
    if ("denied" in buildingFilter) {
      denyIfManagerBuildingDenied(req, res, buildingId ?? null);
      return;
    }

    const buildingScope = buildingFilter.value;

    // Frontend sends assignedOnly=true by default. If neither flag, treat as "all units".
    const mode: "assigned" | "unassigned" | "all" =
      unassignedOnly === true
        ? "unassigned"
        : assignedOnly === true || !!occupancyType
          ? "assigned"
          : "all";

    // Brief 17: a manager's list of Units and their owners is of the Units in Property Management.
    const outsidePm = await managerUnitIdsOutsidePm(req);
    const inPmOnly = outsidePm.length ? { id: { notIn: outsidePm } } : {};

    const meta = await assignmentMeta(companyId, buildingScope, outsidePm);

    if (mode === "assigned") {
      const unitBase: Prisma.UnitWhereInput = {
        isDeleted: false,
        ...(buildingScope !== undefined ? { buildingId: buildingScope } : {}),
        ...inPmOnly,
      };

      const where: Prisma.OwnershipWhereInput = {
        companyId,
        isDeleted: false,
        isActive: true,
        AND: [
          { unit: unitBase },
          ownershipOccupancyWhere(occupancyType),
          ...(search
            ? [
                {
                  OR: [
                    {
                      owner: {
                        name: { contains: search, mode: "insensitive" as const },
                      },
                    },
                    {
                      owner: {
                        email: { contains: search, mode: "insensitive" as const },
                      },
                    },
                    {
                      unit: {
                        unitNumber: {
                          contains: search,
                          mode: "insensitive" as const,
                        },
                      },
                    },
                    {
                      unit: {
                        building: {
                          name: {
                            contains: search,
                            mode: "insensitive" as const,
                          },
                        },
                      },
                    },
                  ],
                },
              ]
            : []),
        ],
      };

      const [ownerships, totalItems] = await Promise.all([
        prisma.ownership.findMany({
          where,
          skip,
          take: limit,
          orderBy: { updatedAt: "desc" },
          select: {
            id: true,
            occupancyType: true,
            startDate: true,
            endDate: true,
            isActive: true,
            ownerId: true,
            createdAt: true,
            updatedAt: true,
            owner: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
              },
            },
            unit: {
              select: {
                id: true,
                unitNumber: true,
                floorNumber: true,
                buildingId: true,
                building: { select: { id: true, name: true } },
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
                  where: { isDeleted: false, status: LeaseStatus.ACTIVE },
                  take: 1,
                  orderBy: { startDate: "desc" },
                  select: {
                    id: true,
                    occupantType: true,
                    status: true,
                    rentAmount: true,
                    tenants: leaseTenantInclude,
                  },
                },
              },
            },
          },
        }),
        prisma.ownership.count({ where }),
      ]);

      await reconcileOwnershipOccupancy({
        companyId,
        unitIds: ownerships.map((o) => o.unit.id),
      });
      // Phase 0 step 9 (ADR-005): rents come from the pm RentalProfile.
      const rentals = await readRentalProfiles(prisma, ownerships.map((o) => o.unit.id));

      const data = ownerships.map((row) => {
        const activeLease = row.unit.leases[0] ?? null;
        const occupancyTypeResolved = inferOccupancyType({
          activeLeaseOccupantType: activeLease?.occupantType,
        });
        const primaryTenant =
          activeLease?.tenants?.[0]?.tenant ?? null;

        return {
          id: row.unit.id,
          unitNumber: row.unit.unitNumber,
          floorNumber: row.unit.floorNumber,
          status: unitStatusCache(deriveOccupancy(activeLease)),
          monthlyRent: rentalValuesFor(rentals, row.unit.id).monthlyRent,
          buildingId: row.unit.buildingId,
          building: row.unit.building,
          updatedAt: row.updatedAt,
          assignment: {
            id: row.id,
            occupancyType: occupancyTypeResolved,
            startDate: row.startDate,
            endDate: row.endDate,
            isActive: row.isActive,
            ownerId: row.ownerId,
            createdAt: row.createdAt,
            updatedAt: row.updatedAt,
            owner: row.owner,
          },
          activeLease: activeLease
            ? {
                id: activeLease.id,
                occupantType: activeLease.occupantType,
                status: activeLease.status,
                rentAmount: activeLease.rentAmount,
                tenant: primaryTenant
                  ? {
                      id: primaryTenant.id,
                      displayName: primaryTenant.displayName,
                      contactEmail: primaryTenant.contactEmail,
                      contactPhone: primaryTenant.contactPhone,
                    }
                  : null,
              }
            : null,
          feeSettings: mapFeeSettings(row.unit.feeSettings[0]),
        };
      });

      return res.status(200).json({
        success: true,
        data,
        meta,
        pagination: {
          page,
          limit,
          totalItems,
          totalPages: Math.max(Math.ceil(totalItems / limit), 1),
        },
      });
    }

    // Unassigned or all units (unit-centric)
    const where: Prisma.UnitWhereInput = {
      companyId,
      isDeleted: false,
      ...(buildingScope !== undefined ? { buildingId: buildingScope } : {}),
      ...inPmOnly,
      ...(search
        ? {
            OR: [
              { unitNumber: { contains: search, mode: "insensitive" } },
              {
                building: {
                  name: { contains: search, mode: "insensitive" },
                },
              },
            ],
          }
        : {}),
      ...(mode === "unassigned"
        ? {
            ownerships: {
              none: { isDeleted: false, isActive: true },
            },
          }
        : {}),
    };

    // Ticket 68: this sort crosses Unit's OPTIONAL building, and PostgreSQL's LEFT JOIN NULL
    // sorts opposite to MongoDB's missing relation on both directions (measured; Prisma has
    // no `nulls` for a relation's field - measurement arm P3).
    const findUnits = (unitWhere: Prisma.UnitWhereInput, slice: { skip: number; take: number }) =>
      prisma.unit.findMany({
        where: unitWhere,
        ...slice,
        // Ticket 70 review: building name + unitNumber is not total (building-less Units, and Units in
        // same-named buildings, can tie). With LIMIT/OFFSET in PostgreSQL a top-N sort may split a tie
        // differently per page, so the PostgreSQL arm ends on the row's id (5 Dec: determinism wins).
        // The MongoDB arm sends the orderBy it always sent.
        orderBy: usePostgres
          ? [{ building: { name: "asc" } }, { unitNumber: "asc" }, { id: "asc" }]
          : [{ building: { name: "asc" } }, { unitNumber: "asc" }],
        select: {
          id: true,
          unitNumber: true,
          floorNumber: true,
          unitType: true,
          buildingId: true,
          updatedAt: true,
          building: { select: { id: true, name: true } },
          ownerships: {
            where: { isDeleted: false, isActive: true },
            take: 1,
            orderBy: { startDate: "desc" },
            select: {
              id: true,
              occupancyType: true,
              startDate: true,
              endDate: true,
              isActive: true,
              ownerId: true,
              createdAt: true,
              updatedAt: true,
              owner: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                  phone: true,
                },
              },
            },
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
            where: { isDeleted: false, status: LeaseStatus.ACTIVE },
            take: 1,
            orderBy: { startDate: "desc" },
            select: {
              id: true,
              occupantType: true,
              status: true,
              rentAmount: true,
              tenants: leaseTenantInclude,
            },
          },
        },
      });
    let units: Awaited<ReturnType<typeof findUnits>>;
    let totalItems: number;
    if (usePostgres) {
      // Ticket 70: BOUNDED. MongoDB's page is the building-less block (first, ascending) followed
      // by the rest, each already in the same order on both engines - so the two blocks are paged
      // separately in the database and concatenated: at most `limit` rows read, never the whole
      // matching set (ticket 68's post-fetch repartition read every matching Unit per request).
      // The block predicate is the RELATION (`building: { is: null }`), as the sort's LEFT JOIN sees it.
      const [total, missingCount] = await Promise.all([
        prisma.unit.count({ where }),
        prisma.unit.count({ where: { AND: [where, { building: { is: null } }] } }),
      ]);
      totalItems = total;
      units = await pageAcrossMissingRelation({
        skip,
        take: limit,
        missingCount,
        totalCount: total,
        direction: "asc",
        fetchBlock: (block, slice) =>
          findUnits({ AND: [where, { building: block === "missing" ? { is: null } : { isNot: null } }] }, slice),
      });
    } else {
      // The MongoDB arm: the one paged query it always ran (same where, skip, take, orderBy, select).
      [units, totalItems] = await Promise.all([findUnits(where, { skip, take: limit }), prisma.unit.count({ where })]);
    }

    await reconcileOwnershipOccupancy({
      companyId,
      unitIds: units.map((u) => u.id),
    });
    // Phase 0 step 9 (ADR-005): rents come from the pm RentalProfile.
    const rentals = await readRentalProfiles(prisma, units.map((u) => u.id));

    const data = units.map((u) => {
      const rawAssignment = u.ownerships[0] ?? null;
      const activeLease = u.leases[0] ?? null;
      const resolvedOccupancy = rawAssignment
        ? inferOccupancyType({
            activeLeaseOccupantType: activeLease?.occupantType,
          })
        : null;
      const primaryTenant = activeLease?.tenants?.[0]?.tenant ?? null;

      return {
        id: u.id,
        unitNumber: u.unitNumber,
        floorNumber: u.floorNumber,
        unitType: u.unitType,
        status: unitStatusCache(deriveOccupancy(activeLease)),
        monthlyRent: rentalValuesFor(rentals, u.id).monthlyRent,
        buildingId: u.buildingId,
        building: u.building,
        updatedAt: rawAssignment?.updatedAt ?? u.updatedAt,
        assignment: rawAssignment
          ? {
              ...rawAssignment,
              occupancyType: resolvedOccupancy!,
            }
          : null,
        activeLease: activeLease
          ? {
              id: activeLease.id,
              occupantType: activeLease.occupantType,
              status: activeLease.status,
              rentAmount: activeLease.rentAmount,
              tenant: primaryTenant
                ? {
                    id: primaryTenant.id,
                    displayName: primaryTenant.displayName,
                    contactEmail: primaryTenant.contactEmail,
                    contactPhone: primaryTenant.contactPhone,
                  }
                : null,
            }
          : null,
        feeSettings: mapFeeSettings(u.feeSettings[0]),
      };
    });

    return res.status(200).json({
      success: true,
      data,
      meta,
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    logger.error("Error listing unit assignments:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list unit assignments",
    });
  }
};

/** GET /units/:unitId/assignment — rich assignment detail */
export const getUnitAssignment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    await reconcileOwnershipOccupancy({ companyId, unitIds: [unitId] });

    const fullUnit = await prisma.unit.findFirst({
      where: { id: unitId, companyId, isDeleted: false },
      select: {
        id: true,
        unitNumber: true,
        floorNumber: true,
        rooms: true,
        bathrooms: true,
        sizeSqm: true,
        unitType: true,
        buildingId: true,
        building: {
          select: { id: true, name: true, address: true, location: true, ...BUILDING_ADDRESS_ID_SELECT },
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
        ownerships: {
          where: { isDeleted: false, isActive: true },
          take: 1,
          orderBy: { startDate: "desc" },
          select: {
            id: true,
            occupancyType: true,
            startDate: true,
            endDate: true,
            isActive: true,
            ownerId: true,
            createdAt: true,
            updatedAt: true,
            owner: {
              select: {
                id: true,
                name: true,
                email: true,
                phone: true,
                isActive: true,
                createdAt: true,
              },
            },
          },
        },
        leases: {
          where: { isDeleted: false },
          orderBy: { startDate: "desc" },
          take: 5,
          select: {
            id: true,
            contractNumber: true,
            status: true,
            occupantType: true,
            rentAmount: true,
            securityDeposit: true,
            startDate: true,
            endDate: true,
            paymentFrequency: true,
            tenants: {
              where: { isDeleted: false },
              select: {
                id: true,
                role: true,
                isActive: true,
                tenant: { select: tenantWithUserSelect },
              },
            },
          },
        },
      },
    });

    if (!fullUnit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    // Address fields come from the Building's Address (ADR-029, ADR-018 shim).
    await rebuildBuildingAddressFields(prisma, [fullUnit.building]);
    // Phase 0 step 9 (ADR-005): the rent comes from the pm RentalProfile.
    const rental = await readRentalProfile(prisma, fullUnit.id);

    const ownership = fullUnit.ownerships[0] ?? null;
    const activeLease =
      fullUnit.leases.find((l) => l.status === LeaseStatus.ACTIVE) ?? null;
    const occupancyType = ownership
      ? inferOccupancyType({
          activeLeaseOccupantType: activeLease?.occupantType,
        })
      : null;

    const [balance, ledgerTransactions, recentInvoices] = await Promise.all([
      ownership
        ? ownerBalanceForScope(ownership.ownerId, companyId, req.managerScope?.buildingIds ?? null)
        : Promise.resolve(null),
      ownership
        ? prisma.ownerLedgerTransaction.findMany({
            where: {
              companyId,
              ownerId: ownership.ownerId,
              unitId,
              isDeleted: false,
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 50,
            include: {
              recordedBy: { select: { id: true, name: true } },
            },
          })
        : Promise.resolve([]),
      prisma.invoice.findMany({
        where: {
          companyId,
          unitId,
          isDeleted: false,
        },
        orderBy: { createdAt: "desc" },
        take: 20,
        select: {
          id: true,
          invoiceNumber: true,
          status: true,
          totalAmount: true,
          paidAmount: true,
          balance: true,
          dueDate: true,
          invoiceDate: true,
          periodStartDate: true,
          periodEndDate: true,
          tenant: {
            select: {
              id: true,
              displayName: true,
            },
          },
          payments: {
            where: { isDeleted: false },
            orderBy: { createdAt: "desc" },
            take: 5,
            select: {
              id: true,
              amount: true,
              receiptNumber: true,
              paidAt: true,
              paymentMethod: { select: { id: true, name: true } },
            },
          },
        },
      }),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        unit: {
          id: fullUnit.id,
          unitNumber: fullUnit.unitNumber,
          floorNumber: fullUnit.floorNumber,
          status: unitStatusCache(deriveOccupancy(activeLease)),
          monthlyRent: rental.monthlyRent,
          rooms: fullUnit.rooms,
          bathrooms: fullUnit.bathrooms,
          sizeSqm: fullUnit.sizeSqm,
          unitType: fullUnit.unitType,
          building: fullUnit.building,
        },
        assignment: ownership
          ? {
              id: ownership.id,
              occupancyType,
              startDate: ownership.startDate,
              endDate: ownership.endDate,
              isActive: ownership.isActive,
              ownerId: ownership.ownerId,
              createdAt: ownership.createdAt,
              updatedAt: ownership.updatedAt,
              owner: ownership.owner,
            }
          : null,
        ownerBalance: balance,
        feeSettings: mapFeeSettings(fullUnit.feeSettings[0]),
        activeLease,
        leases: fullUnit.leases,
        ledgerTransactions: ownerLedgerRowsFor(req, ledgerTransactions),
        invoices: recentInvoices,
        locked: !!ownership,
      },
    });
  } catch (error) {
    logger.error("Error fetching unit assignment:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch unit assignment",
    });
  }
};

/** PUT /units/:unitId/assignment — assign / reassign / clear */
export const upsertUnitAssignment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    if (req.body?.clear === true) {
      const active = await getActiveOwnershipForUnit(unitId, companyId);
      if (active) {
        // Phase 0 step 6: the core Ownership service is the only writer (ADR-004).
        // Phase 0 step 8: the Mandate follows in the same transaction (ledger review D1).
        await prisma.$transaction((tx) =>
          changeOwnership(tx, active.id, {
            isActive: false,
            isDeleted: true,
            endDate: new Date(),
          }),
        );
        await createAuditLog({
          action: "DELETE",
          entityType: "OWNERSHIP",
          entityId: active.id,
          oldData: active,
          description: `Cleared unit assignment for unit ${unitId}`,
          ipAddress: req.ip,
          userAgent: req.get("User-Agent"),
          userId: req.user?.id,
          userName: req.user?.name,
          userEmail: req.user?.email,
          userRole: req.user?.role,
          companyId,
          metadata: { unitId, module: "unit-assignment" },
        });
      }
      return res.status(200).json({
        success: true,
        data: { assignment: null },
        message: "Unit assignment cleared",
      });
    }

    const parsed = unitAssignmentUpsertSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;

    const owner = await prisma.user.findFirst({
      where: {
        id: body.ownerId,
        companyId,
        role: UserRole.PROPERTY_OWNER,
        isDeleted: false,
      },
      select: { id: true },
    });
    if (!owner) {
      return res.status(400).json({
        success: false,
        error: "Owner must be an active PROPERTY_OWNER in your company",
      });
    }
    if (await denyIfManagerOwnerLinkDenied(req, res, companyId, body.ownerId)) return;

    // Occupancy is derived from the Unit's active Lease; body.occupancyType is
    // ignored and the Ownership's cache is refreshed by syncUnitOccupancy.
    const existing = await getActiveOwnershipForUnit(unitId, companyId);

    const ownerInclude = {
      owner: {
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
        },
      },
    } as const;

    let result;
    if (existing && existing.ownerId === body.ownerId) {
      if (body.endDate !== undefined) {
        // Phase 0 step 8: the Mandate follows in the same transaction (ledger review D1).
        await prisma.$transaction((tx) => changeOwnership(tx, existing.id, { endDate: body.endDate }));
      }
      await syncUnitOccupancy(unitId);
      result = await prisma.ownership.findUniqueOrThrow({
        where: { id: existing.id },
        include: ownerInclude,
      });
    } else {
      result = await prisma.$transaction((tx) =>
        createOwnershipRecord(
          {
            unitId,
            companyId,
            ownerId: body.ownerId,
            startDate: body.startDate ?? new Date(),
            endDate: body.endDate,
            isActive: true,
          },
          tx,
        ),
      );
    }

    await createAuditLog({
      action: existing ? "UPDATE" : "CREATE",
      entityType: "OWNERSHIP",
      entityId: result.id,
      oldData: existing,
      newData: result,
      description: `Unit assignment for ${unitId}: ${result.occupancyType}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { unitId, module: "unit-assignment" },
    });

    return res.status(200).json({
      success: true,
      data: { assignment: result },
      message: "Unit assignment saved",
    });
  } catch (error) {
    // Phase 0 step 8 (ledger review D2): a refused Mandate (one open per Unit) is a 409, nothing was written.
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, code: (error as { code?: string }).code });
    logger.error("Error upserting unit assignment:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to save unit assignment",
    });
  }
};

/**
 * POST /owners/:ownerId/ownerships/bulk — assign many Units to one Owner in a
 * single transaction. Each Ownership goes through createOwnershipRecord, so any
 * other active Ownership on the Unit is ended. Units owned by another Owner are
 * refused with 409 (nothing created) unless `confirmReassign` is true. Units the
 * Owner already owns are skipped.
 */
export const bulkAssignUnitsToOwner = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const parsed = ownerBulkAssignSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }
    const { unitIds, startDate, confirmReassign } = parsed.data;

    const owner = await prisma.user.findFirst({
      where: {
        id: ownerId,
        companyId,
        role: UserRole.PROPERTY_OWNER,
        isDeleted: false,
      },
      select: { id: true, name: true, email: true },
    });
    if (!owner) {
      return res.status(404).json({ success: false, error: "Owner not found" });
    }

    const units = await prisma.unit.findMany({
      where: { id: { in: unitIds }, companyId, isDeleted: false },
      select: {
        id: true,
        unitNumber: true,
        buildingId: true,
        building: { select: { id: true, name: true } },
      },
    });
    if (units.length !== unitIds.length) {
      const found = new Set(units.map((u) => u.id));
      return res.status(404).json({
        success: false,
        error: "Some units were not found",
        details: { missingUnitIds: unitIds.filter((id) => !found.has(id)) },
      });
    }

    // Building managers may only assign Units in their own buildings.
    for (const unit of units) {
      if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    }
    if (await denyIfManagerOwnerLinkDenied(req, res, companyId, ownerId)) return;

    const activeOwnerships = await prisma.ownership.findMany({
      where: {
        companyId,
        unitId: { in: unitIds },
        isDeleted: false,
        isActive: true,
      },
      select: {
        id: true,
        unitId: true,
        ownerId: true,
        owner: { select: { id: true, name: true, email: true } },
      },
    });

    const alreadyOwned = new Set(
      activeOwnerships.filter((o) => o.ownerId === ownerId).map((o) => o.unitId),
    );
    const unitById = new Map(units.map((u) => [u.id, u]));
    const conflicts = activeOwnerships
      .filter((o) => o.ownerId !== ownerId && !alreadyOwned.has(o.unitId))
      .map((o) => {
        const unit = unitById.get(o.unitId)!;
        return {
          unitId: o.unitId,
          unitNumber: unit.unitNumber,
          building: unit.building,
          ownershipId: o.id,
          currentOwner: o.owner,
        };
      });

    if (conflicts.length > 0 && !confirmReassign) {
      return res.status(409).json({
        success: false,
        error: `${conflicts.length} unit(s) already have another owner. Confirm to reassign them.`,
        code: "UNITS_ALREADY_OWNED",
        details: { conflicts },
      });
    }

    const toAssign = unitIds.filter((id) => !alreadyOwned.has(id));
    const effectiveStart = startDate ?? new Date();

    const created = toAssign.length
      ? await prisma.$transaction(
          async (tx) => {
            const rows: Awaited<ReturnType<typeof createOwnershipRecord>>[] = [];
            for (const unitId of toAssign) {
              rows.push(
                await createOwnershipRecord(
                  {
                    unitId,
                    companyId,
                    ownerId,
                    startDate: effectiveStart,
                    isActive: true,
                  },
                  tx,
                ),
              );
            }
            return rows;
          },
          { maxWait: 10_000, timeout: 60_000 },
        )
      : [];

    await createAuditLog({
      action: "CREATE",
      entityType: "OWNERSHIP",
      entityId: ownerId,
      oldData: conflicts.length ? { reassigned: conflicts } : undefined,
      newData: {
        ownershipIds: created.map((o) => o.id),
        unitIds: toAssign,
      },
      description: `Bulk assigned ${created.length} unit(s) to owner ${owner.name}${
        conflicts.length ? ` (${conflicts.length} reassigned)` : ""
      }`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { ownerId, module: "unit-assignment", bulk: true },
    });

    return res.status(200).json({
      success: true,
      data: {
        created: created.length,
        reassigned: conflicts.length,
        skipped: alreadyOwned.size,
        ownerships: created,
      },
      message: `Assigned ${created.length} unit(s) to ${owner.name}`,
    });
  } catch (error) {
    // Phase 0 step 8 (ledger review D2): a refused Mandate (one open per Unit) is a 409, nothing was written.
    if (error instanceof AppError) return res.status(error.statusCode).json({ success: false, error: error.message, code: (error as { code?: string }).code });
    logger.error("Error bulk assigning units to owner:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to assign units",
    });
  }
};
