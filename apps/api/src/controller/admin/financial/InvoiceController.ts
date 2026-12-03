import type { Prisma, UtilityType } from "@prisma/client";
import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import { cashAndBankRuleMessage } from "@/services/financial/cash-and-bank-rules";
import {
  assertInvoiceCancellable,
  syncInvoiceBooks,
  syncInvoiceBooksNow,
} from "@/services/financial/rent-postings.service";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  applyManagerBuildingId,
  denyIfManagerBuildingDenied,
  denyIfManagerLeaseDenied,
} from "@/utils/manager-scope";
import {
  generateInvoiceNumber,
  computeInvoiceStatus,
} from "@/services/financial/account-ledger.service";
import { autoGenerateInvoicesForCompany } from "@/services/financial/auto-invoice.service";
import {
  findExistingInvoiceForPeriod,
  syncRentScheduleFromInvoice,
} from "@/services/financial/invoice.service";
import {
  getInvoiceReminderContext,
  sendInvoiceReminder,
} from "@/services/financial/invoice-reminder.service";
import {
  isSecurityDepositCovered,
  resolveInvoiceAmounts,
} from "@/services/financial/security-deposit-invoice.service";
import {
  bulkGenerateInvoices,
  getBulkInvoicePreview,
} from "@/services/financial/bulk-invoice-generate.service";
import { createAuditLogger, EntityType } from "@/lib/audit-logger";
import { businessMonthDateRange, getZonedParts } from "@/utils/business-timezone";
import { companyTimeZone } from "@/areas/platform/company-time-zone";
import {
  autoGenerateInvoicesSchema,
  bulkInvoiceGenerateSchema,
  bulkInvoicePreviewQuerySchema,
  invoiceCreateSchema,
  invoiceListQuerySchema,
  invoiceSendReminderSchema,
  invoiceUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  sumCharges,
  type InvoiceChargeFields,
  type PaymentChargeFields,
} from "@/services/financial/charges";
import {
  attachPendingUtilityCharges,
  isUtilityChargePeriodTaken,
  periodTakenRefusal,
  prepareUtilityCharge,
  UtilityChargeError,
  type PreparedUtilityCharge,
} from "@/services/utility/utility-charge.service";
import { addChargesToInvoice } from "@/services/utility/utility-charge-rules";
import { guardRentInvoiceUnit } from "@/services/rent-invoice-unit.service";
import { UnitNotInPropertyManagementError } from "@/areas/pm/pm-unit-scope";
import {
  parseRentPeriods,
  serializeRentPeriods,
  type StoredRentPeriod,
} from "@/services/financial/rent-periods";

const invoiceInclude = {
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
  lease: {
    select: { id: true, contractNumber: true, paymentFrequency: true },
  },
  // Each Utility Charge keeps its own Billing Period; invoices show it per line
  // with the previous and current Meter Readings (the rest is in the report).
  utilityCharges: {
    where: { isDeleted: false },
    orderBy: { type: "asc" },
    select: {
      type: true,
      periodStart: true,
      periodEnd: true,
      previousReading: true,
      currentReading: true,
      unitsUsed: true,
      amount: true,
    },
  },
} satisfies Prisma.InvoiceInclude;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Collected amount per charge (same payment allocation as the reports). */
function withCollectedSplit<
  T extends InvoiceChargeFields & {
    payments: Array<PaymentChargeFields & { id: string }>;
  },
>(invoice: T) {
  const { payments, ...rest } = invoice;
  let collected = emptyCharges();
  for (const split of allocatePaymentsChronologically(invoiceChargeAmounts(invoice), payments).values()) {
    collected = sumCharges(collected, split);
  }
  return {
    ...rest,
    charges: invoiceChargeAmounts(invoice),
    collected,
    collectedRent: round2(collected.RENT),
    collectedDeposit: round2(collected.SECURITY_DEPOSIT),
  };
}

export const getInvoiceKpis = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const kpiWhere: Prisma.InvoiceWhereInput = { companyId, isDeleted: false };
    if (!applyManagerBuildingId(req, res, kpiWhere)) return;

    const invoices = await prisma.invoice.findMany({
      where: kpiWhere,
      select: { status: true, balance: true, totalAmount: true },
    });

    const kpis = {
      total: invoices.length,
      pending: invoices.filter((i) => i.status === "PENDING").length,
      overdue: invoices.filter((i) => i.status === "OVERDUE").length,
      paid: invoices.filter((i) => i.status === "PAID").length,
      partiallyPaid: invoices.filter((i) => i.status === "PARTIALLY_PAID").length,
      amountOutstanding: invoices
        .filter((i) => !["PAID", "CANCELLED"].includes(i.status))
        .reduce((s, i) => s + i.balance, 0),
    };

    return res.status(200).json({ success: true, data: kpis });
  } catch (error) {
    logger.error("Error fetching invoice KPIs:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch KPIs" });
  }
};

export const listInvoices = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = invoiceListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      tab,
      status,
      tenantId,
      unitId,
      buildingId,
      search,
      month,
      year,
      dateFrom,
      dateTo,
      dueDateFrom,
      dueDateTo,
      page,
      limit,
    } = parsed.data;
    const skip = (page - 1) * limit;

    const where: Prisma.InvoiceWhereInput = {
      companyId,
      isDeleted: false,
      ...(tenantId ? { tenantId } : {}),
      ...(unitId ? { unitId } : {}),
    };
    if (!applyManagerBuildingId(req, res, where, buildingId)) return;

    if (tab === "cancelled") {
      where.status = "CANCELLED";
    } else if (status === "UNPAID") {
      where.status = { in: ["PENDING", "OVERDUE"] };
    } else if (status === "PAID_OR_PARTIAL") {
      where.status = { in: ["PAID", "PARTIALLY_PAID"] };
    } else if (status) {
      where.status = status;
    } else {
      where.status = { not: "CANCELLED" };
    }

    if (month) {
      // Brief 15 A: the Company's zone decides the month (and this year), never the server's.
      const tz = await companyTimeZone(prisma, companyId);
      const filterYear = year ?? getZonedParts(new Date(), tz).year;
      // Calendar month of invoice periodStartDate (month billed FOR), in the Company's zone.
      const { from: periodMonthStart, to: periodMonthEnd } =
        businessMonthDateRange(filterYear, month, tz);
      where.periodStartDate = {
        gte: periodMonthStart,
        lte: periodMonthEnd,
      };
    }

    if (dateFrom || dateTo) {
      where.invoiceDate = {};
      if (dateFrom) where.invoiceDate.gte = new Date(dateFrom);
      if (dateTo) where.invoiceDate.lte = new Date(dateTo);
    }

    if (dueDateFrom || dueDateTo) {
      where.dueDate = {};
      if (dueDateFrom) where.dueDate.gte = new Date(dueDateFrom);
      if (dueDateTo) {
        const end = new Date(dueDateTo);
        end.setHours(23, 59, 59, 999);
        where.dueDate.lte = end;
      }
    }

    if (search) {
      where.OR = [
        { invoiceNumber: { contains: search, mode: "insensitive" } },
        { tenant: { displayName: { contains: search, mode: "insensitive" } } },
        { unit: { unitNumber: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [rows, totalItems] = await Promise.all([
      prisma.invoice.findMany({
        where,
        skip,
        take: limit,
        /*
         * TICKET 72: A TOTAL ORDER, because `invoiceDate` is a DAY and this read is paged.
         *
         * `orderBy: { invoiceDate: "desc" }` alone is not a total order - 92 of the fixture's 93
         * live invoices sit in three tie groups of 28, 32 and 32 - and every page boundary this
         * route serves (after row 5, 10 and 50) falls INSIDE a tie group. An engine then breaks the
         * tie however it likes, so the same slot holds a different invoice - with a different
         * tenant, unit and MONEY - on MongoDB and on PostgreSQL. Measured, before this key was
         * chosen, in docs/docs/findings/M2-invoice-tiebreak-1203/.
         *
         * WHY THESE KEYS, AND NOT `{ id: "desc" }` (which ticket 72 called "likely"):
         *  - `id` is NOT the same value on the two engines. The PostgreSQL row's id is a `cuid()`
         *    (schema.postgres.prisma) and the lane loader's is sha256("m2|Invoice|<ObjectId>") in
         *    base36, neither of them order-isomorphic to the ObjectId. MEASURED: ordering by id
         *    makes the two arms' sequences diverge at the SECOND ROW
         *    (measure-tiebreak-portability.mjs, `id_desc.bothArmsIdentical: false`). It would
         *    replace a cut-page difference with an order difference on every page - exactly what
         *    the ticket warned of.
         *  - `createdAt` is a timestamp the import copies verbatim, so no collation is involved,
         *    and it orders BOTH arms identically (measured, `createdAt_desc`).
         *  - `invoiceNumber` is unique per company by constraint (@@unique([companyId,
         *    invoiceNumber])) and this read is always company-scoped, so it makes the order TOTAL
         *    BY CONSTRUCTION rather than by observation of one fixture; it also orders both arms
         *    identically on the real column in the real container (measured, `invoiceNumber_desc`).
         *
         *  - `legacy_id` WAS considered and is not used. It is the one PostgreSQL column that IS
         *    order-isomorphic to the ObjectId, so `{ legacyId: "desc" }` would have ordered the two
         *    arms alike - but it exists only for the import (ADR-055: written once, never looked up
         *    by application code, and ticket 17's check proves that), so it is not a column the
         *    product may sort on. It would not have preserved Mongo's order either; the next
         *    paragraph makes that impossible for ANY key.
         *
         * THIS IS AN INTENTIONAL BEHAVIOUR CHANGE, NOT A PRESERVATION - AND PRESERVATION IS
         * IMPOSSIBLE RATHER THAN MERELY HARD.
         *
         * IT IS NOT THE SCAN ORDER, SO DO NOT TRY TO "RESTORE" IT WITH hint({ $natural: 1 }).
         * MongoDB's within-tie order is a DETERMINISTIC FUNCTION OF THE LAYOUT THROUGH A NON-STABLE
         * BLOCKING $sort, which is not the same thing as the layout's own order, and the measurement
         * says so in three fields: `naturalEqualsObserved: false`,
         * `candidates.natural.reproduces: false` (0 of 1 companies, diverging at the SECOND ROW) and
         * `ascSortedEqualsItsNatural: false`
         * (docs/docs/findings/M2-invoice-tiebreak-1203/measure/lane-copy-layout-control.json). What
         * the layout control does show is that the output MOVES when the layout changes
         * (`insertionOrderChangedTheSortOutput: true`), each layout stable on itself - so the order
         * is decided by the layout without being readable off it.
         *
         * AND IT DEPENDS ON THE MATCHED SET, NOT ONLY ON THE ROWS. In this route's own pre-fix
         * captures, hassan's `?buildingId=` list and his unfiltered list share 31 invoices and put
         * them in a DIFFERENT RELATIVE ORDER, diverging at the FIRST shared row (recomputable from
         * the two manifests in M2-invoice-tiebreak-1203/mongo-bytes/before). The same two rows come
         * back in opposite order depending on which OTHER rows the query matched - so no ORDER BY
         * key, no index hint, no $natural and not even a persisted rank column could reproduce it:
         * there is no per-row value to reproduce.
         *
         * Today's MongoDB answer is also not even self-consistent across pages - 2 of 93 invoices
         * are returned on BOTH page 1 and page 2 and 2 others on NEITHER - which this total order
         * ends.
         */
        orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }, { invoiceNumber: "desc" }],
        include: {
          ...invoiceInclude,
          // Same payment fields / ordering as rent-collection report.
          payments: {
            where: { isDeleted: false },
            orderBy: [{ paidAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              amount: true,
              allocatedRent: true,
              allocatedDeposit: true,
              allocatedWater: true,
              allocatedElectricity: true,
              allocatedWaste: true,
            },
          },
        },
      }),
      prisma.invoice.count({ where }),
    ]);

    const data = rows.map(withCollectedSplit);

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
    logger.error("Error listing invoices:", error);
    return res.status(500).json({ success: false, error: "Failed to list invoices" });
  }
};

export const getInvoiceById = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const row = await prisma.invoice.findFirst({
      where: { id: req.params.invoiceId, companyId, isDeleted: false },
      include: {
        ...invoiceInclude,
        payments: {
          where: { isDeleted: false },
          orderBy: { createdAt: "desc" },
          include: {
            paymentMethod: { select: { id: true, name: true } },
            account: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!row) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, row.buildingId ?? row.unit?.building?.id)) return;

    const { collected, charges } = withCollectedSplit({
      ...row,
      payments: row.payments
        .filter((p) => p.status !== "REFUNDED")
        .sort((x, y) => x.paidAt.getTime() - y.paidAt.getTime() || x.id.localeCompare(y.id)),
    });
    return res.status(200).json({ success: true, data: { ...row, charges, collected } });
  } catch (error) {
    logger.error("Error fetching invoice:", error);
    return res.status(500).json({ success: false, error: "Failed to fetch invoice" });
  }
};

export const createInvoice = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = invoiceCreateSchema.safeParse(req.body);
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

    const unit = await prisma.unit.findFirst({
      where: { id: body.unitId, companyId, isDeleted: false },
      include: { building: { select: { id: true } } },
    });
    if (!unit) {
      return res.status(400).json({ success: false, error: "Unit not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;

    let leaseSecurityDeposit: number | null = null;
    if (body.leaseId) {
      const lease = await prisma.lease.findFirst({
        where: {
          id: body.leaseId,
          companyId,
          isDeleted: false,
          unitId: body.unitId,
        },
        select: { id: true, securityDeposit: true },
      });
      if (!lease) {
        return res.status(400).json({ success: false, error: "Lease not found" });
      }
      leaseSecurityDeposit = lease.securityDeposit;
    } else if (body.includeSecurityDeposit) {
      return res.status(400).json({
        success: false,
        error: "A lease is required to invoice a security deposit",
      });
    }

    if (body.includeSecurityDeposit) {
      const deposit = Number(leaseSecurityDeposit) || 0;
      if (deposit <= 0) {
        return res.status(400).json({
          success: false,
          error: "This lease has no security deposit to invoice",
        });
      }
      const covered = await isSecurityDepositCovered(companyId, body.leaseId!);
      if (covered) {
        return res.status(400).json({
          success: false,
          error:
            "Security deposit has already been invoiced for this lease (paid or still open)",
        });
      }
    }

    const rentAmountInput =
      body.rentAmount ??
      (body.includeRent ? body.totalAmount : undefined) ??
      0;

    const amounts = resolveInvoiceAmounts({
      includeRent: body.includeRent,
      includeSecurityDeposit: body.includeSecurityDeposit,
      rentAmountInput,
      leaseSecurityDeposit,
    });

    // Utility Charges on this invoice: priced from the Meter Readings entered here.
    const preparedCharges: PreparedUtilityCharge[] = [];
    try {
      for (const u of body.utilities) {
        preparedCharges.push(
          await prepareUtilityCharge({
            companyId,
            unitId: body.unitId,
            leaseId: body.leaseId ?? null,
            type: u.type,
            // Each charge has its own Billing Period; omitted = the rent period.
            periodStart: u.periodStart ?? body.periodStartDate,
            periodEnd: u.periodEnd ?? body.periodEndDate,
            currentReading: u.currentReading,
            readingDate: u.readingDate,
            meterSerial: u.meterSerial,
            createdById: (req as { user?: { id: string } }).user?.id,
          }),
        );
      }
    } catch (chargeErr) {
      if (chargeErr instanceof UtilityChargeError) {
        return res.status(chargeErr.status).json({ success: false, error: chargeErr.message });
      }
      throw chargeErr;
    }
    const utilityAmounts = addChargesToInvoice(
      { waterAmount: null, electricityAmount: null, wasteAmount: null, totalAmount: amounts.totalAmount, paidAmount: 0 },
      preparedCharges,
    );
    const isUtilityOnly = !amounts.rentAmount && !amounts.includesSecurityDeposit;
    // The invoice period is the rent period; a utility-only invoice spans its charges' periods.
    const invoicePeriod =
      isUtilityOnly && preparedCharges.length > 0
        ? {
            start: new Date(Math.min(...preparedCharges.map((c) => new Date(c.periodStart).getTime()))),
            end: new Date(Math.max(...preparedCharges.map((c) => new Date(c.periodEnd).getTime()))),
          }
        : { start: body.periodStartDate, end: body.periodEndDate };

    if (!(utilityAmounts.totalAmount > 0)) {
      return res.status(400).json({
        success: false,
        error: "Invoice total must be greater than 0",
      });
    }

    // Only a rent invoice is unique per billing period.
    const existingForPeriod = !body.includeRent ? null : await findExistingInvoiceForPeriod({
      companyId,
      tenantId: body.tenantId,
      unitId: body.unitId,
      leaseId: body.leaseId,
      periodStartDate: body.periodStartDate,
      periodEndDate: body.periodEndDate,
    });
    if (existingForPeriod) {
      return res.status(409).json({
        success: false,
        error: `An invoice for this billing period already exists (${existingForPeriod.invoiceNumber}).`,
        existingInvoiceId: existingForPeriod.id,
        invoiceNumber: existingForPeriod.invoiceNumber,
      });
    }

    const status = computeInvoiceStatus(utilityAmounts.totalAmount, 0, body.dueDate);

    // M14 (review F1): the number, the Invoice and its Utility Charges are one transaction, as in
    // the bulk run. A concurrent charge for the same Unit, type and period meets the partial unique
    // index; that is answered as the overlap refusal (409) and nothing is written.
    const created = await withCashAndBankTransaction(async (tx) => {
      // Brief 20: rent invoiced by hand is judged on the Invoice's own days; a deposit-only or utility-only Invoice carries no owner rent.
      if (amounts.rentAmount > 0) {
        await guardRentInvoiceUnit(tx, { companyId, unitId: body.unitId, periodStartDate: body.periodStartDate, periodEndDate: body.periodEndDate, leaseId: body.leaseId });
      }
      const invoiceNumber = await generateInvoiceNumber(companyId, tx);
      const invoice = await tx.invoice.create({
        data: {
          companyId,
          tenantId: body.tenantId,
          unitId: body.unitId,
          buildingId: unit.buildingId,
          leaseId: body.leaseId,
          invoiceNumber,
          totalAmount: utilityAmounts.totalAmount,
          rentAmount: amounts.rentAmount,
          securityDepositAmount: amounts.includesSecurityDeposit
            ? amounts.securityDepositAmount
            : null,
          includesSecurityDeposit: amounts.includesSecurityDeposit,
          waterAmount: utilityAmounts.waterAmount,
          electricityAmount: utilityAmounts.electricityAmount,
          wasteAmount: utilityAmounts.wasteAmount,
          isUtilityOnly,
          paidAmount: 0,
          balance: utilityAmounts.totalAmount,
          status,
          rentPeriod: body.rentPeriod,
          dueDate: body.dueDate,
          periodStartDate: invoicePeriod.start,
          periodEndDate: invoicePeriod.end,
          notes: body.notes,
          allowWaafiPay: body.allowWaafiPay,
        },
        include: invoiceInclude,
      });
      for (const charge of preparedCharges) {
        await tx.utilityCharge.create({ data: { ...charge, invoiceId: invoice.id } });
      }
      return invoice;
    }).catch(async (writeErr: unknown) => {
      if (!isUtilityChargePeriodTaken(writeErr)) throw writeErr;
      return periodTakenRefusal(companyId, preparedCharges);
    });
    if (created instanceof UtilityChargeError) {
      return res.status(created.status).json({ success: false, error: created.message });
    }
    // Waiting in-house Utility Charges for this lease land on its new rent invoice.
    await attachPendingUtilityCharges(created.id);
    // Tenant Receivable against its charges (Rent Income / Owner side / deposit / utilities).
    await syncInvoiceBooksNow(companyId, created.id, { createdById: (req as { user?: { id: string } }).user?.id });
    const withCharges =
      (await prisma.invoice.findFirst({ where: { id: created.id }, include: invoiceInclude })) ??
      created;

    return res.status(201).json({
      success: true,
      data: withCharges,
      message: "Invoice created",
    });
  } catch (error) {
    // Brief 20: the Unit is not in Property Management for the Invoice's days; refused by name, with its code (409), as a lease is.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("Error creating invoice:", error);
    return res.status(500).json({ success: false, error: "Failed to create invoice" });
  }
};

export const updateInvoice = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = invoiceUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    if (Object.keys(body).length === 0) {
      return res.status(400).json({
        success: false,
        error: "No fields to update",
      });
    }

    const existing = await prisma.invoice.findFirst({
      where: { id: req.params.invoiceId, companyId, isDeleted: false },
      include: {
        payments: {
          where: { isDeleted: false, status: { not: "REFUNDED" } },
          select: { id: true, amount: true },
        },
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

    if (existing.status === "CANCELLED") {
      return res.status(409).json({
        success: false,
        error: "Cancelled invoices cannot be edited",
      });
    }

    const paidAmount = existing.payments.reduce((s, p) => s + p.amount, 0);
    const hasPayments = paidAmount > 0 || existing.payments.length > 0;
    const isFullyPaid = existing.status === "PAID" || paidAmount >= existing.totalAmount;

    const structuralKeys = [
      "tenantId",
      "unitId",
      "leaseId",
      "rentAmount",
      "totalAmount",
      "includeRent",
      "includeSecurityDeposit",
      "rentPeriod",
      "periodStartDate",
      "periodEndDate",
      "utilityPeriods",
    ] as const;
    const wantsStructural = structuralKeys.some((k) => body[k] !== undefined);

    if (isFullyPaid && wantsStructural) {
      return res.status(409).json({
        success: false,
        error:
          "Paid invoices can only update notes, due date, and Waafi Pay settings",
      });
    }

    if (hasPayments && (body.tenantId || body.unitId || body.leaseId !== undefined)) {
      return res.status(409).json({
        success: false,
        error:
          "Tenant, unit, and lease cannot be changed after payments are recorded",
      });
    }

    const nextTenantId = body.tenantId ?? existing.tenantId;
    const nextUnitId = body.unitId ?? existing.unitId;
    const nextLeaseId =
      body.leaseId !== undefined ? body.leaseId : existing.leaseId;

    if (body.tenantId) {
      const tenant = await prisma.tenant.findFirst({
        where: { id: body.tenantId, companyId, isDeleted: false },
      });
      if (!tenant) {
        return res.status(400).json({ success: false, error: "Tenant not found" });
      }
    }

    let nextBuildingId = existing.buildingId;
    if (body.unitId) {
      const unit = await prisma.unit.findFirst({
        where: { id: body.unitId, companyId, isDeleted: false },
        include: { building: { select: { id: true } } },
      });
      if (!unit) {
        return res.status(400).json({ success: false, error: "Unit not found" });
      }
      if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) return;
      nextBuildingId = unit.buildingId;
    }

    let leaseSecurityDeposit: number | null = null;
    if (nextLeaseId) {
      const lease = await prisma.lease.findFirst({
        where: {
          id: nextLeaseId,
          companyId,
          isDeleted: false,
          unitId: nextUnitId,
        },
        select: { id: true, securityDeposit: true },
      });
      if (!lease) {
        return res.status(400).json({ success: false, error: "Lease not found" });
      }
      leaseSecurityDeposit = lease.securityDeposit;
    }

    const includeRent =
      body.includeRent ??
      (existing.rentAmount != null
        ? existing.rentAmount > 0
        : !existing.includesSecurityDeposit ||
          (existing.totalAmount ?? 0) >
            (existing.securityDepositAmount ?? 0));
    const includeSecurityDeposit =
      body.includeSecurityDeposit ?? existing.includesSecurityDeposit;

    if (includeSecurityDeposit && !nextLeaseId) {
      return res.status(400).json({
        success: false,
        error: "A lease is required to invoice a security deposit",
      });
    }

    if (
      includeSecurityDeposit &&
      !existing.includesSecurityDeposit &&
      nextLeaseId
    ) {
      const covered = await isSecurityDepositCovered(
        companyId,
        nextLeaseId,
        existing.id,
      );
      if (covered) {
        return res.status(400).json({
          success: false,
          error:
            "Security deposit has already been invoiced for this lease (paid or still open)",
        });
      }
    }

    const amountsTouched =
      body.rentAmount !== undefined ||
      body.totalAmount !== undefined ||
      body.securityDepositAmount !== undefined ||
      body.includeRent !== undefined ||
      body.includeSecurityDeposit !== undefined;

    let nextRentAmount = existing.rentAmount;
    let nextDepositAmount = existing.securityDepositAmount;
    let nextIncludesDeposit = existing.includesSecurityDeposit;
    let nextTotal = existing.totalAmount;

    if (amountsTouched || (wantsStructural && !isFullyPaid)) {
      const rentAmountInput =
        body.rentAmount ??
        (body.includeRent !== undefined || body.includeSecurityDeposit !== undefined
          ? body.totalAmount
          : undefined) ??
        invoiceChargeAmounts(existing).RENT;

      // Explicit override from client, else keep invoice deposit, else lease default
      const depositForResolve =
        body.securityDepositAmount !== undefined
          ? body.securityDepositAmount
          : includeSecurityDeposit && existing.includesSecurityDeposit
            ? (existing.securityDepositAmount ?? leaseSecurityDeposit)
            : leaseSecurityDeposit;

      const amounts = resolveInvoiceAmounts({
        includeRent,
        includeSecurityDeposit,
        rentAmountInput: rentAmountInput ?? 0,
        leaseSecurityDeposit: depositForResolve,
      });

      // Keep stored deposit when amounts change but deposit fields were not sent
      if (
        includeSecurityDeposit &&
        existing.includesSecurityDeposit &&
        existing.securityDepositAmount != null &&
        body.includeSecurityDeposit === undefined &&
        body.securityDepositAmount === undefined
      ) {
        amounts.securityDepositAmount = existing.securityDepositAmount;
        amounts.totalAmount = amounts.rentAmount + amounts.securityDepositAmount;
      }

      // Utility Charges on the invoice are kept as they are.
      const existingCharges = invoiceChargeAmounts(existing);
      amounts.totalAmount +=
        existingCharges.WATER + existingCharges.ELECTRICITY + existingCharges.WASTE;

      if (!(amounts.totalAmount > 0)) {
        return res.status(400).json({
          success: false,
          error: "Invoice total must be greater than 0",
        });
      }
      if (amounts.totalAmount < paidAmount) {
        return res.status(400).json({
          success: false,
          error: `Total cannot be less than amount already paid (${paidAmount})`,
        });
      }

      nextRentAmount = amounts.rentAmount;
      nextDepositAmount = amounts.includesSecurityDeposit
        ? amounts.securityDepositAmount
        : null;
      nextIncludesDeposit = amounts.includesSecurityDeposit;
      nextTotal = amounts.totalAmount;
    }

    const nextDueDate = body.dueDate ?? existing.dueDate;
    const nextPeriodStart = body.periodStartDate ?? existing.periodStartDate;
    const nextPeriodEnd = body.periodEndDate ?? existing.periodEndDate;

    // Rent lines of an invoice carrying several rent periods (back rent + current).
    const storedRentPeriods = parseRentPeriods(existing.rentPeriods);
    let nextRentPeriods: StoredRentPeriod[] | undefined;
    const rentLinesTouched =
      nextRentAmount !== existing.rentAmount ||
      body.periodStartDate !== undefined ||
      body.periodEndDate !== undefined;
    if (storedRentPeriods && rentLinesTouched) {
      if (storedRentPeriods.length > 1) {
        return res.status(409).json({
          success: false,
          error:
            "This invoice carries several rent periods (back rent); its rent and periods cannot be edited. Cancel it and generate it again.",
        });
      }
      nextRentPeriods =
        (nextRentAmount ?? 0) > 0
          ? serializeRentPeriods([
              {
                ...storedRentPeriods[0],
                periodStart: nextPeriodStart,
                periodEnd: nextPeriodEnd,
                amount: nextRentAmount ?? 0,
              },
            ])
          : [];
    }

    const periodChanged =
      body.periodStartDate !== undefined ||
      body.periodEndDate !== undefined ||
      body.tenantId !== undefined ||
      body.unitId !== undefined ||
      body.leaseId !== undefined;

    if (periodChanged) {
      const duplicate = await findExistingInvoiceForPeriod({
        companyId,
        tenantId: nextTenantId,
        unitId: nextUnitId,
        leaseId: nextLeaseId,
        periodStartDate: nextPeriodStart,
        periodEndDate: nextPeriodEnd,
        excludeInvoiceId: existing.id,
      });
      if (duplicate) {
        return res.status(409).json({
          success: false,
          error: `An invoice for this billing period already exists (${duplicate.invoiceNumber}).`,
          existingInvoiceId: duplicate.id,
          invoiceNumber: duplicate.invoiceNumber,
        });
      }
    }

    // New Billing Periods for the Utility Charges already on this invoice.
    const utilityPeriodUpdates: Array<{ id: string; unitId: string; type: UtilityType; periodStart: Date; periodEnd: Date }> = [];
    if (body.utilityPeriods?.length) {
      const onInvoice = await prisma.utilityCharge.findMany({
        where: { invoiceId: existing.id, isDeleted: false },
        select: { id: true, type: true, unitId: true, periodStart: true, periodEnd: true },
      });
      for (const p of body.utilityPeriods) {
        const ofType = onInvoice.filter((c) => c.type === p.type);
        if (ofType.length > 1) {
          return res.status(400).json({
            success: false,
            error: `This invoice carries several ${p.type.toLowerCase()} charges; their periods cannot be changed together`,
          });
        }
        const charge = ofType[0];
        if (!charge) {
          return res.status(400).json({
            success: false,
            error: `This invoice has no ${p.type.toLowerCase()} charge`,
          });
        }
        if (
          charge.periodStart.getTime() === p.periodStart.getTime() &&
          charge.periodEnd.getTime() === p.periodEnd.getTime()
        ) {
          continue;
        }
        const overlapping = await prisma.utilityCharge.findFirst({
          where: {
            companyId,
            unitId: charge.unitId,
            type: charge.type,
            isDeleted: false,
            id: { not: charge.id },
            periodStart: { lte: p.periodEnd },
            periodEnd: { gte: p.periodStart },
          },
          select: { id: true },
        });
        if (overlapping) {
          return res.status(409).json({
            success: false,
            error: `This unit already has a ${p.type.toLowerCase()} charge for that period`,
          });
        }
        utilityPeriodUpdates.push({ id: charge.id, unitId: charge.unitId, type: charge.type, periodStart: p.periodStart, periodEnd: p.periodEnd });
      }
    }

    const nextBalance = Math.max(nextTotal - paidAmount, 0);
    const nextStatus = computeInvoiceStatus(
      nextTotal,
      paidAmount,
      nextDueDate,
      false,
    );

    // M14 (review F2): the Invoice and its charges' new periods are one transaction. A concurrent
    // charge holding the new period meets the partial unique index; that is answered as the overlap
    // refusal (409) and the Invoice is left as it was.
    // Brief 20 (ledger review F1): an edit that puts rent on a Unit or on days it was not on is judged
    // as raising it is, on the Invoice's RESULTING Unit and days. Only when the Unit changes, the rent
    // amount rises or a period date changes, and the resulting rent is above 0: a note, a due date or a tenant edit on
    // an Invoice already issued is not refused.
    const rentPlacementChanged =
      (nextRentAmount ?? 0) > 0 &&
      (nextUnitId !== existing.unitId ||
        (nextRentAmount ?? 0) > invoiceChargeAmounts(existing).RENT ||
        nextPeriodStart.getTime() !== existing.periodStartDate.getTime() ||
        nextPeriodEnd.getTime() !== existing.periodEndDate.getTime());

    const updated = await withCashAndBankTransaction(async (tx) => {
      if (rentPlacementChanged) {
        await guardRentInvoiceUnit(tx, { companyId, unitId: nextUnitId, periodStartDate: nextPeriodStart, periodEndDate: nextPeriodEnd, leaseId: nextLeaseId });
      }
      const row = await tx.invoice.update({
        where: { id: existing.id },
        data: {
          tenantId: nextTenantId,
          unitId: nextUnitId,
          buildingId: nextBuildingId,
          leaseId: nextLeaseId,
          totalAmount: nextTotal,
          rentAmount: nextRentAmount,
          securityDepositAmount: nextDepositAmount,
          includesSecurityDeposit: nextIncludesDeposit,
          paidAmount,
          balance: nextBalance,
          status: nextStatus,
          ...(body.rentPeriod !== undefined ? { rentPeriod: body.rentPeriod } : {}),
          dueDate: nextDueDate,
          periodStartDate: nextPeriodStart,
          periodEndDate: nextPeriodEnd,
          ...(nextRentPeriods ? { rentPeriods: nextRentPeriods } : {}),
          ...(body.notes !== undefined ? { notes: body.notes } : {}),
          ...(body.allowWaafiPay !== undefined
            ? { allowWaafiPay: body.allowWaafiPay }
            : {}),
        },
        include: invoiceInclude,
      });
      for (const u of utilityPeriodUpdates) {
        await tx.utilityCharge.update({
          where: { id: u.id },
          data: { periodStart: u.periodStart, periodEnd: u.periodEnd },
        });
      }
      return row;
    }).catch(async (writeErr: unknown) => {
      if (!isUtilityChargePeriodTaken(writeErr)) throw writeErr;
      return periodTakenRefusal(companyId, utilityPeriodUpdates);
    });
    if (updated instanceof UtilityChargeError) {
      return res.status(updated.status).json({ success: false, error: updated.message });
    }

    // Charges changed → its Journal Entry is reversed and re-posted.
    await syncInvoiceBooksNow(companyId, updated.id, { createdById: (req as { user?: { id: string } }).user?.id });
    await syncRentScheduleFromInvoice(updated);
    // The periods it no longer covers are "not yet invoiced" again.
    if (periodChanged) await syncRentScheduleFromInvoice(existing);

    const withPeriods = utilityPeriodUpdates.length
      ? ((await prisma.invoice.findFirst({ where: { id: updated.id }, include: invoiceInclude })) ?? updated)
      : updated;

    return res.status(200).json({
      success: true,
      data: withPeriods,
      message: "Invoice updated",
    });
  } catch (error) {
    // Brief 20: the Unit is not in Property Management for the Invoice's days; refused by name, with its code (409), as a lease is.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("Error updating invoice:", error);
    return res.status(500).json({ success: false, error: "Failed to update invoice" });
  }
};

export const cancelInvoice = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.invoice.findFirst({
      where: { id: req.params.invoiceId, companyId, isDeleted: false },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

    /*
     * A CANCELLATION SAYS WHY (the owner, 16 November 2026, 01:00 and 01:50).
     *
     *   "A cancelled invoice is money the company said it was owed and then said it was not. Twelve
     *    months later, somebody will ask why. 'No reason' is not an answer anybody can defend to a
     *    client."
     *
     * The reason was always carried - it goes to reverseJournalEntry and is stored on the reversing
     * entry - but it was optional, and nothing asked for it, so every cancellation ever made carries
     * the fallback words "Invoice cancelled". From here it is required, in the same shape and the
     * same words as cancelling a payment, which has demanded one all along.
     *
     * FORWARD-ONLY, in his words: "do not touch a single cancellation already made." Nothing is
     * migrated and no past reversal is rewritten.
     */
    const rawReason =
      (req.body && typeof req.body.reason === "string" ? req.body.reason : undefined) ??
      (typeof req.query.reason === "string" ? req.query.reason : "");
    const reason = rawReason.trim();
    if (!reason) {
      return res.status(400).json({
        success: false,
        error: "Give a reason for cancelling this invoice",
        code: "REASON_REQUIRED",
      });
    }

    // Cancelling reverses its Journal Entry; refused while it still has Payments.
    const updated = await withCashAndBankTransaction(async (tx) => {
      await assertInvoiceCancellable(tx, companyId, existing.id);
      const row = await tx.invoice.update({
        where: { id: existing.id },
        data: { status: "CANCELLED", balance: 0 },
        include: invoiceInclude,
      });
      await syncInvoiceBooks(tx, {
        companyId,
        invoiceId: existing.id,
        createdById: (req as { user?: { id: string } }).user?.id,
        reason,
      });
      return row;
    });

    return res.status(200).json({
      success: true,
      data: updated,
      message: "Invoice cancelled",
    });
  } catch (error) {
    const ruleError = cashAndBankRuleMessage(error);
    if (ruleError) return res.status(400).json({ success: false, error: ruleError });
    logger.error("Error cancelling invoice:", error);
    return res.status(500).json({ success: false, error: "Failed to cancel invoice" });
  }
};

/**
 * DELETE /api/v1/admin/financial/invoices/:invoiceId — refused (Tier 2 M9).
 * Nothing is hard-deleted: a wrong Invoice is cancelled (POST …/:invoiceId/cancel),
 * which keeps it listed as Cancelled and reverses its Journal Entry. The route
 * stays so that an old client gets a clear refusal instead of a bare 404.
 */
export const deleteInvoice = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const existing = await prisma.invoice.findFirst({
      where: { id: req.params.invoiceId, companyId, isDeleted: false },
      select: { id: true, buildingId: true, invoiceNumber: true },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }
    if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) return;

    return res.status(409).json({
      success: false,
      code: "INVOICE_DELETE_NOT_ALLOWED",
      error: `Invoices can't be deleted. Cancel ${existing.invoiceNumber} instead (cancel its payments first): it stays listed as Cancelled.`,
    });
  } catch (error) {
    logger.error("Error refusing invoice delete:", error);
    return res.status(500).json({ success: false, error: "Failed to process the request" });
  }
};


/** GET reminder context for send-reminder modal */
export const getInvoiceReminderContextHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const context = await getInvoiceReminderContext(
      companyId,
      req.params.invoiceId,
    );
    if (!context) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }

    return res.status(200).json({ success: true, data: context });
  } catch (error) {
    logger.error("Error fetching invoice reminder context:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch reminder context" });
  }
};

/** POST send payment reminder via SMS / WhatsApp / Email */
export const sendInvoiceReminderHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = invoiceSendReminderSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const userId = (req as { user?: { id?: string } }).user?.id;

    const { results, reminderId } = await sendInvoiceReminder({
      companyId,
      invoiceId: req.params.invoiceId,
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
              `Invoice-${req.params.invoiceId}.pdf`,
          }
        : undefined,
      messages: parsed.data.messages,
    });

    const allFailed = results.every((r) => !r.success);
    const anySuccess = results.some((r) => r.success);

    return res.status(allFailed ? 422 : 200).json({
      success: anySuccess,
      data: { results, reminderId },
      message: anySuccess
        ? "Reminder sent"
        : "All selected channels failed to send",
    });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Failed to send reminder";
    logger.error("Error sending invoice reminder:", error);
    const status = msg.includes("not found") ? 404 : 400;
    return res.status(status).json({ success: false, error: msg });
  }
};

/** Preview leases eligible for bulk invoice generation in a billing period */
export const bulkInvoiceGeneratePreview = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = bulkInvoicePreviewQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { periodStart, periodEnd, utilitiesPeriod, utilitiesMonth, utilitiesPeriodStart, utilitiesPeriodEnd } =
      parsed.data;
    if (periodStart.getTime() >= periodEnd.getTime()) {
      return res.status(400).json({
        success: false,
        error: "periodEnd must be after periodStart",
      });
    }

    const buildingIds = req.managerScope?.buildingIds;
    const data = await getBulkInvoicePreview(companyId, periodStart, periodEnd, buildingIds, {
      mode: utilitiesPeriod,
      utilitiesMonth,
      utilitiesPeriodStart,
      utilitiesPeriodEnd,
    });

    return res.status(200).json({ success: true, data });
  } catch (error) {
    logger.error("Error fetching bulk invoice preview:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to fetch preview" });
  }
};

/** Bulk-create invoices from preview selections */
export const bulkInvoiceGenerate = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = bulkInvoiceGenerateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      periodStart,
      periodEnd,
      dueDate,
      selections,
      utilitiesPeriod,
      utilitiesMonth,
      utilitiesPeriodStart,
      utilitiesPeriodEnd,
    } = parsed.data;
    if (periodStart.getTime() >= periodEnd.getTime()) {
      return res.status(400).json({
        success: false,
        error: "periodEnd must be after periodStart",
      });
    }

    for (const sel of selections) {
      if (
        await denyIfManagerLeaseDenied(req, res, sel.leaseId)
      ) {
        return;
      }
    }

    const buildingIds = req.managerScope?.buildingIds;
    const result = await bulkGenerateInvoices(
      companyId,
      periodStart,
      periodEnd,
      selections,
      buildingIds,
      dueDate,
      { mode: utilitiesPeriod, utilitiesMonth, utilitiesPeriodStart, utilitiesPeriodEnd },
    );

    return res.status(201).json({
      success: true,
      data: result,
      message: `Generated ${result.createdCount} invoice(s)`,
    });
  } catch (error) {
    logger.error("Error bulk-generating invoices:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to generate invoices" });
  }
};

/** Auto-generate invoices from pending/overdue rent schedules */
export const autoGenerateInvoices = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = autoGenerateInvoicesSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const result = await autoGenerateInvoicesForCompany(companyId, {
      utilitiesPeriod: parsed.data.utilitiesPeriod,
    });

    return res.status(201).json({
      success: true,
      data: result,
      message: `Generated ${result.createdCount} invoice(s)`,
    });
  } catch (error) {
    logger.error("Error auto-generating invoices:", error);
    return res
      .status(500)
      .json({ success: false, error: "Failed to auto-generate invoices" });
  }
};
