import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';
import { UserRole } from '@prisma/client';
import prisma from '../lib/prisma';
import { JWT_Secret } from '../lib/config';
import { checkTokenBlacklist, sessionVersionOf } from '../lib/token-blacklist';
import { resolveStaffBuildingIdsForUser } from '@/utils/staff-assignment';
import { resolveCompanyAccessForUser, type CompanyAccessInfo } from '@/utils/company-access';

// Extend Request interface to include user
export interface AuthRequest extends Request {
  user?: {
    id: string;
    email: string;
    role: UserRole;
    companyId?: string;
    /** Managers / operational staff: assigned buildings from StaffAssignment. */
    buildingIds?: string[];
    name: string;
    /** The login's session version, which a token signed for it now carries. */
    sessionVersion?: number;
  };
  companyAccess?: CompanyAccessInfo;
  managerScope?: { companyId: string; buildingIds: string[] };
  /** Set when the request was signed in with the token that may only set up the authenticator app. */
  appEnrolment?: boolean;
}

/**
 * THE TOKEN THAT MAY ONLY SET UP THE APP. An administrator with no authenticator app who signs in with the right password
 * is given a token whose `purpose` is APP_ENROLMENT_PURPOSE (AuthController.ts). Every route behind `authenticate`, and
 * `optionalAuth`, refuses a token with any purpose; only the app's own routes (authenticateForAppEnrolment) take it.
 */
export const APP_ENROLMENT_PURPOSE = "app-enrolment";
export const APP_ENROLMENT_ONLY = {
  status: 401,
  error: "This sign-in can only set up the authenticator app. Set it up, then sign in again.",
  code: "APP_ENROLMENT_ONLY",
} as const;

// JWT payload interface (legacy buildingId/branchId ignored — hydrated from DB)
interface JWTPayload {
  id: string;
  email: string;
  role: UserRole;
  companyId?: string;
  buildingId?: string;
  branchId?: string;
  /** The login's session version when the token was signed (absent on older tokens: 0). */
  sv?: number;
  /** A token signed for one purpose only (APP_ENROLMENT_PURPOSE); a sign-in token has none. */
  purpose?: string;
  iat: number;
  exp: number;
}

type TokenCheckFailure = { status: number; error: string; code: string };

/**
 * The token checks shared by authenticate and optionalAuth: not revoked
 * (blacklist), a valid JWT (jwt.verify throws JsonWebTokenError /
 * TokenExpiredError for the caller to handle), and the user still exists,
 * isn't deleted and is active. Caller must have checked JWT_Secret is set.
 */
async function verifyTokenAndLoadActiveUser(token: string) {
  // Check if token is blacklisted
  const isBlacklisted = await checkTokenBlacklist(token);
  if (isBlacklisted) {
    const failure: TokenCheckFailure = {
      status: 401,
      error: 'Token has been revoked. Please login again.',
      code: 'TOKEN_REVOKED',
    };
    return { failure };
  }

  // Verify JWT token
  const decoded = jwt.verify(token, JWT_Secret as string) as JWTPayload;

  // Fetch user from database to ensure user still exists and is active
  const user = await prisma.user.findUnique({
    where: { id: decoded.id },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      companyId: true,
      isActive: true,
      isDeleted: true,
      sessionVersion: true,
      company: {
        select: {
          id: true,
          isActive: true,
          name: true
        }
      }
    }
  });

  if (!user || user.isDeleted) {
    const failure: TokenCheckFailure = {
      status: 401,
      error: 'Invalid token. User not found.',
      code: 'USER_NOT_FOUND',
    };
    return { failure };
  }

  // A password set or changed since the token was signed ends it: every session of the login, on every device.
  if (sessionVersionOf(decoded) !== (user.sessionVersion ?? 0)) {
    const failure: TokenCheckFailure = {
      status: 401,
      error: 'Token has been revoked. Please login again.',
      code: 'TOKEN_REVOKED',
    };
    return { failure };
  }

  if (!user.isActive) {
    const failure: TokenCheckFailure = {
      status: 403,
      error: 'Account is inactive. Contact your administrator.',
      code: 'USER_INACTIVE',
    };
    return { failure };
  }

  return { user, purpose: decoded.purpose };
}

/**
 * Authentication middleware
 * Verifies JWT token and attaches user data to request. A token with a purpose (the app's set-up only) is refused.
 */
export const authenticate = (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => signedIn(req, res, next, false);

/** The authenticator app's own routes: a sign-in token, or the token that may only set the app up. */
export const authenticateForAppEnrolment = (req: AuthRequest, res: Response, next: NextFunction): Promise<void> =>
  signedIn(req, res, next, true);

async function signedIn(req: AuthRequest, res: Response, next: NextFunction, enrolmentTaken: boolean): Promise<void> {
  try {
    // Log auth request
    // Auth logging is handled by morgan middleware
    
    // Extract token from cookie first, then try Authorization header as fallback
    let token = req.cookies?.auth_token;
    
    // Fallback to Authorization header (for API clients that don't use cookies)
    if (!token) {
      const authHeader = req.header('Authorization');
      token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    }

    if (!token) {
      res.status(401).json({ 
        success: false,
        error: 'Access denied. No token provided.',
        code: 'NO_TOKEN'
      });
      return;
    }

    if (!JWT_Secret) {
      res.status(500).json({ 
        success: false,
        error: 'Server configuration error.',
        code: 'CONFIG_ERROR'
      });
      return;
    }

    // Blacklist, JWT, user exists / not deleted / active
    const checked = await verifyTokenAndLoadActiveUser(token);
    if (checked.failure) {
      const { status, error, code } = checked.failure;
      res.status(status).json({ success: false, error, code });
      return;
    }
    const { user, purpose } = checked;
    if (purpose !== undefined && !(enrolmentTaken && purpose === APP_ENROLMENT_PURPOSE)) {
      const { status, error, code } = APP_ENROLMENT_ONLY;
      res.status(status).json({ success: false, error, code });
      return;
    }

    // Read-only mode: inactive or expired membership allows login but blocks mutations
    const companyAccess = await resolveCompanyAccessForUser({
      role: user.role,
      companyId: user.companyId,
      companyIsActive: user.company?.isActive,
    });

    const buildingIds = await resolveStaffBuildingIdsForUser(user.id);

    // Attach user data to request
    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      companyId: user.companyId || undefined,
      buildingIds,
      sessionVersion: user.sessionVersion ?? 0,
    };

    req.companyAccess = companyAccess;
    if (purpose === APP_ENROLMENT_PURPOSE) req.appEnrolment = true;

    next();
  } catch (error) {
    // Error logging is handled by global error handler

    // Issue #125 (owner ruling 6 Dec 2026): TokenExpiredError extends JsonWebTokenError, so it is tested
    // first; before this an expired token answered INVALID_TOKEN.
    if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({ 
        success: false,
        error: 'Token has expired. Please login again.',
        code: 'TOKEN_EXPIRED'
      });
      return;
    }

    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({ 
        success: false,
        error: 'Invalid token.',
        code: 'INVALID_TOKEN'
      });
      return;
    }

    res.status(500).json({ 
      success: false,
      error: 'Authentication failed. Please try again.',
      code: 'AUTH_ERROR'
    });
  }
}

/**
 * Authorization middleware factory
 * Checks if user has required role(s)
 */
export const authorize = (...allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ 
        success: false,
        error: 'Authentication required.',
        code: 'NOT_AUTHENTICATED'
      });
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ 
        success: false,
        error: 'Access denied. Insufficient permissions.',
        code: 'INSUFFICIENT_PERMISSIONS',
        required: allowedRoles,
        current: req.user.role
      });
      return;
    }

    next();
  };
};

/**
 * Company ownership middleware
 * Ensures user can only access their own company's data (except globalAdmin)
 */
export const requireCompanyAccess = (req: AuthRequest, res: Response, next: NextFunction): void => {
  if (!req.user) {
    res.status(401).json({ 
      success: false,
      error: 'Authentication required.',
      code: 'NOT_AUTHENTICATED'
    });
    return;
  }

  // Global admin can access any company
  if (req.user.role === UserRole.GLOBAL_ADMIN) {
    next();
    return;
  }

  const targetCompanyId = req.params.companyId || req.body.companyId || req.query.companyId;

  if (!req.user.companyId) {
    res.status(403).json({ 
      success: false,
      error: 'User not associated with any company.',
      code: 'NO_COMPANY_ASSOCIATION'
    });
    return;
  }

  if (targetCompanyId && req.user.companyId !== targetCompanyId) {
    res.status(403).json({ 
      success: false,
      error: 'Access denied. Cannot access other company data.',
      code: 'COMPANY_ACCESS_DENIED'
    });
    return;
  }

  next();
};

/**
 * Optional authentication middleware
 * Attaches user data if token is present, but doesn't fail if missing
 */
export const optionalAuth = async (req: AuthRequest, res: Response, next: NextFunction): Promise<void> => {
  try {
    // Try cookie first, then fallback to header
    let token = req.cookies?.auth_token;
    
    if (!token) {
      const authHeader = req.header('Authorization');
      token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;
    }

    if (!token || !JWT_Secret) {
      next();
      return;
    }

    // Same checks as authenticate; a revoked token or a deleted/inactive user
    // is treated as anonymous (no req.user), not rejected.
    const { user, purpose } = await verifyTokenAndLoadActiveUser(token);

    // A token with a purpose is not a sign-in: the request is treated as nobody's.
    if (user && purpose === undefined) {
      const buildingIds = await resolveStaffBuildingIdsForUser(user.id);
      req.user = {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        companyId: user.companyId || undefined,
        buildingIds,
      };
    }

    next();
  } catch (error) {
    // Don't fail on optional auth errors
    next();
  }
};
