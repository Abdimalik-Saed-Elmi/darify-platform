import { Request, Response } from "express";
import { compareUnitNumbers, sortByUnit } from "@/utils/unit-order";
import { buildMeterReport, unitCategory } from "@/services/utility/meter-report";

const TYPE_ORDER = ["ELECTRICITY", "WATER", "WASTE"];
import { notTrue, nullOrUnset } from "@/utils/mongo-filters";
import { LeaseStatus, type Prisma } from "@prisma/client";
import { z } from "zod";
import prisma from "@/lib/prisma";
import { unitBuildingId, unitPlaceNamer } from "@/utils/unit-place";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import {
  denyIfManagerLeaseDenied,
  denyIfManagerUnitDenied,
  managerBuildingIdFilter,
} from "@/utils/manager-scope";
import {
  deletePendingUtilityCharge,
  inHouseRateReader,
  invoicePendingUtilityCharges,
  previousMeterReading,
  recordUtilityCharge,
  UtilityChargeError,
} from "@/services/utility/utility-charge.service";
import type { UtilityChargeType } from "@/services/utility/utility-charge-rules";

const chargeTypeSchema = z.enum(["WATER", "ELECTRICITY", "WASTE"]);

const recordSchema = z.object({
  unitId: z.string().min(1),
  type: chargeTypeSchema,
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  currentReading: z.coerce.number().min(0).optional().nullable(),
  readingDate: z.coerce.date().optional().nullable(),
  meterSerial: z.string().trim().max(60).optional().nullable(),
  notes: z.string().optional(),
});

const bulkRecordSchema = z.object({
  periodStart: z.coerce.date(),
  periodEnd: z.coerce.date(),
  charges: z
    .array(
      z.object({
        unitId: z.string().min(1),
        type: chargeTypeSchema,
        currentReading: z.coerce.number().min(0).optional().nullable(),
        readingDate: z.coerce.date().optional().nullable(),
        meterSerial: z.string().trim().max(60).optional().nullable(),
      }),
    )
    .min(1)
    .max(500),
});

const listQuerySchema = z.object({
  buildingId: z.string().optional(),
  unitId: z.string().optional(),
  status: z.enum(["pending", "invoiced"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

function userId(req: Request): string | undefined {
  return (req as { user?: { id: string } }).user?.id;
}

function sendError(res: Response, error: unknown, fallback: string) {
  if (error instanceof UtilityChargeError) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  // The fifth ruling (assertUtilityChargeUnitInPm): the Unit is not in Property Management for the days of the charge.
  // Refused by name, with its code (409), as a payment and a lease are.
  if (error instanceof UnitNotInPropertyManagementError) {
    return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
  }
  logger.error(fallback, error);
  return res.status(500).json({ success: false, error: fallback });
}

/**
 * GET /financial/utility-charges/units
 * Occupied Units with their in-house rates and last Meter Readings — the sheet
 * an admin fills in each period.
 */
export const listUtilityChargeUnits = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const scope = managerBuildingIdFilter(req, (req.query.buildingId as string) || null);
    if ("denied" in scope) {
      return res.status(403).json({ success: false, error: "Building not in your assignments" });
    }

    const units = await prisma.unit.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(scope.value !== undefined ? { buildingId: scope.value } : {}),
        ...(typeof req.query.unitId === "string" && req.query.unitId ? { id: req.query.unitId } : {}),
        leases: { some: { status: LeaseStatus.ACTIVE, isDeleted: false } },
      },
      select: {
        id: true,
        unitNumber: true,
        electricityMeterSerial: true,
        waterMeterSerial: true,
        building: { select: { id: true, name: true } },
        leases: {
          where: { status: LeaseStatus.ACTIVE, isDeleted: false },
          take: 1,
          select: {
            id: true,
            rentAmount: true,
            occupantType: true,
            tenants: {
              where: { isDeleted: false, isActive: true, role: "PRIMARY" },
              take: 1,
              select: { tenant: { select: { id: true, displayName: true } } },
            },
          },
        },
      },
    });

    const ratesFor = inHouseRateReader(companyId);
    const pendingCounts = await prisma.utilityCharge.groupBy({
      by: ["leaseId"],
      where: { companyId, isDeleted: false, amount: { gt: 0 }, AND: [nullOrUnset("invoiceId", "UtilityCharge")] },
      _count: { _all: true },
      _sum: { amount: true },
    });
    const pendingByLease = new Map(pendingCounts.map((p) => [p.leaseId, p]));

    const data: Array<Record<string, unknown>> = [];
    for (const u of sortByUnit(units, (x) => x.building?.name ?? null, (x) => x.unitNumber)) {
      // The rates billing will use (prepareUtilityCharge): a Unit with no Building (ADR-028) gets the
      // company-wide providers' rates (R10-R15 (a)).
      const rates = await ratesFor(unitBuildingId(u));
      const lease = u.leases[0];
      const previousReadings: Partial<Record<UtilityChargeType, number>> = {};
      for (const type of ["ELECTRICITY", "WATER"] as const) {
        if (rates[type]) {
          previousReadings[type] = await previousMeterReading(
            companyId,
            u.id,
            type,
            rates[type]!.utilityCompanyId,
          );
        }
      }
      const pending = lease ? pendingByLease.get(lease.id) : undefined;
      data.push({
        unitId: u.id,
        unitNumber: u.unitNumber,
        building: u.building,
        meterSerials: { ELECTRICITY: u.electricityMeterSerial, WATER: u.waterMeterSerial },
        lease: lease
          ? { id: lease.id, rentAmount: lease.rentAmount, occupantType: lease.occupantType }
          : null,
        tenant: lease?.tenants[0]?.tenant ?? null,
        rates,
        previousReadings,
        pendingCount: pending?._count._all ?? 0,
        pendingAmount: pending?._sum.amount ?? 0,
      });
    }

    return res.status(200).json({ success: true, data });
  } catch (error) {
    return sendError(res, error, "Failed to load units for service bills");
  }
};

/** GET /financial/utility-charges */
export const listUtilityCharges = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const q = parsed.data;
    const scope = managerBuildingIdFilter(req, q.buildingId ?? null);
    if ("denied" in scope) {
      return res.status(403).json({ success: false, error: "Building not in your assignments" });
    }

    let unitIds: string[] | undefined;
    if (scope.value !== undefined) {
      const units = await prisma.unit.findMany({
        where: { companyId, buildingId: scope.value, isDeleted: false },
        select: { id: true },
      });
      unitIds = units.map((u) => u.id);
    }

    // A manager who names a Unit gets it only if it is in a Building of his (and in the one he named, if he named one):
    // the Unit he asks for is added to his Buildings' filter, never put in its place. Otherwise the list is empty.
    let unitOutOfScope = false;
    if (req.managerScope && q.unitId) {
      const unit = await prisma.unit.findFirst({
        where: { id: q.unitId, companyId, buildingId: scope.value },
        select: { id: true },
      });
      unitOutOfScope = !unit;
    }

    const where: Prisma.UtilityChargeWhereInput = {
      companyId,
      isDeleted: false,
      ...(unitOutOfScope ? { unitId: { in: [] } } : q.unitId ? { unitId: q.unitId } : unitIds ? { unitId: { in: unitIds } } : {}),
      ...(q.status === "pending" ? { amount: { gt: 0 }, AND: [nullOrUnset("invoiceId", "UtilityCharge")] } : {}),
      ...(q.status === "invoiced" ? { invoiceId: { not: null } } : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.utilityCharge.findMany({
        where,
        orderBy: [{ periodEnd: "desc" }, { createdAt: "desc" }],
        skip: (q.page - 1) * q.limit,
        take: q.limit,
        include: { invoice: { select: { id: true, invoiceNumber: true, status: true } } },
      }),
      prisma.utilityCharge.count({ where }),
    ]);

    const unitRows = await prisma.unit.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.unitId))] } },
      select: { id: true, unitNumber: true, building: { select: { name: true } } },
    });
    const tenantRows = await prisma.tenant.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.tenantId))] } },
      select: { id: true, displayName: true },
    });
    const unitById = new Map(unitRows.map((u) => [u.id, u]));
    const tenantById = new Map(tenantRows.map((t) => [t.id, t]));

    return res.status(200).json({
      success: true,
      data: rows
        .map((r) => ({
          ...r,
          // INVOICED, WAITING for its Invoice, or NOT_BILLED (zero usage: reading only).
          billing: r.invoiceId ? "INVOICED" : r.amount > 0 ? "WAITING" : "NOT_BILLED",
          unit: unitById.get(r.unitId) ?? null,
          tenant: tenantById.get(r.tenantId) ?? null,
        }))
        // Newest period first; within a period, in unit order.
        .sort(
          (a, b) =>
            b.periodEnd.getTime() - a.periodEnd.getTime() ||
            (a.unit?.building?.name ?? "\uffff").localeCompare(b.unit?.building?.name ?? "\uffff") ||
            compareUnitNumbers(a.unit?.unitNumber, b.unit?.unitNumber) ||
            TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type),
        ),
      pagination: {
        page: q.page,
        limit: q.limit,
        totalItems: total,
        totalPages: Math.max(Math.ceil(total / q.limit), 1),
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to list service bills");
  }
};

/** POST /financial/utility-charges */
export const createUtilityCharge = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = recordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    if (await denyIfManagerUnitDenied(req, res, parsed.data.unitId)) return;

    const charge = await recordUtilityCharge({
      companyId,
      ...parsed.data,
      createdById: userId(req),
    });
    return res.status(201).json({ success: true, data: charge, message: "Service bill recorded" });
  } catch (error) {
    return sendError(res, error, "Failed to record service bill");
  }
};

/** POST /financial/utility-charges/bulk — one period's readings for many Units. */
export const createUtilityChargesBulk = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = bulkRecordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const { periodStart, periodEnd, charges } = parsed.data;

    const successes: Array<{ index: number; unitId: string; type: string; chargeId: string; amount: number }> = [];
    const failures: Array<{ index: number; unitId: string; type: string; error: string }> = [];

    for (let index = 0; index < charges.length; index++) {
      const row = charges[index];
      if (req.managerScope) {
        const unit = await prisma.unit.findFirst({
          where: { id: row.unitId, isDeleted: false },
          select: { buildingId: true },
        });
        if (!unit || !unit.buildingId || !req.managerScope.buildingIds.includes(unit.buildingId)) {
          failures.push({ index, ...row, error: "Building not in your assignments" });
          continue;
        }
      }
      try {
        const charge = await recordUtilityCharge({
          companyId,
          unitId: row.unitId,
          type: row.type,
          periodStart,
          periodEnd,
          currentReading: row.currentReading,
          readingDate: row.readingDate,
          meterSerial: row.meterSerial,
          createdById: userId(req),
        });
        successes.push({ index, unitId: row.unitId, type: row.type, chargeId: charge.id, amount: charge.amount });
      } catch (err) {
        failures.push({
          index,
          unitId: row.unitId,
          type: row.type,
          error: err instanceof Error ? err.message : "Failed to record service bill",
        });
      }
    }

    const status = successes.length === 0 ? 400 : failures.length > 0 ? 207 : 201;
    return res.status(status).json({
      success: failures.length === 0,
      data: { createdCount: successes.length, failedCount: failures.length, successes, failures },
    });
  } catch (error) {
    return sendError(res, error, "Failed to record service bills");
  }
};

/** POST /financial/utility-charges/invoice-pending — bill a lease's waiting charges now. */
export const invoicePendingCharges = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = z.object({ leaseId: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    if (await denyIfManagerLeaseDenied(req, res, parsed.data.leaseId)) return;

    const lease = await prisma.lease.findFirst({
      where: { id: parsed.data.leaseId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!lease) return res.status(404).json({ success: false, error: "Lease not found" });

    const result = await invoicePendingUtilityCharges({ companyId, leaseId: lease.id });
    if (!result) {
      return res.status(400).json({ success: false, error: "No waiting service bills to invoice" });
    }
    return res.status(201).json({ success: true, data: result, message: `Invoice ${result.invoiceNumber} created` });
  } catch (error) {
    return sendError(res, error, "Failed to invoice service bills");
  }
};

/** DELETE /financial/utility-charges/:chargeId — only while it is still waiting. */
export const deleteUtilityCharge = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const charge = await prisma.utilityCharge.findFirst({
      where: { id: req.params.chargeId, companyId, isDeleted: false },
      select: { unitId: true },
    });
    if (!charge) return res.status(404).json({ success: false, error: "Service bill not found" });
    if (await denyIfManagerUnitDenied(req, res, charge.unitId)) return;

    await deletePendingUtilityCharge(companyId, req.params.chargeId);
    return res.status(200).json({ success: true, message: "Service bill removed" });
  } catch (error) {
    return sendError(res, error, "Failed to remove service bill");
  }
};

const meterReportQuerySchema = z.object({
  type: z.enum(["ELECTRICITY", "WATER"]),
  /** Billing month, YYYY-MM. */
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  buildingId: z.string().optional(),
});

/**
 * GET /financial/utility-charges/report?type=ELECTRICITY&month=2026-09&buildingId=
 * Monthly Meter Reading report: every Unit in unit order with its reading,
 * consumption, tariff and charge (empty rows where the meter wasn't read).
 */
export const getMeterReport = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    const parsed = meterReportQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const q = parsed.data;
    const scope = managerBuildingIdFilter(req, q.buildingId ?? null);
    if ("denied" in scope) {
      return res.status(403).json({ success: false, error: "Building not in your assignments" });
    }

    const [year, month] = q.month.split("-").map(Number);
    const monthStart = new Date(Date.UTC(year, month - 1, 1));
    const monthEnd = new Date(Date.UTC(year, month, 0, 23, 59, 59, 999));
    const monthLabel = monthStart.toLocaleString("en-US", { month: "short", timeZone: "UTC" }) + `-${year}`;

    const units = await prisma.unit.findMany({
      where: {
        companyId,
        isDeleted: false,
        ...(scope.value !== undefined ? { buildingId: scope.value } : {}),
      },
      select: {
        id: true,
        unitNumber: true,
        unitType: true,
        usagePurpose: true,
        electricityMeterSerial: true,
        waterMeterSerial: true,
        propertyId: true,
        building: { select: { name: true } },
      },
    });
    const place = await unitPlaceNamer(prisma, units);

    const charges = await prisma.utilityCharge.findMany({
      where: {
        companyId,
        type: q.type,
        isDeleted: false,
        amount: { gt: 0 },
        unitId: { in: units.map((u) => u.id) },
        periodStart: { gte: monthStart, lte: monthEnd },
      },
      orderBy: { createdAt: "asc" },
    });
    const tenants = await prisma.tenant.findMany({
      where: { id: { in: [...new Set(charges.map((c) => c.tenantId))] } },
      select: { id: true, displayName: true },
    });
    const tenantName = new Map(tenants.map((t) => [t.id, t.displayName]));

    const provider = await prisma.utilityCompany.findFirst({
      where: { parentCompanyId: companyId, type: q.type, isOwnCompanyUtility: true, isDeleted: false },
      select: { unitLabel: true, ratePerUnit: true },
    });

    const report = buildMeterReport({
      monthLabel,
      units: units.map((u) => ({
        unitId: u.id,
        unitNumber: u.unitNumber,
        buildingName: place(u),
        category: unitCategory(u),
        meterSerial: q.type === "ELECTRICITY" ? u.electricityMeterSerial : u.waterMeterSerial,
      })),
      charges: charges.map((c) => ({ ...c, tenantName: tenantName.get(c.tenantId) ?? null })),
    });

    return res.status(200).json({
      success: true,
      data: {
        type: q.type,
        month: q.month,
        monthLabel,
        unitLabel: provider?.unitLabel ?? (q.type === "ELECTRICITY" ? "kWh" : "m³"),
        currentTariff: provider?.ratePerUnit ?? null,
        ...report,
      },
    });
  } catch (error) {
    return sendError(res, error, "Failed to build meter reading report");
  }
};
