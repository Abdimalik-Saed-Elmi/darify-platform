import { Request as ExpressRequest, Response } from "express";
import { formatMoney } from "@/utils/money";
import { companyCurrency } from "@/services/company-currency";
import type { Prisma } from "@prisma/client";
import { LeaseStatus, OwnerLedgerType, UserRole } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { createAuditLog } from "@/controller/global/audit/AuditLogController";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { denyIfManagerOwnerDenied, denyUnlessAdministrator, managerOwnershipWhere, ownerLedgerRowsFor } from "@/utils/manager-scope";
import { getOwnerBalance, ownerBalanceForScope, ownersWithBalanceGiven } from "@/services/owner-ledger.service";
import { OwnerBalanceShort, OwnerNotFound, recordOwnerPayout as recordOwnerPayoutInBooks, recordOwnerTopUp as recordOwnerTopUpInBooks } from "@/services/financial/owner-money.service";
import {
  inferOccupancyType,
  reconcileOwnershipOccupancy,
} from "@/services/ownership-occupancy.service";
import { deriveOccupancy, unitStatusCache } from "@/utils/occupancy";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import {
  ownerTopUpSchema,
  ownerLedgerQuerySchema,
  ownerPaymentsListQuerySchema,
  ownerPayoutSchema,
} from "@/validation/admin/owner/OwnerFinanceValidation";
import { ACTIVE_MANDATE_FEE_ROW_WHERE } from "@/business/pm/mandate/mandate.service";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

async function loadOwnerOrRespond(
  ownerId: string,
  companyId: string,
  res: Response,
) {
  const owner = await prisma.user.findFirst({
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
    },
  });
  if (!owner) {
    res.status(404).json({ success: false, error: "Owner not found" });
    return null;
  }
  return owner;
}

/**
 * An Owner Ledger entry is shown to a manager when its Unit is in his Buildings; one with no Unit (a payout, a
 * top-up) is not. Empty for an administrator. `balance` is of the Owner's whole ledger, or null (`ownerBalanceForScope`).
 */
function managerLedgerWhere(req: Request): Prisma.OwnerLedgerTransactionWhereInput {
  const ids = req.managerScope?.buildingIds;
  return ids ? { unit: { buildingId: { in: ids } } } : {};
}

/** GET /financial/owner-payments — owners with balances + recent tx; for a manager, as GET /owners/:ownerId/ledger */
export const listOwnerPayments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = ownerPaymentsListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { search, page = 1, limit = 50 } = parsed.data;
    const skip = (page - 1) * limit;

    const managed = managerOwnershipWhere(req);
    const where: Prisma.UserWhereInput = {
      companyId,
      role: UserRole.PROPERTY_OWNER,
      isDeleted: false,
      ...(managed ? { ownerships: { some: managed } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: "insensitive" } },
              { email: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [owners, totalItems] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          isActive: true,
          _count: {
            select: {
              ownerships: { where: managed ?? { isDeleted: false, isActive: true } },
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    const data = await Promise.all(
      owners.map(async (owner) => {
        const [balance, recent] = await Promise.all([
          getOwnerBalance(owner.id, companyId),
          prisma.ownerLedgerTransaction.findMany({
            where: { ownerId: owner.id, companyId, isDeleted: false, ...managerLedgerWhere(req) },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 5,
            select: {
              id: true,
              type: true,
              amount: true,
              runningBalance: true,
              note: true,
              feeName: true,
              createdAt: true,
              unit: {
                select: {
                  id: true,
                  unitNumber: true,
                  building: { select: { name: true } },
                },
              },
            },
          }),
        ]);
        return {
          ...owner,
          balance,
          unitCount: owner._count.ownerships,
          recentTransactions: ownerLedgerRowsFor(req, recent),
        };
      }),
    );

    // After the balances: an entry posted meanwhile is then seen by this check.
    const given = await ownersWithBalanceGiven(companyId, owners.map((o) => o.id), req.managerScope?.buildingIds ?? null);

    return res.status(200).json({
      success: true,
      data: data.map((owner) => (given.has(owner.id) ? owner : { ...owner, balance: null })),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    logger.error("Error listing owner payments:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list owner payments",
    });
  }
};

/** GET /owners/:ownerId/ledger */
export const getOwnerLedger = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const owner = await loadOwnerOrRespond(ownerId, companyId, res);
    if (!owner) return;
    if (await denyIfManagerOwnerDenied(req, res, companyId, ownerId, { orNew: true })) return;

    const parsed = ownerLedgerQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { page = 1, limit = 50, includeOwnerships } = parsed.data;
    const skip = (page - 1) * limit;

    if (includeOwnerships) {
      await reconcileOwnershipOccupancy({ companyId, ownerId });
    }

    const where = { ownerId, companyId, isDeleted: false, ...managerLedgerWhere(req) };
    const [transactions, totalItems, balance, ownerships] = await Promise.all([
      prisma.ownerLedgerTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
          owner: { select: { id: true, name: true, email: true } },
          unit: {
            select: {
              id: true,
              unitNumber: true,
              building: { select: { id: true, name: true } },
            },
          },
          recordedBy: { select: { id: true, name: true } },
        },
      }),
      prisma.ownerLedgerTransaction.count({ where }),
      ownerBalanceForScope(ownerId, companyId, req.managerScope?.buildingIds ?? null),
      prisma.ownership.findMany({
        // includeOwnerships=false (profile Ledger tab) skips this list.
        where: includeOwnerships
          ? { ownerId, companyId, isDeleted: false, ...(req.managerScope ? { unit: { buildingId: { in: req.managerScope.buildingIds } } } : {}) }
          : { id: { in: [] } },
        orderBy: { startDate: "desc" },
        select: {
          id: true,
          occupancyType: true,
          isActive: true,
          startDate: true,
          endDate: true,
          unit: {
            select: {
              id: true,
              unitNumber: true,
              status: true,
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
                select: { occupantType: true, status: true },
              },
            },
          },
        },
      }),
    ]);

    const mappedOwnerships = ownerships.map((row) => {
      const occupancyType = inferOccupancyType({
        activeLeaseOccupantType: row.unit.leases[0]?.occupantType ?? null,
      });
      const fee = row.unit.feeSettings[0];
      return {
        ...row,
        occupancyType,
        feeSettings:
          fee && !fee.isDeleted
            ? {
                id: fee.id,
                serviceFeeType: fee.serviceFeeType,
                serviceFeeValue: fee.serviceFeeValue,
                additionalFees: fee.additionalFees,
              }
            : null,
        unit: {
          id: row.unit.id,
          unitNumber: row.unit.unitNumber,
          status: unitStatusCache(deriveOccupancy(row.unit.leases[0] ?? null)),
          building: row.unit.building,
        },
      };
    });

    return res.status(200).json({
      success: true,
      data: {
        owner,
        balance,
        ownerships: mappedOwnerships,
        transactions: ownerLedgerRowsFor(req, transactions),
      },
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    logger.error("Error fetching owner ledger:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to fetch owner ledger",
    });
  }
};

/** POST /owners/:ownerId/top-up — record an Owner Top-up (money the Owner puts in); admin only. */
export const recordOwnerTopUp = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (denyUnlessAdministrator(req, res, "Only an admin can record an owner top-up")) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const parsed = ownerTopUpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const owner = await loadOwnerOrRespond(ownerId, companyId, res);
    if (!owner) return;

    const note =
      parsed.data.note ??
      `Owner top-up ${formatMoney(parsed.data.amount, await companyCurrency(companyId))}`;
    if (!parsed.data.accountId) {
      return res.status(400).json({ success: false, error: "Choose the Cash & Bank Account for the Owner Top-up" });
    }
    const accountId = parsed.data.accountId;
    // The Owner Ledger credit, the money landing in the Cash & Bank Account and
    // the Journal Entry save together.
    const tx = await withCashAndBankTransaction((db) =>
      recordOwnerTopUpInBooks(db, {
        companyId,
        ownerId,
        ownerName: owner.name ?? owner.email,
        accountId,
        amount: parsed.data.amount,
        note,
        recordedById: req.user?.id,
      }),
    );

    await createAuditLog({
      action: "CREATE",
      entityType: "OWNER_LEDGER",
      entityId: tx.id,
      newData: tx,
      description: `Owner top-up $${parsed.data.amount} from owner ${owner.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { ownerId, module: "owner-finance" },
    });

    return res.status(201).json({
      success: true,
      data: tx,
      message: "Owner top-up recorded",
    });
  } catch (error) {
    if (error instanceof OwnerNotFound) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    const ruleError = cashAndBankRuleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error recording owner top-up:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to record owner top-up",
    });
  }
};

/** POST /owners/:ownerId/payout — record an Owner Payout (money paid out to the Owner); admin only. */
export const recordOwnerPayout = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;
    if (denyUnlessAdministrator(req, res, "Only an admin can record an owner payout")) return;

    const { ownerId } = req.params;
    if (!ownerId) {
      return res.status(400).json({ success: false, error: "Owner ID required" });
    }

    const parsed = ownerPayoutSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const owner = await loadOwnerOrRespond(ownerId, companyId, res);
    if (!owner) return;

    const balance = await getOwnerBalance(ownerId, companyId);
    if (parsed.data.amount > balance + 0.001) {
      return res.status(400).json({
        success: false,
        error: `Insufficient balance. Current balance is ${formatMoney(balance, await companyCurrency(companyId))}`,
        data: { balance },
      });
    }

    const note =
      parsed.data.note ??
      `Owner payout ${formatMoney(parsed.data.amount, await companyCurrency(companyId))}`;
    if (!parsed.data.accountId) {
      return res.status(400).json({ success: false, error: "Choose the Cash & Bank Account for the Owner Payout" });
    }
    const accountId = parsed.data.accountId;
    // The Owner Ledger debit, the money leaving the Cash & Bank Account and the
    // Journal Entry save together.
    const tx = await withCashAndBankTransaction((db) =>
      recordOwnerPayoutInBooks(db, {
        companyId,
        ownerId,
        ownerName: owner.name ?? owner.email,
        accountId,
        amount: parsed.data.amount,
        note,
        recordedById: req.user?.id,
      }),
    );

    await createAuditLog({
      action: "CREATE",
      entityType: "OWNER_LEDGER",
      entityId: tx.id,
      newData: tx,
      description: `Owner payout $${parsed.data.amount} to owner ${owner.email}`,
      ipAddress: req.ip,
      userAgent: req.get("User-Agent"),
      userId: req.user?.id,
      userName: req.user?.name,
      userEmail: req.user?.email,
      userRole: req.user?.role,
      companyId,
      metadata: { ownerId, module: "owner-finance" },
    });

    return res.status(201).json({
      success: true,
      data: tx,
      message: "Owner payout recorded",
    });
  } catch (error) {
    if (error instanceof OwnerNotFound) {
      return res.status(error.statusCode).json({ success: false, error: error.message });
    }
    if (error instanceof OwnerBalanceShort) {
      return res.status(error.statusCode).json({ success: false, error: error.message, data: { balance: error.balance } });
    }
    const ruleError = cashAndBankRuleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error recording owner payout:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to record owner payout",
    });
  }
};
