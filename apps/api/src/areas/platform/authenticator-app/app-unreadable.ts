import prisma from "@/lib/prisma";
import logger from "@/lib/logger";
import { createAuditLog } from "@/lib/audit-log-writer";
import { PROCESS_FAULT_AUDIT_ACTION, PROCESS_FAULT_AUDIT_ENTITY } from "@/lib/process-fault";
import { nextSession } from "@/lib/token-blacklist";
import { appKeyConfigured, openAppSecret } from "./app-secret-crypto";
import { NO_APP, appIsOn } from "./app-store";

/*
 * AN APP WHOSE SECRET THIS SERVER CANNOT OPEN: SMS_CREDENTIALS_KEY was changed after the app was set up (or the row came
 * from a server with another key). None of its codes can be checked again, and none of its recovery codes either.
 *
 *   a login that must use the app   at a sign-in with the right password, the app is taken out, in one write that also
 *                                   ends every session of the login (its session version goes up), and the login gets
 *                                   only the token that sets up a new app, as after a reset. No full session is given
 *                                   until a new app is confirmed.
 *   anybody else                    refused at sign-in (403 APP_UNREADABLE); the app stays as it is until an
 *                                   administrator resets it (app-reset.ts), after which the password signs in.
 *
 * Either way an alarm is raised on the platform's list (an audit row of action PROCESS_FAULT with no Company, as
 * src/lib/process-fault.ts writes) and a tagged log line, so staff know the key changed. Nothing secret is in either.
 */
export const APP_UNREADABLE_TAG = "[APP_SECRET_UNREADABLE]";
export const APP_UNREADABLE_KIND = "APP_SECRET_UNREADABLE";
export const APP_UNREADABLE =
  "Your authenticator app can no longer be checked on this server. Ask an administrator to reset it, then sign in with your password.";

type Login = { id: string; email: string; role: string; companyId: string | null; appEnabledAt?: Date | null; appSecret?: string | null };

/** Whether the login's app is on and its secret does not open under this server's key. */
export const appUnreadable = (user: Login): boolean => appIsOn(user) && appKeyConfigured() && !openAppSecret(user.id, user.appSecret);

/** The alarm. Never throws: a sign-in is answered whether or not the row could be written. */
async function raiseAlarm(user: Login, what: string): Promise<void> {
  const line = `${APP_UNREADABLE_TAG} The authenticator app of ${user.email} (${user.role}) cannot be opened with this server's SMS_CREDENTIALS_KEY: ${what}. If the key was changed on purpose, every app set up before it is in the same state.`;
  try {
    logger.error(line);
  } catch {
    // The row below is the durable half.
  }
  try {
    await createAuditLog({
      action: PROCESS_FAULT_AUDIT_ACTION,
      entityType: PROCESS_FAULT_AUDIT_ENTITY,
      entityId: APP_UNREADABLE_KIND,
      description: line,
      metadata: { userId: user.id, role: user.role, loginCompanyId: user.companyId },
    });
  } catch {
    try {
      logger.error(`${APP_UNREADABLE_TAG} NOT RECORDED: ${line}`);
    } catch {
      // Nothing is left to try.
    }
  }
}

/**
 * Takes out the app of a login that must use one, where it is still the unreadable one, and ends every session of the
 * login in the same write; raises the alarm. Returns what the row holds afterwards for the sign-in to go on with.
 */
export async function dropUnreadableApp(user: Login): Promise<{ sessionVersion: number | null; appEnabledAt: Date | null; appSecret: string | null } | null> {
  const dropped = await prisma.$transaction(async (tx) => {
    const out = await tx.user.updateMany({
      where: { id: user.id, appSecret: user.appSecret },
      // Written out key by key (NO_APP's five fields, each emptied), so the address sweep reads that none is an address.
      data: {
        appSecret: NO_APP.appSecret,
        appPendingSecret: NO_APP.appPendingSecret,
        appEnabledAt: NO_APP.appEnabledAt,
        appLastStep: NO_APP.appLastStep,
        appRecoveryCodes: NO_APP.appRecoveryCodes,
        sessionVersion: await nextSession(tx, user.id),
      },
    });
    if (out.count !== 1) return false;
    await createAuditLog(
      {
        action: "UPDATE",
        entityType: "USER",
        entityId: user.id,
        oldData: { appOn: true },
        newData: { appOn: false, sessionsEnded: true },
        description: `Took out the authenticator app of ${user.email}: this server's SMS_CREDENTIALS_KEY cannot open it`,
        companyId: user.companyId ?? undefined,
        metadata: { reason: APP_UNREADABLE_KIND },
      },
      tx,
    );
    return true;
  });
  await raiseAlarm(user, dropped ? "taken out at sign-in; the login sets up a new app before it is signed in" : "it changed at the same moment; nothing was taken out");
  return prisma.user.findUnique({ where: { id: user.id }, select: { sessionVersion: true, appEnabledAt: true, appSecret: true } });
}

/** Raises the alarm for a login whose app is optional: its sign-in is refused until an administrator resets the app. */
export const refuseUnreadableApp = (user: Login): Promise<void> => raiseAlarm(user, "sign-in refused until an administrator resets the app");
