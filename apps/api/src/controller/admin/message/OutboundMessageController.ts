import { Request as ExpressRequest, Response } from "express";
// ----- brief 9 SW -----
import { hiddenSmsRelatedEntityTypes, optionalFieldNotIn } from "@/areas/platform/access/hidden-traces";
// ----- end brief 9 SW -----
import type { Prisma } from "@prisma/client";
import {
  OutboundMessageChannel,
  OutboundMessageStatus,
} from "@prisma/client";
import prisma from "@/lib/prisma";
import logger from "@/utils/logger";
import { getCompanyIdOrRespond } from "@/utils/company-context";
import {
  outboundMessageIdParamSchema,
  outboundMessageListQuerySchema,
  outboundMessageSendSchema,
} from "@/validation/admin/message/OutboundMessageValidation";
import { sendOutboundMessage } from "@/services/messaging/outbound-message.service";

interface Request extends ExpressRequest {
  user?: {
    id: string;
    email: string;
    role: string;
    companyId?: string;
    name?: string;
  };
}

const messageInclude = {
  include: {
    sentBy: {
      select: { id: true, name: true, email: true },
    },
  },
} satisfies Pick<Prisma.OutboundMessageFindManyArgs, "include">;

/** GET /admin/messages */
export const listOutboundMessages = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = outboundMessageListQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const {
      search,
      channel,
      status,
      from,
      to,
      page = 1,
      limit = 25,
    } = parsed.data;
    const skip = (page - 1) * limit;

    const createdAt: Prisma.DateTimeFilter = {};
    if (from) {
      const d = new Date(from);
      if (!Number.isNaN(d.getTime())) createdAt.gte = d;
    }
    if (to) {
      const d = new Date(to);
      if (!Number.isNaN(d.getTime())) {
        // Inclusive end-of-day when date-only
        if (/^\d{4}-\d{2}-\d{2}$/.test(to)) {
          d.setHours(23, 59, 59, 999);
        }
        createdAt.lte = d;
      }
    }

    // ----- brief 9 SW ----- a Module the Company may not read leaves no trace in its message log
    const hiddenRelated = await hiddenSmsRelatedEntityTypes(companyId);
    // ----- end brief 9 SW -----
    const where: Prisma.OutboundMessageWhereInput = {
      companyId,
      // ----- brief 9 SW -----
      ...(hiddenRelated.length ? { AND: [optionalFieldNotIn<Prisma.OutboundMessageWhereInput>("relatedType", hiddenRelated, "OutboundMessage")] } : {}),
      // ----- end brief 9 SW -----
      ...(channel ? { channel } : {}),
      ...(status ? { status } : {}),
      ...(Object.keys(createdAt).length ? { createdAt } : {}),
      ...(search
        ? {
            OR: [
              { to: { contains: search, mode: "insensitive" } },
              { subject: { contains: search, mode: "insensitive" } },
              { body: { contains: search, mode: "insensitive" } },
              { error: { contains: search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      prisma.outboundMessage.findMany({
        where,
        ...messageInclude,
        orderBy: { createdAt: "desc" },
        skip,
        take: limit,
      }),
      prisma.outboundMessage.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      data: rows,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit) || 1,
      },
    });
  } catch (error) {
    logger.error("listOutboundMessages failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to list messages",
    });
  }
};

/** GET /admin/messages/:id */
export const getOutboundMessage = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = outboundMessageIdParamSchema.safeParse(req.params);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    // ----- brief 9 SW -----
    const hiddenRelated = await hiddenSmsRelatedEntityTypes(companyId);
    // ----- end brief 9 SW -----
    const row = await prisma.outboundMessage.findFirst({
      where: { id: parsed.data.id, companyId, ...(hiddenRelated.length ? { AND: [optionalFieldNotIn<Prisma.OutboundMessageWhereInput>("relatedType", hiddenRelated, "OutboundMessage")] } : {}) },
      ...messageInclude,
    });

    if (!row) {
      return res.status(404).json({
        success: false,
        error: "Message not found",
      });
    }

    return res.status(200).json({ success: true, data: row });
  } catch (error) {
    logger.error("getOutboundMessage failed", error);
    return res.status(500).json({
      success: false,
      error: "Failed to load message",
    });
  }
};

/** POST /admin/messages */
export const sendOutboundMessageHandler = async (
  req: Request,
  res: Response,
) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = outboundMessageSendSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    let to = parsed.data.to;
    let relatedType = parsed.data.relatedType ?? null;
    let relatedId = parsed.data.relatedId ?? null;

    if (parsed.data.tenantId) {
      const tenant = await prisma.tenant.findFirst({
        where: {
          id: parsed.data.tenantId,
          companyId,
          isDeleted: false,
        },
        select: {
          id: true,
          contactEmail: true,
          contactPhone: true,
          user: { select: { email: true, phone: true } },
        },
      });
      if (!tenant) {
        return res.status(400).json({
          success: false,
          error: "Tenant not found",
        });
      }
      relatedType = relatedType || "tenant";
      relatedId = relatedId || tenant.id;

      // Prefer explicit `to`; otherwise prefill from tenant for the channel
      if (!to || to === parsed.data.tenantId) {
        if (parsed.data.channel === OutboundMessageChannel.EMAIL) {
          to = (tenant.contactEmail || tenant.user?.email || "").trim();
        } else {
          to = (tenant.contactPhone || tenant.user?.phone || "").trim();
        }
      }
    }

    if (!to) {
      return res.status(400).json({
        success: false,
        error:
          parsed.data.channel === OutboundMessageChannel.EMAIL
            ? "Recipient email is required"
            : "Recipient phone is required",
      });
    }

    const result = await sendOutboundMessage({
      companyId,
      sentById: req.user?.id,
      channel: parsed.data.channel,
      to,
      subject: parsed.data.subject,
      body: parsed.data.body,
      relatedType,
      relatedId,
    });

    const withSender = await prisma.outboundMessage.findFirst({
      where: { id: result.id, companyId },
      ...messageInclude,
    });

    if (result.status === OutboundMessageStatus.FAILED) {
      return res.status(400).json({
        success: false,
        error: result.error || "Failed to send message",
        data: withSender ?? result,
      });
    }

    return res.status(201).json({
      success: true,
      data: withSender ?? result,
      message: "Message sent",
    });
  } catch (error) {
    logger.error("sendOutboundMessageHandler failed", error);
    const msg =
      error instanceof Error ? error.message : "Failed to send message";
    return res.status(500).json({ success: false, error: msg });
  }
};
