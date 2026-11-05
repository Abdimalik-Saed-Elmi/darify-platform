import cron from 'node-cron';
import logger from '@/utils/logger';
import { JOB_NAMES } from '@/services/jobs/registry';
import { executeJob } from '@/services/jobs/runner';

let started = false;

/** Jobs that already have a dedicated frequent cron (skip on hourly tick). TEMP — remove with job-demo. */
const FREQUENT_JOBS = new Set(['scheduled-demo-messages']);

export function startAutomationScheduler() {
  if (started) return;
  if (process.env.AUTOMATION_DISABLED === 'true') {
    logger.info('Automation scheduler disabled (AUTOMATION_DISABLED=true)');
    return;
  }
  started = true;
  // Hourly so per-company autoInvoiceHour settings can match local clock time.
  const cronExpr = process.env.AUTOMATION_CRON || '0 * * * *';
  cron.schedule(cronExpr, async () => {
    const hourlyJobs = JOB_NAMES.filter((n) => !FREQUENT_JOBS.has(n));
    logger.info(`Automation cron tick (${cronExpr}): running ${hourlyJobs.length} jobs`);
    for (const name of hourlyJobs) {
      try {
        await executeJob(name);
      } catch (e) {
        logger.error(`Cron job ${name} failed`, e);
      }
    }
  });
  logger.info(`Automation scheduler registered: ${cronExpr} UTC`);

  // TEMP — remove later (job-demo): poll due ScheduledDemoMessage every minute.
  // In-process overlap guard: node-cron does not wait for the previous tick.
  let demoJobRunning = false;
  cron.schedule('* * * * *', async () => {
    if (demoJobRunning) {
      logger.warn(
        'Cron job scheduled-demo-messages skipped: previous tick still running',
      );
      return;
    }
    demoJobRunning = true;
    try {
      await executeJob('scheduled-demo-messages');
    } catch (e) {
      logger.error('Cron job scheduled-demo-messages failed', e);
    } finally {
      demoJobRunning = false;
    }
  });
  logger.info('TEMP job-demo scheduler registered: every minute (* * * * *) UTC');
}
