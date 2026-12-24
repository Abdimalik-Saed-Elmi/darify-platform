/**
 * The paths NestJS serves for a Company's automation jobs, written ONCE (ADR-060), admin mount only.
 * src/routes/nest/binders/automation.ts puts the admin mount's guards in front of exactly these paths.
 */
export const AUTOMATION_JOBS_ROUTE = "api/v1/admin/automation/jobs";
export const AUTOMATION_RUN_ROUTE = "api/v1/admin/automation/run/:jobName";
