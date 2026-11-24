/**
 * THE ALARM A SCHEDULED JOB RAISES (the owner's phase 4, 15 November 2026).
 *
 *   "The scheduled jobs raise no alarm. They now have somewhere to raise it."
 *
 * WHAT IT WAS. The hourly tick caught every failure and wrote one line:
 * `logger.error("Cron job ... failed")`. `auto-generate-invoices` is one of those jobs and it
 * **creates invoices**. Half the companies invoiced, a line in a log file nobody is watching, and
 * no row on any screen — that is "quietly wrong" exactly as the owner means it.
 *
 * TWO WAYS A JOB FAILS, and both are alarmed here:
 *
 *  1. **It throws.** The tick's catch calls `raiseJobFailureAlarm`.
 *  2. **It finishes and hands back errors.** `JobRunSummary.errors` is a list of strings; a run
 *     that could not process four companies returns four of them and throws nothing. That is the
 *     one that would have stayed silent for ever, so `raiseJobSummaryAlarm` reads every summary.
 *
 * WHOSE ALARM IT IS. A job run scoped to one company (the "Run now" button, or a job that is
 * processing one company when it fails) raises **that company's** alarm: a `PostingFailure` row,
 * operation `SCHEDULED_JOB`, which is the store the company's alarm screen reads. The hourly tick
 * runs across **every** company and has no single company of its own: its failure therefore goes
 * to the **platform** alarm (an `AuditLog` row with action `PROCESS_FAULT` and no `companyId`),
 * the store the platform's alarm screen reads. No company is invented for a platform-wide run, and
 * no company is shown another company's failure — ruling B's first rule.
 *
 * RAISING NEVER THROWS. Both functions swallow their own failure after logging it, because a tick
 * that dies while raising an alarm is worse than the alarm it was raising.
 */
import { createAuditLog } from "@/lib/audit-log-writer";
import { PROCESS_FAULT_AUDIT_ACTION, PROCESS_FAULT_AUDIT_ENTITY, redactText } from "@/lib/process-fault";
import { POSTING_FAILURE_OPERATION, raisePostingFailure } from "@/services/books/posting-failure.service";
import type { JobRunSummary } from "@/services/jobs/types";
import logger from "@/utils/logger";

/** Fixed and searchable, like the books' tag and the process's. */
export const JOB_ALARM_TAG = "[SCHEDULED_JOB_FAILED]";

/** The `entityId` of a platform-wide job alarm; the alarm screen shows it as its heading. */
export const JOB_ALARM_KIND = "SCHEDULED_JOB_FAILED";

/** How many of a summary's errors travel into the alarm row. The log line carries them all. */
export const JOB_ALARM_ERRORS_IN_ROW = 5;

export interface JobAlarmOptions {
  /** The company a scoped run belongs to. Absent for the platform-wide tick. */
  companyId?: string | null;
  /** Where a platform alarm row goes. Tests pass their own. */
  writePlatformAlarm?: (row: { entityId: string; description: string; metadata: Record<string, unknown> }) => Promise<unknown>;
  /** Where a company alarm row goes. Tests pass their own. */
  raiseCompanyAlarm?: (input: { companyId: string; sourceId: string; error: unknown }) => Promise<unknown>;
  log?: (message: string) => void;
}

const text = (value: unknown): string => {
  try {
    return typeof value === "string" ? value : String(value);
  } catch {
    return "<unreadable>";
  }
};

const errorLine = (fault: unknown): string => {
  const error = fault as { name?: unknown; message?: unknown } | null;
  if (fault instanceof Error) return `${fault.name || "Error"}: ${fault.message}`;
  if (error && typeof error === "object" && "message" in error) return `${text(error.name) || typeof fault}: ${text(error.message)}`;
  return `${typeof fault}: ${text(fault)}`;
};

const platformRow = async (
  options: JobAlarmOptions,
  description: string,
  metadata: Record<string, unknown>,
): Promise<void> => {
  const write =
    options.writePlatformAlarm ??
    ((row: { entityId: string; description: string; metadata: Record<string, unknown> }) =>
      createAuditLog({
        action: PROCESS_FAULT_AUDIT_ACTION,
        entityType: PROCESS_FAULT_AUDIT_ENTITY,
        entityId: row.entityId,
        description: row.description.slice(0, 2_000),
        metadata: row.metadata,
      }));
  await write({ entityId: JOB_ALARM_KIND, description: redactText(description).slice(0, 2_000), metadata });
};

/**
 * A scheduled job threw. One tagged line, one durable row. Never throws.
 *
 * `companyId` present -> that company's `PostingFailure`. Absent -> the platform alarm.
 */
export async function raiseJobFailureAlarm(job: string, fault: unknown, options: JobAlarmOptions = {}): Promise<void> {
  const log = options.log ?? ((message: string) => logger.error(message));
  const headline = `${JOB_ALARM_TAG} job=${job} scope=${options.companyId ? `company:${options.companyId}` : "platform"} ${errorLine(fault)}`;
  try {
    log(headline);
  } catch {
    // The logger threw. The row below is the durable half and is attempted anyway.
  }
  try {
    if (options.companyId) {
      const raise =
        options.raiseCompanyAlarm ??
        ((input: { companyId: string; sourceId: string; error: unknown }) =>
          raisePostingFailure({
            companyId: input.companyId,
            operation: POSTING_FAILURE_OPERATION.SCHEDULED_JOB,
            sourceType: "SCHEDULED_JOB",
            sourceId: input.sourceId,
            error: input.error,
          }));
      await raise({ companyId: options.companyId, sourceId: job, error: fault });
      return;
    }
    await platformRow(options, headline, { job, kind: "THREW", error: redactText(errorLine(fault)) });
  } catch (alarmError) {
    try {
      log(`${JOB_ALARM_TAG} NOT RECORDED (${errorLine(alarmError)}): ${headline}`);
    } catch {
      // Nothing is left to try. The tick carries on with the next job, which is the point.
    }
  }
}

/**
 * A scheduled job finished and handed back errors. `JobRunSummary.errors` is the quiet one: the
 * run "succeeded", and four companies were not processed. Nothing is raised for an empty list.
 * Never throws.
 */
export async function raiseJobSummaryAlarm(summary: JobRunSummary, options: JobAlarmOptions = {}): Promise<void> {
  if (!summary.errors || summary.errors.length === 0) return;
  const log = options.log ?? ((message: string) => logger.error(message));
  const headline =
    `${JOB_ALARM_TAG} job=${summary.jobName} scope=${options.companyId ? `company:${options.companyId}` : "platform"} ` +
    `finished with ${summary.errors.length} error(s) after ${summary.companiesProcessed} company(ies), ${summary.itemsAffected} item(s): ` +
    summary.errors.join(" | ");
  try {
    log(headline);
  } catch {
    // As above: the row is the durable half.
  }
  try {
    if (options.companyId) {
      const raise =
        options.raiseCompanyAlarm ??
        ((input: { companyId: string; sourceId: string; error: unknown }) =>
          raisePostingFailure({
            companyId: input.companyId,
            operation: POSTING_FAILURE_OPERATION.SCHEDULED_JOB,
            sourceType: "SCHEDULED_JOB",
            sourceId: input.sourceId,
            error: input.error,
          }));
      await raise({
        companyId: options.companyId,
        sourceId: summary.jobName,
        error: new Error(`${summary.errors.length} error(s): ${summary.errors.slice(0, JOB_ALARM_ERRORS_IN_ROW).join(" | ")}`),
      });
      return;
    }
    await platformRow(options, headline, {
      job: summary.jobName,
      kind: "FINISHED_WITH_ERRORS",
      errorCount: summary.errors.length,
      companiesProcessed: summary.companiesProcessed,
      itemsAffected: summary.itemsAffected,
      errors: summary.errors.slice(0, JOB_ALARM_ERRORS_IN_ROW).map((e) => redactText(e)),
    });
  } catch (alarmError) {
    try {
      log(`${JOB_ALARM_TAG} NOT RECORDED (${errorLine(alarmError)}): ${headline}`);
    } catch {
      // Nothing is left to try.
    }
  }
}
