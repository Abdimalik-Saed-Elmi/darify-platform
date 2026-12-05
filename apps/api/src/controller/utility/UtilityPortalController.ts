import { Response } from "express";
import { providerUsage } from "@/services/utility/utility-usage.service";
import { combineUsageByType } from "@/services/utility/utility-usage";
import { UtilityBillStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import {
  isWasteUtility,
  listAssignedUtilityCompanies,
  resolveUtilityContext,
  setActiveUtilityCompany,
} from "./utility.helpers";
import { occupancyUnitWhere } from "@/utils/occupancy";
import { nullOrUnsetArms } from "@/utils/mongo-filters";

/** GET /api/v1/utility/my-companies */
export const listMyUtilityCompanies = async (req: AuthRequest, res: Response) => {
  try {
    const companies = await listAssignedUtilityCompanies(req.user!.id);
    return res.status(200).json({ success: true, data: companies });
  } catch (error) {
    logger.error("List my utility companies error:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list service providers",
    });
  }
};

/** PUT /api/v1/utility/active-company */
export const setMyActiveUtilityCompany = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const { setActiveUtilityCompanySchema } = await import(
      "@/validation/utility/UtilityValidation"
    );
    const parsed = setActiveUtilityCompanySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const ok = await setActiveUtilityCompany(
      req.user!.id,
      parsed.data.utilityCompanyId,
    );
    if (!ok) {
      return res.status(403).json({
        success: false,
        error: "You are not assigned to that service provider",
      });
    }

    const companies = await listAssignedUtilityCompanies(req.user!.id);
    return res.status(200).json({
      success: true,
      data: companies,
      message: "Active service provider updated",
    });
  } catch (error) {
    logger.error("Set active utility company error:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to set active service provider",
    });
  }
};

function emptyBillStats() {
  return {
    totalBills: 0,
    draft: 0,
    sent: 0,
    paid: 0,
    totalAmount: 0,
    outstandingAmount: 0,
    customerCount: 0,
  };
}

function foldBillStats(
  billStats: Array<{
    status: UtilityBillStatus;
    _count: { id: number };
    _sum: { totalAmount: number | null };
  }>,
) {
  const stats = emptyBillStats();
  for (const row of billStats) {
    stats.totalBills += row._count.id;
    // User-facing unpaid = DRAFT | SENT; `sent` is the unpaid count for the dashboard.
    if (row.status === UtilityBillStatus.DRAFT) {
      stats.draft = row._count.id;
      stats.sent += row._count.id;
      stats.outstandingAmount += row._sum.totalAmount ?? 0;
    }
    if (row.status === UtilityBillStatus.SENT) {
      stats.sent += row._count.id;
      stats.outstandingAmount += row._sum.totalAmount ?? 0;
    }
    if (row.status === UtilityBillStatus.PAID) stats.paid = row._count.id;
    stats.totalAmount += row._sum.totalAmount ?? 0;
  }
  return stats;
}

const dashboardCompanySelect = {
  id: true,
  name: true,
  type: true,
  isOwnCompanyUtility: true,
  parentCompanyId: true,
  email: true,
  phone: true,
  address: true,
  contactPerson: true,
  ratePerUnit: true,
  fixedAmount: true,
  unitLabel: true,
  paymentInstructions: true,
  parentCompany: { select: { id: true, name: true } },
} as const;

const dashboardBillSelect = {
  id: true,
  billNumber: true,
  totalAmount: true,
  status: true,
  issueDate: true,
  utilityCustomer: {
    select: { houseNo: true, customerName: true },
  },
  unit: {
    select: {
      unitNumber: true,
      building: { select: { name: true } },
    },
  },
  utilityCompany: {
    select: { id: true, name: true, type: true },
  },
} as const;

/**
 * Period filter for utility bills: prefer billingPeriodStart (like admin
 * invoice periodStartDate); fall back to issueDate when period is unset.
 *
 * "WHEN PERIOD IS UNSET" IS TWO STATES, NOT ONE, AND THE TWO ENGINES DISAGREE ABOUT THEM
 * (M2 ticket 79). On MongoDB a document written by the legacy Mongoose code has NO
 * `billingPeriodStart` KEY AT ALL, and Prisma's `{ billingPeriodStart: null }` compiles to
 * `$eq: null`, which does NOT match it - only `{ isSet: false }` does. On PostgreSQL the column
 * exists on every row and an absent field was imported as NULL, so `{ billingPeriodStart: null }`
 * matches both states - and `isSet` DOES NOT EXIST THERE: the client refuses the whole query with
 * `Unknown argument isSet` and the dashboard answers 500.
 *
 * That 500 was live and no run had ever seen it, because the comparator reached this route only as
 * a 403 (no UTILITY_ADMIN in the fixture) over 0 UtilityBill rows. MEASURED, both engines, with a
 * planted bill in each of the three states:
 * docs/docs/findings/M2-ticket79-utility-dashboard-1205/.
 *
 * So the arms come from utils/mongo-filters.ts, which keeps MongoDB's answer EXACTLY as it was -
 * both arms, `isSet` included - and on PostgreSQL emits the one arm MEASURED to mean the same
 * thing for THIS column (UtilityBill.billingPeriodStart: 2 ABSENT -> NULL, 1 explicit NULL -> NULL,
 * 3 set -> set). An unmeasured column makes the helper THROW rather than guess.
 *
 * NOT A DELETION. Ticket 78's backfill will write an explicit null into every absent optional
 * field, after which no document is in the absent state and `{ billingPeriodStart: null }` alone is
 * right on BOTH engines - then this becomes a one-line deletion. Deleting the second arm BEFORE
 * that backfill would be WRONG, and it is wrong by a measured figure, not by argument: on the
 * planted lane copy the 2026-12 window holds FOUR bills with the arm and THREE without it on
 * MongoDB, because the row whose key is absent falls out (the plant's own
 * `mongoOwnAnswerForTheWindow`: armTwo_withIsSet [T79-0004, T79-0006] against
 * armTwo_explicitNullOnly [T79-0006]).
 */
/*
 * EXPORTED for one reason: scripts/m2/measure-utility-bill-period-where.mjs measures THIS function
 * through the real Prisma client on both engines, rather than measuring a hand-written stand-in for
 * it (PR #63's review: the first version of that figure was taken with raw-driver `$or`/`$exists`
 * predicates, which measure MongoDB and not Prisma's compilation of `{ field: null }`). Nothing in
 * `src` imports it.
 */
export function utilityBillPeriodWhere(from: Date, to: Date) {
  return {
    OR: [
      { billingPeriodStart: { gte: from, lte: to } },
      {
        AND: [
          { OR: nullOrUnsetArms("billingPeriodStart", "UtilityBill") },
          { issueDate: { gte: from, lte: to } },
        ],
      },
    ],
  };
}

/** GET /api/v1/utility/dashboard — all assigned companies + aggregate */
export const getUtilityDashboard = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const { utilityDashboardQuerySchema } = await import(
      "@/validation/utility/UtilityValidation"
    );
    const { resolveRentCollectionDateRange } = await import(
      "@/validation/admin/report/ReportValidation"
    );

    const parsed = utilityDashboardQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const periodMode = parsed.data.periodMode ?? "all";
    // Brief 15 A: a Utility Provider is not a Company; its portal reads its parent Company's zone.
    const { companyTimeZone } = await import("@/areas/platform/company-time-zone");
    const { range, allTime } = resolveRentCollectionDateRange({
      ...parsed.data,
      periodMode,
    }, await companyTimeZone(prisma, ctx.parentCompanyId));
    const billPeriodFilter = allTime
      ? {}
      : utilityBillPeriodWhere(range.from, range.to);

    const assignedIds = ctx.assignedUtilityCompanyIds;

    const { resolveAllAssignedBuildingIds } = await import(
      "@/services/utility/utility-building.service"
    );
    const { countOccupiedUnits } = await import(
      "@/services/utility/utility-unit.service"
    );

    const [
      companies,
      assignedCompanies,
      recentBills,
      aggregateBillStats,
      assignedBuildingIds,
    ] = await Promise.all([
      prisma.utilityCompany.findMany({
        where: { id: { in: assignedIds }, isDeleted: false, isActive: true },
        select: dashboardCompanySelect,
        orderBy: [{ type: "asc" }, { name: "asc" }],
      }),
      listAssignedUtilityCompanies(ctx.userId),
      prisma.utilityBill.findMany({
        where: {
          utilityCompanyId: { in: assignedIds },
          ...billPeriodFilter,
        },
        orderBy: { createdAt: "desc" },
        take: 10,
        select: dashboardBillSelect,
      }),
      prisma.utilityBill.groupBy({
        by: ["status"],
        where: {
          utilityCompanyId: { in: assignedIds },
          ...billPeriodFilter,
        },
        _count: { id: true },
        _sum: { totalAmount: true },
      }),
      resolveAllAssignedBuildingIds(assignedIds),
    ]);

    const [companyCards, occupiedUnits] = await Promise.all([
      Promise.all(
        companies.map(async (company) => {
          const [billStats, customerCount, usage] = await Promise.all([
            prisma.utilityBill.groupBy({
              by: ["status"],
              where: {
                utilityCompanyId: company.id,
                ...billPeriodFilter,
              },
              _count: { id: true },
              _sum: { totalAmount: true },
            }),
            prisma.utilityCustomer.count({
              where: {
                utilityCompanyId: company.id,
                isDeleted: false,
                isActive: true,
              },
            }),
            providerUsage(company, billPeriodFilter, allTime ? null : range),
          ]);
          return {
            company,
            stats: { ...foldBillStats(billStats), customerCount },
            usage,
          };
        }),
      ),
      // Occupied units = current snapshot (not period-scoped).
      countOccupiedUnits(ctx.parentCompanyId, { assignedBuildingIds }),
    ]);

    const aggregateCustomerCount = companyCards.reduce(
      (sum, row) => sum + row.stats.customerCount,
      0,
    );
    const aggregate = {
      ...foldBillStats(aggregateBillStats),
      customerCount: aggregateCustomerCount,
      occupiedUnits,
      // Electricity (KW), water (m³) and waste collections across all providers.
      usage: combineUsageByType(companyCards.map((c) => c.usage)),
    };

    // Legacy single-company fields (active context) for older clients
    const active =
      companyCards.find((c) => c.company.id === ctx.utilityCompanyId) ??
      companyCards[0] ??
      null;

    return res.status(200).json({
      success: true,
      data: {
        companies: companyCards,
        aggregate,
        recentBills,
        assignedCompanies,
        company: active?.company ?? null,
        stats: active?.stats ?? emptyBillStats(),
        period: {
          mode: periodMode,
          allTime,
          from: allTime ? null : range.from.toISOString(),
          to: allTime ? null : range.to.toISOString(),
        },
      },
    });
  } catch (error) {
    logger.error("Utility dashboard error:", error);
    return res.status(500).json({ success: false, error: "Failed to load dashboard" });
  }
};

const settingsSelect = {
  id: true,
  name: true,
  type: true,
  ratePerUnit: true,
  fixedAmount: true,
  unitLabel: true,
  paymentInstructions: true,
  isOwnCompanyUtility: true,
} as const;

/** GET /api/v1/utility/settings — all assigned companies (plus `company` for active) */
export const getUtilitySettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const companies = await prisma.utilityCompany.findMany({
      where: {
        id: { in: ctx.assignedUtilityCompanyIds },
        isDeleted: false,
        isActive: true,
      },
      select: settingsSelect,
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });

    const company =
      companies.find((c) => c.id === ctx.utilityCompanyId) ?? companies[0] ?? null;

    return res.status(200).json({
      success: true,
      data: {
        companies,
        company,
      },
    });
  } catch (error) {
    logger.error("Get utility settings error:", error);
    return res.status(500).json({ success: false, error: "Failed to load settings" });
  }
};

/** PUT /api/v1/utility/settings — body.utilityCompanyId optional override */
export const updateUtilitySettings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const { utilitySettingsSchema } = await import(
      "@/validation/utility/UtilityValidation"
    );
    const parsed = utilitySettingsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const body = parsed.data;
    const targetId =
      typeof req.body?.utilityCompanyId === "string" &&
      ctx.assignedUtilityCompanyIds.includes(req.body.utilityCompanyId)
        ? req.body.utilityCompanyId
        : ctx.utilityCompanyId;

    const targetCompany =
      targetId === ctx.utilityCompanyId
        ? ctx.utilityCompany
        : await prisma.utilityCompany.findFirst({
            where: {
              id: targetId,
              isDeleted: false,
              isActive: true,
            },
            select: { id: true, type: true },
          });

    if (!targetCompany) {
      return res.status(403).json({
        success: false,
        error: "You are not assigned to that service provider",
      });
    }

    const isWaste = isWasteUtility(targetCompany.type);

    const updated = await prisma.utilityCompany.update({
      where: { id: targetId },
      data: {
        ...(body.ratePerUnit !== undefined && !isWaste
          ? { ratePerUnit: body.ratePerUnit }
          : {}),
        ...(body.fixedAmount !== undefined && isWaste
          ? { fixedAmount: body.fixedAmount }
          : {}),
        ...(body.unitLabel !== undefined ? { unitLabel: body.unitLabel } : {}),
        ...(body.paymentInstructions !== undefined
          ? { paymentInstructions: body.paymentInstructions }
          : {}),
      },
      select: settingsSelect,
    });

    return res.status(200).json({ success: true, data: updated });
  } catch (error) {
    logger.error("Update utility settings error:", error);
    return res.status(500).json({ success: false, error: "Failed to update settings" });
  }
};

/** GET /api/v1/utility/property/buildings */
export const listPropertyBuildings = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const { buildingIdFilter } = await import(
      "@/services/utility/utility-building.service"
    );
    const idFilter = buildingIdFilter(ctx.utilityCompany.assignedBuildingIds);

    const buildings = await prisma.building.findMany({
      where: {
        companyId: ctx.parentCompanyId,
        isDeleted: false,
        isActive: true,
        ...(idFilter ? { id: idFilter } : {}),
        units: {
          some: {
            isDeleted: false,
            ...occupancyUnitWhere("OCCUPIED"),
          },
        },
      },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    });

    return res.status(200).json({ success: true, data: buildings });
  } catch (error) {
    logger.error("List property buildings error:", error);
    return res.status(500).json({ success: false, error: "Failed to list buildings" });
  }
};

/** GET /api/v1/utility/occupied-units — all occupied units for billing (optional buildingId) */
export const listOccupiedUnitsForBilling = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const buildingId = req.query.buildingId
      ? String(req.query.buildingId)
      : undefined;

    const scopeAllAssigned =
      String(req.query.scope ?? "").toLowerCase() === "all-assigned";

    let assignedBuildingIds = ctx.utilityCompany.assignedBuildingIds;

    const { resolveAllAssignedBuildingIds, assertBuildingAssigned } =
      await import("@/services/utility/utility-building.service");

    if (scopeAllAssigned && ctx.assignedUtilityCompanyIds.length) {
      assignedBuildingIds = await resolveAllAssignedBuildingIds(
        ctx.assignedUtilityCompanyIds,
      );
    }

    if (buildingId) {
      const allowed = await assertBuildingAssigned(
        ctx.parentCompanyId,
        buildingId,
        assignedBuildingIds,
      );
      if (!allowed) {
        return res.status(403).json({
          success: false,
          error: "This building is not assigned to your service provider",
        });
      }
    }

    const { listOccupiedUnits } = await import(
      "@/services/utility/utility-unit.service"
    );
    const rows = await listOccupiedUnits(ctx.parentCompanyId, {
      buildingId,
      assignedBuildingIds,
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("List occupied units error:", error);
    return res.status(500).json({ success: false, error: "Failed to list units" });
  }
};

/** GET /api/v1/utility/units/:unitId/billing-context */
export const getUnitBillingContext = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const { getOccupiedUnitById, getUnitPreviousReading, getUnitPreviousBalance } =
      await import("@/services/utility/utility-unit.service");

    const { assertUnitBuildingAssigned } = await import(
      "@/services/utility/utility-building.service"
    );

    const unit = await getOccupiedUnitById(ctx.parentCompanyId, req.params.unitId);
    if (!unit) {
      return res.status(404).json({
        success: false,
        error: "Occupied unit not found",
      });
    }

    const allowed = await assertUnitBuildingAssigned(
      ctx.parentCompanyId,
      unit.id,
      ctx.utilityCompany.assignedBuildingIds,
    );
    if (!allowed) {
      return res.status(403).json({
        success: false,
        error: "This unit's building is not assigned to your service provider",
      });
    }

    const isWaste = isWasteUtility(ctx.utilityCompany.type);
    const previousBalance = await getUnitPreviousBalance(
      ctx.utilityCompanyId,
      unit.id,
      unit.tenant?.id ?? null,
    );

    if (isWaste) {
      return res.status(200).json({
        success: true,
        data: {
          unit,
          previousReading: 0,
          previousBalance,
          ratePerUnit: 0,
          fixedAmount: ctx.utilityCompany.fixedAmount ?? 0,
          unitLabel: ctx.utilityCompany.unitLabel,
          billingMode: "FIXED" as const,
          utilityType: ctx.utilityCompany.type,
        },
      });
    }

    const previousReading = await getUnitPreviousReading(
      ctx.utilityCompanyId,
      unit.id,
    );

    return res.status(200).json({
      success: true,
      data: {
        unit,
        previousReading,
        previousBalance,
        ratePerUnit: ctx.utilityCompany.ratePerUnit ?? 0,
        fixedAmount: null,
        unitLabel: ctx.utilityCompany.unitLabel,
        billingMode: "METERED" as const,
        utilityType: ctx.utilityCompany.type,
      },
    });
  } catch (error) {
    logger.error("Get unit billing context error:", error);
    return res.status(500).json({ success: false, error: "Failed to load unit context" });
  }
};

/**
 * GET /api/v1/utility/units/:unitId/pending-bills
 * Unit profile + pending (DRAFT | SENT / unpaid) waste, water, and electricity bills
 * across all utility companies assigned to this admin.
 */
export const getUnitPendingBills = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const unitId = String(req.params.unitId ?? "").trim();
    if (!unitId) {
      return res.status(400).json({
        success: false,
        error: "Unit id is required",
      });
    }

    const { getUnitPendingUtilityStatement } = await import(
      "@/services/utility/utility-unit.service"
    );

    const statement = await getUnitPendingUtilityStatement(
      ctx.parentCompanyId,
      unitId,
      ctx.assignedUtilityCompanyIds,
    );

    if (!statement) {
      return res.status(404).json({
        success: false,
        error: "Unit not found",
      });
    }

    return res.status(200).json({ success: true, data: statement });
  } catch (error) {
    logger.error("Get unit pending bills error:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load pending service bills",
    });
  }
};
