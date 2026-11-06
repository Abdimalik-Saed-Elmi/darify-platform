import { JOB_NAMES, JOB_RUNNERS } from '@/services/jobs/registry';
import type { JobRunSummary } from '@/services/jobs/types';

const lastRuns = new Map<string, JobRunSummary>();

export async function executeJob(
  name: string,
  opts?: { companyId?: string },
): Promise<JobRunSummary> {
  const fn = JOB_RUNNERS[name];
  if (!fn) {
    throw new Error(`Unknown job: ${name}`);
  }
  const summary = await fn(opts);
  lastRuns.set(name, summary);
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

export function listJobStatuses() {
  return JOB_NAMES.map((name) => ({
    name,
    lastRun: lastRuns.get(name) ?? null,
  }));
}
