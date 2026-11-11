/**
 * The server process's zone never decides a day (round 10 R10-G1; Brief 15 section A).
 *
 * Every calendar day is stored as UTC midnight of the Company's date (R10-G3(a)), and the existing
 * PM arithmetic (date-fns `startOfDay`, `new Date(y, m, d)`, `getMonth()`) works in the process's
 * own zone. Pinning that zone to UTC makes the two the same on every machine: production already
 * ran at UTC, and a developer machine at UTC+3 stops writing 21:00Z "midnights" (round 10 frames
 * (b) and (c)). Node re-reads `process.env.TZ` once it is assigned at runtime.
 *
 * No imports, so the scripts that load `lib/prisma` without path aliases still load it. Imported
 * first by `src/index.ts`, `src/lib/prisma.ts` and `src/utils/business-timezone.ts`.
 */
export function pinProcessZoneToUtc(): void {
  if (process.env.TZ !== "UTC") process.env.TZ = "UTC";
}

pinProcessZoneToUtc();
