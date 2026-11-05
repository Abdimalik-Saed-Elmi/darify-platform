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

export function listJobStatuses() {
  return JOB_NAMES.map((name) => ({
    name,
    lastRun: lastRuns.get(name) ?? null,
  }));
}
