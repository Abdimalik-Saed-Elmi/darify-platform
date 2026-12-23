/*
 * THE HARNESS LANE `m2-auth-audit` (scripts/postgres-boot/lane-mounts.ts says what a lane is).
 *
 * #121: each lane is its own file, loaded by lane-mounts.ts ONLY when that lane is served, so a lane
 * imports exactly the routers it mounts. The block below is the lane's `if (lane === ...)` block of
 * lane-mounts.ts at c7af2230, moved VERBATIM - its mounts, their order and their comments are unchanged.
 */
import { Router, type Express } from "express";
import { UserRole } from "@prisma/client";
import { requireWritableCompany } from "@/middlewares/company-access";
import { authorize } from "@/middlewares/auth";
import { checkAuth, getProfile } from "@/controller/auth/AuthController";
import { checkInvitation } from "@/controller/auth/InvitationController";
import globalAuditRoutes from "@/routes/global/auditRoutes";
import adminAuditRoutes from "@/routes/admin/audit/Audit.Routes";

/**
 * ADR-060: the public reservation link is served by NestJS (src/business/pm/reservation). serve-aggregate.ts serves it
 * through the production composition root, so - unlike the reads mounted below - its own limiter is in front of it (60
 * requests in 15 minutes from one address).
 */
export const ported = ["GET /api/v1/auth/reservation-link/:token"] as const;

export function mount(app: Express): void {
  /*
   * M2 lane `m2-auth-audit` (ticket 52): the 11 read routes of auth/check, auth/invitation,
   * auth/profile, auth/reservation-link, global/audit-logs and admin/audit-logs.
   *
   * auth: authRoutes.ts:99, :145, :148 and :153 register four GETs on a router that also holds
   * login, OTP, logout, refresh and the invitation accept - so it is BUILT HERE, as m2-core-manager
   * built the portals: the APPLICATION'S OWN HANDLER FUNCTIONS, by import, at THE APPLICATION'S OWN
   * PATHS. What is harness, declared:
   *   - `authenticate` (profile) and `optionalAuth` (check) are the JWT check, replaced by the
   *     header middleware exactly as `authenticate` is in every lane. So the unauthenticated arm of
   *     checkAuth (no req.user) is UNREACHED through the harness; it reads no database.
   *   - the rate limiters of these reads (authLimiter, profileLimiter) are NOT
   *     mounted. A limiter reads no database and would answer the same on both sides; mounted, it
   *     would make run 2's answers depend on how soon after run 1 it ran (10 per 15 minutes).
   * global: routes/global/index.ts:49 (authenticate: harness), :52 authorize(GLOBAL_ADMIN), then :84
   * auditRoutes.ts IMPORTED WHOLE (its DELETE /:id is mounted too; the comparator issues and
   * enumerates GETs only - the m2-settings precedent).
   * admin: routes/admin/index.ts:100 (authenticate: harness), :101 requireWritableCompany,
   * :104 authorize(ADMIN), then :238 Audit.Routes.ts imported whole (two GETs).
   */
  const auth = Router();
  auth.get("/invitation/:token", checkInvitation);
  // ADR-060: /reservation-link/:token is served by NestJS; see `ported`.
  auth.get("/profile", getProfile);
  auth.get("/check", checkAuth);
  app.use("/api/v1/auth", auth);

  const global = Router();
  global.use(authorize(UserRole.GLOBAL_ADMIN));
  global.use("/audit-logs", globalAuditRoutes);
  app.use("/api/v1/global", global);

  const admin = Router();
  admin.use(requireWritableCompany);
  admin.use(authorize(UserRole.ADMIN));
  admin.use("/audit-logs", adminAuditRoutes);
  app.use("/api/v1/admin", admin);
  return;
}
