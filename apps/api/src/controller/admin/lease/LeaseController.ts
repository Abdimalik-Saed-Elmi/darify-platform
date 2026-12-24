import { moneyEditValue, STRICT_RATE_MESSAGE } from "@/validation/admin/unit-type/UnitTypeValidation";
import { Request as ExpressRequest, Response } from "express";
import type { Prisma } from "@prisma/client";
import {
  LeaseStatus,
  FinancialPaymentStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import { billWaitingChargesIfLeaseEnded } from "@/services/utility/utility-charge.service";
import { refundSecurityDepositInBooks } from "@/services/financial/rent-postings.service";
import { findActiveJournalEntry } from "@/services/books/books.service";
import { JOURNAL_SOURCE } from "@/services/books/posting-plans";
import { recomputeInvoiceBalances } from "@/services/financial/invoice.service";
import {
  applyDepositSettlement,
  NO_DEPOSIT_ACCOUNT,
  planDepositSettlement,
  securityDepositHeld, // brief 15 C (ledger review F2)
} from "@/services/financial/deposit-settlement.service";
import {
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  cashAndBankRuleMessage,
  isRetryableWriteConflict, // brief 15 C
  planSecurityDepositRefundEntries,
  type CashAndBankEntry,
} from "@/services/financial/cash-and-bank-rules";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { denyIfManagerBuildingDenied, denyIfManagerOwnerLinkDenied, denyIfManagerTenantDenied, documentIdsInBuildings, managerLeaseUnitWhere } from "@/utils/manager-scope";
import { getActiveOwnershipForUnit } from "@/services/ownership-creation.service";
import { assertUnitInCompany } from "@/utils/unit-access";
// ----- brief 14 D -----
import { ReservationRuleError } from "@/business/pm/reservation/reservation-rules";
import { LeaseMinimumError } from "@/business/pm/lease-minimum/lease-minimum-rules";
// ----- end brief 14 D -----

/** Brief 15 C (R10-R3 (a)): a reservation or another Lease on the same Unit committed at the same moment. */
const UNIT_LETTING_CONFLICT = "The unit was changed by someone else at the same moment; reload it and try again";
import {
  leaseChangeUnitSchema,
  leaseCreateSchema,
  leaseListQuerySchema,
  leaseSwapUnitsSchema,
  leaseTerminateSchema,
  leaseUpdateSchema,
} from "@/validation/admin/lease/LeaseValidation";
import { leaseDiscountAfterEdit, leaseDiscountFault, leaseDiscountTermFault } from "@/validation/admin/lease/lease-discount";
import {
  assertLeaseInCompany,
  assertLeaseUpdateAllowed,
  applyLeaseOccupancyUpdate,
  applyLeaseStatusSideEffects,
  changeLeaseUnit,
  findOwnerOccupierTenantProfile,
  hasLeaseOccupancyInput,
  releaseUnitIfNoActiveLease,
  resolveLeaseBillingFields,
  runCreateLeaseTransaction,
  swapLeaseUnits,
} from "@/services/lease.service";
import { getOutstandingBreakdownForLease } from "@/services/report/outstanding.service";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import { syncUnpaidScheduleAmountsFromLease } from "@/services/rent-schedule.service";
import { tenantWithUserSelect } from "@/utils/tenant-payload";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

export const listLeases = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = leaseListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      unitId,
      tenantId,
      status,
      isHistorical,
      isArchived,
      startFrom,
      startTo,
      endFrom,
      endTo,
      page = 1,
      limit = 50,
    } = parsed.data;
    const skip = (page - 1) * limit;

    const where: Prisma.LeaseWhereInput = {
      companyId,
      isDeleted: false,
      ...(unitId ? { unitId } : {}),
      ...(status ? { status } : {}),
      ...(isHistorical !== undefined ? { isHistorical } : {}),
      ...(isArchived !== undefined ? { isArchived } : {}),
      ...(tenantId
        ? {
            tenants: {
              some: { tenantId, isDeleted: false },
            },
          }
        : {}),
      ...(startFrom || startTo
        ? {
            startDate: {
              ...(startFrom ? { gte: startFrom } : {}),
              ...(startTo ? { lte: startTo } : {}),
            },
          }
        : {}),
      ...(endFrom || endTo
        ? {
            endDate: {
              ...(endFrom ? { gte: endFrom } : {}),
              ...(endTo ? { lte: endTo } : {}),
            },
          }
        : {}),
      ...(managerLeaseUnitWhere(req) ?? {}),
    };

    const [data, totalItems] = await Promise.all([
      prisma.lease.findMany({
        where,
        skip,
        take: limit,
        orderBy: { updatedAt: "desc" },
        include: {
          unit: {
            select: {
              id: true,
              unitNumber: true,
              floorNumber: true,
              building: { select: { id: true, name: true } },
            },
          },
          tenants: {
            where: { isDeleted: false },
            include: {
              tenant: {
                select: tenantWithUserSelect,
              },
            },
          },
        },
      }),
      prisma.lease.count({ where }),
    ]);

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
    logger.error("Error listing leases:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list leases",
    });
  }
};

export const getLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const lease = await assertLeaseInCompany(leaseId, companyId);
    if (!lease) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, lease.unit.buildingId)) return;

    const managed = req.managerScope && (await documentIdsInBuildings({ companyId, leaseId }, req.managerScope.buildingIds));
    const [full, scheduleSummaryCounts, outstanding, recentPayments, documents] =
      await Promise.all([
        prisma.lease.findFirst({
          where: { id: leaseId, companyId, isDeleted: false },
          include: {
            unit: {
              select: {
                id: true,
                unitNumber: true,
                floorNumber: true,
                status: true,
                building: { select: { id: true, name: true } },
              },
            },
            tenants: {
              where: { isDeleted: false },
              include: {
                tenant: {
                  select: tenantWithUserSelect,
                },
              },
            },
          },
        }),
        prisma.rentSchedule
          .findMany({
            where: { leaseId, companyId, isDeleted: false },
            select: { status: true },
          })
          .then((rows) => {
            const summary: Record<string, number> = {};
            for (const r of rows) {
              summary[r.status] = (summary[r.status] || 0) + 1;
            }
            return summary;
          }),
        getOutstandingBreakdownForLease(leaseId),
        prisma.financialPayment.findMany({
          where: { leaseId, companyId, isDeleted: false },
          orderBy: { paidAt: "desc" },
          take: 20,
          include: {
            paymentMethod: { select: { id: true, name: true } },
            invoice: { select: { id: true, invoiceNumber: true } },
          },
        }),
        prisma.document.findMany({
          where: { leaseId, companyId, isDeleted: false, ...(managed && { id: { in: managed } }) },
          orderBy: { uploadedAt: "desc" },
          take: 20,
        }),
      ]);

    return res.status(200).json({
      success: true,
      data: {
        lease: full,
        scheduleSummary: scheduleSummaryCounts,
        outstandingBalance: outstanding.total,
        rentOutstanding: outstanding.rentOutstanding,
        depositOutstanding: outstanding.depositOutstanding,
        recentPayments,
        documents,
      },
    });
  } catch (error) {
    logger.error("Error fetching lease:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch lease",
    });
  }
};

export const listLeasesForUnit = async (req: Request, res: Response) => {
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

    const rows = await prisma.lease.findMany({
      where: { unitId, companyId, isDeleted: false },
      orderBy: { startDate: "desc" },
      include: {
        tenants: {
          where: { isDeleted: false },
          include: {
            tenant: {
              select: tenantWithUserSelect,
            },
          },
        },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing leases for unit:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list leases",
    });
  }
};

export const listLeasesForTenant = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    if (!tenantId) {
      return res.status(400).json({ success: false, error: "Tenant ID required" });
    }

    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, companyId, isDeleted: false },
      select: { id: true },
    });
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    const rows = await prisma.lease.findMany({
      where: {
        companyId,
        isDeleted: false,
        tenants: { some: { tenantId, isDeleted: false } },
        ...(managerLeaseUnitWhere(req) ?? {}),
      },
      orderBy: { startDate: "desc" },
      include: {
        unit: {
          select: {
            id: true,
            unitNumber: true,
            building: { select: { id: true, name: true } },
          },
        },
      },
    });

    return res.status(200).json({ success: true, data: rows });
  } catch (error) {
    logger.error("Error listing leases for tenant:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list leases",
    });
  }
};

/**
 * SECURITY #26 (second review round, 6 Dec 2026): a manager may not put a tenant from outside his
 * buildings onto a lease through the lease's own `tenants[]` - that tenant would then pass every tenant
 * check through this lease (the same door addLeaseTenant had). Only a live Tenant of the Company is asked
 * about; any other id is left to validateTenantsForLease, which answers its own 400 exactly as before.
 */
async function denyIfManagerLeaseTenantsDenied(
  req: Request,
  res: Response,
  companyId: string,
  tenants: ReadonlyArray<{ tenantId: string }> | undefined,
): Promise<boolean> {
  if (!req.managerScope || !tenants?.length) return false;
  for (const tenantId of new Set(tenants.map((t) => t.tenantId))) {
    const exists = await prisma.tenant.findFirst({ where: { id: tenantId, companyId, isDeleted: false }, select: { id: true } });
    if (exists && (await denyIfManagerTenantDenied(req, res, tenantId))) return true;
  }
  return false;
}

/**
 * SECURITY #150 item 1 (the third door, 7 Dec 2026): an owner-occupier lease (`occupantType: "OWNER"`
 * or `occupancyType: "OWNER_OCCUPIED"`) makes PRIMARY whatever existing Tenant has the owner's email as
 * its `contactEmail` (`ensureTenantProfileForOwner`). A manager could therefore put a tenant from outside
 * his buildings onto his own lease without naming it in `tenants[]`. Refused with the tenant check's own
 * 403 before anything is written. A fresh profile (no Tenant with that email) is not refused - it has no
 * lease anywhere, so it is in scope - and an unknown owner is left to the lease's own validation.
 */
async function denyIfManagerOwnerOccupierProfileDenied(
  req: Request,
  res: Response,
  params: Parameters<typeof findOwnerOccupierTenantProfile>[0],
): Promise<boolean> {
  if (!req.managerScope) return false;
  const reused = await findOwnerOccupierTenantProfile(params);
  return !!reused && (await denyIfManagerTenantDenied(req, res, reused.id));
}

/**
 * A lease on a Unit with no Owner assigns the Owner it names (lease.service.ts): for a manager, that Owner is linked as
 * through POST /units/:unitId/ownerships, so an Owner of another Building is refused (`denyIfManagerOwnerLinkDenied`).
 */
async function denyIfManagerLeaseOwnerDenied(
  req: Request,
  res: Response,
  companyId: string,
  unitId: string,
  ownerId: string | null | undefined,
): Promise<boolean> {
  if (!req.managerScope || !ownerId) return false;
  if (await getActiveOwnershipForUnit(unitId, companyId)) return false;
  return denyIfManagerOwnerLinkDenied(req, res, companyId, ownerId);
}

export const createLeaseForUnit = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { unitId } = req.params;
    if (!unitId) {
      return res.status(400).json({ success: false, error: "Unit ID required" });
    }

    const parsed = leaseCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const unit = await assertUnitInCompany(unitId, companyId);
    if (!unit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
    if (await denyIfManagerLeaseTenantsDenied(req, res, companyId, parsed.data.tenants)) return;
    if (await denyIfManagerOwnerOccupierProfileDenied(req, res, { companyId, unitId, input: parsed.data })) return;
    if (await denyIfManagerLeaseOwnerDenied(req, res, companyId, unitId, parsed.data.ownerId)) return;

    const created = await runCreateLeaseTransaction({
      companyId,
      unitId,
      data: parsed.data,
    });

    await createAuditLog({
      action: "CREATE",
      entityType: "LEASE",
      entityId: created.id,
      newData: created,
      companyId,
      metadata: { module: "admin-leases", unitId },
    });

    return res.status(201).json({
      success: true,
      data: created,
      message: "Lease created successfully",
    });
  } catch (error: unknown) {
    logger.error("Error creating lease:", error);
    // Brief 17: the Unit is not in Property Management; refused by name, with its code (409).
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    // brief 14 D: the Company's minimum term and a Unit held by a Reservation are rules the user broke (400).
    if (error instanceof LeaseMinimumError || error instanceof ReservationRuleError) {
      return res.status(400).json({ success: false, error: error.message });
    }
    if (isRetryableWriteConflict(error)) return res.status(409).json({ success: false, error: UNIT_LETTING_CONFLICT }); // brief 15 C
    const msg = error instanceof Error ? error.message : "Failed to create lease";
    if (
      msg.includes("already") ||
      msg.includes("PRIMARY") ||
      msg.includes("not found") ||
      msg.includes("inactive") ||
      msg.includes("not available")
    ) {
      return res.status(400).json({ success: false, error: msg });
    }
    return res.status(500).json({
      success: false,
      error: "Failed to create lease",
    });
  }
};

export const updateLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const parsed = leaseUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await assertLeaseInCompany(leaseId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;
    if (await denyIfManagerLeaseTenantsDenied(req, res, companyId, parsed.data.tenants)) return;
    if (
      hasLeaseOccupancyInput(parsed.data) &&
      (await denyIfManagerOwnerOccupierProfileDenied(req, res, {
        companyId,
        unitId: existing.unitId,
        input: parsed.data,
        current: existing.occupantType,
      }))
    )
      return;
    if (hasLeaseOccupancyInput(parsed.data) && (await denyIfManagerLeaseOwnerDenied(req, res, companyId, existing.unitId, parsed.data.ownerId))) return;

    const body = parsed.data;
    const prevStatus = existing.status;

    // In cents, or the stored figure sent back unchanged (moneyEditValue): a newly typed rent or deposit with more
    // than two decimals is refused before anything is written, never rounded.
    for (const [key, stored] of [
      ["rentAmount", existing.rentAmount],
      ["securityDeposit", existing.securityDeposit],
    ] as const) {
      const sent = body[key];
      if (sent === undefined || sent === null) continue;
      const value = moneyEditValue(sent, stored);
      if (value === null) return res.status(400).json({ success: false, error: { [key]: [STRICT_RATE_MESSAGE] } });
      body[key] = value;
    }

    // The lease's discount as it will be after this edit, judged whole: a type or an amount may come alone.
    const discount = leaseDiscountAfterEdit(existing, body);
    const term = {
      startDate: body.startDate ?? existing.startDate,
      endDate: body.endDate === undefined ? existing.endDate : body.endDate,
      numberOfMonths: body.numberOfMonths === undefined ? existing.numberOfMonths : body.numberOfMonths,
      leasePeriodMonths: body.leasePeriodMonths === undefined ? existing.leasePeriodMonths : body.leasePeriodMonths,
    };
    const termSent = [body.startDate, body.endDate, body.numberOfMonths, body.leasePeriodMonths].some((v) => v !== undefined);
    const discountFault =
      (discount && leaseDiscountFault(discount)) || ((discount || termSent) && leaseDiscountTermFault(discount ?? existing, term)) || null;
    if (discountFault) {
      return res.status(400).json({ success: false, error: { [discountFault.field]: [discountFault.message] } });
    }

    // ----- brief 14 D -----
    // R10-D10 (the minimum term on a date change) and R10-D2 (the hold on activation or a moved start),
    // in the service (ledger review F1); checked here and again inside the transaction below.
    try {
      await assertLeaseUpdateAllowed(prisma, { companyId, lease: existing, body });
    } catch (ruleErr) {
      if (ruleErr instanceof LeaseMinimumError || ruleErr instanceof ReservationRuleError) return res.status(400).json({ success: false, error: ruleErr.message });
      throw ruleErr;
    }
    // ----- end brief 14 D -----

    /*
     * A REFUND DATE THAT HAS ALREADY BEEN SPENT CANNOT MOVE (review of 18 November 2026).
     *
     * `refundDate` is written by every edit that sends it, independently of `refundStatus`. Now that
     * the Journal Entry is dated by it, moving it after the refund has been paid moves TWO readings
     * of it apart: the entry keeps the day it posted on, while
     * `opening-balances.service.ts` nets the refund off Security Deposits Held whenever
     * `refundDate` is before the Books Start Date. Move the date back across the start and the same
     * amount comes off the liability twice. The reviewer found it as one PUT.
     *
     * So once the refund has moved cash, its date is settled. Sending the SAME date again is fine -
     * that is what an edit of some other field does when the form posts every value it holds.
     */
    if (body.refundDate !== undefined && existing.refundStatus === "REFUNDED") {
      const wasOn = existing.refundDate?.getTime() ?? null;
      const nowOn = body.refundDate?.getTime() ?? null;
      if (wasOn !== nowOn) {
        return res.status(400).json({
          success: false,
          error:
            "The Security Deposit refund has already been paid, so its date cannot be changed: the Journal Entry and the Opening Balances both read it. Record a correction against the Cash & Bank Account instead.",
        });
      }
    }

    /*
     * AND A SETTLEMENT THAT HAS POSTED CANNOT HAVE ITS BASIS MOVED (the review of 18 November 2026).
     *
     * The deduction fields and `moveOutDate` are written by any edit that sends them. Once the
     * move-out deductions have a Journal Entry, that entry is frozen with the figures it posted -
     * but `changeBooksStartDate` reverses and RE-POSTS from live data, so an edited deduction would
     * credit the Owner a figure their own ledger row does not carry. His rule: the basis used to
     * calculate a charge is snapshotted onto that charge, and historical runs are never recomputed
     * from live data.
     *
     * Sending the same values again is not a change, so an edit of some other field still works when
     * the form posts every value it holds.
     */
    const settlementKeys = ["depositDeductionDamages", "depositDeductionCleaning", "depositDeductionOther", "moveOutDate"] as const;
    const settlementFieldsSent = settlementKeys.filter((k) => body[k] !== undefined);
    if (settlementFieldsSent.length) {
      const moved = settlementFieldsSent.filter((k) => {
        const was = existing[k];
        const now = body[k];
        if (was instanceof Date || now instanceof Date) {
          return (was instanceof Date ? was.getTime() : null) !== (now instanceof Date ? now.getTime() : null);
        }
        return (was ?? 0) !== (now ?? 0);
      });
      if (moved.length) {
        const posted = await findActiveJournalEntry(prisma, companyId, {
          type: JOURNAL_SOURCE.DEPOSIT_SETTLEMENT,
          id: leaseId,
        });
        if (posted) {
          return res.status(400).json({
            success: false,
            error:
              "The move-out deductions on this Lease are already in the books, so they cannot be changed: the Journal Entry holds the figures it posted. Record a correction instead.",
          });
        }
      }
    }

    // Marking the Security Deposit refunded pays it out of a Cash & Bank Account.
    let refundEntries: CashAndBankEntry[] = [];
    if (body.refundStatus === "REFUNDED" && existing.refundStatus !== "REFUNDED") {
      try {
        refundEntries = planSecurityDepositRefundEntries({
          refundStatus: body.refundStatus,
          refundAmount: body.refundAmount ?? existing.refundAmount,
          accountId: body.refundAccountId,
        });
      } catch (refundErr) {
        const ruleError = cashAndBankRuleMessage(refundErr);
        if (ruleError) return res.status(400).json({ success: false, error: ruleError });
        throw refundErr;
      }
    }

    if (body.status === LeaseStatus.TERMINATED && !body.terminationReason?.trim()) {
      return res.status(400).json({
        success: false,
        error: "terminationReason is required when setting status to TERMINATED",
      });
    }

    const data: Prisma.LeaseUpdateInput = {
      ...(body.contractNumber !== undefined && {
        contractNumber: body.contractNumber,
      }),
      ...(body.startDate !== undefined && { startDate: body.startDate }),
      ...(body.endDate !== undefined && { endDate: body.endDate }),
      ...(body.rentAmount !== undefined && { rentAmount: body.rentAmount }),
      ...(body.billingDay !== undefined && { billingDay: body.billingDay }),
      ...(body.securityDeposit !== undefined && {
        securityDeposit: body.securityDeposit,
      }),
      ...(body.currency !== undefined && { currency: body.currency }),
      ...(body.isHistorical !== undefined && { isHistorical: body.isHistorical }),
      ...(body.isArchived !== undefined && { isArchived: body.isArchived }),
      ...(body.notes !== undefined && { notes: body.notes }),
      ...(body.termsAndConditions !== undefined && {
        termsAndConditions: body.termsAndConditions,
      }),
      ...(body.additionalNotes !== undefined && {
        additionalNotes: body.additionalNotes,
      }),
      ...(body.autoRenew !== undefined && { autoRenew: body.autoRenew }),
      ...(body.leasePeriodMonths !== undefined && {
        leasePeriodMonths: body.leasePeriodMonths,
      }),
      ...(body.numberOfMonths !== undefined && {
        numberOfMonths: body.numberOfMonths,
      }),
      ...(discount && { discountType: discount.discountType, discountAmount: discount.discountAmount }),
      ...(body.status !== undefined && { status: body.status }),
      ...(body.terminationReason !== undefined && {
        terminationReason: body.terminationReason,
      }),
      ...(body.moveOutDate !== undefined && { moveOutDate: body.moveOutDate }),
      ...(body.terminationNotes !== undefined && {
        terminationNotes: body.terminationNotes,
      }),
      ...(body.depositDeductionCleaning !== undefined && {
        depositDeductionCleaning: body.depositDeductionCleaning,
      }),
      ...(body.depositDeductionDamages !== undefined && {
        depositDeductionDamages: body.depositDeductionDamages,
      }),
      ...(body.depositDeductionUnpaidRent !== undefined && {
        depositDeductionUnpaidRent: body.depositDeductionUnpaidRent,
      }),
      ...(body.depositDeductionOther !== undefined && {
        depositDeductionOther: body.depositDeductionOther,
      }),
      ...(body.deductionNotes !== undefined && {
        deductionNotes: body.deductionNotes,
      }),
      ...(body.refundStatus !== undefined && { refundStatus: body.refundStatus }),
      ...(body.refundDate !== undefined && { refundDate: body.refundDate }),
      ...(body.refundAmount !== undefined && { refundAmount: body.refundAmount }),
      ...(body.forwardingAddress !== undefined && {
        forwardingAddress: body.forwardingAddress,
      }),
      ...(body.forwardingPhone !== undefined && {
        forwardingPhone: body.forwardingPhone,
      }),
      ...(body.forwardingEmail !== undefined && {
        forwardingEmail: body.forwardingEmail,
      }),
    };

    if (
      body.billingPeriodMonths !== undefined ||
      body.paymentFrequency !== undefined
    ) {
      const billing = resolveLeaseBillingFields({
        billingPeriodMonths:
          body.billingPeriodMonths !== undefined
            ? body.billingPeriodMonths
            : body.paymentFrequency !== undefined
              ? null
              : existing.billingPeriodMonths,
        paymentFrequency:
          body.paymentFrequency !== undefined
            ? body.paymentFrequency
            : existing.paymentFrequency,
      });
      if (billing.billingPeriodMonths !== undefined) {
        data.billingPeriodMonths = billing.billingPeriodMonths;
      } else if (body.billingPeriodMonths === null) {
        data.billingPeriodMonths = null;
      }
      if (billing.paymentFrequency !== undefined) {
        data.paymentFrequency = billing.paymentFrequency;
      }
    }

    if (body.status === LeaseStatus.TERMINATED) {
      data.terminatedAt = new Date();
    }

    const occupancyInput = {
      occupantType: body.occupantType,
      ownerId: body.ownerId,
      occupancyType: body.occupancyType,
      tenants: body.tenants,
    };
    const shouldApplyOccupancy = hasLeaseOccupancyInput(occupancyInput);

    const rentOrBillingChanged =
      body.rentAmount !== undefined ||
      body.billingPeriodMonths !== undefined ||
      body.paymentFrequency !== undefined;
    // Rent, billing, discount or term sent: the schedules of periods not yet invoiced are priced again from the saved
    // lease, inside the same transaction, so two edits at once leave them matching whichever was saved last.
    const rentTermsSent = !!discount || termSent;

    const updated = await withCashAndBankTransaction(
      async (tx) => {
        let occupancyRentChanged = false;
        if (shouldApplyOccupancy) {
          const occupancyFields = await applyLeaseOccupancyUpdate(tx, {
            companyId,
            leaseId,
            unitId: existing.unitId,
            startDate: body.startDate ?? existing.startDate,
            input: occupancyInput,
            currentOccupantType: existing.occupantType,
          });
          data.occupantType = occupancyFields.occupantType;
          if (
            occupancyFields.rentAmount !== undefined &&
            body.rentAmount === undefined
          ) {
            data.rentAmount = occupancyFields.rentAmount;
            occupancyRentChanged = true;
          }
          if (
            occupancyFields.securityDeposit !== undefined &&
            body.securityDeposit === undefined
          ) {
            data.securityDeposit = occupancyFields.securityDeposit;
          }
        }

        // brief 14 D (ledger review F1): the hold and the minimum, re-checked inside the transaction;
        // brief 15 C (R10-R3 (a)): with the Unit's letting guard written first.
        await assertLeaseUpdateAllowed(tx, { companyId, lease: existing, body, inTransaction: true });

        const row = await tx.lease.update({
          where: { id: leaseId },
          data,
          include: {
            tenants: { where: { isDeleted: false } },
            unit: true,
          },
        });

        await applyLeaseStatusSideEffects(
          tx,
          row,
          prevStatus,
          row.terminationReason,
        );

        if (rentOrBillingChanged || occupancyRentChanged || rentTermsSent) {
          await syncUnpaidScheduleAmountsFromLease(leaseId, companyId, tx);
        }

        // One call: assert the books are open for the date the user typed, move the cash, post the
        // entry (the owner, 18 November 2026). This was two calls here and in `terminateLease`
        // below, with NO assertion in either - which is the fault, not the order they ran in.
        await refundSecurityDepositInBooks(tx, {
          companyId,
          leaseId,
          entries: refundEntries,
          unitId: row.unitId,
          buildingId: row.unit?.buildingId ?? null,
          date: row.refundDate,
          recordedById: req.user?.id,
        });

        return row;
      },
    );

    await billWaitingChargesIfLeaseEnded(updated);

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE",
      entityId: leaseId,
      oldData: existing,
      newData: updated,
      companyId,
      metadata: { module: "admin-leases" },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Lease updated successfully",
    });
  } catch (error: unknown) {
    logger.error("Error updating lease:", error);
    // Brief 18: the edit would add days to the Lease outside its Unit's Property Management role (409, with the code).
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    // brief 14 D: the Company's minimum term and a Unit held by a Reservation are rules the user broke (400).
    if (error instanceof LeaseMinimumError || error instanceof ReservationRuleError) {
      return res.status(400).json({ success: false, error: error.message });
    }
    if (isRetryableWriteConflict(error)) return res.status(409).json({ success: false, error: UNIT_LETTING_CONFLICT }); // brief 15 C
    /*
     * A BOOKS RULE IS SOMETHING THE USER DID, NOT A CRASH (review of 18 November 2026).
     *
     * The Security Deposit refund asserts the books are open for the date the user typed, and that
     * assertion throws a JournalRuleError INSIDE the transaction - past the `cashAndBankRuleMessage`
     * wrapper further up, which only covers planning the entries. Nothing below matched it, so a
     * refusal carrying a carefully worded instruction came back as 500 "Failed to update lease" and
     * the instruction was logged and dropped. `terminateLease` already returned 400 with the
     * message; this route did not.
     */
    const ruleMessage = cashAndBankRuleMessage(error);
    if (ruleMessage) return res.status(400).json({ success: false, error: ruleMessage });
    const msg = error instanceof Error ? error.message : "Failed to update lease";
    if (
      msg.includes("terminationReason") ||
      msg.includes("active lease") ||
      msg.includes("Unit already") ||
      msg.includes("owner-occupied") ||
      msg.includes("At least one tenant is required") ||
      msg.includes("Owner is required") ||
      msg.includes("Owner not found")
    ) {
      return res.status(400).json({ success: false, error: msg });
    }
    return res.status(500).json({
      success: false,
      error: "Failed to update lease",
    });
  }
};

export const changeLeaseUnitHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const parsed = leaseChangeUnitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await assertLeaseInCompany(leaseId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    const newUnit = await assertUnitInCompany(parsed.data.unitId, companyId);
    if (!newUnit) {
      return res.status(404).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, newUnit.buildingId)) return;

    const updated = await changeLeaseUnit({
      companyId,
      leaseId,
      newUnitId: parsed.data.unitId,
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE",
      entityId: leaseId,
      oldData: { unitId: existing.unitId, unit: existing.unit },
      newData: { unitId: updated.unitId, unit: updated.unit },
      companyId,
      description: "Lease unit changed",
      metadata: {
        module: "admin-leases",
        action: "change-unit",
        fromUnitId: existing.unitId,
        toUnitId: updated.unitId,
      },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Lease unit updated successfully",
    });
  } catch (error: unknown) {
    logger.error("Error changing lease unit:", error);
    // Brief 17: the Unit the Lease would move onto is not in Property Management (409).
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    if (error instanceof ReservationRuleError) return res.status(400).json({ success: false, error: error.message }); // brief 14 D
    if (isRetryableWriteConflict(error)) return res.status(409).json({ success: false, error: UNIT_LETTING_CONFLICT }); // brief 15 C
    const msg =
      error instanceof Error ? error.message : "Failed to change lease unit";
    if (
      msg.includes("not found") ||
      msg.includes("not available") ||
      msg.includes("active lease") ||
      msg.includes("Cannot change")
    ) {
      return res.status(400).json({ success: false, error: msg });
    }
    return res.status(500).json({
      success: false,
      error: "Failed to change lease unit",
    });
  }
};

export const swapLeaseUnitsHandler = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = leaseSwapUnitsSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { leaseIdA, leaseIdB } = parsed.data;

    const [leaseA, leaseB] = await Promise.all([
      assertLeaseInCompany(leaseIdA, companyId),
      assertLeaseInCompany(leaseIdB, companyId),
    ]);

    if (!leaseA || !leaseB) {
      return res.status(404).json({
        success: false,
        error: "One or both leases were not found",
      });
    }
    if (denyIfManagerBuildingDenied(req, res, leaseA.unit.buildingId)) return;
    if (denyIfManagerBuildingDenied(req, res, leaseB.unit.buildingId)) return;

    const result = await swapLeaseUnits({
      companyId,
      leaseIdA,
      leaseIdB,
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE",
      entityId: leaseIdA,
      oldData: {
        leaseA: { id: leaseIdA, unitId: leaseA.unitId },
        leaseB: { id: leaseIdB, unitId: leaseB.unitId },
      },
      newData: {
        leaseA: { id: leaseIdA, unitId: result.leaseA.unitId },
        leaseB: { id: leaseIdB, unitId: result.leaseB.unitId },
      },
      companyId,
      description: "Lease units swapped",
      metadata: {
        module: "admin-leases",
        action: "swap-units",
        leaseIdA,
        leaseIdB,
      },
    });

    return res.status(200).json({
      success: true,
      data: result,
      message: "Lease units swapped successfully",
    });
  } catch (error: unknown) {
    logger.error("Error swapping lease units:", error);
    // Brief 18: a Unit one of the Leases would land on is not in Property Management for that Lease's days (409).
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    if (error instanceof ReservationRuleError) return res.status(400).json({ success: false, error: error.message }); // brief 14 D
    if (isRetryableWriteConflict(error)) return res.status(409).json({ success: false, error: UNIT_LETTING_CONFLICT }); // brief 15 C
    const msg =
      error instanceof Error ? error.message : "Failed to swap lease units";
    if (
      msg.includes("not found") ||
      msg.includes("must be active") ||
      msg.includes("different") ||
      msg.includes("same unit") ||
      msg.includes("changed")
    ) {
      return res.status(400).json({ success: false, error: msg });
    }
    return res.status(500).json({
      success: false,
      error: "Failed to swap lease units",
    });
  }
};

export const deleteLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const existing = await assertLeaseInCompany(leaseId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    const completedPayments = await prisma.financialPayment.count({
      where: {
        leaseId,
        isDeleted: false,
        status: { not: FinancialPaymentStatus.REFUNDED },
      },
    });

    if (completedPayments > 0) {
      return res.status(400).json({
        success: false,
        error: "Cannot delete lease with recorded payments",
      });
    }

    const unitId = existing.unitId;

    await prisma.$transaction([
      prisma.leaseTenant.updateMany({
        where: { leaseId, isDeleted: false },
        data: { isDeleted: true, isActive: false },
      }),
      prisma.rentSchedule.updateMany({
        where: { leaseId, isDeleted: false },
        data: { isDeleted: true },
      }),
      prisma.lease.update({
        where: { id: leaseId },
        data: { isDeleted: true },
      }),
    ]);

    await releaseUnitIfNoActiveLease(prisma, unitId);

    await createAuditLog({
      action: "DELETE",
      entityType: "LEASE",
      entityId: leaseId,
      oldData: existing,
      companyId,
      metadata: { module: "admin-leases" },
    });

    return res.status(200).json({
      success: true,
      message: "Lease deleted successfully",
    });
  } catch (error) {
    logger.error("Error deleting lease:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to delete lease",
    });
  }
};

export const archiveLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    const existing = await assertLeaseInCompany(leaseId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    if (
      existing.status !== LeaseStatus.EXPIRED &&
      existing.status !== LeaseStatus.TERMINATED
    ) {
      return res.status(400).json({
        success: false,
        error: "Only expired or terminated leases can be archived",
      });
    }

    const updated = await prisma.lease.update({
      where: { id: leaseId },
      data: { isArchived: true },
      include: {
        unit: {
          select: {
            id: true,
            unitNumber: true,
            building: { select: { id: true, name: true } },
          },
        },
        tenants: {
          where: { isDeleted: false },
          include: { tenant: { select: tenantWithUserSelect } },
        },
      },
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE",
      entityId: leaseId,
      oldData: existing,
      newData: updated,
      companyId,
      description: "Lease archived",
      metadata: { module: "admin-leases", action: "archive" },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Lease archived successfully",
    });
  } catch (error) {
    logger.error("Error archiving lease:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to archive lease",
    });
  }
};

export const unarchiveLease = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    const existing = await assertLeaseInCompany(leaseId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    const updated = await prisma.lease.update({
      where: { id: leaseId },
      data: { isArchived: false },
      include: {
        unit: {
          select: {
            id: true,
            unitNumber: true,
            building: { select: { id: true, name: true } },
          },
        },
        tenants: {
          where: { isDeleted: false },
          include: { tenant: { select: tenantWithUserSelect } },
        },
      },
    });

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE",
      entityId: leaseId,
      oldData: existing,
      newData: updated,
      companyId,
      description: "Lease unarchived",
      metadata: { module: "admin-leases", action: "unarchive" },
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Lease restored from archive",
    });
  } catch (error) {
    logger.error("Error unarchiving lease:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to unarchive lease",
    });
  }
};

export const processLeaseTermination = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { leaseId } = req.params;
    if (!leaseId) {
      return res.status(400).json({ success: false, error: "Lease ID required" });
    }

    const parsed = leaseTerminateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const existing = await assertLeaseInCompany(leaseId, companyId);
    if (!existing) {
      return res.status(404).json({ success: false, error: "Lease not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.unit.buildingId)) return;

    if (existing.status !== LeaseStatus.ACTIVE) {
      return res.status(400).json({
        success: false,
        error: "Only active leases can be terminated through this flow",
      });
    }

    const body = parsed.data;
    const prevStatus = existing.status;

    // Security Deposit settlement: deductions cannot exceed what was collected.
    let settlement: Awaited<ReturnType<typeof planDepositSettlement>>;
    try {
      settlement = await planDepositSettlement({
        companyId,
        leaseId,
        unpaidRent: body.depositDeductionUnpaidRent,
        damages: body.depositDeductionDamages,
        cleaning: body.depositDeductionCleaning,
        other: body.depositDeductionOther,
      });
    } catch (settleErr) {
      return res.status(400).json({
        success: false,
        error: settleErr instanceof Error ? settleErr.message : "Invalid deposit deductions",
      });
    }
    // Every part of the deposit must be accounted for: what is not deducted is refunded.
    if (
      body.refundAmount != null &&
      Math.abs(body.refundAmount - settlement.refundToTenant) > 0.01
    ) {
      return res.status(400).json({
        success: false,
        error: `Refund must equal the deposit left after deductions (${settlement.refundToTenant.toFixed(2)}). Record anything kept back as a deduction.`,
      });
    }

    // A refund paid to the Tenant now leaves a Cash & Bank Account.
    let refundEntries: CashAndBankEntry[];
    try {
      refundEntries = planSecurityDepositRefundEntries({
        refundStatus: body.refundStatus,
        refundAmount: body.refundAmount ?? settlement.refundToTenant,
        accountId: body.refundAccountId,
      });
    } catch (refundErr) {
      const ruleError = cashAndBankRuleMessage(refundErr);
      if (ruleError) return res.status(400).json({ success: false, error: ruleError });
      throw refundErr;
    }

    const updated = await withCashAndBankTransaction(async (tx) => {
      // brief 15 C (ledger review F2): the deposit held is read again on this transaction's snapshot. A
      // payment onto the deposit (a reservation's conversion above all) committed since the plan was made
      // would otherwise stay in Security Deposits Held on a terminated Lease with nothing settling it.
      const heldNow = await securityDepositHeld(companyId, leaseId, tx);
      if (Math.abs(heldNow - settlement.held) > 0.005) {
        throw new Error(DEPOSIT_CHANGED_WHILE_SETTLING);
      }
      const row = await tx.lease.update({
        where: { id: leaseId },
        data: {
          status: LeaseStatus.TERMINATED,
          terminatedAt: body.terminationDate,
          terminationReason: body.terminationReason,
          moveOutDate: body.moveOutDate,
          terminationNotes: body.terminationNotes,
          endDate: body.moveOutDate,
          depositDeductionCleaning: body.depositDeductionCleaning ?? undefined,
          depositDeductionDamages: body.depositDeductionDamages ?? undefined,
          depositDeductionUnpaidRent: body.depositDeductionUnpaidRent ?? undefined,
          depositDeductionOther: body.depositDeductionOther ?? undefined,
          deductionNotes: body.deductionNotes,
          refundStatus: body.refundStatus,
          refundDate: body.refundDate ?? undefined,
          refundAmount: body.refundAmount ?? settlement.refundToTenant,
          forwardingAddress: body.forwardingAddress,
          forwardingPhone: body.forwardingPhone,
          forwardingEmail: body.forwardingEmail,
        },
        include: {
          tenants: { where: { isDeleted: false } },
          unit: true,
        },
      });

      // Deductions (unpaid rent, damages, cleaning/other) and the refund post to
      // the books with the termination: all or nothing.
      await applyDepositSettlement(tx, {
        companyId,
        leaseId,
        unitId: row.unitId,
        buildingId: row.unit?.buildingId ?? null,
        plan: settlement,
        // The move-out date the user typed dates the deductions' entry, which is the date the
        // Opening Balances already read for them (the owner, 18 November 2026).
        settledAt: row.terminatedAt ?? row.moveOutDate,
        recordedById: req.user?.id,
      });
      // The refund: assert, cash, books (see `refundSecurityDepositInBooks`). Nothing asserted the
      // books were open here before, and the typed refund date never reached them.
      await refundSecurityDepositInBooks(tx, {
        companyId,
        leaseId,
        entries: refundEntries,
        unitId: row.unitId,
        buildingId: row.unit?.buildingId ?? null,
        date: row.refundDate,
        recordedById: req.user?.id,
      });

      return row;
    });

    await applyLeaseStatusSideEffects(
      prisma,
      updated,
      prevStatus,
      updated.terminationReason,
    );

    await billWaitingChargesIfLeaseEnded(updated);

    // Rent Schedule periods of the Invoices the deposit settled (derived view).
    for (const app of settlement.rentApplications) {
      await recomputeInvoiceBalances(app.invoiceId).catch((err) =>
        logger.error("Rent Schedule refresh after deposit settlement failed:", err),
      );
    }

    await createAuditLog({
      action: "UPDATE",
      entityType: "LEASE",
      entityId: leaseId,
      oldData: existing,
      newData: updated,
      companyId,
      description: "Lease terminated",
      metadata: { module: "admin-leases", action: "terminate" },
    });

    return res.status(200).json({
      success: true,
      data: { ...updated, depositSettlement: settlement },
      message: "Lease terminated successfully",
    });
  } catch (error: unknown) {
    logger.error("Error terminating lease:", error);
    // A rule the user can act on is said in its own words; anything else is a failure, and its internal message stays
    // in the log.
    const ruleMessage = cashAndBankRuleMessage(error);
    if (ruleMessage) return res.status(400).json({ success: false, error: ruleMessage });
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    if (error instanceof Error && error.message === NO_DEPOSIT_ACCOUNT) return res.status(400).json({ success: false, error: error.message });
    if (error instanceof Error && error.message === DEPOSIT_CHANGED_WHILE_SETTLING) return res.status(409).json({ success: false, error: error.message });
    if (isRetryableWriteConflict(error)) return res.status(409).json({ success: false, error: "The lease changed while it was being ended; reload it and try again" });
    return res.status(500).json({ success: false, error: "Failed to terminate lease" });
  }
};

const DEPOSIT_CHANGED_WHILE_SETTLING = "The lease's security deposit changed while it was being settled; reload the lease and try again";
