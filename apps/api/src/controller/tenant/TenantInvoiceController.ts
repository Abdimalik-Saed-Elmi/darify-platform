import { Response } from "express";
import prisma from "@/lib/prisma";
import {
  allocatePaymentsChronologically,
  emptyCharges,
  invoiceChargeAmounts,
  sumCharges,
} from "@/services/financial/charges";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";
import { waafiPayInvoiceSchema } from "@/validation/waafipay/WaafiPayValidation";
import {
  WaafiPayInvoiceError,
  cancelWaafiPayTransaction,
  getWaafiPayTransactionStatus,
  initiateInvoiceWaafiPayment,
  isWaafiPayConfigured,
} from "@/services/financial/waafi-invoice-payment.service";
import { getUserFriendlyWaafiMessage } from "@/services/waafipay.service";
import { invoiceCollectionRefusedAfterHandover } from "@/services/financial/rent-postings.service"; // brief 11 S11 (R7-B1-1(c))
import { toCents } from "@/services/books/journal-rules";

async function tenantProfileForUser(userId: string, companyId: string | undefined) {
  if (!companyId) return null;
  return prisma.tenant.findFirst({
    where: { userId, companyId, isDeleted: false },
    select: {
      id: true,
      displayName: true,
      contactPhone: true,
      companyId: true,
    },
  });
}

const invoiceSelect = {
  id: true,
  invoiceNumber: true,
  totalAmount: true,
  paidAmount: true,
  balance: true,
  status: true,
  rentPeriod: true,
  dueDate: true,
  periodStartDate: true,
  periodEndDate: true,
  rentPeriods: true,
  invoiceDate: true,
  notes: true,
  allowWaafiPay: true,
  isUtilityOnly: true,
  rentAmount: true,
  securityDepositAmount: true,
  includesSecurityDeposit: true,
  waterAmount: true,
  electricityAmount: true,
  wasteAmount: true,
  unit: {
    select: {
      id: true,
      unitNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  lease: { select: { id: true, contractNumber: true } },
} as const;

/**
 * brief 11 S11 (round 7, R7-B1-1(c)): an Invoice with something left to pay that the system would
 * refuse to collect (books' rule for a pre-handover period) is hidden from the tenant portal.
 */
type TenantInvoiceRow = { balance: number; unit: { id: string } | null; periodStartDate: Date | null; invoiceNumber: string | null; rentAmount: number | null };
async function hiddenFromTenant(companyId: string, inv: TenantInvoiceRow): Promise<boolean> {
  if (toCents(inv.balance) <= 0) return false; // settled to the cent: history, shown (a stored float tail is nothing owed)
  return invoiceCollectionRefusedAfterHandover(prisma, companyId, {
    unitId: inv.unit?.id ?? null,
    periodStartDate: inv.periodStartDate,
    invoiceNumber: inv.invoiceNumber,
    rentAmount: inv.rentAmount,
  });
}

/** GET /api/v1/tenant/invoices */
export const listTenantInvoices = async (req: AuthRequest, res: Response) => {
  try {
    const tenant = await tenantProfileForUser(req.user!.id, req.user!.companyId);
    if (!tenant) {
      return res.status(200).json({ success: true, data: [], waafiPayAvailable: false });
    }

    const waafiPayAvailable = await isWaafiPayConfigured(tenant.companyId);

    const listed = await prisma.invoice.findMany({
      where: {
        companyId: tenant.companyId,
        tenantId: tenant.id,
        isDeleted: false,
      },
      orderBy: { dueDate: "desc" },
      select: invoiceSelect,
    });
    // brief 11 S11 (round 7, R7-B1-1(c)): an Invoice the system would refuse to collect (a
    // pre-handover period, books' assertInvoiceRentGoesToLiveOwner) is not shown to the tenant at
    // all, rather than listed and answered 409 at "Pay". The refusal stays as built. A settled
    // Invoice has no "Pay" and stays in the tenant's history.
    const invoices: typeof listed = [];
    for (const inv of listed) if (!(await hiddenFromTenant(tenant.companyId, inv))) invoices.push(inv);

    const data = invoices.map((inv) => ({
      ...inv,
      tenant: {
        id: tenant.id,
        displayName: tenant.displayName,
        contactPhone: tenant.contactPhone,
      },
    }));

    return res.status(200).json({
      success: true,
      data,
      waafiPayAvailable,
    });
  } catch (error) {
    logger.error("listTenantInvoices", error);
    return res.status(500).json({ success: false, error: "Failed to load invoices" });
  }
};

/** GET /api/v1/tenant/invoices/:invoiceId */
export const getTenantInvoice = async (req: AuthRequest, res: Response) => {
  try {
    const tenant = await tenantProfileForUser(req.user!.id, req.user!.companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant profile not found" });
    }

    const invoice = await prisma.invoice.findFirst({
      where: {
        id: req.params.invoiceId,
        companyId: tenant.companyId,
        tenantId: tenant.id,
        isDeleted: false,
      },
      select: {
        ...invoiceSelect,
        utilityCharges: {
          where: { isDeleted: false },
          orderBy: { type: "asc" },
          // Invoices show the previous and current Meter Readings; the rest is in the report.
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
        payments: {
          where: { isDeleted: false },
          select: {
            id: true,
            amount: true,
            receiptNumber: true,
            paidAt: true,
            status: true,
            gatewayReference: true,
            notes: true,
            allocatedRent: true,
            allocatedDeposit: true,
            allocatedWater: true,
            allocatedElectricity: true,
            allocatedWaste: true,
            paymentMethod: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });

    if (!invoice) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }
    // brief 11 S11 (R7-B1-1(c)): hidden from the list, and so from a kept link too.
    if (await hiddenFromTenant(tenant.companyId, invoice)) {
      return res.status(404).json({ success: false, error: "Invoice not found" });
    }

    const waafiPayAvailable = await isWaafiPayConfigured(tenant.companyId);

    // What the invoice charges, and how much of each charge has been paid.
    const charges = invoiceChargeAmounts(invoice);
    const counted = invoice.payments
      .filter((p) => p.status !== "REFUNDED")
      .sort((a, b) => a.paidAt.getTime() - b.paidAt.getTime() || a.id.localeCompare(b.id));
    const splits = allocatePaymentsChronologically(charges, counted);
    let collected = emptyCharges();
    for (const split of splits.values()) collected = sumCharges(collected, split);

    return res.status(200).json({
      success: true,
      data: {
        ...invoice,
        payments: invoice.payments.map((p) => ({
          ...p,
          chargeAllocations: splits.get(p.id) ?? null,
        })),
        charges,
        collected,
        tenant: {
          id: tenant.id,
          displayName: tenant.displayName,
          contactPhone: tenant.contactPhone,
        },
      },
      waafiPayAvailable,
    });
  } catch (error) {
    logger.error("getTenantInvoice", error);
    return res.status(500).json({ success: false, error: "Failed to load invoice" });
  }
};

/** POST /api/v1/tenant/invoices/:invoiceId/pay-waafi */
export const payTenantInvoiceWaafi = async (req: AuthRequest, res: Response) => {
  try {
    const tenant = await tenantProfileForUser(req.user!.id, req.user!.companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant profile not found" });
    }

    const parsed = waafiPayInvoiceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const result = await initiateInvoiceWaafiPayment({
      companyId: tenant.companyId,
      invoiceId: req.params.invoiceId,
      tenantId: tenant.id,
      phone: parsed.data.phone,
      amount: parsed.data.amount,
      initiatedByUserId: req.user!.id,
      fromTenantPortal: true,
    });

    return res.status(200).json({
      success: result.status === "COMPLETED" || result.status === "PROCESSING" || result.status === "PENDING",
      data: {
        ...result,
        userMessage: getUserFriendlyWaafiMessage(
          result.responseCode,
          result.responseMsg,
        ),
      },
      message:
        result.status === "COMPLETED"
          ? "Payment successful"
          : result.status === "PROCESSING" || result.status === "PENDING"
            ? "Payment initiated — approve the prompt on your phone"
            : getUserFriendlyWaafiMessage(result.responseCode, result.responseMsg),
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
    logger.error("payTenantInvoiceWaafi", error);
    return res.status(500).json({ success: false, error: "Failed to initiate payment" });
  }
};

/** GET /api/v1/tenant/invoices/:invoiceId/waafi-status/:referenceId */
export const getTenantWaafiPaymentStatus = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const tenant = await tenantProfileForUser(req.user!.id, req.user!.companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant profile not found" });
    }

    // Whose payment it is comes first: reading a status settles the attempt (an approval nobody has read yet is recorded as
    // a payment), so another tenant's reference, or another Invoice's, must never reach the service.
    const own = await prisma.waafiPayTransaction.findUnique({
      where: { referenceId: req.params.referenceId },
      select: { tenantId: true, invoiceId: true },
    });
    if (!own || own.tenantId !== tenant.id || own.invoiceId !== req.params.invoiceId) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }

    const tx = await getWaafiPayTransactionStatus(req.params.referenceId);
    if (!tx || tx.tenantId !== tenant.id || tx.invoiceId !== req.params.invoiceId) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }

    return res.status(200).json({ success: true, data: tx });
  } catch (error) {
    logger.error("getTenantWaafiPaymentStatus", error);
    return res.status(500).json({ success: false, error: "Failed to check payment status" });
  }
};

/** POST /api/v1/tenant/invoices/:invoiceId/waafi-cancel/:referenceId */
export const cancelTenantWaafiPayment = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const tenant = await tenantProfileForUser(req.user!.id, req.user!.companyId);
    if (!tenant) {
      return res.status(404).json({ success: false, error: "Tenant profile not found" });
    }

    const result = await cancelWaafiPayTransaction({
      tenantId: tenant.id,
      companyId: tenant.companyId,
      invoiceId: req.params.invoiceId,
      referenceId: req.params.referenceId,
    });

    return res.status(200).json({ success: true, data: result });
  } catch (error) {
    if (error instanceof WaafiPayInvoiceError) {
      return res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        // Round 3: whether a cancel can be offered at all (false while WaafiPay has not answered).
        data: error.data,
      });
    }
    logger.error("cancelTenantWaafiPayment", error);
    return res.status(500).json({ success: false, error: "Failed to cancel payment" });
  }
};

/** GET /api/v1/tenant/payments — all payment history for the logged-in tenant */
export const listTenantPayments = async (req: AuthRequest, res: Response) => {
  try {
    const tenant = await tenantProfileForUser(req.user!.id, req.user!.companyId);
    if (!tenant) {
      return res.status(200).json({ success: true, data: [] });
    }

    const payments = await prisma.financialPayment.findMany({
      where: {
        companyId: tenant.companyId,
        tenantId: tenant.id,
        isDeleted: false,
      },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        amount: true,
        receiptNumber: true,
        paidAt: true,
        status: true,
        gatewayReference: true,
        notes: true,
        paymentMethod: { select: { name: true } },
        invoice: {
          select: {
            id: true,
            invoiceNumber: true,
          },
        },
        unit: {
          select: {
            unitNumber: true,
            building: { select: { name: true } },
          },
        },
      },
    });

    return res.status(200).json({ success: true, data: payments });
  } catch (error) {
    logger.error("listTenantPayments", error);
    return res.status(500).json({ success: false, error: "Failed to load payments" });
  }
};
