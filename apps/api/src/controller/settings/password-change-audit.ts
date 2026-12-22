import { createAuditLog } from "@/lib/audit-log-writer";
import type { AuthRequest } from "@/middlewares/auth";

/**
 * A login's own password was changed (POST /settings/reset-password, or POST /settings/password/confirm with a code):
 * one audit row, naming the login and how it was done. Neither password, old or new, nor the code is in it.
 */
export function auditOwnPasswordChange(req: AuthRequest, how: "current password" | "one-time code") {
  const user = req.user!;
  return createAuditLog({
    action: "PASSWORD_CHANGE",
    entityType: "USER",
    entityId: user.id,
    description: `Changed own password (${how}); every earlier session ended`,
    ipAddress: req.ip,
    userAgent: req.get("User-Agent"),
    userId: user.id,
    userName: user.name,
    userEmail: user.email,
    userRole: user.role,
    companyId: user.companyId,
    metadata: { method: how === "current password" ? "CURRENT_PASSWORD" : "ONE_TIME_CODE" },
  });
}
