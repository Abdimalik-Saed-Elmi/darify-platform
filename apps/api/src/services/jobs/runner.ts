import { JOB_NAMES, JOB_RUNNERS } from '@/services/jobs/registry';
import type { JobRunSummary } from '@/services/jobs/types';

/**
 * Last run per Company and job. A run without a companyId (the scheduler,
 * across all Companies) is kept under PLATFORM_RUNS and never listed for a
 * Company: its counts are platform-wide and its errors name other Companies.
 */
const PLATFORM_RUNS = '*';
const lastRuns = new Map<string, JobRunSummary>();
const runKey = (scope: string, name: string) => `${scope}\u0000${name}`;

export async function executeJob(
  name: string,
  opts?: { companyId?: string },
): Promise<JobRunSummary> {
  const fn = JOB_RUNNERS[name];
  if (!fn) {
    throw new Error(`Unknown job: ${name}`);
  }
  const summary = await fn(opts);
  lastRuns.set(runKey(opts?.companyId || PLATFORM_RUNS, name), summary);
  return summary;
}

/**
 * Manual "Run now" for one Company. Jobs treat a set companyId as a manual run
 * and skip their day/hour gates, so the companyId must be the caller's own
 * (from the authenticated user, never the request). An empty one would run
 * every Company, so it is refused.
 */
export async function runJobNowForCompany(
  name: string,
  companyId: string,
): Promise<JobRunSummary> {
  if (!companyId) {
    throw new Error('companyId is required for a company-scoped job run');
  }
  return executeJob(name, { companyId });
}

/** Last Run now of each job for one Company (never another Company's or the scheduler's). */
export function listJobStatuses(companyId: string) {
  return JOB_NAMES.map((name) => ({
    name,
    lastRun: (companyId && lastRuns.get(runKey(companyId, name))) || null,
  }));
}
