import { Request as ExpressRequest, Response } from "express";
// ----- brief 9 SW -----
import { hiddenSmsRelatedEntityTypes, optionalFieldNotIn } from "@/platform/access/hidden-traces";
// ----- end brief 9 SW -----
import type { Prisma } from "@prisma/client";
import { SmsMessageSource } from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import { resolveSmsRecipients } from "@/services/sms/sms-recipient-resolve.service";
import { sendSmsLogged } from "@/services/sms/sms-outbound.service";
import { getSmsAnalyticsPayload } from "@/services/sms/sms-analytics.service";
import { managerScopedSmsBatchWhere, managerScopedSmsRecipientWhere, managerScopedSmsWhere } from "@/services/sms/sms-manager-scope";
import { visibleSmsWhere } from "@/services/sms/sms-visible-messages";
import { resolveSmsActorUserId } from "@/services/messaging/sms-actor";
import {
  smsBulkSchema,
  smsMessagesListSchema,
  smsAnalyticsQuerySchema,
  smsRecipientsQuerySchema,
} from "@/validation/admin/sms/SmsBulkValidation";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email?: string;
    role?: string;
    companyId?: string;
    name?: string;
  };
}

const BULK_SEND_DELAY_MS = 140;

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** POST /api/v1/admin/sms/bulk */
export const postSmsBulk = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = smsBulkSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const body = parsed.data;
    const adminId = req.user?.id;
    if (!adminId) {
      return res.status(401).json({ success: false, error: "Unauthorized" });
    }

    if (body.recipientScope === "BUILDING_TENANTS" && body.buildingId) {
      const building = await prisma.building.findFirst({
        where: {
          id: body.buildingId,
          companyId,
          isDeleted: false,
        },
        select: { id: true },
      });
      if (!building) {
        return res.status(400).json({
          success: false,
          error: "Building not found",
        });
      }
    }

    const smsSettings = await prisma.companySmsSettings.findUnique({
      where: { companyId },
    });
    if (!smsSettings) {
      return res.status(400).json({
        success: false,
        error: "Configure Hormuud SMS settings before sending bulk SMS.",
      });
    }

    const recipients = await resolveSmsRecipients({
      companyId,
      scope: body.recipientScope,
      buildingId: body.buildingId ?? null,
      manualNumbers: body.manualNumbers ?? null,
      userIds: body.userIds ?? null,
    });

    if (!recipients.length) {
      return res.status(400).json({
        success: false,
        error: "No recipients with valid phone numbers for this selection.",
      });
    }

    const smsActorId =
      (await resolveSmsActorUserId(companyId, adminId)) ?? adminId;

    const batch = await prisma.smsBatch.create({
      data: {
        companyId,
        createdById: smsActorId,
        messageBody: body.message,
        senderIdSnapshot: smsSettings.senderId,
        recipientScope: body.recipientScope,
        recipientCount: recipients.length,
        buildingId: body.buildingId ?? undefined,
      },
    });

    let succeeded = 0;
    let failed = 0;

    for (let i = 0; i < recipients.length; i++) {
      const r = recipients[i];
      try {
        const result = await sendSmsLogged({
          companyId,
          createdById: smsActorId,
          batchId: batch.id,
          userId: r.userId ?? null,
          toPhoneRaw: r.phoneRaw,
          body: body.message,
          source: SmsMessageSource.BULK,
        });
        if (result.status === "FAILED") failed++;
        else succeeded++;
      } catch (e) {
        logger.warn("bulk sms row failed", {
          error: e instanceof Error ? e.message : String(e),
        });
        failed++;
      }
      if (i < recipients.length - 1) await delay(BULK_SEND_DELAY_MS);
    }

    return res.status(201).json({
      success: true,
      data: {
        batchId: batch.id,
        recipientCount: recipients.length,
        succeeded,
        failed,
      },
    });
  } catch (error) {
    logger.error("postSmsBulk", error);
    return res.status(500).json({
      success: false,
      error: "Bulk SMS failed",
    });
  }
};

/** GET /api/v1/admin/sms/messages */
export const listSmsMessages = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = smsMessagesListSchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { page = 1, limit = 25, status, batchId } = parsed.data;
    const skip = (page - 1) * limit;

    // ----- brief 9 SW ----- a Module the Company may not read leaves no trace in its SMS log
    const hiddenRelated = await hiddenSmsRelatedEntityTypes(companyId);
    // ----- end brief 9 SW -----
    const where: Prisma.SmsMessageWhereInput = {
      companyId,
      ...(status ? { status } : {}),
      ...(batchId ? { batchId } : {}),
      // ----- brief 9 SW -----
      ...(hiddenRelated.length ? { AND: [optionalFieldNotIn<Prisma.SmsMessageWhereInput>("relatedEntityType", hiddenRelated, "SmsMessage")] } : {}),
      // ----- end brief 9 SW -----
    };
    // Round 10 H2: a building manager reads only the messages of their Buildings (service-layer scope).
    if (req.managerScope) {
      const ands = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
      where.AND = [...ands, managerScopedSmsWhere(req.managerScope.buildingIds)];
    }

    const [rows, total] = await Promise.all([
      prisma.smsMessage.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          toPhone: true,
          body: true,
          senderId: true,
          status: true,
          providerMessageId: true,
          failureReason: true,
          sentAt: true,
          deliveredAt: true,
          createdAt: true,
          batchId: true,
          userId: true,
          notificationId: true,
          createdBy: {
            select: { id: true, name: true, email: true },
          },
          user: {
            select: { id: true, name: true, email: true },
          },
        },
      }),
      prisma.smsMessage.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: rows,
      pagination: { page, limit, total },
    });
  } catch (error) {
    logger.error("listSmsMessages", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list SMS messages",
    });
  }
};

/** GET /api/v1/admin/sms/batches */
export const listSmsBatches = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const page = Number(req.query.page) || 1;
    const limit = Math.min(Number(req.query.limit) || 20, 50);
    const skip = (page - 1) * limit;
    // Round 10 H2: a building manager reads only the batches of their Buildings.
    const scoped: Prisma.SmsBatchWhereInput = req.managerScope
      ? managerScopedSmsBatchWhere(companyId, req.managerScope.buildingIds)
      : { companyId };
    // As in the list of messages: those of a Module the Company may not read are left out.
    const where: Prisma.SmsBatchWhereInput = { AND: [scoped, (await visibleSmsWhere(companyId)).batches] };

    const [rows, total] = await Promise.all([
      prisma.smsBatch.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          messageBody: true,
          senderIdSnapshot: true,
          recipientScope: true,
          recipientCount: true,
          buildingId: true,
          createdAt: true,
          createdBy: {
            select: { id: true, name: true },
          },
          building: { select: { id: true, name: true } },
        },
      }),
      prisma.smsBatch.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: rows,
      pagination: { page, limit, total },
    });
  } catch (error) {
    logger.error("listSmsBatches", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list batches",
    });
  }
};

/** GET /api/v1/admin/sms/analytics */
export const getSmsAnalytics = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = smsAnalyticsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const days = parsed.data.days ?? 7;
    // Round 10 H2: a building manager sees the analytics of their Buildings only; the recent batches by the rule of listSmsBatches.
    const ids = req.managerScope?.buildingIds;
    const data = await getSmsAnalyticsPayload(
      companyId,
      days,
      ids ? managerScopedSmsWhere(ids) : {},
      ids ? managerScopedSmsBatchWhere(companyId, ids) : {},
    );

    return res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    logger.error("getSmsAnalytics", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load SMS analytics",
    });
  }
};

/** GET /admin/sms/recipients — company users to pick as manual SMS recipients. */
export const listSmsRecipients = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = smsRecipientsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const { search, limit = 100 } = parsed.data;

    const users = await prisma.user.findMany({
      where: {
        companyId,
        isDeleted: false,
        // Round 10 H2: a building manager sees only Tenants on an active Lease in their Buildings.
        ...(req.managerScope ? managerScopedSmsRecipientWhere(req.managerScope.buildingIds) : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
              ],
            }
          : {}),
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
      },
      orderBy: { name: "asc" },
      take: limit,
    });

    return res.status(200).json({ success: true, data: users });
  } catch (error) {
    logger.error("Error listing SMS recipients:", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list recipients",
    });
  }
};
