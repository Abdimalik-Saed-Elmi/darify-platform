import { Request, Response } from "express";
import prisma from "@/lib/prisma";
import {
  listPlatformPayments,
  paymentsToCsv,
} from "@/services/platform-payment.service";
import { paymentsListSchema } from "@/validation/global/subscription/SubscriptionValidation";

export const listPayments = async (req: Request, res: Response) => {
  try {
    const parsed = paymentsListSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const result = await listPlatformPayments(parsed.data);
    return res.status(200).json({
      success: true,
      data: result.items,
      pagination: result.pagination,
    });
  } catch (error) {
    console.error("listPayments", error);
    return res.status(500).json({ success: false, error: "Failed to list payments" });
  }
};

export const exportPaymentsCsv = async (req: Request, res: Response) => {
  try {
    const parsed = paymentsListSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.flatten().fieldErrors });
    }

    const result = await listPlatformPayments({
      ...parsed.data,
      page: 1,
      limit: 10000,
    });

    const csv = paymentsToCsv(result.items);
    res.setHeader("Content-Type", "text/csv");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="platform-payments-${new Date().toISOString().slice(0, 10)}.csv"`,
    );
    return res.status(200).send(csv);
  } catch (error) {
    console.error("exportPaymentsCsv", error);
    return res.status(500).json({ success: false, error: "Failed to export payments" });
  }
};

export const getPaymentById = async (req: Request, res: Response) => {
  try {
    const payment = await prisma.platformPayment.findUnique({
      where: { id: req.params.id },
      include: {
        company: { select: { id: true, name: true, email: true } },
        promoCode: true,
        membership: true,
        waafiPayTransaction: true,
      },
    });
    if (!payment) {
      return res.status(404).json({ success: false, error: "Payment not found" });
    }
    return res.status(200).json({ success: true, data: payment });
  } catch (error) {
    console.error("getPaymentById", error);
    return res.status(500).json({ success: false, error: "Failed to fetch payment" });
  }
};
