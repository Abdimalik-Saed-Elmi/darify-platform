import prisma from "@/lib/prisma";
import { registerJobFailuresPort } from "@/areas/platform/ports/job-failures";
import { POSTING_FAILURE_OPERATION } from "@/services/books/posting-failure.service";

/**
 * THE BOOKS' ANSWER: the scheduled-job failures they recorded, newest first.
 *
 * The platform dashboard needs them for its Health block and may not read the books (ADR-009), so
 * the books answer platform's question themselves. Books may read platform, which makes this the
 * one direction that crosses no line.
 */
export function registerBooksJobFailuresPort(): void {
  registerJobFailuresPort(async (limit: number) => {
    const rows = await prisma.postingFailure.findMany({
      where: { operation: POSTING_FAILURE_OPERATION.SCHEDULED_JOB },
      orderBy: { createdAt: "desc" },
      take: limit,
      select: { id: true, companyId: true, sourceType: true, sourceId: true, errorName: true, errorMessage: true, createdAt: true },
    });
    return rows.map((f) => ({
      id: f.id,
      companyId: f.companyId ?? null,
      source: `${f.sourceType}:${f.sourceId}`,
      message: `${f.errorName}: ${f.errorMessage}`,
      at: f.createdAt,
    }));
  });
}
