/**
 * TEMP — remove later (job-demo).
 * Polls due ScheduledDemoMessage rows and sends via Resend + WhatsApp Web.
 *
 * Claim-before-send: PENDING → PROCESSING (atomic updateMany) so concurrent
 * cron ticks cannot pick the same row. Finalize to SENT/FAILED once.
 */
import { OutboundMessageChannel, OutboundMessageStatus } from '@prisma/client';
import prisma from '@/lib/prisma';
import { sendOutboundMessage } from '@/services/messaging/outbound-message.service';
import type { JobRunSummary } from '@/services/jobs/types';
import logger from '@/utils/logger';

const RELATED_TYPE = 'ScheduledDemoMessage';
/** Stuck PROCESSING rows older than this may be recovered (never re-send SENT channels). */
const STALE_PROCESSING_MS = 10 * 60 * 1000;
const BATCH_SIZE = 50;

async function channelAlreadySent(
  relatedId: string,
  channel: OutboundMessageChannel,
): Promise<boolean> {
  const existing = await prisma.outboundMessage.findFirst({
    where: {
      relatedType: RELATED_TYPE,
      relatedId,
      channel,
      status: OutboundMessageStatus.SENT,
    },
    select: { id: true },
  });
  return !!existing;
}

/** Atomically claim a PENDING row. Returns false if another worker won. */
async function claimPending(id: string): Promise<boolean> {
  const result = await prisma.scheduledDemoMessage.updateMany({
    where: { id, status: OutboundMessageStatus.PENDING },
    data: {
      status: OutboundMessageStatus.PROCESSING,
      error: null,
    },
  });
  return result.count === 1;
}

/**
 * Re-claim a stale PROCESSING row (worker likely died mid-send).
 * Bumps updatedAt via the update so other ticks won't race the same reclaim.
 */
async function reclaimStaleProcessing(id: string): Promise<boolean> {
  const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);
  const result = await prisma.scheduledDemoMessage.updateMany({
    where: {
      id,
      status: OutboundMessageStatus.PROCESSING,
      updatedAt: { lte: staleBefore },
    },
    data: {
      status: OutboundMessageStatus.PROCESSING,
      error: 'reclaimed after stale PROCESSING',
    },
  });
  return result.count === 1;
}

async function finalizeRow(
  id: string,
  failed: boolean,
  channelErrors: string[],
): Promise<boolean> {
  const result = await prisma.scheduledDemoMessage.updateMany({
    where: {
      id,
      status: OutboundMessageStatus.PROCESSING,
    },
    data: {
      status: failed
        ? OutboundMessageStatus.FAILED
        : OutboundMessageStatus.SENT,
      error: failed ? channelErrors.join('; ') : null,
      sentAt: new Date(),
    },
  });
  return result.count === 1;
}

export async function runScheduledDemoMessagesJob(input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const errors: string[] = [];
  let companiesProcessed = 0;
  let itemsAffected = 0;
  const now = new Date();
  const staleBefore = new Date(Date.now() - STALE_PROCESSING_MS);

  const companyFilter = input?.companyId
    ? { companyId: input.companyId }
    : {};

  const due = await prisma.scheduledDemoMessage.findMany({
    where: {
      scheduledAt: { lte: now },
      OR: [
        { status: OutboundMessageStatus.PENDING },
        {
          status: OutboundMessageStatus.PROCESSING,
          updatedAt: { lte: staleBefore },
        },
      ],
      ...companyFilter,
    },
    orderBy: { scheduledAt: 'asc' },
    take: BATCH_SIZE,
  });

  const companyIds = new Set<string>();

  for (const row of due) {
    companyIds.add(row.companyId);

    // Never touch terminal rows (belt-and-suspenders if query drifts).
    if (
      row.status === OutboundMessageStatus.SENT ||
      row.status === OutboundMessageStatus.FAILED
    ) {
      logger.info(
        `scheduled-demo-message skip ${row.id}: already ${row.status}`,
      );
      continue;
    }

    let claimed = false;
    if (row.status === OutboundMessageStatus.PENDING) {
      claimed = await claimPending(row.id);
      if (!claimed) {
        logger.info(
          `scheduled-demo-message skip ${row.id}: claim lost (already claimed)`,
        );
        continue;
      }
      logger.info(`scheduled-demo-message claimed ${row.id} (PENDING→PROCESSING)`);
    } else if (row.status === OutboundMessageStatus.PROCESSING) {
      claimed = await reclaimStaleProcessing(row.id);
      if (!claimed) {
        logger.info(
          `scheduled-demo-message skip ${row.id}: stale reclaim lost or no longer stale`,
        );
        continue;
      }
      logger.warn(
        `scheduled-demo-message reclaimed stale PROCESSING ${row.id} (will not re-send channels already SENT)`,
      );
    } else {
      continue;
    }

    const channelErrors: string[] = [];

    // Email — skip if this schedule already produced a SENT outbound.
    try {
      if (await channelAlreadySent(row.id, OutboundMessageChannel.EMAIL)) {
        logger.info(
          `scheduled-demo-message ${row.id}: email already SENT — skip`,
        );
      } else {
        const emailResult = await sendOutboundMessage({
          companyId: row.companyId,
          sentById: row.createdById,
          channel: OutboundMessageChannel.EMAIL,
          to: row.emailTo,
          subject: 'Scheduled demo message',
          body: row.message,
          relatedType: RELATED_TYPE,
          relatedId: row.id,
        });
        if (emailResult.status === OutboundMessageStatus.FAILED) {
          channelErrors.push(
            `email: ${emailResult.error || 'send failed'}`,
          );
        }
      }
    } catch (e) {
      channelErrors.push(
        `email: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    // WhatsApp — same skip guard.
    try {
      if (await channelAlreadySent(row.id, OutboundMessageChannel.WHATSAPP)) {
        logger.info(
          `scheduled-demo-message ${row.id}: whatsapp already SENT — skip`,
        );
      } else {
        const waResult = await sendOutboundMessage({
          companyId: row.companyId,
          sentById: row.createdById,
          channel: OutboundMessageChannel.WHATSAPP,
          to: row.whatsappTo,
          body: row.message,
          relatedType: RELATED_TYPE,
          relatedId: row.id,
        });
        if (waResult.status === OutboundMessageStatus.FAILED) {
          channelErrors.push(
            `whatsapp: ${waResult.error || 'send failed'}`,
          );
        }
      }
    } catch (e) {
      channelErrors.push(
        `whatsapp: ${e instanceof Error ? e.message : String(e)}`,
      );
    }

    const failed = channelErrors.length > 0;
    try {
      const finalized = await finalizeRow(row.id, failed, channelErrors);
      if (!finalized) {
        // Already left PROCESSING (another finalize or manual) — do not resend.
        logger.warn(
          `scheduled-demo-message ${row.id}: finalize skipped (not PROCESSING)`,
        );
      } else {
        itemsAffected++;
        logger.info(
          `scheduled-demo-message ${row.id} → ${failed ? 'FAILED' : 'SENT'}`,
        );
      }
      if (failed) {
        errors.push(`demo ${row.id}: ${channelErrors.join('; ')}`);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`demo ${row.id} persist: ${msg}`);
      logger.error('scheduled-demo-message persist failed', e);
      // Best-effort: never leave PROCESSING forever if finalize threw oddly.
      try {
        await prisma.scheduledDemoMessage.updateMany({
          where: { id: row.id, status: OutboundMessageStatus.PROCESSING },
          data: {
            status: OutboundMessageStatus.FAILED,
            error: `persist failed after send attempt: ${msg}`,
            sentAt: new Date(),
          },
        });
      } catch {
        /* ignore */
      }
    }
  }

  companiesProcessed = companyIds.size;

  return {
    jobName: 'scheduled-demo-messages',
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed,
    itemsAffected,
    errors,
  };
}
