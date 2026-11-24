import { runRentDueRemindersJob } from '@/services/jobs/rent-due-reminders.job';
import { runRentOverdueJob } from '@/services/jobs/rent-overdue.job';
import { runOwnerInvoiceOverdueJob } from '@/services/jobs/owner-invoice-overdue.job';
import { runLeaseExpiryRemindersJob } from '@/services/jobs/lease-expiry.job';
import { runLeaseAutoExpireJob } from '@/services/jobs/lease-auto-expire.job';
import { runMaintenanceIdleJob } from '@/services/jobs/maintenance-idle.job';
import { runAutoGenerateInvoicesJob } from '@/services/jobs/auto-invoice.job';
// TEMP — remove later (job-demo)
import { runScheduledDemoMessagesJob } from '@/services/jobs/scheduled-demo-message.job';
import { runMembershipExpiryJob } from '@/services/jobs/membership-expiry.job';
import type { JobRunSummary } from '@/services/jobs/types';

export type JobRunner = (opts?: {
  companyId?: string;
}) => Promise<JobRunSummary>;

export const JOB_RUNNERS: Record<string, JobRunner> = {
  'rent-due-reminders': runRentDueRemindersJob,
  'rent-overdue': runRentOverdueJob,
  'owner-invoice-overdue': runOwnerInvoiceOverdueJob,
  'lease-expiry-reminders': runLeaseExpiryRemindersJob,
  'lease-auto-expire': runLeaseAutoExpireJob,
  'maintenance-idle': runMaintenanceIdleJob,
  'auto-generate-invoices': runAutoGenerateInvoicesJob,
  'membership-expiry': runMembershipExpiryJob,
  // TEMP — remove later (job-demo); also polled every minute in scheduler.ts
  'scheduled-demo-messages': runScheduledDemoMessagesJob,
};

export const JOB_NAMES = Object.keys(JOB_RUNNERS);
