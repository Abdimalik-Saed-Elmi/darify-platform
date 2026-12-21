import { Response } from 'express';
import { z } from 'zod';
import prisma from '../../lib/prisma';
import { AuthRequest } from '../../middlewares/auth';
import { createAuditLog } from '@/lib/audit-log-writer';
import { SIGN_IN_REFUSED, giveBack, spendTry } from '@/lib/sign-in-lock';
import { base32Encode, newAppSecret, newRecoveryCodes, otpauthUrl, stepOfCode } from '@/areas/platform/authenticator-app/app-code';
import { appKeyConfigured, openAppSecret, recoveryCodeHash, sealAppSecret } from '@/areas/platform/authenticator-app/app-secret-crypto';
import { NO_APP, appIsOn, appRequiredFor, confirmApp, useAppCode, useRecoveryCode } from '@/areas/platform/authenticator-app/app-store';
import { APP_CODE_REFUSED, finishSignIn } from './AuthController';

/*
 * A LOGIN'S OWN AUTHENTICATOR APP (the owner, 21 December 2026): administrators must use one; everybody else may.
 *
 *   GET  /auth/app           whether it is on, whether it must be, how many recovery codes are left
 *   POST /auth/app/start     a new secret, shown once (the QR code and the key to type), pending until confirmed
 *   POST /auth/app/confirm   one right code turns it on, and the ten recovery codes are shown, once
 *   POST /auth/app/off       a code of the app (or a recovery code) switches it off; never an administrator's
 *
 * The first three also take the token an administrator with no app is given at sign-in (middlewares/auth.ts); with
 * it, the confirmation finishes signing in. A wrong code at confirm or off counts toward the lock after wrong passwords
 * (src/lib/sign-in-lock.ts) as a wrong password does. The secret is never answered after start and never logged.
 */
const ISSUER = 'Darify';

const appCodeSchema = z.string().trim().regex(/^\d{6}$/, 'The code from the app is 6 digits');
const confirmSchema = z.object({ code: appCodeSchema });
const offSchema = z
  .object({ code: appCodeSchema.optional(), recoveryCode: z.string().trim().min(1).max(40).optional() })
  .refine((b) => Boolean(b.code) !== Boolean(b.recoveryCode), { message: 'Give the code from the app or a recovery code' });

const APP_SELECT = { id: true, email: true, role: true, companyId: true, isActive: true, appEnabledAt: true, appSecret: true, appPendingSecret: true, appRecoveryCodes: true } as const;
const loginOf = (id: string) => prisma.user.findUnique({ where: { id }, select: APP_SELECT });

const refused = (res: Response, status: number, error: string, code: string) => res.status(status).json({ success: false, error, code });
const keyMissing = (res: Response) =>
  refused(res, 503, 'This server cannot keep an authenticator app yet: SMS_CREDENTIALS_KEY is not set.', 'APP_KEY_MISSING');

function auditApp(req: AuthRequest, user: { id: string; email: string; companyId: string | null }, on: boolean) {
  return createAuditLog({
    action: 'UPDATE',
    entityType: 'USER',
    entityId: user.id,
    oldData: { appOn: !on },
    newData: { appOn: on },
    description: `${on ? 'Turned on' : 'Switched off'} the authenticator app of ${user.email}`,
    ipAddress: req.ip,
    userAgent: req.get('User-Agent'),
    userId: req.user?.id,
    userName: req.user?.name,
    userEmail: req.user?.email,
    userRole: req.user?.role,
    companyId: user.companyId ?? undefined,
  });
}

/** GET /api/v1/auth/app */
export const appStatus = async (req: AuthRequest, res: Response): Promise<Response> => {
  const user = await loginOf(req.user!.id);
  if (!user) return refused(res, 404, 'User not found', 'USER_NOT_FOUND');
  return res.status(200).json({
    success: true,
    data: {
      enabled: appIsOn(user),
      required: appRequiredFor(user.role),
      settingUp: !appIsOn(user) && Boolean(user.appPendingSecret),
      recoveryCodesLeft: appIsOn(user) ? (user.appRecoveryCodes ?? []).length : 0,
    },
  });
};

/** POST /api/v1/auth/app/start */
export const startApp = async (req: AuthRequest, res: Response): Promise<Response> => {
  try {
    const user = await loginOf(req.user!.id);
    if (!user) return refused(res, 404, 'User not found', 'USER_NOT_FOUND');
    if (appIsOn(user)) return refused(res, 409, 'The authenticator app is on already.', 'APP_ALREADY_ON');
    if (!appKeyConfigured()) return keyMissing(res);
    // A new secret each time: one asked for again replaces the one not yet confirmed.
    const secret = newAppSecret();
    await prisma.user.update({ where: { id: user.id }, data: { appPendingSecret: sealAppSecret(user.id, secret) } });
    return res.status(200).json({
      success: true,
      data: { secret: base32Encode(secret), otpauthUrl: otpauthUrl(ISSUER, user.email, secret), issuer: ISSUER, account: user.email },
      message: 'Add the key to your authenticator app, then enter the 6-digit code it shows.',
    });
  } catch (error) {
    console.error('App start error:', error instanceof Error ? error.message : 'unknown');
    return refused(res, 500, 'The authenticator app could not be set up. Please try again.', 'INTERNAL_ERROR');
  }
};

/** POST /api/v1/auth/app/confirm */
export const confirmAppSetup = async (req: AuthRequest, res: Response): Promise<Response> => {
  try {
    const body = confirmSchema.safeParse(req.body);
    if (!body.success) return refused(res, 400, body.error.issues[0]?.message ?? 'Validation failed', 'VALIDATION_ERROR');
    const user = await loginOf(req.user!.id);
    if (!user) return refused(res, 404, 'User not found', 'USER_NOT_FOUND');
    if (appIsOn(user)) return refused(res, 409, 'The authenticator app is on already.', 'APP_ALREADY_ON');
    if (!user.appPendingSecret) return refused(res, 409, 'Start setting up the app first.', 'APP_NOT_STARTED');
    if (!appKeyConfigured()) return keyMissing(res);

    const spent = await spendTry(prisma, user.id);
    if (!spent) return refused(res, 423, SIGN_IN_REFUSED, 'LOGIN_LOCKED');
    const key = openAppSecret(user.id, user.appPendingSecret);
    const step = key && stepOfCode(key, body.data.code, Date.now());
    if (step === null || !key) return refused(res, 401, APP_CODE_REFUSED, 'INVALID_APP_CODE');

    const recoveryCodes = newRecoveryCodes();
    if (!(await confirmApp(prisma, user.id, user.appPendingSecret, step, recoveryCodes.map(recoveryCodeHash)))) {
      await giveBack(prisma, user.id, spent);
      return refused(res, 409, 'The app was set up or changed at the same moment. Look at your settings and try again.', 'APP_CHANGED');
    }
    await auditApp(req, user, true);

    // The administrator who signed in to set the app up is now signed in; the tries are cleared there.
    if (req.appEnrolment) return finishSignIn(req, res, user.id, { recoveryCodes });
    await giveBack(prisma, user.id, spent);
    return res.status(200).json({
      success: true,
      data: { enabled: true, recoveryCodes },
      message: 'The authenticator app is on. Keep the recovery codes somewhere safe: each works once.',
    });
  } catch (error) {
    console.error('App confirm error:', error instanceof Error ? error.message : 'unknown');
    return refused(res, 500, 'The authenticator app could not be set up. Please try again.', 'INTERNAL_ERROR');
  }
};

/** POST /api/v1/auth/app/off */
export const switchAppOff = async (req: AuthRequest, res: Response): Promise<Response> => {
  try {
    const body = offSchema.safeParse(req.body);
    if (!body.success) return refused(res, 400, body.error.issues[0]?.message ?? 'Validation failed', 'VALIDATION_ERROR');
    const user = await loginOf(req.user!.id);
    if (!user) return refused(res, 404, 'User not found', 'USER_NOT_FOUND');
    if (appRequiredFor(user.role)) {
      return refused(res, 403, 'Administrators sign in with an authenticator app, so it cannot be switched off. Another administrator can reset it.', 'APP_REQUIRED');
    }
    if (!appIsOn(user)) return refused(res, 409, 'The authenticator app is not on.', 'APP_NOT_ON');
    if (!appKeyConfigured()) return keyMissing(res);

    const spent = await spendTry(prisma, user.id);
    if (!spent) return refused(res, 423, SIGN_IN_REFUSED, 'LOGIN_LOCKED');
    const accepted = body.data.code
      ? await useAppCode(prisma, user, body.data.code)
      : (await useRecoveryCode(prisma, user.id, body.data.recoveryCode!)) !== null;
    if (!accepted) return refused(res, 401, APP_CODE_REFUSED, body.data.code ? 'INVALID_APP_CODE' : 'INVALID_RECOVERY_CODE');
    await giveBack(prisma, user.id, spent);

    await prisma.user.update({ where: { id: user.id }, data: NO_APP });
    await auditApp(req, user, false);
    return res.status(200).json({ success: true, data: { enabled: false }, message: 'The authenticator app is switched off.' });
  } catch (error) {
    console.error('App off error:', error instanceof Error ? error.message : 'unknown');
    return refused(res, 500, 'The authenticator app could not be switched off. Please try again.', 'INTERNAL_ERROR');
  }
};
