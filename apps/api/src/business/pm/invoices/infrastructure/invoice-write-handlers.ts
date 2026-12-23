import type { Prisma, UtilityType } from "@prisma/client";
import type { z } from "zod";
import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import { withCashAndBankTransaction } from "@/services/financial/cash-and-bank-posting.service";
import {
  syncInvoiceBooksNow,
} from "@/services/financial/rent-postings.service";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { moneyEditValue, STRICT_RATE_MESSAGE } from "@/validation/admin/unit-type/UnitTypeValidation";
import {
  denyIfManagerBuildingDenied,
  denyIfManagerTenantDenied,
  denyIfManagerLeaseDenied,
} from "@/utils/manager-scope";
import {
  claimInvoiceNumbering,
  generateInvoiceNumber,
  computeInvoiceStatus,
} from "@/services/financial/account-ledger.service";
import { autoGenerateInvoicesForCompany } from "@/services/financial/auto-invoice.service";
import {
  findExistingInvoiceForPeriod,
  isRentPeriodTaken,
  syncRentScheduleFromInvoice,
  type ExistingPeriodInvoice,
} from "@/services/financial/invoice.service";
import {
  isSecurityDepositCovered,
  resolveInvoiceAmounts,
} from "@/services/financial/security-deposit-invoice.service";
import {
  bulkGenerateInvoices,
} from "@/services/financial/bulk-invoice-generate.service";
import { createAuditLogger, EntityType } from "@/lib/audit-logger";
import {
  autoGenerateInvoicesSchema,
  bulkInvoiceGenerateSchema,
  invoiceCreateSchema,
  invoiceUpdateSchema,
} from "@/validation/admin/financial/FinancialValidation";
import {
  invoiceChargeAmounts,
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
import { roundMoney, toCents } from "@/services/books/journal-rules";
import { guardRentInvoiceUnit } from "@/services/rent-invoice-unit.service";
import { UnitNotInPropertyManagementError } from "@/business/pm/pm-unit-scope";
import {
  invoiceRentPeriods,
  parseRentPeriods,
  serializeRentPeriods,
  type StoredRentPeriod,
} from "@/services/financial/rent-periods";
import { paymentFrequencyMonths, resolveBillingPeriodMonths } from "@/utils/lease-period";
import type { RentedLease } from "@/utils/lease-rent";
import { billedRentPeriods, rentDiscountNoteNow } from "@/services/financial/lease-discount-history";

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

/**
 * A refusal decided inside an Invoice's transaction: thrown so the transaction writes nothing, then answered
 * as it stands. `body` null: the answer was already sent (denyIfManagerBuildingDenied).
 */
class InvoiceRefused extends Error {
  constructor(readonly status: number, readonly body: Record<string, unknown> | null) {
    super(typeof body?.error === "string" ? body.error : "Refused");
    this.name = "InvoiceRefused";
  }
}
const refuse = (status: number, error: string, more: Record<string, unknown> = {}): never => {
  throw new InvoiceRefused(status, { success: false, error, ...more });
};
const refusePeriodTaken = (taken: ExistingPeriodInvoice | null): never =>
  taken
    ? refuse(409, `An invoice for this billing period already exists (${taken.invoiceNumber}).`, { existingInvoiceId: taken.id, invoiceNumber: taken.invoiceNumber })
    : refuse(409, "An invoice for this billing period already exists.");
const DEPOSIT_ALREADY_INVOICED = "Security deposit has already been invoiced for this lease (paid or still open)";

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
    if (await denyIfManagerTenantDenied(req, res, body.tenantId)) return;

    let leaseSecurityDeposit: number | null = null;
    let rentedLease: (RentedLease & { id: string; companyId: string }) | null = null;
    if (body.leaseId) {
      const lease = await prisma.lease.findFirst({
        where: {
          id: body.leaseId,
          companyId,
          isDeleted: false,
          unitId: body.unitId,
        },
      });
      if (!lease) {
        return res.status(400).json({ success: false, error: "Lease not found" });
      }
      leaseSecurityDeposit = lease.securityDeposit;
      rentedLease = lease;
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
          error: DEPOSIT_ALREADY_INVOICED,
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

    const status = computeInvoiceStatus(utilityAmounts.totalAmount, 0, body.dueDate);

    // M14 (review F1): the number, the Invoice and its Utility Charges are one transaction, as in
    // the bulk run. A concurrent charge for the same Unit, type and period meets the partial unique
    // index; that is answered as the overlap refusal (409) and nothing is written.
    // The rent period and the deposit are checked in it too: a request that raised the same Invoice at the
    // same moment makes this one re-run, and the re-run finds its Invoice.
    const period = {
      companyId,
      tenantId: body.tenantId,
      unitId: body.unitId,
      leaseId: body.leaseId,
      periodStartDate: body.periodStartDate,
      periodEndDate: body.periodEndDate,
      // An Invoice of the lease's tenant and Unit that names no Lease bills the period too, as the runs count it.
      orUnlinked: true,
    };
    const created = await withCashAndBankTransaction(async (tx) => {
      // Only a rent invoice is unique per billing period.
      if (body.includeRent) {
        const taken = await findExistingInvoiceForPeriod({ ...period, db: tx });
        if (taken) refusePeriodTaken(taken);
      }
      if (body.includeSecurityDeposit && (await isSecurityDepositCovered(companyId, body.leaseId!, undefined, tx))) {
        refuse(400, DEPOSIT_ALREADY_INVOICED);
      }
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
          ...(rentedLease && amounts.rentAmount > 0
            ? {
                rentPeriods: await billedRentPeriods(
                  rentedLease,
                  [{ periodStart: invoicePeriod.start, periodEnd: invoicePeriod.end, dueDate: body.dueDate, amount: amounts.rentAmount, kind: "CURRENT" }],
                  tx,
                  paymentFrequencyMonths(body.rentPeriod) ?? undefined,
                ),
              }
            : {}),
          notes:
            rentedLease && amounts.rentAmount > 0
              ? await rentDiscountNoteNow(
                  body.notes,
                  rentedLease,
                  [{ periodStart: body.periodStartDate, amount: amounts.rentAmount }],
                  tx,
                  paymentFrequencyMonths(body.rentPeriod) ?? undefined,
                )
              : body.notes,
          allowWaafiPay: body.allowWaafiPay,
        },
        include: invoiceInclude,
      });
      for (const charge of preparedCharges) {
        await tx.utilityCharge.create({ data: { ...charge, invoiceId: invoice.id } });
      }
      return invoice;
    }).catch(async (writeErr: unknown) => {
      if (isRentPeriodTaken(writeErr)) return refusePeriodTaken(await findExistingInvoiceForPeriod(period));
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
    if (error instanceof InvoiceRefused) return error.body ? res.status(error.status).json(error.body) : undefined;
    // Brief 20: the Unit is not in Property Management for the Invoice's days; refused by name, with its code (409), as a lease is.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("Error creating invoice:", error);
    return res.status(500).json({ success: false, error: "Failed to create invoice" });
  }
};

/** What the last attempt of an edit asked for: what the database refused, when it refuses it. */
type EditAttempt = {
  period: Omit<Parameters<typeof findExistingInvoiceForPeriod>[0], "db" | "invoices"> | null;
  utilityPeriods: Array<{ id: string; unitId: string; type: UtilityType; periodStart: Date; periodEnd: Date }>;
};

/**
 * One attempt at an edit, inside its money transaction. The Invoice, what has been paid on it and every rule
 * are read here: a Payment or a cancel that lands at the same moment re-runs the edit, which then computes
 * from what it left. Refuses with InvoiceRefused, which writes nothing.
 */
async function editInvoice(
  tx: Prisma.TransactionClient,
  input: { req: Request; res: Response; companyId: string; invoiceId: string; body: z.infer<typeof invoiceUpdateSchema>; tried: EditAttempt },
) {
  const { req, res, companyId, invoiceId, body, tried } = input;
  const existing = await tx.invoice.findFirst({
    where: { id: invoiceId, companyId, isDeleted: false },
    include: {
      payments: {
        where: { isDeleted: false, status: { not: "REFUNDED" } },
        select: { id: true, amount: true },
      },
    },
  });
  if (!existing) {
    return refuse(404, "Invoice not found");
  }
  if (denyIfManagerBuildingDenied(req, res, existing.buildingId)) throw new InvoiceRefused(403, null);

  if (existing.status === "CANCELLED") {
    return refuse(409, "Cancelled invoices cannot be edited");
  }

  // In cents, or the stored figure sent back unchanged (moneyEditValue): a newly typed figure with more than
  // two decimals is refused before anything is written, never rounded.
  for (const [key, stored] of [
    ["rentAmount", existing.rentAmount],
    ["totalAmount", existing.totalAmount],
    ["securityDepositAmount", existing.securityDepositAmount],
  ] as const) {
    const sent = body[key];
    if (sent === undefined) continue;
    const value = moneyEditValue(sent, stored);
    if (value === null) return refuse(400, STRICT_RATE_MESSAGE, { field: key });
    body[key] = value;
  }

  // In cents, as recomputeInvoiceTotals sums the same Payments.
  const paidAmount = roundMoney(existing.payments.reduce((s, p) => s + p.amount, 0));
  const hasPayments = paidAmount > 0 || existing.payments.length > 0;
  const isFullyPaid = existing.status === "PAID" || toCents(paidAmount) >= toCents(existing.totalAmount);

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
    return refuse(409, "Paid invoices can only update notes, due date, and Waafi Pay settings");
  }

  if (hasPayments && (body.tenantId || body.unitId || body.leaseId !== undefined)) {
    return refuse(409, "Tenant, unit, and lease cannot be changed after payments are recorded");
  }

  const nextTenantId = body.tenantId ?? existing.tenantId;
  const nextUnitId = body.unitId ?? existing.unitId;
  const nextLeaseId =
    body.leaseId !== undefined ? body.leaseId : existing.leaseId;

  if (body.tenantId) {
    const tenant = await tx.tenant.findFirst({
      where: { id: body.tenantId, companyId, isDeleted: false },
    });
    if (!tenant) {
      return refuse(400, "Tenant not found");
    }
    if (body.tenantId !== existing.tenantId && (await denyIfManagerTenantDenied(req, res, body.tenantId, tx))) throw new InvoiceRefused(403, null);
  }

  let nextBuildingId = existing.buildingId;
  if (body.unitId) {
    const unit = await tx.unit.findFirst({
      where: { id: body.unitId, companyId, isDeleted: false },
      include: { building: { select: { id: true } } },
    });
    if (!unit) {
      return refuse(400, "Unit not found");
    }
    if (denyIfManagerBuildingDenied(req, res, unit.buildingId)) throw new InvoiceRefused(403, null);
    nextBuildingId = unit.buildingId;
  }

  let leaseSecurityDeposit: number | null = null;
  if (nextLeaseId) {
    const lease = await tx.lease.findFirst({
      where: {
        id: nextLeaseId,
        companyId,
        isDeleted: false,
        unitId: nextUnitId,
      },
      select: { id: true, securityDeposit: true },
    });
    if (!lease) {
      return refuse(400, "Lease not found");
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
    return refuse(400, "A lease is required to invoice a security deposit");
  }

  if (
    includeSecurityDeposit &&
    !existing.includesSecurityDeposit &&
    nextLeaseId
  ) {
    // Billing the deposit anew conflicts with every other request that bills it, as a create does by its number.
    await claimInvoiceNumbering(companyId, tx);
    const covered = await isSecurityDepositCovered(
      companyId,
      nextLeaseId,
      existing.id,
      tx,
    );
    if (covered) {
      return refuse(400, DEPOSIT_ALREADY_INVOICED);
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
      amounts.securityDepositAmount = roundMoney(existing.securityDepositAmount);
    }

    // Utility Charges on the invoice are kept as they are. The total is the lines' sum in cents:
    // 500 + 291.67 is 791.6700000000001 in floating point, which a payment of 791.67 would not settle.
    const existingCharges = invoiceChargeAmounts(existing);
    amounts.totalAmount = roundMoney(
      amounts.rentAmount + amounts.securityDepositAmount +
        existingCharges.WATER + existingCharges.ELECTRICITY + existingCharges.WASTE,
    );

    if (!(amounts.totalAmount > 0)) {
      return refuse(400, "Invoice total must be greater than 0");
    }
    if (amounts.totalAmount < paidAmount) {
      return refuse(400, `Total cannot be less than amount already paid (${paidAmount})`);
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
  const nextRentPeriod = body.rentPeriod ?? existing.rentPeriod;
  // Other days or another length: the rent line is written again.
  const periodEdited =
    nextPeriodStart.getTime() !== existing.periodStartDate.getTime() ||
    nextPeriodEnd.getTime() !== existing.periodEndDate.getTime() ||
    nextRentPeriod !== existing.rentPeriod;
  // Another lease bills the line under its own rent and discount.
  const leaseMoved = (nextLeaseId ?? null) !== (existing.leaseId ?? null);
  const rentLinesTouched =
    nextRentAmount !== existing.rentAmount ||
    body.periodStartDate !== undefined ||
    body.periodEndDate !== undefined ||
    periodEdited ||
    leaseMoved;
  // An Invoice that billed no rent and now does takes its period as a moved one does.
  const billsRentAnew = !existing.isUtilityOnly && (nextRentAmount ?? 0) > 0 && invoiceRentPeriods(existing).length === 0;
  /** A rent line of the edited period as a new Invoice's is written: with the lease's full rent and discount now. */
  const nextLease = async () => (nextLeaseId ? await tx.lease.findFirst({ where: { id: nextLeaseId, companyId, isDeleted: false } }) : null);
  const billedNow = async (amount: number) => {
    const lease = await nextLease();
    if (!lease) return null;
    const line = { periodStart: nextPeriodStart, periodEnd: nextPeriodEnd, dueDate: nextDueDate, amount, kind: "CURRENT" as const };
    return (await billedRentPeriods(lease, [line], tx, paymentFrequencyMonths(nextRentPeriod) ?? undefined))[0];
  };
  if (storedRentPeriods && rentLinesTouched) {
    if (storedRentPeriods.length > 1) {
      return refuse(409, "This invoice carries several rent periods (back rent); its rent and periods cannot be edited. Cancel it and generate it again.");
    }
    const line = { ...storedRentPeriods[0], periodStart: nextPeriodStart, periodEnd: nextPeriodEnd, amount: nextRentAmount ?? 0 };
    if (line.amount > 0 && leaseMoved) {
      // On another lease the line is billed as a new Invoice there would be: that lease's full rent and discount, whole.
      const now = await billedNow(line.amount);
      if (now) Object.assign(line, { fullRent: now.fullRent, discountType: now.discountType, discountAmount: now.discountAmount });
    } else if (line.amount > 0 && line.fullRent != null) {
      // The discount it was billed under stays, and so does its full rent, whatever the lease's rent is now: only another
      // length changes it, in proportion. A line without one stays without.
      const lease = nextRentPeriod !== existing.rentPeriod ? await nextLease() : null;
      const monthsOf = (period: string | null | undefined) =>
        paymentFrequencyMonths(period) ?? (lease ? resolveBillingPeriodMonths(lease.billingPeriodMonths, lease.paymentFrequency) : null);
      const [was, now] = [monthsOf(existing.rentPeriod), monthsOf(nextRentPeriod)];
      if (was && now) {
        if (was !== now) line.fullRent = Math.round((line.fullRent * now * 100) / was) / 100;
      } else if (lease) {
        // A length not counted in months (a week) cannot be scaled: the full rent of the new period on the lease.
        const billed = await billedNow(line.amount);
        if (billed?.fullRent != null) line.fullRent = billed.fullRent;
      }
    }
    nextRentPeriods = line.amount > 0 ? serializeRentPeriods([line]) : [];
  } else if (!storedRentPeriods && billsRentAnew) {
    const now = await billedNow(nextRentAmount ?? 0);
    if (now) nextRentPeriods = [now];
  }

  const periodChanged =
    body.periodStartDate !== undefined ||
    body.periodEndDate !== undefined ||
    body.tenantId !== undefined ||
    body.unitId !== undefined ||
    body.leaseId !== undefined;

  if (periodChanged || billsRentAnew) {
    // An edit takes no number, so nothing else would make it conflict with a create for the same period.
    await claimInvoiceNumbering(companyId, tx);
    tried.period = {
      companyId,
      tenantId: nextTenantId,
      unitId: nextUnitId,
      leaseId: nextLeaseId,
      periodStartDate: nextPeriodStart,
      periodEndDate: nextPeriodEnd,
      excludeInvoiceId: existing.id,
      orUnlinked: true,
    };
    const duplicate = await findExistingInvoiceForPeriod({ ...tried.period, db: tx });
    if (duplicate) {
      return refusePeriodTaken(duplicate);
    }
  }

  // New Billing Periods for the Utility Charges already on this invoice.
  const utilityPeriodUpdates = tried.utilityPeriods;
  utilityPeriodUpdates.length = 0;
  if (body.utilityPeriods?.length) {
    const onInvoice = await tx.utilityCharge.findMany({
      where: { invoiceId: existing.id, isDeleted: false },
      select: { id: true, type: true, unitId: true, periodStart: true, periodEnd: true },
    });
    for (const p of body.utilityPeriods) {
      const ofType = onInvoice.filter((c) => c.type === p.type);
      if (ofType.length > 1) {
        return refuse(400, `This invoice carries several ${p.type.toLowerCase()} charges; their periods cannot be changed together`);
      }
      const charge = ofType[0];
      if (!charge) {
        return refuse(400, `This invoice has no ${p.type.toLowerCase()} charge`);
      }
      if (
        charge.periodStart.getTime() === p.periodStart.getTime() &&
        charge.periodEnd.getTime() === p.periodEnd.getTime()
      ) {
        continue;
      }
      const overlapping = await tx.utilityCharge.findFirst({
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
        return refuse(409, `This unit already has a ${p.type.toLowerCase()} charge for that period`);
      }
      utilityPeriodUpdates.push({ id: charge.id, unitId: charge.unitId, type: charge.type, periodStart: p.periodStart, periodEnd: p.periodEnd });
    }
  }

  const nextBalance = Math.max(roundMoney(nextTotal - paidAmount), 0);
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
  return { updated: row, existing, periodChanged };
}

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

    const invoiceId = req.params.invoiceId;
    const tried: EditAttempt = { period: null, utilityPeriods: [] };
    const edit = await withCashAndBankTransaction((tx) => editInvoice(tx, { req, res, companyId, invoiceId, body, tried })).catch(async (writeErr: unknown) => {
      if (isRentPeriodTaken(writeErr)) return refusePeriodTaken(tried.period && (await findExistingInvoiceForPeriod(tried.period)));
      if (!isUtilityChargePeriodTaken(writeErr)) throw writeErr;
      return periodTakenRefusal(companyId, tried.utilityPeriods);
    });

    if (edit instanceof UtilityChargeError) {
      return res.status(edit.status).json({ success: false, error: edit.message });
    }
    const { updated, existing, periodChanged } = edit;

    // Charges changed → its Journal Entry is reversed and re-posted.
    await syncInvoiceBooksNow(companyId, updated.id, { createdById: (req as { user?: { id: string } }).user?.id });
    await syncRentScheduleFromInvoice(updated);
    // The periods it no longer covers are "not yet invoiced" again.
    if (periodChanged) await syncRentScheduleFromInvoice(existing);

    const withPeriods = tried.utilityPeriods.length
      ? ((await prisma.invoice.findFirst({ where: { id: updated.id }, include: invoiceInclude })) ?? updated)
      : updated;

    return res.status(200).json({
      success: true,
      data: withPeriods,
      message: "Invoice updated",
    });
  } catch (error) {
    if (error instanceof InvoiceRefused) return error.body ? res.status(error.status).json(error.body) : undefined;
    // Brief 20: the Unit is not in Property Management for the Invoice's days; refused by name, with its code (409), as a lease is.
    if (error instanceof UnitNotInPropertyManagementError) {
      return res.status(error.statusCode).json({ success: false, error: error.message, code: error.code });
    }
    logger.error("Error updating invoice:", error);
    return res.status(500).json({ success: false, error: "Failed to update invoice" });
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
      buildingIds: req.managerScope?.buildingIds,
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
