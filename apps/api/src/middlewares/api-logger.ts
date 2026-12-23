import { Request, Response, NextFunction } from 'express';
import logger from '../lib/logger';

/**
 * Fields that should be redacted from logs. A key is redacted when its name, in any case, contains one of these.
 */
const SENSITIVE_FIELDS = [
  'password',
  'token',
  'auth_token',
  'authorization',
  'secret',
  'apiKey',
  'api_key',
  'accessToken',
  'refreshToken',
  'creditCard',
  'credit_card',
  'cardNumber',
  'cvv',
  'ssn',
  'socialSecurityNumber',
  // The authenticator app: its key (also inside the otpauth address), a code of it, and the recovery codes.
  'otpauthUrl',
  'appCode',
  'recoveryCode',
  'recoveryCodes',
];

/**
 * A one-time code sent under a short name: `otp` always, `code` only when it is digits, so the word codes that
 * answers carry (EMAIL_IS_LOGIN_IDENTITY) stay readable.
 */
const isOneTimeCode = (lowerKey: string, value: unknown): boolean =>
  lowerKey === 'otp' || (lowerKey === 'code' && /^\s*\d[\d\s-]*$/.test(String(value)));

/**
 * Redact sensitive data from object
 */
function redactSensitiveData(obj: any, depth: number = 0): any {
  if (depth > 5) return '[Max Depth Reached]'; // Prevent infinite recursion
  
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => redactSensitiveData(item, depth + 1));
  }

  const redacted: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    
    // Check if this field should be redacted
    if (SENSITIVE_FIELDS.some(field => lowerKey.includes(field.toLowerCase())) || isOneTimeCode(lowerKey, value)) {
      redacted[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      redacted[key] = redactSensitiveData(value, depth + 1);
    } else {
      redacted[key] = value;
    }
  }

  return redacted;
}

/**
 * Redact sensitive headers
 */
function redactHeaders(headers: Record<string, any>): Record<string, any> {
  const redacted: Record<string, any> = {};
  const sensitiveHeaders = ['authorization', 'cookie', 'x-api-key'];

  for (const [key, value] of Object.entries(headers)) {
    if (sensitiveHeaders.includes(key.toLowerCase())) {
      redacted[key] = '[REDACTED]';
    } else {
      redacted[key] = value;
    }
  }

  return redacted;
}

/**
 * API Request/Response Logging Middleware
 * Logs API requests and responses without sensitive data
 */
export const apiLogger = (req: Request, res: Response, next: NextFunction): void => {
  const startTime = Date.now();
  const requestId = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

  // Skip logging for health check and static assets
  if (req.path === '/health' || req.path.startsWith('/static')) {
    return next();
  }

  // Log request
  const requestLog: any = {
    requestId,
    method: req.method,
    path: req.path,
    query: req.query,
    ip: req.ip || req.connection.remoteAddress,
    userAgent: req.headers['user-agent'],
    timestamp: new Date().toISOString(),
  };

  // Add headers (redacted)
  if (process.env.NODE_ENV === 'development') {
    requestLog.headers = redactHeaders(req.headers);
  }

  // Add body (redacted) for POST, PUT, PATCH
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && req.body) {
    requestLog.body = redactSensitiveData(req.body);
  }

  // Log request (only in development or if explicitly enabled)
  if (process.env.NODE_ENV === 'development' || process.env.ENABLE_API_LOGGING === 'true') {
    logger.debug(`[API Request] ${req.method} ${req.path}`, requestLog);
  }

  // Store original json method to intercept response
  const originalJson = res.json;
  const originalSend = res.send;

  // Intercept response
  res.json = function(body: any) {
    const duration = Date.now() - startTime;
    
    // Log response (only in development or if explicitly enabled)
    if (process.env.NODE_ENV === 'development' || process.env.ENABLE_API_LOGGING === 'true') {
      const responseLog: any = {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        duration: `${duration}ms`,
        timestamp: new Date().toISOString(),
      };

      // Add response body (redacted) for errors or in development
      if (res.statusCode >= 400 || process.env.NODE_ENV === 'development') {
        responseLog.response = redactSensitiveData(body);
      }

      // Log based on status code
      if (res.statusCode >= 500) {
        logger.error(`[API Response] ${req.method} ${req.path} ${res.statusCode}`, responseLog);
      } else if (res.statusCode >= 400) {
        logger.warn(`[API Response] ${req.method} ${req.path} ${res.statusCode}`, responseLog);
      } else {
        logger.debug(`[API Response] ${req.method} ${req.path} ${res.statusCode}`, responseLog);
      }
    }

    return originalJson.call(this, body);
  };

  res.send = function(body: any) {
    const duration = Date.now() - startTime;
    
    // Log response for non-JSON responses too
    if (process.env.NODE_ENV === 'development' || process.env.ENABLE_API_LOGGING === 'true') {
      const responseLog: any = {
        requestId,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        duration: `${duration}ms`,
        timestamp: new Date().toISOString(),
      };

      if (res.statusCode >= 400) {
        logger.warn(`[API Response] ${req.method} ${req.path} ${res.statusCode}`, responseLog);
      } else {
        logger.debug(`[API Response] ${req.method} ${req.path} ${res.statusCode}`, responseLog);
      }
    }

    return originalSend.call(this, body);
  };

  next();
};

