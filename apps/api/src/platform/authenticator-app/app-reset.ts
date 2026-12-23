import type { Request } from "express";
import prisma from "@/lib/prisma";
import { createAuditLog } from "@/lib/audit-log-writer";
import { nextSession } from "@/lib/token-blacklist";
import { NO_APP, appIsOn } from "./app-store";

/*
 * A LOST PHONE: ANOTHER LOGIN'S APP RESET BY AN ADMINISTRATOR OF THE SAME SCOPE (the owner, 21 December 2026).
 *
 *   platform staff        a login of the platform's (POST /global/user/reset-app/:id);
 *   a Company's admin     a login of their own Company's (PATCH /admin/users/:userId/reset-app);
 *   a manager             nobody's;
 *   the last platform     on the server only: scripts/install/way-back-in.js --reset-app <e-mail>.
 *   administrator
 *
 * Nobody resets their own: that is switching the app off, which an administrator may not do, and anybody else does with
 * a code of their own (POST /auth/app/off). The reset takes every app field out, ends every session of the login (its
 * session version goes up in the same write) and writes an audit row. The login then signs in with its password alone:
 * an administrator is taken straight to setting up a new app, anybody else signs in without one until they set one up.
 */
export const RESET_OWN_APP = "Your own authenticator app is not reset here. Another administrator resets it, or you switch it off in your settings.";

type Actor = { id?: string; name?: string; email?: string; role?: string };
type Target = { id: string; email: string; companyId: string | null; appEnabledAt?: Date | null; appSecret?: string | null; appPendingSecret?: string | null };

/** Selects what a reset reads of the login it resets. */
export const RESET_TARGET_SELECT = { id: true, email: true, role: true, companyId: true, appEnabledAt: true, appSecret: true, appPendingSecret: true } as const;

export async function resetApp(req: Request & { user?: Actor }, target: Target): Promise<{ id: string; hadApp: boolean }> {
  const hadApp = appIsOn(target);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id: target.id }, data: { ...NO_APP, sessionVersion: await nextSession(tx, target.id) } });
    await createAuditLog(
      {
        action: "UPDATE",
        entityType: "USER",
        entityId: target.id,
        oldData: { appOn: hadApp, appSettingUp: Boolean(target.appPendingSecret) },
        newData: { appOn: false, appSettingUp: false, sessionsEnded: true },
        description: `Reset the authenticator app of ${target.email}`,
        ipAddress: req.ip,
        userAgent: req.get?.("User-Agent"),
        userId: req.user?.id,
        userName: req.user?.name,
        userEmail: req.user?.email,
        userRole: req.user?.role,
        companyId: target.companyId ?? undefined,
        metadata: { hadApp },
      },
      tx,
    );
  });
  return { id: target.id, hadApp };
}
