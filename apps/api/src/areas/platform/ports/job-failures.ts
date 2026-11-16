/**
 * "WHICH SCHEDULED JOBS FAILED?" - THE PORT, HELD BY PLATFORM.
 *
 * The platform dashboard shows failed scheduled jobs by company (the owner, PLATFORM.md section 6,
 * Health). The record of one is a `PostingFailure`, which is the books', and the areas are strict
 * about who may read it:
 *
 *   billing  -> kernel + platform          so the dashboard may not read books
 *   platform -> kernel + core              so platform may not read books either
 *   books    -> kernel + core + platform   so BOOKS may read platform
 *
 * Which leaves one honest direction: books plugs its own reader in here, at the composition root,
 * and the dashboard asks platform. The same shape as the building count, one step further along.
 *
 * It is NOT optional. An unregistered port throws rather than returning an empty list, because an
 * empty Health block and a mis-wired one must not look the same - his rule of 05:10: "a dashboard
 * that shows a figure it cannot compute teaches people to distrust the ones it can."
 */
export type JobFailure = {
  id: string;
  companyId: string | null;
  source: string;
  message: string;
  at: Date;
};

export type JobFailuresPort = (limit: number) => Promise<JobFailure[]>;

let port: JobFailuresPort | null = null;

/** Called by the composition root (src/routes/books-module-ports.ts). Idempotent. */
export function registerJobFailuresPort(reader: JobFailuresPort): void {
  port = reader;
}

export function clearJobFailuresPort(): void {
  port = null;
}

export async function recentJobFailures(limit = 20): Promise<JobFailure[]> {
  if (!port) {
    throw new Error(
      "No job-failures port is registered. Call registerBooksModulePorts() (src/routes/books-module-ports.ts) before reading the platform dashboard.",
    );
  }
  return port(limit);
}
