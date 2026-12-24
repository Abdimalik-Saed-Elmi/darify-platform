import { COMPANY_BOOK } from "@/services/books/books.service"; // brief 9 AS (R6-E-1)
import type { Prisma } from "@prisma/client";
import {
  FinancialPaymentStatus,
  WaafiPayTransactionStatus,
} from "@prisma/client";
import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { unitPlaceNamer } from "@/utils/unit-place";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  denyIfManagerBuildingDenied,
  denyIfManagerUnitDenied,
  managerBuildingIdFilter,
  denyIfManagerTenantDenied,
  denyIfManagerLeaseDenied,
  denyIfManagerPaymentDenied,
  managerLeaseUnitWhere,
  tenantMoneyInBuildings,
} from "@/utils/manager-scope";
import { isReceiptNumberTaken, resolveReceiptNumber } from "@/services/financial/account-ledger.service";
import {
  postCashAndBank,
  withCashAndBankTransaction,
} from "@/services/financial/cash-and-bank-posting.service";
import {
  CASH_AND_BANK_REFERENCE,
  cashAndBankRuleMessage,
  planPaymentEntries,
} from "@/services/financial/cash-and-bank-rules";
import {
  afterPaymentCommitted,
  chargeSplitsForPayments,
  requestedAllocation,
  resolveNewPaymentAllocation,
} from "@/services/financial/payment-allocation.service";
import {
  chargesToPaymentFields,
  type ChargeAmounts,
} from "@/services/financial/charges";
import { calendarMonthKey } from "@/services/report/billing-month-attribution";
import { companyTimeZone } from "@/platform/company-time-zone";
import { businessMonthDateRange, getZonedParts } from "@/utils/business-timezone";
import {
  paymentCreateSchema,
  paymentBulkCreateSchema,
  paymentListQuerySchema,
  paymentRefundWaafiSchema,
  paymentSendReceiptSchema,
} from "@/validation/admin/financial/FinancialValidation";
import type { z } from "zod";
import {
  getPaymentReceiptContext,
  sendPaymentReceipt,
} from "@/services/financial/payment-receipt.service";
import {
  WaafiPayInvoiceError,
  refundWaafiPayPayment,
} from "@/services/financial/waafi-invoice-payment.service";
import {
  cancelPaymentRecord,
  PaymentDeleteError,
} from "@/services/financial/payment-delete.service";
import { recordPaymentInBooks } from "@/services/financial/rent-postings.service";
import { guardRentPaymentUnit, handEnteredRentUnitId as handEnteredRentUnitIdOf } from "@/services/rent-payment-unit.service";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import { decodeHtmlEntities } from "@/lib/sanitize";
import { format, startOfDay } from "date-fns";
import { invoiceDueDate, normalizeInvoiceDueDay } from "@/services/financial/invoice-dates";
import {
  BILLING_PERIOD_STANDARD,
  type BillingPeriodStandardValue,
  billingPeriodContaining,
  resolveBillingPeriodMonths,
} from "@/utils/lease-period";
import { leaseRentNow } from "@/services/financial/lease-discount-history";
import { computeOutstandingBulk } from "@/services/report/outstanding.service";
import { toCents } from "@/services/books/journal-rules";
import { getOrCreateCompanySettings } from "@/utils/company-settings";
import {
  getOwnerAccountForPayment,
  getOwnerAccountsForPayments,
} from "@/services/owner-ledger.service";
import { createAuditLogger, EntityType } from "@/lib/audit-logger";

/** Current open billing period for a lease (today, or lease start if later). */
function suggestedInvoicePeriod(
  lease: {
    startDate: Date;
    paymentFrequency: string;
    billingDay?: number | null;
    billingPeriodMonths?: number | null;
  },
  standard: BillingPeriodStandardValue | string,
  invoiceDueDay: number | null | undefined,
): {
  suggestedPeriodStart: string;
  suggestedPeriodEnd: string;
  suggestedDueDate: string;
} | null {
  const leaseStart = startOfDay(lease.startDate);
  const today = startOfDay(new Date());
  const ref = leaseStart.getTime() > today.getTime() ? leaseStart : today;
  const months = resolveBillingPeriodMonths(
    lease.billingPeriodMonths,
    lease.paymentFrequency,
  );
  const bounds = billingPeriodContaining(ref, {
    standard,
    months,
    frequency: lease.paymentFrequency,
    leaseStart,
  });
  if (!bounds) return null;
  // The Company's Invoice Due Day of the period's month, never before the lease starts.
  const dueDate = invoiceDueDate({
    invoiceMonth: bounds.periodStart,
    dueDay: invoiceDueDay,
    leaseStart,
  });
  return {
    suggestedPeriodStart: format(bounds.periodStart, "yyyy-MM-dd"),
    suggestedPeriodEnd: format(bounds.periodEnd, "yyyy-MM-dd"),
    suggestedDueDate: format(dueDate, "yyyy-MM-dd"),
  };
}

const paymentInclude = {
  tenant: {
    select: {
      id: true,
      displayName: true,
      contactEmail: true,
      contactPhone: true,
    },
  },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  account: { select: { id: true, name: true, type: true } },
  paymentMethod: { select: { id: true, name: true } },
  invoice: {
    select: {
      id: true,
      invoiceNumber: true,
      totalAmount: true,
      balance: true,
      status: true,
      paidAmount: true,
      rentAmount: true,
      securityDepositAmount: true,
      includesSecurityDeposit: true,
      waterAmount: true,
      electricityAmount: true,
      wasteAmount: true,
    },
  },
  recordedBy: { select: { id: true, name: true, email: true } },
} satisfies Prisma.FinancialPaymentInclude;

type PaymentRow = Prisma.FinancialPaymentGetPayload<{
  include: typeof paymentInclude;
}>;

function decodePaymentForResponse<T extends PaymentRow>(payment: T): T {
  return {
    ...payment,
    paymentMonth: decodeHtmlEntities(payment.paymentMonth),
    paymentPeriod: payment.paymentPeriod
      ? decodeHtmlEntities(payment.paymentPeriod)
      : payment.paymentPeriod,
    notes: payment.notes ? decodeHtmlEntities(payment.notes) : payment.notes,
    receiptNumber: decodeHtmlEntities(payment.receiptNumber),
  };
}

function resolvePaymentStatus(
  amount: number,
  outstanding: number,
): FinancialPaymentStatus {
  // In cents: a balance stored as 791.6700000000001 is settled by 791.67.
  return toCents(amount) >= toCents(outstanding) ? "PAID" : "PARTIAL";
}

function isWaafiPayMethodName(name?: string | null): boolean {
  return name?.trim().toLowerCase() === "waafipay";
}

async function buildWaafiRefundMeta(
  companyId: string,
  payment: {
    id: string;
    status: string;
    amount: number;
    gatewayReference?: string | null;
    paymentMethod: { name: string };
  },
) {
  const isWaafi =
    !!payment.gatewayReference || isWaafiPayMethodName(payment.paymentMethod.name);
  if (!isWaafi) {
    return { canRefund: false as const };
  }

  const waafiTx = payment.gatewayReference
    ? await prisma.waafiPayTransaction.findUnique({
        where: { referenceId: payment.gatewayReference },
        select: {
          referenceId: true,
          status: true,
          amount: true,
        },
      })
    : await prisma.waafiPayTransaction.findFirst({
        where: {
          companyId,
          financialPaymentId: payment.id,
          status: WaafiPayTransactionStatus.COMPLETED,
        },
        select: {
          referenceId: true,
          status: true,
          amount: true,
        },
      });

  const canRefund =
    payment.status !== "REFUNDED" &&
    waafiTx?.status === WaafiPayTransactionStatus.COMPLETED;

  return {
    canRefund,
    referenceId: payment.gatewayReference ?? waafiTx?.referenceId,
    waafiStatus: waafiTx?.status,
    refundableAmount: payment.amount,
  };
}

export const listPayments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = paymentListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      status,
      statusGroup,
      tenantId,
      unitId,
      buildingId,
      accountId,
      search,
      dateFrom,
      dateTo,
      month,
      year,
      page,
      limit,
      includeCancelled,
    } = parsed.data;
    const skip = (page - 1) * limit;

    // Cancelled Payments stay visible (marked Cancelled) when asked for; legacy
    // deleted rows (no cancelledAt) never show.
    const visibility: Prisma.FinancialPaymentWhereInput =
      status === "CANCELLED"
        ? { isDeleted: true, cancelledAt: { not: null } }
        : includeCancelled && !status && !statusGroup
          ? { OR: [{ isDeleted: false }, { isDeleted: true, cancelledAt: { not: null } }] }
          : { isDeleted: false };
    const where: Prisma.FinancialPaymentWhereInput = {
      companyId,
      ...visibility,
      ...(status && status !== "CANCELLED" ? { status } : {}),
      ...(statusGroup === "PAID_OR_PARTIAL"
        ? { status: { in: ["PAID", "PARTIAL"] } }
        : {}),
      ...(tenantId ? { tenantId } : {}),
      ...(unitId ? { unitId } : {}),
      ...(accountId ? { accountId } : {}),
    };
    const buildingFilter = managerBuildingIdFilter(req, buildingId);
    if ("denied" in buildingFilter) {
      denyIfManagerBuildingDenied(req, res, buildingId ?? null);
      return;
    }
    if (buildingFilter.value !== undefined) {
      where.unit = { buildingId: buildingFilter.value };
    }

    if (dateFrom || dateTo) {
      where.paidAt = {};
      if (dateFrom) where.paidAt.gte = new Date(dateFrom);
      if (dateTo) where.paidAt.lte = new Date(dateTo);
    }

    const andClauses: Prisma.FinancialPaymentWhereInput[] = [];

    if (month) {
      // Brief 15 A: the Company's zone decides the month (and this year), never the server's.
      const tz = await companyTimeZone(prisma, companyId);
      const filterYear = year ?? getZonedParts(new Date(), tz).year;
      const monthKey = `${filterYear}-${String(month).padStart(2, "0")}`;
      const { from: periodMonthStart, to: periodMonthEnd } =
        businessMonthDateRange(filterYear, month, tz);
      // Billing month only — never cash `paidAt`. Invoiced payments follow
      // invoice period; orphans use `paymentMonth` (billing month field).
      andClauses.push({
        OR: [
          {
            invoice: {
              periodStartDate: {
                gte: periodMonthStart,
                lte: periodMonthEnd,
              },
            },
          },
          {
            AND: [{ invoiceId: null }, { paymentMonth: monthKey }],
          },
        ],
      });
    }

    if (search) {
      andClauses.push({
        OR: [
          { receiptNumber: { contains: search, mode: "insensitive" } },
          {
            tenant: {
              displayName: { contains: search, mode: "insensitive" },
            },
          },
          { unit: { unitNumber: { contains: search, mode: "insensitive" } } },
        ],
      });
    }

    if (andClauses.length > 0) {
      where.AND = andClauses;
    }

    const [data, totalItems] = await Promise.all([
      prisma.financialPayment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: "desc" },
        include: paymentInclude,
      }),
      prisma.financialPayment.count({ where }),
    ]);

    const decoded = data.map(decodePaymentForResponse);
    const ownerAccounts = await getOwnerAccountsForPayments(
      companyId,
      decoded.map((p) => p.id),
    );

    const allocationById = await chargeSplitsForPayments(companyId, decoded);

    return res.status(200).json({
      success: true,
      data: decoded.map((p) => {
        const alloc = allocationById.get(p.id);
        return {
          ...p,
          isCancelled: !!p.cancelledAt,
          ownerAccount: ownerAccounts.get(p.id) ?? null,
          ...allocationResponse(alloc, p.amount),
        };
      }),
      pagination: {
        page,
        limit,
        totalItems,
        totalPages: Math.max(Math.ceil(totalItems / limit), 1),
      },
    });
  } catch (error) {
    logger.error("Error listing payments:", error);
    return res.status(500).json({ success: false, error: "Failed to list payments" });
  }
};

/** Per-charge split of a payment, plus the legacy rent/deposit fields. */
function allocationResponse(alloc: ChargeAmounts | undefined, amount: number) {
  return {
    chargeAllocations: alloc ?? null,
    rentAllocated: alloc?.RENT ?? amount,
    depositAllocated: alloc?.SECURITY_DEPOSIT ?? 0,
  };
}

export const getPaymentById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    // A cancelled Payment can still be opened (shown as Cancelled with its reason).
    const row = await prisma.financialPayment.findFirst({
      where: {
        id: req.params.paymentId,
        companyId,
        OR: [{ isDeleted: false }, { cancelledAt: { not: null } }],
      },
      include: paymentInclude,
    });

    if (!row) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }
    if (await denyIfManagerPaymentDenied(req, res, companyId, row.id, { orCancelled: true })) return;

    const waafiRefund = await buildWaafiRefundMeta(companyId, row);
    const ownerAccount = await getOwnerAccountForPayment(companyId, row.id);
    const decoded = decodePaymentForResponse(row);
    const allocationById = await chargeSplitsForPayments(companyId, [decoded]);
    const alloc = allocationById.get(decoded.id);

    return res.status(200).json({
      success: true,
      data: {
        ...decoded,
        isCancelled: !!decoded.cancelledAt,
        waafiRefund,
        ownerAccount,
        ...allocationResponse(alloc, decoded.amount),
      },
    });
  } catch (error) {
    logger.error("Error fetching payment:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch payment" });
  }
};

export const createPayment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = paymentCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;

    const tenant = await prisma.tenant.findFirst({
      where: { id: body.tenantId, companyId, isDeleted: false },
    });
    if (!tenant) {
      return res.status(400).json({ success: false, error: "Tenant not found" });
    }

    const account = await prisma.account.findFirst({
      where: { id: body.accountId, companyId, isDeleted: false, isActive: true, ...COMPANY_BOOK }, // brief 9 AS (R6-E-1): never an association's money Account
    });
    if (!account) {
      return res.status(400).json({ success: false, error: "Cash & Bank Account not found" });
    }

    const method = await prisma.paymentMethod.findFirst({
      where: {
        id: body.paymentMethodId,
        companyId,
        isDeleted: false,
        isActive: true,
      },
    });
    if (!method) {
      return res.status(400).json({ success: false, error: "Payment method not found" });
    }

    let invoice: Awaited<
      ReturnType<typeof prisma.invoice.findFirst>
    > = null;
    if (body.invoiceId) {
      invoice = await prisma.invoice.findFirst({
        where: { id: body.invoiceId, companyId, isDeleted: false },
      });
      if (!invoice) {
        return res.status(400).json({ success: false, error: "Invoice not found" });
      }
      if (denyIfManagerBuildingDenied(req, res, invoice.buildingId)) return;
      if (invoice.status === "CANCELLED" || invoice.status === "PAID") {
        return res.status(400).json({
          success: false,
          error: "Cannot record payment on cancelled or fully paid invoice",
        });
      }
    }

    // Brief 20 (ledger review F2): a typed Unit that is not the Invoice's own is refused, as the bulk
    // recording refuses it: rent on an Invoice goes to the Invoice's Unit and to no other.
    if (invoice && body.unitId && body.unitId !== invoice.unitId) {
      return res.status(400).json({ success: false, error: "Unit does not match invoice" });
    }

    if (body.unitId && (await denyIfManagerUnitDenied(req, res, body.unitId))) {
      return;
    }
    // SECURITY #124: the body may name a Tenant and a Lease that are not the Invoice's own.
    if (body.tenantId !== invoice?.tenantId && (await denyIfManagerTenantDenied(req, res, body.tenantId))) return;
    if (body.leaseId && body.leaseId !== invoice?.leaseId && (await denyIfManagerLeaseDenied(req, res, body.leaseId))) return;

    const typedReceiptNumber = body.receiptNumber?.trim();

    const outstanding = invoice?.balance ?? body.amount;
    const status = resolvePaymentStatus(body.amount, outstanding);

    let allocation: ChargeAmounts;
    try {
      allocation = await resolveNewPaymentAllocation({
        companyId,
        invoice,
        amount: body.amount,
        requested: requestedAllocation(body),
      });
    } catch (allocErr) {
      return res.status(400).json({
        success: false,
        error:
          allocErr instanceof Error
            ? allocErr.message
            : "Invalid payment allocation",
      });
    }

    // Brief 20 (ruling G): rent typed in against a Unit with no Invoice credits that Unit's owner and
    // takes its Service Fee, so the Unit must be in Property Management on the day the money was paid
    // (paidAt). Checked inside the transaction below.
    const handEnteredRentUnitId = handEnteredRentUnitIdOf({ unitId: body.unitId, invoice });

    // The Payment and the money landing in its Cash & Bank Account save together.
    const created = await withCashAndBankTransaction(async (tx) => {
      if (handEnteredRentUnitId) await guardRentPaymentUnit(tx, { companyId, unitId: handEnteredRentUnitId, paidAt: body.paidAt });
      // M2: a counter number, taken in this transaction (a refused Payment uses none).
      // RC1: a typed number held by any receipt of the Company, before T or after, is refused.
      const receiptNumber = await resolveReceiptNumber(companyId, typedReceiptNumber, tx);
      const payment = await tx.financialPayment.create({
        data: {
          companyId,
          invoiceId: body.invoiceId,
          tenantId: body.tenantId,
          unitId: body.unitId,
          leaseId: body.leaseId ?? invoice?.leaseId,
          amount: body.amount,
          // The Invoice's own total; the body's figure only for a Payment with no Invoice.
          billedAmount: invoice ? invoice.totalAmount : body.billedAmount,
          discountType: body.discountType,
          discountValue: body.discountValue,
          ...chargesToPaymentFields(allocation),
          paymentMethodId: body.paymentMethodId,
          accountId: body.accountId,
          // Billing month the payment is FOR (invoice period), not cash date.
          paymentMonth: invoice
            ? calendarMonthKey(invoice.periodStartDate, await companyTimeZone(tx, companyId))
            : body.paymentMonth,
          paymentPeriod: body.paymentPeriod,
          paidAt: body.paidAt,
          status,
          receiptNumber,
          notes: body.notes,
          recordedById: (req as { user?: { id: string } }).user?.id,
        },
        include: paymentInclude,
      });

      await postCashAndBank(tx, {
        companyId,
        entries: planPaymentEntries({ accountId: body.accountId, amount: body.amount }),
        description: `Payment ${receiptNumber}`,
        referenceType: CASH_AND_BANK_REFERENCE.PAYMENT,
        referenceId: payment.id,
        requireActive: true,
      });

      // Invoice balance, Owner Ledger rent share and Journal Entry: same transaction.
      const books = await recordPaymentInBooks(tx, {
        companyId,
        payment: { ...payment, unitId: body.unitId ?? invoice?.unitId ?? payment.unitId },
        allocation,
        recordedById: (req as { user?: { id: string } }).user?.id,
      });

      return { payment, invoice: books.invoice };
    });
    await afterPaymentCommitted(created.invoice);

    const fresh = await prisma.financialPayment.findFirst({
      where: { id: created.payment.id },
      include: paymentInclude,
    });
    const ownerAccount = fresh
      ? await getOwnerAccountForPayment(companyId, fresh.id)
      : null;

    return res.status(201).json({
      success: true,
      data: fresh
        ? { ...decodePaymentForResponse(fresh), ownerAccount }
        : fresh,
      message: "Payment recorded",
    });
  } catch (error) {
    // Brief 20: the Unit is not in Property Management on the day paid; refused by name, with its code (409), as a lease is.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    const ruleError = cashAndBankRuleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    if (isReceiptNumberTaken(error)) {
      return res.status(409).json({ success: false, error: "This receipt number is already used. Leave it empty to get the next number." });
    }
    logger.error("Error creating payment:", error);
    return res.status(500).json({ success: false, error: "Failed to record payment" });
  }
};

type BulkPaymentItem = z.infer<typeof paymentBulkCreateSchema>["payments"][number];

function managerBuildingOutOfScope(
  req: Request,
  buildingId: string | null | undefined,
): boolean {
  const ids = req.managerScope?.buildingIds;
  if (!ids) return false;
  return !buildingId || !ids.includes(buildingId);
}

/**
 * SECURITY #124: which of these Leases lie outside the manager's Buildings. A Payment names its Lease in the body,
 * beside its Invoice's. Empty for an administrator.
 */
async function leasesOutsideManagerBuildings(req: Request, leaseIds: string[]): Promise<Set<string>> {
  if (!req.managerScope || leaseIds.length === 0) return new Set();
  const inScope = await prisma.lease.findMany({
    where: { id: { in: leaseIds }, companyId: req.managerScope.companyId, isDeleted: false, ...managerLeaseUnitWhere(req) },
    select: { id: true },
  });
  const allowed = new Set(inScope.map((l) => l.id));
  return new Set(leaseIds.filter((id) => !allowed.has(id)));
}

/**
 * POST /api/v1/admin/financial/payments/bulk
 * Pre-validates all rows; if any fail validation, nothing is created.
 * Then records payments sequentially (ledger + invoice recompute + owner ledger).
 */
export const createBulkPayments = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = paymentBulkCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const items = parsed.data.payments;
    const recordedById = (req as { user?: { id: string } }).user?.id;

    const invoiceIds = [...new Set(items.map((p) => p.invoiceId))];
    const tenantIds = [...new Set(items.map((p) => p.tenantId))];
    const accountIds = [...new Set(items.map((p) => p.accountId))];
    const methodIds = [...new Set(items.map((p) => p.paymentMethodId))];

    const [invoices, tenants, accounts, methods] = await Promise.all([
      prisma.invoice.findMany({
        where: { id: { in: invoiceIds }, companyId, isDeleted: false },
      }),
      prisma.tenant.findMany({
        where: { id: { in: tenantIds }, companyId, isDeleted: false },
        select: { id: true },
      }),
      prisma.account.findMany({
        where: {
          id: { in: accountIds },
          companyId,
          isDeleted: false,
          isActive: true,
          ...COMPANY_BOOK, // brief 9 AS (R6-E-1): never an association's money Account
        },
        select: { id: true },
      }),
      prisma.paymentMethod.findMany({
        where: {
          id: { in: methodIds },
          companyId,
          isDeleted: false,
          isActive: true,
        },
        select: { id: true },
      }),
    ]);

    const invoiceMap = new Map(invoices.map((i) => [i.id, i]));
    const foreignLeases = await leasesOutsideManagerBuildings(req, [
      ...new Set(items.flatMap((p) => (p.leaseId && p.leaseId !== invoiceMap.get(p.invoiceId)?.leaseId ? [p.leaseId] : []))),
    ]);
    const tenantSet = new Set(tenants.map((t) => t.id));
    const accountSet = new Set(accounts.map((a) => a.id));
    const methodSet = new Set(methods.map((m) => m.id));

    /** Running balance after prior rows targeting the same invoice in this batch */
    const remainingBalance = new Map<string, number>();
    for (const inv of invoices) {
      remainingBalance.set(inv.id, inv.balance);
    }

    const validationErrors: Array<{
      index: number;
      invoiceId: string;
      error: string;
    }> = [];

    const seenInvoiceIds = new Set<string>();

    for (let index = 0; index < items.length; index++) {
      const body = items[index];
      const invoice = invoiceMap.get(body.invoiceId);

      if (!invoice) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Invoice not found",
        });
        continue;
      }
      if (managerBuildingOutOfScope(req, invoice.buildingId)) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Building not in your assignments",
        });
        continue;
      }
      if (body.leaseId && foreignLeases.has(body.leaseId)) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Building not in your assignments",
        });
        continue;
      }
      if (invoice.status === "CANCELLED" || invoice.status === "PAID") {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Cannot record payment on cancelled or fully paid invoice",
        });
        continue;
      }
      if (invoice.tenantId !== body.tenantId) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Tenant does not match invoice",
        });
        continue;
      }
      if (!tenantSet.has(body.tenantId)) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Tenant not found",
        });
        continue;
      }
      if (!accountSet.has(body.accountId)) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Cash & Bank Account not found",
        });
        continue;
      }
      if (!methodSet.has(body.paymentMethodId)) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Payment method not found",
        });
        continue;
      }
      if (body.unitId && body.unitId !== invoice.unitId) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Unit does not match invoice",
        });
        continue;
      }
      if (seenInvoiceIds.has(body.invoiceId)) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: "Duplicate invoice in bulk payload",
        });
        continue;
      }
      seenInvoiceIds.add(body.invoiceId);

      const balanceLeft = remainingBalance.get(body.invoiceId) ?? 0;
      if (body.amount > balanceLeft + 1e-9) {
        validationErrors.push({
          index,
          invoiceId: body.invoiceId,
          error: `Amount exceeds balance due (${balanceLeft.toFixed(2)})`,
        });
        continue;
      }
      remainingBalance.set(body.invoiceId, balanceLeft - body.amount);
    }

    if (validationErrors.length > 0) {
      return res.status(400).json({
        success: false,
        error: "Bulk payment validation failed",
        data: {
          createdCount: 0,
          failedCount: validationErrors.length,
          successes: [],
          failures: validationErrors,
        },
      });
    }

    const successes: Array<{
      index: number;
      invoiceId: string;
      paymentId: string;
      receiptNumber: string;
      amount: number;
    }> = [];
    const failures: Array<{
      index: number;
      invoiceId: string;
      error: string;
    }> = [];

    for (let index = 0; index < items.length; index++) {
      const body: BulkPaymentItem = items[index];
      const invoice = invoiceMap.get(body.invoiceId)!;

      try {
        const unitId = body.unitId ?? invoice.unitId;
        const typedReceiptNumber = body.receiptNumber?.trim();
        const outstanding = invoice.balance;
        const status = resolvePaymentStatus(body.amount, outstanding);

        let allocation: ChargeAmounts;
        try {
          allocation = await resolveNewPaymentAllocation({
            companyId,
            invoice,
            amount: body.amount,
            requested: requestedAllocation(body),
          });
        } catch (allocErr) {
          failures.push({
            index,
            invoiceId: body.invoiceId,
            error:
              allocErr instanceof Error
                ? allocErr.message
                : "Invalid payment allocation",
          });
          continue;
        }

        const created = await withCashAndBankTransaction(async (tx) => {
          // M2: a counter number, taken in this row's transaction.
          // RC1: a typed number held by any receipt of the Company, before T or after, is refused.
          const receiptNumber = await resolveReceiptNumber(companyId, typedReceiptNumber, tx);
          const payment = await tx.financialPayment.create({
            data: {
              companyId,
              invoiceId: body.invoiceId,
              tenantId: body.tenantId,
              unitId,
              leaseId: body.leaseId ?? invoice.leaseId,
              amount: body.amount,
              billedAmount: invoice.totalAmount, // the Invoice's own total, not the body's figure
              discountType: body.discountType,
              discountValue: body.discountValue,
              ...chargesToPaymentFields(allocation),
              paymentMethodId: body.paymentMethodId,
              accountId: body.accountId,
              paymentMonth: calendarMonthKey(invoice.periodStartDate, await companyTimeZone(tx, companyId)),
              paymentPeriod: body.paymentPeriod,
              paidAt: body.paidAt,
              status,
              receiptNumber,
              notes: body.notes,
              recordedById,
            },
          });

          await postCashAndBank(tx, {
            companyId,
            entries: planPaymentEntries({ accountId: body.accountId, amount: body.amount }),
            description: `Payment ${receiptNumber}`,
            referenceType: CASH_AND_BANK_REFERENCE.PAYMENT,
            referenceId: payment.id,
            requireActive: true,
          });

          const books = await recordPaymentInBooks(tx, {
            companyId,
            payment: { ...payment, unitId },
            allocation,
            recordedById,
          });
          return { ...payment, books };
        });
        await afterPaymentCommitted(created.books.invoice);

        // Keep local invoice balance in sync for subsequent status calc
        invoice.balance = Math.max(invoice.balance - body.amount, 0);
        invoice.paidAmount = (invoice.paidAmount ?? 0) + body.amount;

        successes.push({
          index,
          invoiceId: body.invoiceId,
          paymentId: created.id,
          receiptNumber: created.receiptNumber,
          amount: body.amount,
        });
      } catch (rowErr) {
        logger.error(`Bulk payment row ${index} failed:`, rowErr);
        failures.push({
          index,
          invoiceId: body.invoiceId,
          error: isReceiptNumberTaken(rowErr)
            ? "This receipt number is already used. Leave it empty to get the next number."
            : rowErr instanceof Error
              ? rowErr.message
              : "Failed to record payment",
        });
      }
    }

    const createdCount = successes.length;
    const statusCode = createdCount === 0 ? 500 : failures.length > 0 ? 207 : 201;

    return res.status(statusCode).json({
      success: failures.length === 0 && createdCount > 0,
      data: {
        createdCount,
        failedCount: failures.length,
        successes,
        failures,
      },
      message:
        failures.length === 0
          ? `${createdCount} payment${createdCount === 1 ? "" : "s"} recorded`
          : `${createdCount} recorded, ${failures.length} failed`,
    });
  } catch (error) {
    logger.error("Error creating bulk payments:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to record bulk payments" });
  }
};

/**
 * POST /api/v1/admin/financial/payments/:paymentId/cancel  { reason }
 * (also DELETE /payments/:paymentId with { reason } in the body or ?reason=)
 * Cancels the payment by a Reversal: it stays listed as Cancelled with the
 * reason; its cash, Owner Ledger rent share and Journal Entry are undone and the
 * invoice is recomputed. Payments are never hard-deleted (ADR-0002).
 */
export const cancelPayment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    // Pre-check manager building scope before mutating
    const existing = await prisma.financialPayment.findFirst({
      where: {
        id: req.params.paymentId,
        companyId,
        isDeleted: false,
      },
      select: { id: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }
    if (await denyIfManagerPaymentDenied(req, res, companyId, existing.id)) return;

    const rawReason =
      (req.body && typeof req.body.reason === "string" ? req.body.reason : undefined) ??
      (typeof req.query.reason === "string" ? req.query.reason : "");
    const reason = rawReason.trim();
    if (!reason) {
      return res.status(400).json({
        success: false,
        error: "Give a reason for cancelling this payment",
        code: "REASON_REQUIRED",
      });
    }

    const actor = (req as { user?: { id: string; role?: string } }).user;
    const result = await cancelPaymentRecord(companyId, existing.id, {
      reason,
      cancelledById: actor?.id ?? null,
      // Round 4: undoing an administrator's settlement with WaafiPay is an administrator's (as settling is).
      byAdministrator: !req.managerScope && actor?.role === "ADMIN",
    });

    try {
      const audit = createAuditLogger(req);
      await audit.logDelete(
        EntityType.PAYMENT,
        result.id,
        {
          receiptNumber: result.receiptNumber,
          amount: result.amount,
          accountId: result.accountId,
          invoiceId: result.invoiceId,
          status: result.status,
          gatewayReference: result.gatewayReference,
        },
        `Cancelled payment ${result.receiptNumber}: ${reason}`,
      );
    } catch (auditErr) {
      logger.error("Payment delete audit log failed:", auditErr);
    }

    return res.status(200).json({
      success: true,
      message: `Payment ${result.receiptNumber} cancelled`,
      data: {
        id: result.id,
        receiptNumber: result.receiptNumber,
        invoiceId: result.invoiceId,
        invoiceStatus: result.invoiceStatus,
        invoiceBalance: result.invoiceBalance,
        invoicePaidAmount: result.invoicePaidAmount,
      },
    });
  } catch (error) {
    if (error instanceof PaymentDeleteError) {
      return res.status(error.status).json({
        success: false,
        error: error.message,
        ...(error.code ? { code: error.code } : {}),
      });
    }
    const ruleError = cashAndBankRuleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error cancelling payment:", error);
    return res.status(500).json({ success: false, error: "Failed to cancel payment" });
  }
};


/** GET receipt send context for send-receipt modal */
export const getPaymentReceiptContextHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    if (await denyIfManagerPaymentDenied(req, res, companyId, req.params.paymentId)) return;

    const context = await getPaymentReceiptContext(
      companyId,
      req.params.paymentId,
    );
    if (!context) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }

    return res.status(200).json({ success: true, data: context });
  } catch (error) {
    logger.error("Error fetching payment receipt context:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch receipt context" });
  }
};

/** POST send payment receipt via SMS / WhatsApp / Email */
export const sendPaymentReceiptHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = paymentSendReceiptSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const userId = (req as { user?: { id?: string } }).user?.id;

    if (await denyIfManagerPaymentDenied(req, res, companyId, req.params.paymentId)) return;

    const { results } = await sendPaymentReceipt({
      companyId,
      paymentId: req.params.paymentId,
      sentByUserId: userId,
      channels: parsed.data.channels,
      toPhone: parsed.data.toPhone,
      toEmail: parsed.data.toEmail,
      attachPdf: parsed.data.attachPdf,
      pdf: parsed.data.pdf
        ? {
            base64: parsed.data.pdf.base64,
            filename:
              parsed.data.pdf.filename ||
              `Receipt-${req.params.paymentId}.pdf`,
          }
        : undefined,
      messages: parsed.data.messages,
    });

    const allFailed = results.every((r) => !r.success);
    const anySuccess = results.some((r) => r.success);

    return res.status(allFailed ? 422 : 200).json({
      success: anySuccess,
      data: { results },
      message: anySuccess ? "Receipt sent" : "Failed to send receipt",
    });
  } catch (error) {
    logger.error("Error sending payment receipt:", error);
    const message =
      error instanceof Error ? error.message : "Failed to send receipt";
    return res.status(500).json({ success: false, error: message });
  }
};

/** POST /api/v1/admin/financial/payments/:paymentId/refund-waafi */
export const refundWaafiPayment = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = paymentRefundWaafiSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    if (await denyIfManagerPaymentDenied(req, res, companyId, req.params.paymentId)) return;

    const result = await refundWaafiPayPayment({
      companyId,
      paymentId: req.params.paymentId,
      amount: parsed.data.amount,
    });

    const payment = await prisma.financialPayment.findFirst({
      where: { id: result.paymentId, companyId },
      include: paymentInclude,
    });

    return res.status(200).json({
      success: true,
      data: {
        ...result,
        payment,
      },
      message: "Refund processed — payment cancelled",
    });
  } catch (error) {
    if (error instanceof WaafiPayInvoiceError) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        data: error.data,
      });
    }
    logger.error("refundWaafiPayment", error);
    return res.status(500).json({ success: false, error: "Failed to process refund" });
  }
};

/** The rent period a form asks the rent of: its first day, and its length in months. Anything else is left out. */
function askedRentPeriod(query: Request["query"]): { periodStart?: string; rentMonths?: number } {
  const { periodStart, rentMonths } = query;
  const months = Number(rentMonths);
  return {
    ...(typeof periodStart === "string" && /^\d{4}-\d{2}-\d{2}$/.test(periodStart) && !Number.isNaN(Date.parse(periodStart)) && { periodStart }),
    ...(typeof rentMonths === "string" && Number.isInteger(months) && months >= 1 && months <= 120 && { rentMonths: months }),
  };
}

/** Tenant context for the payment and invoice forms. `periodStart` and `rentMonths` choose the rent period priced. */
export const getTenantPaymentContext = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const { tenantId } = req.params;
    const asked = askedRentPeriod(req.query);
    // A manager is given the leases, Invoices and total of his own Buildings only; an administrator, all of them.
    const managedBuildingIds = req.managerScope?.buildingIds;
    const tenant = await prisma.tenant.findFirst({
      where: { id: tenantId, companyId, isDeleted: false },
      include: {
        leaseTenants: {
          where: {
            isActive: true,
            isDeleted: false,
            lease: { isDeleted: false, ...(managedBuildingIds && { unit: { buildingId: { in: managedBuildingIds } } }) },
          },
          include: {
            lease: {
              include: {
                unit: {
                  include: { building: { select: { id: true, name: true } } },
                },
              },
            },
          },
        },
      },
    });

    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant not found" });
    }
    // SECURITY #26 (owner's ruling, 6 Dec 2026): refuse a tenant outside the manager's buildings.
    if (await denyIfManagerTenantDenied(req, res, tenantId)) return;

    const managed = managedBuildingIds && (await tenantMoneyInBuildings(companyId, tenantId, managedBuildingIds));
    const openInvoices = await prisma.invoice.findMany({
      where: {
        companyId,
        tenantId,
        isDeleted: false,
        status: { in: ["PENDING", "PARTIALLY_PAID", "OVERDUE"] },
        ...(managed && { id: { in: managed.invoiceIds } }),
      },
      select: {
        id: true,
        invoiceNumber: true,
        balance: true,
        totalAmount: true,
        dueDate: true,
        unitId: true,
      },
    });

    const outstandingBalance = openInvoices.reduce((s, i) => s + i.balance, 0);

    const settings = await getOrCreateCompanySettings(companyId);
    const billingStandard =
      settings.billingPeriodStandard ?? BILLING_PERIOD_STANDARD.LEASE_MONTHS;

    // A Unit with no Building (ADR-028) is kept; its place is named by unit-place.ts.
    const validLeaseTenants = tenant.leaseTenants.filter(
      (lt) => lt.lease && lt.lease.unit,
    );
    const place = await unitPlaceNamer(prisma, validLeaseTenants.map((lt) => lt.lease.unit));

    const leaseIds = validLeaseTenants.map((lt) => lt.lease.id);
    const depositInvoices =
      leaseIds.length > 0
        ? await prisma.invoice.findMany({
            where: {
              companyId,
              leaseId: { in: leaseIds },
              isDeleted: false,
              includesSecurityDeposit: true,
              status: { not: "CANCELLED" },
            },
            select: { leaseId: true },
          })
        : [];
    const coveredLeaseIds = new Set(
      depositInvoices
        .map((inv) => inv.leaseId)
        .filter((id): id is string => !!id),
    );

    const apartments = await Promise.all(validLeaseTenants.map(async (lt) => {
      const securityDeposit = lt.lease.securityDeposit ?? 0;
      const monthlyRent = lt.lease.rentAmount;
      const months = resolveBillingPeriodMonths(
        lt.lease.billingPeriodMonths,
        lt.lease.paymentFrequency,
      );
      const suggestions = suggestedInvoicePeriod(lt.lease, billingStandard, settings.invoiceDueDay);
      // The rent to invoice for the period asked about, else for the lease's open one, after the lease's discount.
      const periodStart = asked.periodStart ?? suggestions?.suggestedPeriodStart;
      const rent = await leaseRentNow(lt.lease, periodStart ? new Date(periodStart) : new Date(), prisma, asked.rentMonths);
      return {
        leaseId: lt.lease.id,
        unitId: lt.lease.unit.id,
        unitNumber: lt.lease.unit.unitNumber,
        buildingName: place(lt.lease.unit),
        rentAmount: monthlyRent,
        periodRentAmount: rent.rent,
        ...(rent.discount > 0 && { periodFullRent: rent.fullRent, periodRentDiscount: rent.discount }),
        paymentFrequency: lt.lease.paymentFrequency,
        billingPeriodMonths: months,
        securityDeposit,
        securityDepositAvailable:
          securityDeposit > 0 && !coveredLeaseIds.has(lt.lease.id),
        leaseStartDate: format(startOfDay(lt.lease.startDate), "yyyy-MM-dd"),
        invoiceDueDay: normalizeInvoiceDueDay(settings.invoiceDueDay),
        ...(suggestions ?? {}),
      };
    }));

    // Prefer lease outstanding (due period rent + unpaid deposit)
    let leaseOutstandingTotal = outstandingBalance;
    if (leaseIds.length > 0) {
      const map = await computeOutstandingBulk(leaseIds);
      let sum = 0;
      for (const lid of leaseIds) sum += map.get(lid) ?? 0;
      leaseOutstandingTotal = Math.round(sum * 100) / 100;
    }

    return res.status(200).json({
      success: true,
      data: {
        tenant: {
          id: tenant.id,
          displayName: tenant.displayName,
          contactEmail: tenant.contactEmail,
          contactPhone: tenant.contactPhone,
        },
        outstandingBalance: leaseOutstandingTotal,
        openInvoices,
        apartments,
      },
    });
  } catch (error) {
    logger.error("Error fetching tenant payment context:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch tenant context" });
  }
};
