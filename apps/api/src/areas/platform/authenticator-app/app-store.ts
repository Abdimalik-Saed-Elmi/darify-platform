import { UserRole } from "@prisma/client";
import { usePostgres } from "@/lib/db-provider";
import { stepOfCode } from "./app-code";
import { openAppSecret, recoveryCodeHash } from "./app-secret-crypto";

/*
 * A LOGIN'S AUTHENTICATOR APP, AS STORED (migration 0012 on PostgreSQL; optional fields on MongoDB):
 *
 *   app_pending_secret   the secret of an app being set up, sealed (app-secret-crypto.ts); it counts for nothing until
 *                        one right code confirms it, and is then moved, in the same statement, to
 *   app_secret           the secret of the app in use, sealed;
 *   app_enabled_at       when it was confirmed: the app is on exactly when this is set;
 *   app_last_step        the 30-second step of the last code accepted: a code is accepted only in a later step, so each
 *                        code works once, and an older code never works after a newer one;
 *   app_recovery_codes   what is stored of the unused recovery codes (their HMAC); a code used is taken out.
 *
 * EVERY USE IS ONE STATEMENT THAT CHECKS AND WRITES TOGETHER: a code's step is written only where the stored step is
 * older (and the secret is still the one the code was checked against), a recovery code is taken out only where it is
 * still in, and an app is confirmed only where it is still the one pending. So of two requests with the same code at the
 * same moment, one is accepted and the other is refused. Raw statements, as sign-in-lock.ts: using a code is not a
 * change to the login, so updatedAt stays as it was; confirming an app is, and writes it.
 */

/** The platform administrator and the Company administrator: they may not sign in without the app (the owner, 21 Dec). */
export const APP_REQUIRED_ROLES: readonly UserRole[] = [UserRole.GLOBAL_ADMIN, UserRole.ADMIN];
export const appRequiredFor = (role: string | null | undefined): boolean => APP_REQUIRED_ROLES.includes(role as UserRole);

/**
 * Whether a change of a login's role ends every session it had: the role it takes, or the one it leaves, is one that
 * must use the app. Its sessions were signed under the other rule, so the next sign-in decides again (a manager made an
 * administrator sets up the app first). Every route that writes a role raises the session version, in the same write,
 * when this is true. `to` undefined: the role is not being written.
 */
export const roleChangeEndsSessions = (from: string | null | undefined, to: string | null | undefined): boolean =>
  to !== undefined && to !== null && to !== from && (appRequiredFor(from) || appRequiredFor(to));

/** The fields a sign-in reads to decide the app's step. Hidden from responses (prisma-client-options.ts). */
export const APP_FIELDS_SHOWN = { appSecret: false, appEnabledAt: false } as const;

type Raw = {
  $queryRawUnsafe?: <T = unknown>(query: string, ...values: unknown[]) => Promise<T>;
  $executeRawUnsafe?: (query: string, ...values: unknown[]) => Promise<number>;
  $runCommandRaw?: (command: Record<string, unknown>) => Promise<unknown>;
};
const UTC = (param: string) => `(${param}::timestamptz AT TIME ZONE 'UTC')`;
const oid = (id: string) => ({ $oid: id });
const modified = (out: unknown) => Number((out as { nModified?: number })?.nModified ?? 0);

/** Whether the login's app is on. */
export const appIsOn = (user: { appEnabledAt?: Date | null; appSecret?: string | null }): boolean => Boolean(user.appEnabledAt && user.appSecret);

/**
 * Accepts a code of the login's app, once: true when it is the code of now or a step either side, and its step is later
 * than the last step accepted. The step is written in the same statement that checks it.
 */
export async function useAppCode(db: unknown, user: { id: string; appSecret?: string | null }, code: string, now = Date.now()): Promise<boolean> {
  const key = openAppSecret(user.id, user.appSecret);
  if (!key || !user.appSecret) return false;
  const step = stepOfCode(key, code, now);
  if (step === null) return false;
  const raw = db as Raw;
  if (usePostgres) {
    const n = await raw.$executeRawUnsafe!(
      `UPDATE "user" SET "app_last_step" = $3
       WHERE "id" = $1 AND "app_secret" = $2 AND "app_enabled_at" IS NOT NULL AND ("app_last_step" IS NULL OR "app_last_step" < $3)`,
      user.id,
      user.appSecret,
      step,
    );
    return n === 1;
  }
  const out = await raw.$runCommandRaw!({
    update: "User",
    updates: [
      {
        q: { _id: oid(user.id), appSecret: user.appSecret, appEnabledAt: { $ne: null }, $or: [{ appLastStep: null }, { appLastStep: { $lt: step } }] },
        u: { $set: { appLastStep: step } },
      },
    ],
  });
  return modified(out) === 1;
}

/** Takes one recovery code out, once: the number left, or null when it is not one of the login's unused codes. */
export async function useRecoveryCode(db: unknown, userId: string, typed: string): Promise<number | null> {
  const hash = recoveryCodeHash(typed);
  const raw = db as Raw;
  if (usePostgres) {
    const rows = await raw.$queryRawUnsafe!<Array<{ left: number }>>(
      `UPDATE "user" SET "app_recovery_codes" = array_remove("app_recovery_codes", $2)
       WHERE "id" = $1 AND "app_enabled_at" IS NOT NULL AND $2 = ANY("app_recovery_codes")
       RETURNING cardinality("app_recovery_codes")::int AS "left"`,
      userId,
      hash,
    );
    return rows.length === 1 ? Number(rows[0].left) : null;
  }
  const out = (await raw.$runCommandRaw!({
    findAndModify: "User",
    query: { _id: oid(userId), appEnabledAt: { $ne: null }, appRecoveryCodes: hash },
    update: { $pull: { appRecoveryCodes: hash } },
    new: true,
    fields: { appRecoveryCodes: 1 },
  })) as { value?: { appRecoveryCodes?: unknown[] } | null };
  return out?.value ? (out.value.appRecoveryCodes ?? []).length : null;
}

/**
 * Confirms the app being set up: the pending secret becomes the login's, with the step of the code that confirmed it and
 * the new recovery codes. Only where that secret is still the one pending and no app is on; false otherwise.
 */
export async function confirmApp(db: unknown, userId: string, pending: string, step: number, recoveryHashes: string[], now = new Date()): Promise<boolean> {
  const raw = db as Raw;
  if (usePostgres) {
    const n = await raw.$executeRawUnsafe!(
      `UPDATE "user" SET "app_secret" = "app_pending_secret", "app_pending_secret" = NULL, "app_enabled_at" = ${UTC("$3")},
         "app_last_step" = $4, "app_recovery_codes" = ARRAY(SELECT jsonb_array_elements_text($5::jsonb)), "updated_at" = ${UTC("$3")}
       WHERE "id" = $1 AND "app_pending_secret" = $2 AND "app_enabled_at" IS NULL`,
      userId,
      pending,
      now.toISOString(),
      step,
      JSON.stringify(recoveryHashes),
    );
    return n === 1;
  }
  const out = await raw.$runCommandRaw!({
    update: "User",
    updates: [
      {
        q: { _id: oid(userId), appPendingSecret: pending, appEnabledAt: null },
        u: {
          $set: {
            appSecret: pending,
            appPendingSecret: null,
            appEnabledAt: { $date: now.toISOString() },
            appLastStep: step,
            appRecoveryCodes: recoveryHashes,
            updatedAt: { $date: now.toISOString() },
          },
        },
      },
    ],
  });
  return modified(out) === 1;
}

/** What a login's row holds when it has no app: every app field empty. */
export const NO_APP = { appSecret: null, appPendingSecret: null, appEnabledAt: null, appLastStep: null, appRecoveryCodes: [] as string[] };
