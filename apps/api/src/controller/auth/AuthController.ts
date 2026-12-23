import { Request, Response } from 'express';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import prisma from '../../lib/prisma';
import { JWT_Secret } from '../../lib/config';
import { resolveStaffBuildingIdsForUser } from '@/utils/staff-assignment';
import { resolveCompanyAccessForUser, type CompanyAccessInfo } from '@/utils/company-access';
import { tokenBlacklist } from '../../lib/token-blacklist';
import { logFailedLoginAttempt } from '../../lib/audit-logger';
import { createOTP, validateOTP, markOTPAsUsed } from '../../services/otpService';
import { sendOtpCode } from '../../services/otp-delivery.service';
import { decodeStoredUrl } from '@/lib/sanitize';
import { NOBODY, SIGN_IN_REFUSED, giveBack, isLocked, spendTry } from '@/lib/sign-in-lock';
import { APP_ENROLMENT_PURPOSE } from '../../middlewares/auth';
import { appIsOn, appRequiredFor, useAppCode, useRecoveryCode } from '@/areas/platform/authenticator-app/app-store';
import { appKeyConfigured } from '@/areas/platform/authenticator-app/app-secret-crypto';
import { APP_UNREADABLE, appUnreadable, dropUnreadableApp, refuseUnreadableApp } from '@/areas/platform/authenticator-app/app-unreadable';
import { PASSWORD_MAX } from '@/lib/password-rules';
import { withCacheBust } from '@/utils/cache-bust-url';

// Login validation schema
const loginSchema = z.object({
  email: z.string()
    .email('Invalid email format')
    .trim()
    .toLowerCase(),
  password: z.string()
    .min(1, 'Password is required')
    .max(PASSWORD_MAX, 'Password too long'),
  rememberMe: z.boolean().optional().default(false),
  domain: z.string().optional().default('skyport.so'),
  /** The six-digit code of the login's authenticator app, when it has one. */
  appCode: z.string().trim().regex(/^\d{6}$/, 'The code from the app is 6 digits').optional(),
  /** Instead of the app's code: one of the login's recovery codes. */
  recoveryCode: z.string().trim().min(1).max(40).optional(),
});

/** What a wrong app code or recovery code is answered: as a wrong password, it counts toward the lock. */
export const APP_CODE_REFUSED = 'The code is not right, or it was used already. Wrong codes count toward the lock after 5 wrong tries.';

/**
 * Environment-wide OTP gate (LOGIN_ENV).
 * Per-user 2FA (`user.twoFactorEnabled`) is checked separately and can require OTP
 * even when LOGIN_ENV=development.
 *
 * Rules:
 * - Production: All users require OTP
 * - Test: Only GLOBAL_ADMIN requires OTP
 * - Development: No env-wide OTP
 */
function isEnvOtpRequired(userRole: string): boolean {
  const loginEnv = process.env.LOGIN_ENV || 'development';

  if (loginEnv === 'development') {
    return false;
  }

  if (loginEnv === 'production') {
    return true;
  }

  if (loginEnv === 'test') {
    return userRole === 'GLOBAL_ADMIN';
  }

  return false;
}

/**
 * THE TOKEN THAT MAY ONLY SET UP THE APP (middlewares/auth.ts, APP_ENROLMENT_PURPOSE): given to an administrator with no
 * authenticator app who signs in with the right password. 15 minutes; it carries the login's session version like a
 * sign-in token, so a password change or an app reset ends it too.
 */
export const APP_ENROLMENT_MINUTES = 15;
export function signAppEnrolmentToken(user: { id: string; email: string; role: string; companyId: string | null; sessionVersion?: number | null }): string {
  const jwtSecret = JWT_Secret || process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
  if (!jwtSecret) throw new Error('JWT_SECRET_KEY is not configured - please check your .env file');
  return jwt.sign(
    { id: user.id, email: user.email, role: user.role, companyId: user.companyId || undefined, sv: user.sessionVersion ?? 0, purpose: APP_ENROLMENT_PURPOSE },
    jwtSecret,
    { expiresIn: `${APP_ENROLMENT_MINUTES}m`, issuer: 'skyport-backend', audience: 'skyport-client' },
  );
}

export async function completeLoginResponse(
  res: Response,
  req: Request,
  user: {
    id: string;
    email: string;
    role: string;
    companyId: string | null;
    company?: CompanyAuthData | null;
    password?: string;
    sessionVersion?: number | null;
  },
  rememberMe: boolean,
  buildingIds: string[],
  companyAccess?: CompanyAccessInfo,
  extra?: Record<string, unknown>,
) {
  const tokenPayload: JWTPayload = {
    id: user.id,
    email: user.email,
    role: user.role,
    companyId: user.companyId || undefined,
    sv: user.sessionVersion ?? 0,
  };

  const token = generateToken(tokenPayload, rememberMe);
  const expiresIn = rememberMe ? '30d' : '2h';
  const cookieMaxAge = rememberMe
    ? 30 * 24 * 60 * 60 * 1000
    : (2 * 60 * 60 + 30) * 1000;

  const isSecure = Boolean(
    req.protocol === 'https' ||
      req.get('x-forwarded-proto') === 'https' ||
      req.get('x-forwarded-ssl') === 'on' ||
      (process.env.NEXTAUTH_URL && process.env.NEXTAUTH_URL.startsWith('https://')),
  );

  res.cookie('auth_token', token, {
    httpOnly: true,
    secure: isSecure,
    sameSite: 'lax',
    maxAge: cookieMaxAge,
    path: '/',
  });

  // A sign-in that finishes clears the wrong tries before it (src/lib/sign-in-lock.ts), before it is answered.
  await prisma.user
    .update({
      where: { id: user.id },
      data: { lastLogin: new Date(), failedSignIns: 0, signInLockedUntil: null },
    })
    .catch((err) => {
      console.error('Failed to update lastLogin timestamp:', err);
    });

  return res.status(200).json({
    success: true,
    data: {
      user: { ...formatAuthUser(user), buildingIds },
      token,
      expiresIn,
      permissions: getUserPermissions(user.role),
      companyAccess: companyAccess ?? { readOnly: false },
      ...extra,
    },
    message: 'Login successful',
  });
}

// Define company and branch types
interface CompanyAuthData {
  id: string;
  name: string | null;
  isActive: boolean;
  domain?: string | null;
  logo?: string | null;
  primaryColor?: string | null;
  secondaryColor?: string | null;
  currency?: string | null;
  updatedAt?: Date;
}

/** Company fields included on login / profile responses */
const COMPANY_AUTH_SELECT = {
  id: true,
  name: true,
  isActive: true,
  domain: true,
  logo: true,
  primaryColor: true,
  secondaryColor: true,
  currency: true,
  updatedAt: true,
} as const;

function formatCompanyForClient(company: CompanyAuthData | null) {
  if (!company) return null;
  const logo =
    withCacheBust(decodeStoredUrl(company.logo), company.updatedAt) ??
    undefined;
  return {
    id: company.id,
    companyName: company.name,
    name: company.name,
    isActive: company.isActive,
    domain: company.domain ?? undefined,
    logo,
    logoUrl: logo,
    primaryColor: company.primaryColor ?? undefined,
    secondaryColor: company.secondaryColor ?? undefined,
    /** ISO code; every portal shows money in the Company's own currency. */
    currency: company.currency || "USD",
    updatedAt: company.updatedAt?.toISOString?.() ?? company.updatedAt,
  };
}

function formatAuthUser<
  T extends { password?: string; company?: CompanyAuthData | null; sessionVersion?: number | null; appSecret?: string | null; appEnabledAt?: Date | null; signInLockedUntil?: Date | null }
>(user: T) {
  // Never in an answer: the password's hash, the session version, the app's sealed secret, whether it is on, the lock.
  const { password: _password, sessionVersion: _sessionVersion, appSecret: _appSecret, appEnabledAt: _appEnabledAt, signInLockedUntil: _locked, company, ...rest } = user;
  return {
    ...rest,
    company: formatCompanyForClient(company ?? null),
  };
}

interface BuildingData {
  id: string;
  name: string;
  city: string | null;
  country: string | null;
}

// JWT payload interface
interface JWTPayload {
  id: string;
  email: string;
  role: string;
  companyId?: string;
  /** The login's session version (middlewares/auth.ts refuses a token whose number is not the login's). */
  sv: number;
}

/**
 * Generate JWT token with user data
 */
const generateToken = (payload: JWTPayload, rememberMe: boolean = false): string => {
  // Try both the config import and direct env access as fallback
  const jwtSecret = JWT_Secret || process.env.JWT_SECRET_KEY || process.env.JWT_SECRET;
  if (!jwtSecret) {
    throw new Error('JWT_SECRET_KEY is not configured - please check your .env file');
  }

  // Align with NextAuth session duration (2 hours + 30 seconds buffer)
  const expiresIn = rememberMe ? '30d' : '2h';
  
  return jwt.sign(payload, jwtSecret, { 
    expiresIn,
    issuer: 'skyport-backend',
    audience: 'skyport-client'
  });
};

/** A bcrypt hash of a random value at the cost of a real one (10): compared when there is no password to compare. */
const STAND_IN_HASH = bcrypt.hashSync(crypto.randomBytes(18).toString('base64'), 10);

/**
 * User Login
 * Authenticates user credentials and returns JWT token
 * OPTIMIZED: Uses single query with includes, defers lastLogin update, removes company update
 */
export const login = async (req: Request, res: Response): Promise<Response> => {
  const startTime = Date.now();
  
  try {
    // Validate request body
    const validation = loginSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: validation.error.format(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { email, password, rememberMe, appCode, recoveryCode } = validation.data;

    // OPTIMIZED: Fetch user with company and branch in a single query using include
    // This reduces 3-5 separate queries to just 1 query
    const user = await prisma.user.findUnique({
      where: { email },
      omit: { sessionVersion: false, appSecret: false, appEnabledAt: false },
      include: {
        company: {
          select: COMPANY_AUTH_SELECT,
        },
      }
    });

    /*
     * One try of the login is spent before its password is compared, and a locked login compares none
     * (src/lib/sign-in-lock.ts). An address no login has spends its try on an id no row has and is compared with a
     * stand-in hash of the same cost: an unknown address, a wrong password, a deleted login and a locked one take the
     * same steps and get the same answer.
     */
    const allowed = await spendTry(prisma, user?.id ?? NOBODY);
    const isPasswordValid = await bcrypt.compare(password, allowed && user ? user.password : STAND_IN_HASH);
    if (!user || !allowed || !isPasswordValid || user.isDeleted) {
      const reason = !user ? 'User not found' : !allowed ? 'Login locked' : !isPasswordValid ? 'Invalid password' : 'User deleted';
      await logFailedLoginAttempt(req, email, reason);
      return res.status(401).json({ success: false, error: SIGN_IN_REFUSED, code: 'INVALID_CREDENTIALS' });
    }
    // The password is right. The try is cleared when the sign-in finishes (completeLoginResponse); on every other way
    // out below (a code still to come, a refusal) it is given back, so a right password never counts as a wrong one.
    // A wrong code of the authenticator app keeps it: that try was wrong.
    let finished = false;
    let wrongCode = false;
    // The answer waits for the try to be given back: a request that follows it at once sees the count as it ends up.
    const answer = res.json.bind(res);
    let held: { body: unknown } | null = null;
    res.json = ((body: unknown) => {
      held = { body };
      return res;
    }) as typeof res.json;
    try {

    if (!user.isActive) {
      await logFailedLoginAttempt(req, email, 'User inactive');
      return res.status(403).json({
        success: false,
        error: 'Login access is disabled. Contact your administrator.',
        code: 'LOGIN_DISABLED'
      });
    }

    // Extract company and branch data
    const userCompany = user.company as CompanyAuthData | null;
    // const userBranch = user.branch as BranchData | null;

    // Check if company is active for non-global users
    if (user.role !== 'GLOBAL_ADMIN' as any) {
      if (!userCompany) {
        return res.status(403).json({
          success: false,
          error: 'User is not associated with any company',
          code: 'NO_COMPANY_ASSOCIATION'
        });
      }
    }

    const companyAccess = await resolveCompanyAccessForUser({
      role: user.role as import('@prisma/client').UserRole,
      companyId: user.companyId,
      companyIsActive: userCompany?.isActive,
    });

    /*
     * THE AUTHENTICATOR APP (src/areas/platform/authenticator-app/). A login with the app on gives its six-digit code, or
     * one of its recovery codes, with the password. An administrator with no app yet gets only the token that sets it
     * up (middlewares/auth.ts, APP_ENROLMENT_PURPOSE): no other route takes it. For these logins the app is the second
     * step, in place of a code sent by e-mail or WhatsApp, whatever LOGIN_ENV says.
     */
    /*
     * AN APP THIS SERVER'S KEY CANNOT OPEN (app-unreadable.ts): an administrator's counts as none, so it is taken out,
     * its sessions end, and the step below gives only the token that sets up a new one. Anybody else's is refused until
     * an administrator resets it. An alarm is raised either way.
     */
    if (appUnreadable(user)) {
      if (!appRequiredFor(user.role)) {
        await refuseUnreadableApp(user);
        return res.status(403).json({ success: false, error: APP_UNREADABLE, code: 'APP_UNREADABLE' });
      }
      const now = await dropUnreadableApp(user);
      if (!now) return res.status(401).json({ success: false, error: SIGN_IN_REFUSED, code: 'INVALID_CREDENTIALS' });
      Object.assign(user, now);
    }

    if (appIsOn(user) || appRequiredFor(user.role)) {
      if (!appIsOn(user)) {
        if (!appKeyConfigured()) {
          console.warn(`[Login app] ${email}: an administrator must set up an authenticator app, and SMS_CREDENTIALS_KEY is not set`);
          return res.status(503).json({
            success: false,
            error: 'An administrator must set up an authenticator app, and this server cannot keep one yet: SMS_CREDENTIALS_KEY is not set.',
            code: 'APP_KEY_MISSING',
          });
        }
        return res.status(200).json({
          success: true,
          data: { appEnrolmentRequired: true, email: user.email, enrolmentToken: signAppEnrolmentToken(user), expiresIn: `${APP_ENROLMENT_MINUTES}m` },
          message: 'Administrators sign in with a code from an authenticator app. Set one up to finish signing in.',
        });
      }
      if (!appCode && !recoveryCode) {
        return res.status(200).json({
          success: true,
          data: { appCodeRequired: true, email: user.email },
          message: 'Enter the 6-digit code from your authenticator app, or one of your recovery codes.',
        });
      }
      let recoveryCodesLeft: number | null = null;
      const accepted = appCode
        ? await useAppCode(prisma, user, appCode)
        : (recoveryCodesLeft = await useRecoveryCode(prisma, user.id, recoveryCode!)) !== null;
      if (!accepted) {
        wrongCode = true;
        await logFailedLoginAttempt(req, email, appCode ? 'Wrong app code' : 'Wrong recovery code');
        return res.status(401).json({ success: false, error: APP_CODE_REFUSED, code: appCode ? 'INVALID_APP_CODE' : 'INVALID_RECOVERY_CODE' });
      }
      const buildingIds = await resolveStaffBuildingIdsForUser(user.id);
      finished = true;
      return completeLoginResponse(res, req, user, rememberMe, buildingIds, companyAccess, recoveryCodesLeft === null ? undefined : { recoveryCodesLeft });
    }

    // OTP when LOGIN_ENV requires it OR the user has 2FA enabled
    const requiresOTP =
      isEnvOtpRequired(user.role) || Boolean((user as { twoFactorEnabled?: boolean }).twoFactorEnabled);

    if (!requiresOTP) {
      const buildingIds = await resolveStaffBuildingIdsForUser(user.id);

      if (process.env.LOGIN_ENV === 'development') {
        const duration = Date.now() - startTime;
        console.log(`[Login Performance] ${email}: ${duration}ms (OTP skipped)`);
      }

      finished = true;
      return completeLoginResponse(res, req, user, rememberMe, buildingIds, companyAccess);
    }

    // OTP required — generate and deliver via WhatsApp or Email
    try {
      const { otp, expiresAt } = await createOTP(email, user.id, 'login');

      const delivery = await sendOtpCode({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          phone: user.phone,
          companyId: user.companyId,
          role: user.role,
        },
        otp,
        purpose: 'login',
        requireDelivery: false,
      });

      /*
       * WHEN THE CODE CANNOT BE SENT. A person's own second step (twoFactorEnabled) is never passed without its code,
       * and neither is a code whose send was tried and failed: 503, no token. The one exception is the state the install
       * and the server's start announce (otp-delivery.service.ts, signInCodeProblems): LOGIN_ENV asks for codes and
       * this server has no channel at all for this login, so the rule is not in force yet and the password alone signs in.
       * Never an administrator's: an administrator has passed the authenticator app above, and does not come here.
       */
      const ownSecondStep = Boolean((user as { twoFactorEnabled?: boolean }).twoFactorEnabled);
      if (!delivery.ok && delivery.noChannel && !ownSecondStep) {
        console.warn(`[Login 2FA] ${email}: LOGIN_ENV asks for a code and this server has no channel to send it: ${delivery.error}`);
        const buildingIds = await resolveStaffBuildingIdsForUser(user.id);
        finished = true;
        return completeLoginResponse(res, req, user, rememberMe, buildingIds, companyAccess);
      }
      if (!delivery.ok) {
        console.warn(`[Login 2FA] ${email}: the sign-in code could not be sent: ${delivery.error}`);
        return res.status(503).json({
          success: false,
          error: 'The sign-in code could not be sent. Try again later, or contact your administrator.',
          code: 'OTP_DELIVERY_FAILED',
        });
      }

      if (process.env.LOGIN_ENV === 'development') {
        const duration = Date.now() - startTime;
        console.log(`[Login Performance] ${email}: ${duration}ms (OTP via ${delivery.channel})`);
      }

      const channelLabel = delivery.channel === 'whatsapp' ? 'WhatsApp' : 'email';

      return res.status(200).json({
        success: true,
        data: {
          otpSent: true,
          email,
          channel: delivery.channel,
          maskedDestination: delivery.maskedDestination,
          expiresAt: expiresAt.toISOString(),
        },
        message: `Verification code sent via ${channelLabel}. Enter the code to complete sign-in.`,
      });
    } catch (otpError: any) {
      if (otpError.message && otpError.message.startsWith('OTP_RATE_LIMIT_EXCEEDED:')) {
        const retryAfter = parseInt(otpError.message.split(':')[1]) || 900;
        return res.status(429).json({
          success: false,
          error: 'Too many OTP requests. Please try again later.',
          code: 'OTP_RATE_LIMIT_EXCEEDED',
          retryAfter,
        });
      }

      console.error('OTP generation error:', otpError);
      return res.status(500).json({
        success: false,
        error: 'Failed to generate OTP. Please try again.',
        code: 'OTP_GENERATION_ERROR',
      });
    }

    } finally {
      try {
        if (!finished && !wrongCode) await giveBack(prisma, user.id, allowed);
      } finally {
        res.json = answer;
        const out = held as { body: unknown } | null;
        if (out) answer(out.body);
      }
    }
  } catch (error) {
    console.error('Login error:', error);
    if (res.headersSent) return res;
    
    return res.status(500).json({
      success: false,
      error: 'An error occurred during login. Please try again.',
      code: 'INTERNAL_ERROR'
    });
  }
};

/**
 * Finishes a sign-in that was not finished by `login`: the administrator who signed in with the right password and then
 * set up the authenticator app with the token for that alone (AppController.ts). The same answer as a sign-in.
 */
export async function finishSignIn(req: Request, res: Response, userId: string, extra?: Record<string, unknown>): Promise<Response> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    omit: { sessionVersion: false },
    include: { company: { select: COMPANY_AUTH_SELECT } },
  });
  if (!user || user.isDeleted || !user.isActive) {
    return res.status(403).json({ success: false, error: 'Login access is disabled. Contact your administrator.', code: 'LOGIN_DISABLED' });
  }
  const userCompany = user.company as CompanyAuthData | null;
  if (user.role !== ('GLOBAL_ADMIN' as any) && !userCompany) {
    return res.status(403).json({ success: false, error: 'User is not associated with any company', code: 'NO_COMPANY_ASSOCIATION' });
  }
  const companyAccess = await resolveCompanyAccessForUser({
    role: user.role as import('@prisma/client').UserRole,
    companyId: user.companyId,
    companyIsActive: userCompany?.isActive,
  });
  const buildingIds = await resolveStaffBuildingIdsForUser(user.id);
  return completeLoginResponse(res, req, user, false, buildingIds, companyAccess, extra);
}

/**
 * User Logout
 * Blacklists the current token and clears the auth cookie
 */
export const logout = async (req: Request, res: Response): Promise<Response> => {
  try {
    // Extract token from cookie or header
    let token = req.cookies?.auth_token;
    if (!token) {
      const authHeader = req.header('Authorization');
      token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    }

    // Only a token this app signed, and that has not expired, is kept as signed out: anything else would never pass
    // the sign-in check anyway, and keeping it would let anyone fill the list.
    if (token && JWT_Secret) {
      try {
        const verified = jwt.verify(token, JWT_Secret) as { id?: string };
        tokenBlacklist.revokeOnce(token, verified.id);
      } catch {
        /* not a token of this app: nothing to sign out */
      }
    }

    // Helper to detect if request is secure (HTTPS)
    const isSecure = Boolean(
      req.protocol === 'https' ||
      req.get('x-forwarded-proto') === 'https' ||
      req.get('x-forwarded-ssl') === 'on' ||
      (process.env.NEXTAUTH_URL && process.env.NEXTAUTH_URL.startsWith('https://'))
    );

    // Clear the auth cookie
    res.clearCookie('auth_token', {
      httpOnly: true,
      secure: isSecure, // TRUE for HTTPS, FALSE for HTTP
      sameSite: 'lax', // Changed from strict to lax for better redirect handling
      path: '/'
    });
    
    return res.status(200).json({
      success: true,
      message: 'Logged out successfully',
      code: 'LOGOUT_SUCCESS'
    });

  } catch (error) {
    console.error('Logout error:', error);
    
    return res.status(500).json({
      success: false,
      error: 'An error occurred during logout',
      code: 'INTERNAL_ERROR'
    });
  }
};

/**
 * Get current user profile
 * Returns authenticated user's information
 * OPTIMIZED: Uses single query with includes, removes company update
 */
export const getProfile = async (req: Request, res: Response): Promise<Response> => {
  try {
    // req.user is set by authentication middleware
    const authReq = req as any;
    const userId = authReq.user?.id;

    if (!userId) {
      return res.status(401).json({
        success: false,
        error: 'User not authenticated',
        code: 'NOT_AUTHENTICATED'
      });
    }

    // OPTIMIZED: Fetch user with company and branch in a single query using include
    // This reduces 3 separate queries to just 1 query
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        company: {
          select: COMPANY_AUTH_SELECT,
        },
      }
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    // Remove password from user object
    const buildingIds = await resolveStaffBuildingIdsForUser(user.id);
    const companyAccess = await resolveCompanyAccessForUser({
      role: user.role,
      companyId: user.companyId,
      companyIsActive: user.company?.isActive,
    });

    return res.status(200).json({
      success: true,
      data: {
        user: { ...formatAuthUser(user), buildingIds },
        permissions: getUserPermissions(user.role),
        companyAccess,
      }
    });

  } catch (error) {
    console.error('Get profile error:', error);
    
    return res.status(500).json({
      success: false,
      error: 'Failed to fetch user profile',
      code: 'INTERNAL_ERROR'
    });
  }
};

/**
 * Get user permissions based on role
 */
function getUserPermissions(role: string): string[] {
  // Handle both old and new role formats
  const roleMap: Record<string, string> = {
    globalAdmin: 'GLOBAL_ADMIN',
    admin: 'ADMIN',
    manager: 'MANAGER',
    propertyOwner: 'PROPERTY_OWNER',
  };

  // Normalize role to match schema
  const normalizedRole = roleMap[role] || role;

  const permissions: Record<string, string[]> = {
    GLOBAL_ADMIN: [
      'manage_companies',
      'manage_users',
      'manage_system',
      'view_analytics',
      'manage_integrations'
    ],
    ADMIN: [
      'manage_company_users',
      'manage_branches',
      'manage_property_owners'
    ],
    MANAGER: [
      'manage_branch_users',
      'manage_property_owners',
    ],
    PROPERTY_OWNER: [
      'view_dashboard',
      'manage_properties',
    ],
  };

  return permissions[normalizedRole] || [];
}

/**
 * Refresh Token - Rotate token (blacklist old, issue new)
 * Implements refresh token rotation for better security
 */
export const refreshToken = async (req: Request, res: Response): Promise<Response> => {
  try {
    // Get current user from auth middleware
    const authReq = req as any;
    const user = authReq.user;

    if (!user) {
      return res.status(401).json({
        success: false,
        error: 'User not authenticated',
        code: 'NOT_AUTHENTICATED'
      });
    }

    // Extract old token to blacklist it
    let oldToken = req.cookies?.auth_token;
    if (!oldToken) {
      const authHeader = req.header('Authorization');
      oldToken = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    }

    // The old token is revoked before a new one is signed, in one step: of two refreshes with the same token at the
    // same moment, the first gets the new token and the second is refused.
    if (!oldToken || !tokenBlacklist.revokeOnce(oldToken, user.id)) {
      return res.status(401).json({
        success: false,
        error: 'Token has been revoked. Please login again.',
        code: 'TOKEN_REVOKED',
      });
    }

    // Generate new token with same expiration as NextAuth session
    const tokenPayload: JWTPayload = {
      id: user.id,
      email: user.email,
      role: user.role,
      companyId: user.companyId,
      sv: user.sessionVersion ?? 0,
    };

    const newToken = generateToken(tokenPayload, false); // Default to 2h
    const expiresIn = '2h';
    
    // Calculate cookie expiry time in milliseconds (2h + 30s buffer)
    const cookieMaxAge = (2 * 60 * 60 + 30) * 1000; // 2h 30s

    // Helper to detect if request is secure (HTTPS)
    const isSecure = Boolean(
      req.protocol === 'https' ||
      req.get('x-forwarded-proto') === 'https' ||
      req.get('x-forwarded-ssl') === 'on' ||
      (process.env.NEXTAUTH_URL && process.env.NEXTAUTH_URL.startsWith('https://'))
    );

    // Set the new token as an HTTP-only cookie
    res.cookie('auth_token', newToken, {
      httpOnly: true,
      secure: isSecure, // TRUE for HTTPS, FALSE for HTTP
      sameSite: 'lax',
      maxAge: cookieMaxAge,
      path: '/'
    });

    return res.status(200).json({
      success: true,
      data: {
        token: newToken,
        expiresIn,
        user: {
          id: user.id,
          email: user.email,
          role: user.role,
          companyId: user.companyId,
          buildingIds: user.buildingIds,
        }
      },
      message: 'Token refreshed successfully'
    });

  } catch (error) {
    console.error('Refresh token error:', error);
    
    return res.status(500).json({
      success: false,
      error: 'An error occurred during token refresh',
      code: 'INTERNAL_ERROR'
    });
  }
};

// OTP verification schema
const verifyOTPSchema = z.object({
  email: z.string()
    .email('Invalid email format')
    .trim()
    .toLowerCase(),
  otp: z.string()
    .length(6, 'OTP must be 6 digits')
    .regex(/^\d+$/, 'OTP must contain only numbers'),
  rememberMe: z.boolean().optional().default(false),
  domain: z.string().optional().default('skyport.so')
});

/**
 * Verify OTP and complete login
 * Validates OTP code and completes authentication
 */
export const verifyOTP = async (req: Request, res: Response): Promise<Response> => {
  const startTime = Date.now();
  
  try {
    // Validate request body
    const validation = verifyOTPSchema.safeParse(req.body);
    if (!validation.success) {
      return res.status(400).json({
        success: false,
        error: 'Validation failed',
        details: validation.error.format(),
        code: 'VALIDATION_ERROR'
      });
    }

    const { email, otp, rememberMe } = validation.data;

    // Validate OTP
    const otpValidation = await validateOTP(email, otp, 'login');
    if (!otpValidation.valid) {
      // A wrong code for a code that was sent counts as a wrong try of the login, as a wrong password does.
      if (otpValidation.wrongCode && otpValidation.userId) await spendTry(prisma, otpValidation.userId);
      return res.status(401).json({
        success: false,
        error: otpValidation.error || 'Invalid OTP',
        code: 'INVALID_OTP'
      });
    }

    // Fetch user with company and branch
    const user = await prisma.user.findUnique({
      where: { email },
      omit: { sessionVersion: false, signInLockedUntil: false, appSecret: false, appEnabledAt: false },
      include: {
        company: {
          select: COMPANY_AUTH_SELECT,
        },
      }
    });

    // A login locked since its code was sent (wrong tries elsewhere) does not finish signing in with it.
    if (user && isLocked(user)) {
      return res.status(401).json({ success: false, error: SIGN_IN_REFUSED, code: 'INVALID_CREDENTIALS' });
    }

    if (!user || user.isDeleted) {
      return res.status(404).json({
        success: false,
        error: 'User not found',
        code: 'USER_NOT_FOUND'
      });
    }

    // A login that signs in with its authenticator app (an administrator always) never finishes with a code sent.
    if (appIsOn(user) || appRequiredFor(user.role)) {
      return res.status(401).json({
        success: false,
        error: 'This login signs in with the code from its authenticator app.',
        code: 'APP_CODE_REQUIRED',
      });
    }

    if (!user.isActive) {
      return res.status(403).json({
        success: false,
        error: 'Login access is disabled. Contact your administrator.',
        code: 'LOGIN_DISABLED'
      });
    }

    // Extract company data
    const userCompany = user.company as CompanyAuthData | null;

    // Check if company is active for non-global users
    if (user.role !== 'GLOBAL_ADMIN' as any) {
      if (!userCompany) {
        return res.status(403).json({
          success: false,
          error: 'User is not associated with any company',
          code: 'NO_COMPANY_ASSOCIATION'
        });
      }
    }

    const companyAccess = await resolveCompanyAccessForUser({
      role: user.role as import('@prisma/client').UserRole,
      companyId: user.companyId,
      companyIsActive: userCompany?.isActive,
    });

    // The code was used by validateOTP itself, at the moment it was accepted.
    if (otpValidation.loginOTP) {
      await markOTPAsUsed(otpValidation.loginOTP.id);
    }

    // Generate JWT token
    const tokenPayload: JWTPayload = {
      id: user.id,
      email: user.email,
      role: user.role,
      companyId: user.companyId || undefined,
      sv: user.sessionVersion ?? 0,
    };

    const token = generateToken(tokenPayload, rememberMe);
    const expiresIn = rememberMe ? '30d' : '2h';
    
    // Calculate cookie expiry time in milliseconds
    const cookieMaxAge = rememberMe ? 30 * 24 * 60 * 60 * 1000 : (2 * 60 * 60 + 30) * 1000;

    // Helper to detect if request is secure (HTTPS)
    const isSecure = Boolean(
      req.protocol === 'https' ||
      req.get('x-forwarded-proto') === 'https' ||
      req.get('x-forwarded-ssl') === 'on' ||
      (process.env.NEXTAUTH_URL && process.env.NEXTAUTH_URL.startsWith('https://'))
    );

    // Set the token as an HTTP-only cookie
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: isSecure,
      sameSite: 'lax',
      maxAge: cookieMaxAge,
      path: '/'
    });

    // Update lastLogin, and clear the wrong tries before it (src/lib/sign-in-lock.ts), before it is answered.
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLogin: new Date(), failedSignIns: 0, signInLockedUntil: null }
    }).catch((err) => {
      console.error('Failed to update lastLogin timestamp:', err);
    });

    // Remove sensitive data from response
    const buildingIds = await resolveStaffBuildingIdsForUser(user.id);

    // Performance logging (only in development)
    if (process.env.LOGIN_ENV === 'development') {
      const duration = Date.now() - startTime;
      console.log(`[OTP Verification Performance] ${email}: ${duration}ms`);
    }

    return res.status(200).json({
      success: true,
      data: {
        user: { ...formatAuthUser(user), buildingIds },
        token,
        expiresIn,
        permissions: getUserPermissions(user.role),
        companyAccess,
      },
      message: 'Login successful'
    });

  } catch (error) {
    console.error('OTP verification error:', error);
    
    return res.status(500).json({
      success: false,
      error: 'An error occurred during OTP verification. Please try again.',
      code: 'INTERNAL_ERROR'
    });
  }
};

/**
 * Check Authentication Status
 * Simple endpoint to check if the user is authenticated
 */
export const checkAuth = async (req: Request, res: Response): Promise<Response> => {
  try {
    // The auth middleware will have already verified the token
    // So if we get here and req.user exists, the user is authenticated
    const authReq = req as any;
    
    // Add debugging
    console.log("Auth check request:", {
      hasUser: !!authReq.user,
      hasCookie: !!req.cookies?.auth_token,
      authHeader: req.header('Authorization') ? 'present' : 'absent',
    });
    
    if (authReq.user) {
      // Debug successful auth
      console.log("User authenticated:", authReq.user.email);
      
      return res.status(200).json({
        success: true,
        authenticated: true,
        message: 'User is authenticated',
        userId: authReq.user.id,
        role: authReq.user.role
      });
    }
    
    // Debug failed auth
    console.log("User not authenticated");
    
    return res.status(200).json({
      success: true,
      authenticated: false,
      message: 'User is not authenticated'
    });
  } catch (error) {
    console.error('Auth check error:', error);
    
    return res.status(500).json({
      success: false,
      authenticated: false,
      error: 'An error occurred checking authentication',
      code: 'INTERNAL_ERROR'
    });
  }
};
