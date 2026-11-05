import { Response, NextFunction } from 'express';
import { UserRole } from '@prisma/client';
import { AuthRequest } from './auth';

/**
 * Middleware to check if user has required role(s)
 * @param allowedRoles Array of roles that are allowed access
 */
export const checkRole = (allowedRoles: UserRole[]) => {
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
 * Middleware to check if user belongs to the company
 * @param paramName Request parameter name containing the company ID
 */
export const checkCompanyAccess = (paramName: string = 'companyId') => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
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

    const targetCompanyId = req.params[paramName] || req.body[paramName] || req.query[paramName];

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
};

/**
 * Middleware to check if user belongs to the branch
 * @param paramName Request parameter name containing the branch ID
 */
export const checkBranchAccess = (paramName: string = 'branchId') => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ 
        success: false,
        error: 'Authentication required.',
        code: 'NOT_AUTHENTICATED'
      });
      return;
    }

    // Global and company admins can access any branch
    if (req.user.role === UserRole.GLOBAL_ADMIN || req.user.role === UserRole.ADMIN) {
      next();
      return;
    }

    const targetBranchId = req.params[paramName] || req.body[paramName] || req.query[paramName];

    const assigned = req.user.buildingIds ?? [];
    if (!assigned.length) {
      res.status(403).json({ 
        success: false,
        error: 'User not associated with any building.',
        code: 'NO_BUILDING_ASSOCIATION'
      });
      return;
    }

    if (targetBranchId && !assigned.includes(String(targetBranchId))) {
      res.status(403).json({ 
        success: false,
        error: 'Access denied. Cannot access other building data.',
        code: 'BUILDING_ACCESS_DENIED'
      });
      return;
    }

    next();
  };
};
