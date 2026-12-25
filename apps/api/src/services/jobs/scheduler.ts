import cron from 'node-cron';
import logger from '@/utils/logger';
import { JOB_NAMES } from '@/services/jobs/registry';
import { executeJob } from '@/services/jobs/runner';
import { raiseJobFailureAlarm, raiseJobSummaryAlarm } from '@/services/jobs/job-alarm';

let started = false;

/** Jobs that already have a dedicated frequent cron (skip on hourly tick). TEMP — remove with job-demo. */
const FREQUENT_JOBS = new Set(['scheduled-demo-messages']);

/** What AUTOMATION_DISABLED may say to stop the jobs, in any case and with spaces around it. */
const STOPS = new Set(['true', '1', 'yes', 'on']);

/**
 * THE SETTINGS OF THE SCHEDULED JOBS. src/index.ts calls this at every start; the settings decide.
 *
 *   AUTOMATION_ENABLED=true    starts the hourly jobs. Unset, or any other value: nothing is scheduled.
 *   AUTOMATION_DISABLED=true   nothing is scheduled, whatever the others say. 1, yes and on stop them too, in any case.
 *   AUTOMATION_DEMO_JOB=true   with AUTOMATION_ENABLED=true, also starts the every-minute demo job (TEMP, job-demo).
 *
 * A doubtful value never starts a job: the two that start something take exactly `true`, the one that stops is read widely.
 *
 * AUTOMATION_ENABLED MUST BE ON IN EXACTLY ONE API PROCESS. Nothing here holds a lock between processes: two that both
 * run the jobs would send each reminder and create each Invoice twice.
 *
 * The automation routes, where an administrator runs one job for one Company, read none of these.
 */
export function startAutomationScheduler() {
  if (started) return;
  if (STOPS.has((process.env.AUTOMATION_DISABLED ?? '').trim().toLowerCase())) {
    logger.info('Automation scheduler not started: AUTOMATION_DISABLED is set');
    return;
  }
  if (process.env.AUTOMATION_ENABLED !== 'true') {
    logger.info('Automation scheduler not started: AUTOMATION_ENABLED is not true');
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
        // Phase 4: a run that finishes with errors threw nothing and left no durable trace before
        // this. auto-generate-invoices is one of these jobs, and it creates invoices.
        await raiseJobSummaryAlarm(await executeJob(name));
      } catch (e) {
        await raiseJobFailureAlarm(name, e);
      }
    }
  });
  logger.info(`Automation scheduler registered: ${cronExpr} UTC`);

  if (process.env.AUTOMATION_DEMO_JOB !== 'true') return;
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
      await raiseJobSummaryAlarm(await executeJob('scheduled-demo-messages'));
    } catch (e) {
      await raiseJobFailureAlarm('scheduled-demo-messages', e);
    } finally {
      demoJobRunning = false;
    }
  });
  logger.info('TEMP job-demo scheduler registered: every minute (* * * * *) UTC');
}
