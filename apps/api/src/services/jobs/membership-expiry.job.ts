import { processExpiredMemberships } from "@/services/membership.service";
import type { JobRunSummary } from "@/services/jobs/types";

export async function runMembershipExpiryJob(_input?: {
  companyId?: string;
}): Promise<JobRunSummary> {
  const startedAt = new Date().toISOString();
  const result = await processExpiredMemberships();

  return {
    jobName: "membership-expiry",
    startedAt,
    finishedAt: new Date().toISOString(),
    companiesProcessed: result.expired,
    itemsAffected: result.expired + result.disabled,
    errors: result.errors,
  };
}
