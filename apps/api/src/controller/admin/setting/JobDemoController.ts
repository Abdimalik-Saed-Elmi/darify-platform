/**
 * TEMP — remove later (job-demo).
 * Admin API to schedule demo email+WhatsApp background sends.
 */
import { Request, Response } from 'express';
import { OutboundMessageStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { getCompanyIdOrRespond } from '@/utils/company-context';
import {
  listDemoMessagesQuerySchema,
  scheduleDemoMessageSchema,
} from '@/validation/admin/setting/JobDemoValidation';
import logger from '@/utils/logger';

function serializeDemo(row: {
  id: string;
  companyId: string;
  scheduledAt: Date;
  message: string;
  emailTo: string;
  whatsappTo: string;
  status: OutboundMessageStatus;
  error: string | null;
  createdById: string | null;
  createdAt: Date;
  sentAt: Date | null;
}) {
  return {
    id: row.id,
    companyId: row.companyId,
    scheduledAt: row.scheduledAt.toISOString(),
    message: row.message,
    emailTo: row.emailTo,
    whatsappTo: row.whatsappTo,
    status: row.status,
    error: row.error,
    createdById: row.createdById,
    createdAt: row.createdAt.toISOString(),
    sentAt: row.sentAt?.toISOString() ?? null,
  };
}

/** GET /api/v1/admin/settings/job-demo */
export const listJobDemo = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = listDemoMessagesQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const limit = parsed.data.limit ?? 30;
    const userId = (req as { user?: { id?: string } }).user?.id;

    const [rows, user] = await Promise.all([
      prisma.scheduledDemoMessage.findMany({
        where: { companyId },
        orderBy: { createdAt: 'desc' },
        take: limit,
      }),
      userId
        ? prisma.user.findFirst({
            where: { id: userId, isDeleted: false },
            select: { email: true, phone: true, name: true },
          })
        : Promise.resolve(null),
    ]);

    return res.status(200).json({
      success: true,
      data: {
        temporary: true,
        notice:
          'TEMPORARY / DEMO — schedules a background job that sends Email + WhatsApp at the chosen time. Polls every minute.',
        pollInterval: 'every minute (* * * * *)',
        defaults: {
          emailTo: user?.email ?? '',
          whatsappTo: user?.phone ?? '',
          hint: 'Defaults use your logged-in user email/phone. Override as needed. Email uses company Resend; WhatsApp requires a connected WA Web session.',
        },
        jobs: rows.map(serializeDemo),
      },
    });
  } catch (error) {
    logger.error('listJobDemo failed', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to list demo jobs',
    });
  }
};

/** POST /api/v1/admin/settings/job-demo */
export const scheduleJobDemo = async (req: Request, res: Response) => {
  try {
    const companyId = getCompanyIdOrRespond(req, res);
    if (!companyId) return;

    const parsed = scheduleDemoMessageSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.flatten().fieldErrors,
      });
    }

    const scheduledAt = new Date(parsed.data.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      return res.status(400).json({
        success: false,
        error: 'Invalid scheduledAt datetime',
      });
    }

    const userId = (req as { user?: { id?: string } }).user?.id ?? null;

    const row = await prisma.scheduledDemoMessage.create({
      data: {
        companyId,
        scheduledAt,
        message: parsed.data.message,
        emailTo: parsed.data.emailTo,
        whatsappTo: parsed.data.whatsappTo,
        status: OutboundMessageStatus.PENDING,
        createdById: userId,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Demo send scheduled. The background job will deliver it when due (checks every minute).',
      data: serializeDemo(row),
    });
  } catch (error) {
    logger.error('scheduleJobDemo failed', error);
    return res.status(500).json({
      success: false,
      error: 'Failed to schedule demo message',
    });
  }
};
