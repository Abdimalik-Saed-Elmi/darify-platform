import { Response } from "express";
import { Prisma, UtilityBillStatus } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import type { AuthRequest } from "@/middlewares/auth";

/** Two decimals, the same rounding `computeBillAmounts` uses, so a recorded amount and a bill total
 * are compared on the same footing rather than on floating-point luck. */
const round2 = (n: number): number => Math.round(n * 100) / 100;
import {
  utilityBillCreateSchema,
  utilityBillBulkCreateSchema,
  utilityBillUpdateSchema,
  utilityBillSendSchema,
  utilityBillMarkPaidSchema,
} from "@/validation/utility/UtilityValidation";
import {
  generateBillNumber,
  isWasteUtility,
  resolveUtilityContext,
  type UtilityContext,
} from "./utility.helpers";
import {
  computeBillAmounts,
  computeFixedBillAmounts,
} from "@/services/utility/utility-bill.service";
import {
  resolveCustomerForUnit,
  getUnitPreviousReading,
  getUnitPreviousBalance,
} from "@/services/utility/utility-unit.service";
import {
  markUtilityBillSentIfStillSendable,
  sendUtilityBillToTenant,
  UtilityDeliveryRefused,
} from "@/services/utility/utility-bill-reminder.service";

export const billSelect = {
  id: true,
  billNumber: true,
  issueDate: true,
  billingPeriodStart: true,
  billingPeriodEnd: true,
  previousReading: true,
  currentReading: true,
  unitsUsed: true,
  ratePerUnit: true,
  unitLabel: true,
  usageCost: true,
  previousBalance: true,
  totalAmount: true,
  status: true,
  dueDate: true,
  notes: true,
  sentAt: true,
  paidAt: true,
  paidAmount: true,
  paidMethod: true,
  paidReference: true,
  createdAt: true,
  utilityCustomer: {
    select: {
      id: true,
      houseNo: true,
      customerName: true,
      area: true,
      tenantId: true,
    },
  },
  unit: {
    select: {
      id: true,
      unitNumber: true,
      floorNumber: true,
      building: { select: { id: true, name: true } },
    },
  },
  utilityCompany: {
    select: {
      id: true,
      name: true,
      type: true,
      paymentInstructions: true,
    },
  },
} as const;

type UtilityBillListItem = Prisma.UtilityBillGetPayload<{ select: typeof billSelect }>;

type BillCreateInput = {
  unitId: string;
  utilityCustomerId?: string;
  previousReading?: number;
  currentReading?: number;
  fixedAmount?: number;
  previousBalance?: number;
  issueDate?: string;
  dueDate?: string | null;
  billingPeriodStart?: string | null;
  billingPeriodEnd?: string | null;
  notes?: string | null;
};

type CreatedBillResult = {
  bill: UtilityBillListItem;
  tenantId: string | null;
};

async function createBillRecord(
  ctx: UtilityContext,
  data: BillCreateInput,
): Promise<CreatedBillResult> {
  if (ctx.utilityCompany.isOwnCompanyUtility) {
    throw new Error(
      "In-house services are billed from the company admin (Property Management → Rent & charges → Service Bills), not as separate service bills",
    );
  }

  const isWaste = isWasteUtility(ctx.utilityCompany.type);

  if (isWaste) {
    const fixed = data.fixedAmount ?? ctx.utilityCompany.fixedAmount ?? null;
    if (fixed == null || fixed <= 0) {
      throw new Error(
        "Configure a fixed waste amount in Settings before creating bills",
      );
    }
  } else {
    const rate = ctx.utilityCompany.ratePerUnit;
    if (rate == null || rate <= 0) {
      throw new Error("Configure rate per unit in Settings before creating bills");
    }
    if (data.currentReading == null) {
      throw new Error("Current reading is required");
    }
  }

  const { assertUnitBuildingAssigned } = await import(
    "@/services/utility/utility-building.service"
  );
  const unitAllowed = await assertUnitBuildingAssigned(
    ctx.parentCompanyId,
    data.unitId,
    ctx.utilityCompany.assignedBuildingIds,
  );
  if (!unitAllowed) {
    throw new Error("This unit's building is not assigned to your service provider");
  }

  let customer;
  try {
    customer = await resolveCustomerForUnit(
      ctx.utilityCompanyId,
      ctx.parentCompanyId,
      data.unitId,
    );
  } catch (e) {
    throw new Error(e instanceof Error ? e.message : "Invalid unit");
  }

  const previousBalance =
    data.previousBalance ??
    (await getUnitPreviousBalance(ctx.utilityCompanyId, data.unitId, customer.tenantId));

  let billFields: {
    previousReading: number;
    currentReading: number;
    unitsUsed: number;
    ratePerUnit: number;
    usageCost: number;
    previousBalance: number;
    totalAmount: number;
  };

  if (isWaste) {
    const fixed = data.fixedAmount ?? ctx.utilityCompany.fixedAmount!;
    billFields = computeFixedBillAmounts({
      fixedAmount: fixed,
      previousBalance,
    });
  } else {
    const previousReading =
      data.previousReading ??
      (await getUnitPreviousReading(ctx.utilityCompanyId, data.unitId));
    const currentReading = data.currentReading!;
    if (currentReading < previousReading) {
      throw new Error("Current reading cannot be less than previous reading");
    }
    const rate = ctx.utilityCompany.ratePerUnit!;
    const amounts = computeBillAmounts({
      previousReading,
      currentReading,
      ratePerUnit: rate,
      previousBalance,
    });
    billFields = {
      previousReading,
      currentReading,
      unitsUsed: amounts.unitsUsed,
      ratePerUnit: rate,
      usageCost: amounts.usageCost,
      previousBalance: amounts.previousBalance,
      totalAmount: amounts.totalAmount,
    };
  }

  const billNumber = await generateBillNumber(ctx.utilityCompanyId);

  const bill = await prisma.utilityBill.create({
    data: {
      billNumber,
      utilityCompanyId: ctx.utilityCompanyId,
      utilityCustomerId: customer.id,
      unitId: data.unitId,
      parentCompanyId: ctx.parentCompanyId,
      tenantId: customer.tenantId,
      createdById: ctx.userId,
      issueDate: data.issueDate ? new Date(data.issueDate) : new Date(),
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      billingPeriodStart: data.billingPeriodStart
        ? new Date(data.billingPeriodStart)
        : null,
      billingPeriodEnd: data.billingPeriodEnd
        ? new Date(data.billingPeriodEnd)
        : null,
      previousReading: billFields.previousReading,
      currentReading: billFields.currentReading,
      unitsUsed: billFields.unitsUsed,
      ratePerUnit: billFields.ratePerUnit,
      unitLabel: ctx.utilityCompany.unitLabel,
      usageCost: billFields.usageCost,
      previousBalance: billFields.previousBalance,
      totalAmount: billFields.totalAmount,
      status: UtilityBillStatus.DRAFT,
      notes: data.notes ?? null,
    },
    select: billSelect,
  });

  return { bill, tenantId: customer.tenantId };
}

/** GET /api/v1/utility/bills — all assigned companies; optional ?type=ELECTRICITY|WATER|WASTE */
export const listUtilityBills = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const statusRaw = req.query.status
      ? String(req.query.status).toUpperCase()
      : undefined;
    const unpaidStatuses = [UtilityBillStatus.DRAFT, UtilityBillStatus.SENT];
    const statusFilter =
      statusRaw === "UNPAID"
        ? { status: { in: unpaidStatuses } }
        : statusRaw &&
            Object.values(UtilityBillStatus).includes(
              statusRaw as UtilityBillStatus,
            )
          ? { status: statusRaw as UtilityBillStatus }
          : {};
    const customerId = req.query.customerId
      ? String(req.query.customerId)
      : undefined;
    const typeRaw = req.query.type ? String(req.query.type).toUpperCase() : "";
    const typeFilter =
      typeRaw === "ELECTRICITY" || typeRaw === "WATER" || typeRaw === "WASTE"
        ? typeRaw
        : undefined;

    const bills = await prisma.utilityBill.findMany({
      where: {
        utilityCompanyId: { in: ctx.assignedUtilityCompanyIds },
        ...statusFilter,
        ...(customerId ? { utilityCustomerId: customerId } : {}),
        ...(typeFilter ? { utilityCompany: { type: typeFilter } } : {}),
      },
      orderBy: { issueDate: "desc" },
      select: billSelect,
    });

    return res.status(200).json({ success: true, data: bills });
  } catch (error) {
    logger.error("List utility bills error:", error);
    return res.status(500).json({ success: false, error: "Failed to list bills" });
  }
};

/** POST /api/v1/utility/bills */
export const createUtilityBill = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const parsed = utilityBillCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const data = parsed.data;
    let result: CreatedBillResult;
    try {
      result = await createBillRecord(ctx, data);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to create bill";
      const status =
        message.includes("not assigned") || message.includes("Invalid unit")
          ? 403
          : 400;
      return res.status(status).json({ success: false, error: message });
    }

    return res.status(201).json({
      success: true,
      data: result.bill,
      message: "Bill created",
    });
  } catch (error) {
    logger.error("Create utility bill error:", error);
    return res.status(500).json({ success: false, error: "Failed to create bill" });
  }
};

/** POST /api/v1/utility/bills/bulk — one UtilityBill per unit in a single submission */
export const createBulkUtilityBills = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const parsed = utilityBillBulkCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const {
      bills,
      billingPeriodStart,
      billingPeriodEnd,
      dueDate,
    } = parsed.data;

    const unitIds = bills.map((b) => b.unitId);
    if (new Set(unitIds).size !== unitIds.length) {
      return res.status(400).json({
        success: false,
        error: "Duplicate units in bulk submission",
      });
    }

    const created: UtilityBillListItem[] = [];

    for (const line of bills) {
      let result: CreatedBillResult;
      try {
        result = await createBillRecord(ctx, {
          ...line,
          dueDate: line.dueDate ?? dueDate ?? null,
          billingPeriodStart:
            line.billingPeriodStart ?? billingPeriodStart ?? null,
          billingPeriodEnd: line.billingPeriodEnd ?? billingPeriodEnd ?? null,
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : "Failed to create bill";
        const status =
          message.includes("not assigned") || message.includes("Invalid unit")
            ? 403
            : 400;
        return res.status(status).json({
          success: false,
          error: `Unit ${line.unitId}: ${message}`,
        });
      }

      created.push(result.bill);
    }

    return res.status(201).json({
      success: true,
      data: created,
      message: `${created.length} bill${created.length === 1 ? "" : "s"} created`,
    });
  } catch (error) {
    logger.error("Create bulk utility bills error:", error);
    return res.status(500).json({ success: false, error: "Failed to create bills" });
  }
};

/** GET /api/v1/utility/bills/:billId */
export const getUtilityBill = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const bill = await prisma.utilityBill.findFirst({
      where: {
        id: req.params.billId,
        utilityCompanyId: { in: ctx.assignedUtilityCompanyIds },
      },
      select: billSelect,
    });

    if (!bill) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }

    return res.status(200).json({ success: true, data: bill });
  } catch (error) {
    logger.error("Get utility bill error:", error);
    return res.status(500).json({ success: false, error: "Failed to load bill" });
  }
};

/** PUT /api/v1/utility/bills/:billId */
export const updateUtilityBill = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const parsed = utilityBillUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: "Validation failed",
        details: parsed.error.format(),
      });
    }

    const existing = await prisma.utilityBill.findFirst({
      where: {
        id: req.params.billId,
        utilityCompanyId: { in: ctx.assignedUtilityCompanyIds },
      },
      include: {
        utilityCustomer: { select: { tenantId: true } },
        utilityCompany: {
          select: {
            id: true,
            type: true,
            ratePerUnit: true,
            fixedAmount: true,
            unitLabel: true,
          },
        },
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }
    if (existing.status === UtilityBillStatus.CANCELLED) {
      return res.status(400).json({
        success: false,
        error: "Cancelled bills cannot be edited",
      });
    }
    /*
     * A PAID BILL CANNOT BE EDITED EITHER (17 November 2026, from the independent money review).
     *
     * This route accepts `previousReading`, `currentReading`, `fixedAmount` and `previousBalance`, and
     * every one of them recomputes `totalAmount` - while `paidAmount` stays where it was. So marking a
     * bill paid for 120 and then raising its total to 620 left `{ status: PAID, totalAmount: 620,
     * paidAmount: 120 }`: a bill that says paid for less than it asks, which is exactly the state
     * `PARTIAL_PAYMENT_NOT_RECORDABLE` refuses to create one route over. Proved at runtime by the
     * reviewer before this existed.
     *
     * Refusing a part payment at one door while the next door writes the same row is the refusal being
     * decorative. The guide already said the answer: "Paid dib ugama dhigi kartid Unpaid".
     */
    if (existing.status === UtilityBillStatus.PAID) {
      return res.status(409).json({
        success: false,
        code: "PAID_BILL_NOT_EDITABLE",
        error:
          "This bill is paid, so its amounts cannot be changed. Changing a charge after it was paid " +
          "would leave the bill saying paid for a different amount than it asks. Nothing was changed.",
      });
    }

    const data = parsed.data;
    const company = existing.utilityCompany;
    const isWaste = isWasteUtility(company.type);
    const previousBalance = data.previousBalance ?? existing.previousBalance;

    let billFields: {
      previousReading: number;
      currentReading: number;
      unitsUsed: number;
      ratePerUnit: number;
      usageCost: number;
      previousBalance: number;
      totalAmount: number;
    };

    if (isWaste) {
      const fixed =
        data.fixedAmount ?? company.fixedAmount ?? existing.usageCost;
      if (fixed == null || fixed < 0) {
        return res.status(400).json({
          success: false,
          error: "Fixed amount is required for waste bills",
        });
      }
      billFields = computeFixedBillAmounts({
        fixedAmount: fixed,
        previousBalance,
      });
    } else {
      const previousReading = data.previousReading ?? existing.previousReading;
      const currentReading = data.currentReading ?? existing.currentReading;
      if (currentReading < previousReading) {
        return res.status(400).json({
          success: false,
          error: "Current reading cannot be less than previous reading",
        });
      }
      const rate = company.ratePerUnit ?? existing.ratePerUnit;
      const amounts = computeBillAmounts({
        previousReading,
        currentReading,
        ratePerUnit: rate,
        previousBalance,
      });
      billFields = {
        previousReading,
        currentReading,
        unitsUsed: amounts.unitsUsed,
        ratePerUnit: rate,
        usageCost: amounts.usageCost,
        previousBalance: amounts.previousBalance,
        totalAmount: amounts.totalAmount,
      };
    }

    const bill = await prisma.utilityBill.update({
      where: { id: existing.id },
      data: {
        ...(data.issueDate ? { issueDate: new Date(data.issueDate) } : {}),
        ...(data.dueDate !== undefined
          ? { dueDate: data.dueDate ? new Date(data.dueDate) : null }
          : {}),
        ...(data.billingPeriodStart !== undefined
          ? {
              billingPeriodStart: data.billingPeriodStart
                ? new Date(data.billingPeriodStart)
                : null,
            }
          : {}),
        ...(data.billingPeriodEnd !== undefined
          ? {
              billingPeriodEnd: data.billingPeriodEnd
                ? new Date(data.billingPeriodEnd)
                : null,
            }
          : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        previousReading: billFields.previousReading,
        currentReading: billFields.currentReading,
        unitsUsed: billFields.unitsUsed,
        ratePerUnit: billFields.ratePerUnit,
        unitLabel: company.unitLabel,
        usageCost: billFields.usageCost,
        previousBalance: billFields.previousBalance,
        totalAmount: billFields.totalAmount,
      },
      select: billSelect,
    });

    return res.status(200).json({
      success: true,
      data: bill,
      message: "Bill updated",
    });
  } catch (error) {
    logger.error("Update utility bill error:", error);
    return res.status(500).json({ success: false, error: "Failed to update bill" });
  }
};

/*
 * TICKET 96: THE SEND LOST A RACE - SAY TO WHAT. Ticket 90's conditional write (`status IN (DRAFT,
 * SENT)`) refuses when the bill changed after the send checked it. Two writers can do that: the cancel
 * route (CANCELLED) and mark-paid (PAID). Both were answered "This bill was cancelled", which is
 * false for a bill that was just paid - so the refusal is chosen from the status as it is NOW.
 */
function sendRaceLost(status: UtilityBillStatus | undefined, path: "channels" | "portal") {
  if (status === UtilityBillStatus.PAID) {
    return {
      success: false as const,
      code: "BILL_PAID_DURING_SEND",
      error:
        path === "channels"
          ? "This bill was recorded as paid while it was being sent. It stays paid. Any message listed " +
            "as sent below had already gone out."
          : "This bill was recorded as paid a moment ago, so it was not sent. Nothing was changed.",
    };
  }
  return {
    success: false as const,
    code: "BILL_CANCELLED_DURING_SEND",
    error:
      path === "channels"
        ? "This bill was cancelled while it was being sent. It stays cancelled. Any message listed " +
          "as sent below had already gone out."
        : "This bill was cancelled a moment ago, so it was not sent. Nothing was changed.",
  };
}

/** POST /api/v1/utility/bills/:billId/send */
export const sendUtilityBill = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const existing = await prisma.utilityBill.findFirst({
      where: {
        id: req.params.billId,
        utilityCompanyId: { in: ctx.assignedUtilityCompanyIds },
      },
      include: { utilityCustomer: { select: { tenantId: true } } },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }
    if (
      existing.status !== UtilityBillStatus.DRAFT &&
      existing.status !== UtilityBillStatus.SENT
    ) {
      return res.status(400).json({
        success: false,
        error: "Only draft or sent bills can be delivered to the tenant",
      });
    }

    const hasDeliveryBody =
      req.body &&
      typeof req.body === "object" &&
      Array.isArray(req.body.channels) &&
      req.body.channels.length > 0;

    if (hasDeliveryBody) {
      const parsed = utilityBillSendSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: "Validation failed",
          details: parsed.error.format(),
        });
      }

      const { results, statusWritten } = await sendUtilityBillToTenant({
        utilityCompanyId: existing.utilityCompanyId,
        parentCompanyId: existing.parentCompanyId,
        billId: existing.id,
        sentByUserId: ctx.userId,
        channels: parsed.data.channels,
        toPhone: parsed.data.toPhone,
        toEmail: parsed.data.toEmail,
        attachPdf: parsed.data.attachPdf,
        pdf: parsed.data.pdf
          ? {
              base64: parsed.data.pdf.base64,
              filename:
                parsed.data.pdf.filename ||
                `Bill-${existing.billNumber}.pdf`,
            }
          : undefined,
        messages: parsed.data.messages,
      });

      const anySuccess = results.some((r) => r.success);
      if (!anySuccess) {
        return res.status(400).json({
          success: false,
          error: results.map((r) => `${r.channel}: ${r.error}`).join("; "),
          data: { results },
        });
      }

      const bill = await prisma.utilityBill.findUnique({
        where: { id: existing.id },
        select: billSelect,
      });

      // Ticket 90: the bill stopped being sendable while its messages were out. What was sent cannot
      // be recalled, so the results say so; the status was NOT written back to SENT. Ticket 96: it
      // stopped either because it was cancelled or because it was recorded as paid, and the answer
      // names which - a paid bill is not "cancelled".
      if (!statusWritten) {
        return res.status(409).json({
          ...sendRaceLost(bill?.status, "channels"),
          data: { bill, results },
        });
      }

      return res.status(200).json({
        success: true,
        data: { bill, results },
        message:
          existing.status === UtilityBillStatus.SENT
            ? "Bill resent to tenant"
            : "Bill sent to tenant",
      });
    }

    if (existing.status === UtilityBillStatus.SENT) {
      return res.status(400).json({
        success: false,
        error: "Use channel delivery to resend an already-sent bill",
      });
    }

    // Ticket 90: the same conditional write as the channel send - a cancel that landed after the
    // check above makes this match nothing instead of overwriting CANCELLED with SENT.
    const sent = await markUtilityBillSentIfStillSendable(existing.id);
    if (!sent) {
      const now = await prisma.utilityBill.findFirst({ where: { id: existing.id }, select: { status: true } });
      return res.status(409).json(sendRaceLost(now?.status, "portal"));
    }
    const bill = await prisma.utilityBill.findFirst({ where: { id: existing.id }, select: billSelect });

    return res.status(200).json({
      success: true,
      data: bill,
      message: "Bill sent to tenant portal",
    });
  } catch (error) {
    // An attachment that is not a PDF, or a bill that stopped being sendable before its messages: refused, not a fault.
    if (error instanceof UtilityDeliveryRefused) {
      return res.status(error.status).json({ success: false, error: error.message });
    }
    logger.error("Send utility bill error:", error);
    return res.status(500).json({ success: false, error: "Failed to send bill" });
  }
};

/** POST /api/v1/utility/bills/:billId/mark-paid */
export const markUtilityBillPaid = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const existing = await prisma.utilityBill.findFirst({
      where: {
        id: req.params.billId,
        utilityCompanyId: { in: ctx.assignedUtilityCompanyIds },
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }
    if (
      existing.status !== UtilityBillStatus.DRAFT &&
      existing.status !== UtilityBillStatus.SENT
    ) {
      return res.status(400).json({
        success: false,
        error: "Only unpaid bills can be marked paid",
      });
    }

    /*
     * RECORD WHAT WAS RECEIVED (the owner, 17 November 2026, 01:20, and first in the lane at 05:30):
     *
     *   "This one tells a service provider that money was received and writes a status and a timestamp
     *    - no amount, no method, no account, no entry. A system that says money arrived when nothing
     *    was recorded is lying to the person who trusts it most."
     *
     * It wrote exactly `{ status: PAID, paidAt: new Date() }`. It now records the amount, how the money
     * arrived and any reference, and it refuses the two things it cannot represent honestly.
     *
     * THIS IS VERSION (a) OF TWO, taken on the recommendation. There is one amount and no history, so:
     *
     *   an amount OVER the total is refused - recording a number the system knows is wrong is the
     *   same fault in a new place;
     *
     *   an amount UNDER the total is refused rather than marked PAID, because marking a bill paid for
     *   less than it says would replace a silent lie with a documented one. A partial payment needs a
     *   payment history, a running total and a way back - the `UtilityBillPayment` model, measured at
     *   17 hours in docs/briefs/b23/record-payment-measured.md, to be built when a provider asks.
     *
     * The refusal names the shortfall, so a provider who has taken part of the money is told what the
     * system can and cannot hold rather than being left to guess.
     */
    const parsed = utilityBillMarkPaidSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }
    const { amount, method, reference } = parsed.data;
    const total = round2(existing.totalAmount);
    const paid = round2(amount);

    if (paid <= 0) {
      return res.status(400).json({
        success: false,
        code: "AMOUNT_REQUIRED",
        error: "Record the amount that was received. Nothing was changed.",
      });
    }
    if (paid > total) {
      return res.status(400).json({
        success: false,
        code: "AMOUNT_OVER_TOTAL",
        error: `This bill is ${total}; ${paid} is more than that. Nothing was changed.`,
      });
    }
    if (paid < total) {
      return res.status(400).json({
        success: false,
        code: "PARTIAL_PAYMENT_NOT_RECORDABLE",
        error:
          `This bill is ${total} and ${paid} is part of it. A part payment cannot be recorded yet: the bill holds one ` +
          `amount and no history, so marking it paid for ${paid} would say the whole ${total} had arrived. ` +
          `Record it when the remaining ${round2(total - paid)} comes in. Nothing was changed.`,
      });
    }

    /*
     * THE STATUS CHECK GOES IN THE WHERE, NOT ABOVE IT (17 November 2026, from the review).
     *
     * The guard forty lines up reads the bill and then this wrote by id, so two requests could both
     * read SENT, both pass, and both write - the second silently replacing the first receipt on a row
     * whose own schema comment says it holds one amount and no history. Two providers each told
     * "recorded", one record kept, no trace of the other. That is editing a money record in place.
     *
     * `updateMany` with the condition in the `where` is the house pattern, from the very file this
     * area's register points at as the model (bulk-utility-bill.service.ts: `updateMany({ where: { id,
     * isCancelled: false } })`, 409 when nothing matched). The guard above stays, because it answers
     * "already paid" with a clear message; this makes the answer true under a race as well.
     */
    const claimed = await prisma.utilityBill.updateMany({
      where: {
        id: existing.id,
        status: { in: [UtilityBillStatus.DRAFT, UtilityBillStatus.SENT] },
      },
      data: {
        status: UtilityBillStatus.PAID,
        paidAt: new Date(),
        paidAmount: paid,
        paidMethod: method,
        paidReference: reference ?? null,
      },
    });
    if (claimed.count === 0) {
      return res.status(409).json({
        success: false,
        code: "ALREADY_RECORDED",
        error:
          "This bill was recorded as paid by someone else a moment ago. Nothing was changed, and the " +
          "payment already on it was left alone.",
      });
    }

    const bill = await prisma.utilityBill.findFirst({ where: { id: existing.id }, select: billSelect });
    return res.status(200).json({ success: true, data: bill });
  } catch (error) {
    logger.error("Mark utility bill paid error:", error);
    return res.status(500).json({ success: false, error: "Failed to mark bill paid" });
  }
};

const ALREADY_CANCELLED = { success: false as const, error: "Bill is already cancelled" };
const PAID_NOT_CANCELLABLE = {
  success: false as const,
  code: "BILL_ALREADY_PAID",
  error:
    "This bill is paid, so it cannot be cancelled. Nothing was changed. Undoing a paid bill is a refund, " +
    "not a cancel.",
};

/** DELETE /api/v1/utility/bills/:billId */
export const deleteUtilityBill = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await resolveUtilityContext(req, res);
    if (!ctx) return;

    const existing = await prisma.utilityBill.findFirst({
      where: {
        id: req.params.billId,
        utilityCompanyId: { in: ctx.assignedUtilityCompanyIds },
      },
    });
    if (!existing) {
      return res.status(404).json({ success: false, error: "Bill not found" });
    }
    if (existing.status === UtilityBillStatus.CANCELLED) {
      return res.status(400).json(ALREADY_CANCELLED);
    }
    /*
     * A PAID BILL IS NEVER CANCELLABLE (the owner, 6 December 2026, docs repo RUN.md section 4).
     * Cancel succeeds only from DRAFT or SENT. Undoing a paid bill is a refund or a reversal, not a
     * cancel. Until this ticket the route allowed it, and left `{ status: CANCELLED, paidAmount: 120 }`:
     * money recorded as received on a bill that now says it was voided.
     */
    if (existing.status === UtilityBillStatus.PAID) {
      return res.status(409).json(PAID_NOT_CANCELLABLE);
    }

    /*
     * AND THE CHECK IS IN THE WRITE (ticket 96, from ticket 90's writer table). The guard above read
     * the bill and this used to write BY ID, so a mark-paid landing between the two was overwritten:
     * the bill became CANCELLED with the payment still on it. `updateMany` with the status in the
     * `where` is the house pattern (mark-paid, ticket 90's send): Mongo and PostgreSQL apply filter and
     * update to one row atomically, so a bill that is PAID by the time the write arrives matches
     * nothing, and count 0 means "re-read and say why".
     *
     * The where names the STATUS only, never `isVoided`: a legacy bill has no `isVoided` field, and on
     * Prisma-Mongo `isVoided: false`, `{ not: true }` and `NOT: { isVoided: true }` all skip such a
     * document (measured in ticket 90), so any such arm would make every legacy bill uncancellable.
     *
     * `isVoided` travels with the status, and only here: it is what the partial unique index reads,
     * because Mongo cannot express "status is not CANCELLED" in a partialFilterExpression. Setting one
     * without the other would let a cancelled bill keep blocking its own period.
     */
    const claimed = await prisma.utilityBill.updateMany({
      where: {
        id: existing.id,
        status: { in: [UtilityBillStatus.DRAFT, UtilityBillStatus.SENT] },
      },
      data: { status: UtilityBillStatus.CANCELLED, isVoided: true },
    });
    if (claimed.count === 0) {
      const now = await prisma.utilityBill.findFirst({ where: { id: existing.id }, select: { status: true } });
      if (now?.status === UtilityBillStatus.PAID) {
        return res.status(409).json({
          ...PAID_NOT_CANCELLABLE,
          error:
            "This bill was recorded as paid a moment ago, so it cannot be cancelled. Nothing was changed. " +
            "Undoing a paid bill is a refund, not a cancel.",
        });
      }
      if (now?.status === UtilityBillStatus.CANCELLED) {
        return res.status(400).json(ALREADY_CANCELLED);
      }
      if (!now) {
        return res.status(404).json({ success: false, error: "Bill not found" });
      }
      /*
       * THE BILL EXISTS BUT IS NOT DRAFT OR SENT (ticket 96, from the money review). A legacy bill
       * with no `status` field, or `status: null`, is matched by nothing in the conditional write, and
       * the owner's ruling is that cancel succeeds only from DRAFT or SENT. It is not "not found" - it
       * is there - so it gets its own refusal instead of a 404.
       */
      return res.status(409).json({
        success: false,
        code: "BILL_NOT_CANCELLABLE",
        error:
          "This bill is not a draft or an unpaid sent bill, so it cannot be cancelled. Nothing was changed.",
      });
    }

    return res.status(200).json({ success: true, message: "Bill cancelled" });
  } catch (error) {
    logger.error("Delete utility bill error:", error);
    return res.status(500).json({ success: false, error: "Failed to cancel bill" });
  }
};
