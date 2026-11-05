import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { JWT_Secret } from '@/lib/config';
import Logger from '@/utils/logger';

// Extended Request interface for application authentication
export interface ApplicationAuthRequest extends Request {
  applicationUser?: {
    id: string;
    email: string;
    name: string;
    companyName: string;
    status: string;
  };
}

// JWT payload interface for application users
interface ApplicationJWTPayload {
  id: string;
  email: string;
  companyName: string;
  status: string;
  iat?: number;
  exp?: number;
  aud?: string | string[];
  iss?: string;
}

/**
 * Authentication middleware for application users
 * Verifies JWT token and attaches application user data to request
 */
export const authenticateApplicationUser = async (
  req: ApplicationAuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Extract token from Authorization header
    const authHeader = req.header('Authorization');
    const token = authHeader?.startsWith('Bearer ') ? authHeader.substring(7) : null;

    if (!token) {
      // Set CORS headers before sending error response
      res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.header('Access-Control-Allow-Credentials', 'true');
      res.status(401).json({
        success: false,
        error: 'Authentication required',
        code: 'UNAUTHORIZED',
      });
      return;
    }

    if (!JWT_Secret) {
      res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.header('Access-Control-Allow-Credentials', 'true');
      res.status(500).json({
        success: false,
        error: 'Server configuration error',
        code: 'CONFIG_ERROR',
      });
      return;
    }

    // Verify JWT token
    const decoded = jwt.verify(token, JWT_Secret) as ApplicationJWTPayload;

    // Verify the token is for application users (check audience if present)
    // Note: Some tokens might not have audience field, so we check if it exists and matches
    if (decoded.aud && decoded.aud !== 'skyport-application-client') {
      res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.header('Access-Control-Allow-Credentials', 'true');
      res.status(401).json({
        success: false,
        error: 'Invalid token type',
        code: 'INVALID_TOKEN_TYPE',
      });
      return;
    }

    // Validate account status from token payload.
    if (decoded.status !== 'APPROVED' && decoded.status !== 'ACTIVE') {
      res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
      res.header('Access-Control-Allow-Credentials', 'true');
      res.status(403).json({
        success: false,
        error: 'Your account is not approved yet',
        code: 'ACCOUNT_NOT_APPROVED',
      });
      return;
    }

    // Attach application user data to request
    req.applicationUser = {
      id: decoded.id,
      email: decoded.email,
      name: decoded.email,
      companyName: decoded.companyName,
      status: decoded.status,
    };

    next();
  } catch (error) {
    // Set CORS headers for all error responses
    res.header('Access-Control-Allow-Origin', req.headers.origin || '*');
    res.header('Access-Control-Allow-Credentials', 'true');
    
    if (error instanceof jwt.JsonWebTokenError) {
      res.status(401).json({
        success: false,
        error: 'Invalid token',
        code: 'INVALID_TOKEN',
      });
      return;
    }

    if (error instanceof jwt.TokenExpiredError) {
      res.status(401).json({
        success: false,
        error: 'Token has expired. Please login again.',
        code: 'TOKEN_EXPIRED',
      });
      return;
    }

    Logger.error('Application authentication error:', error);
    res.status(500).json({
      success: false,
      error: 'Authentication failed. Please try again.',
      code: 'AUTH_ERROR',
    });
  }
};
