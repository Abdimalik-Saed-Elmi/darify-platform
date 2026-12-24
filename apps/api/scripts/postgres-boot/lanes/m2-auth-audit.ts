/*
 * THE HARNESS LANE `m2-auth-audit` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import type { Express } from "express";

/**
 * ADR-060: the public reservation link is served by NestJS (src/business/pm/reservation). serve-aggregate.ts serves it
 * through the production composition root, so its own limiter is in front of it; the harness gives each read an address of
 * its own, so no run meets it. So are the reads of the audit log, on both mounts (src/platform/audit-log), and
 * the reads of sign-in (src/platform/sign-in). Who asks is read from the harness's headers for each of them, as before.
 */
export const ported = [
  "GET /api/v1/auth/check",
  "GET /api/v1/auth/invitation/:token",
  "GET /api/v1/auth/profile",
  "GET /api/v1/auth/reservation-link/:token",
  "GET /api/v1/admin/audit-logs",
  "GET /api/v1/admin/audit-logs/stats",
  "GET /api/v1/global/audit-logs",
  "GET /api/v1/global/audit-logs/stats",
  "GET /api/v1/global/audit-logs/entity/:entityType/:entityId",
  "GET /api/v1/global/audit-logs/user/:userId",
  "GET /api/v1/global/audit-logs/:id",
] as const;

/** Nothing is left for Express to serve on this lane: every read of it is in `ported`. */
export function mount(_app: Express): void {
  return;
}
