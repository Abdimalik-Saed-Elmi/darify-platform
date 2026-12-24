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
const isDigits = (value: unknown): boolean =>
  (typeof value === 'string' || typeof value === 'number') && /^\s*\d[\d\s-]*$/.test(String(value));

// Only text and numbers are turned into text: an object may have no text form (`?code[toString]=1`), and String() of it throws.
const isOneTimeCode = (lowerKey: string, value: unknown): boolean =>
  lowerKey === 'otp' || (lowerKey === 'code' && (Array.isArray(value) ? value.some(isDigits) : isDigits(value)));

const isSensitiveField = (lowerKey: string, value: unknown): boolean =>
  SENSITIVE_FIELDS.some(field => lowerKey.includes(field.toLowerCase())) || isOneTimeCode(lowerKey, value);

/** What a request log writes in place of a query value that is a secret. */
const HIDDEN_QUERY_VALUE = '[redacted]';

/** A query value that is a secret by its name: the body's names above, a signature, and `key` as the whole name. */
const isSecretQueryName = (name: string, value: unknown): boolean => {
  const lower = name.toLowerCase();
  return isSensitiveField(lower, value) || lower.includes('signature') || lower.split(/[[\]]+/).includes('key');
};

/** `req.query` as it may be logged: the secrets hidden, all else as it is. */
function redactQuery(query: unknown, depth: number = 0): unknown {
  if (query === null || typeof query !== 'object') return query;
  if (depth > 5) return '[Max Depth Reached]';
  if (Array.isArray(query)) return query.map(item => redactQuery(item, depth + 1));
  return Object.fromEntries(
    Object.entries(query).map(([name, value]) => [name, isSecretQueryName(name, value) ? HIDDEN_QUERY_VALUE : redactQuery(value, depth + 1)]),
  );
}

const decoded = (text: string): string => {
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
};

/** A request's address as it may be logged: `?token=abc&page=2` is written `?token=[redacted]&page=2`. */
export function redactUrl(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  const parts = url.slice(start + 1).split('&').map(part => {
    const equals = part.indexOf('=');
    if (equals === -1) return part;
    const name = part.slice(0, equals);
    return isSecretQueryName(decoded(name), decoded(part.slice(equals + 1))) ? `${name}=${HIDDEN_QUERY_VALUE}` : part;
  });
  return `${url.slice(0, start)}?${parts.join('&')}`;
}

/**
 * Redact sensitive data from object
 */
function redactSensitiveData(obj: any, depth: number = 0): any {
  if (depth > 5) return '[Max Depth Reached]'; // Prevent infinite recursion
  
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    // An address inside a body, such as the `path` of the "Route not found" answer: its secret query values are hidden.
    return typeof obj === 'string' ? redactUrl(obj) : obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(item => redactSensitiveData(item, depth + 1));
  }

  const redacted: Record<string, any> = {};
  
  for (const [key, value] of Object.entries(obj)) {
    const lowerKey = key.toLowerCase();
    
    // Check if this field should be redacted
    if (isSensitiveField(lowerKey, value)) {
      redacted[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      redacted[key] = redactSensitiveData(value, depth + 1);
    } else {
      redacted[key] = typeof value === 'string' ? redactUrl(value) : value;
    }
  }

  return redacted;
}

/** What is logged in place of a part of a request that could not be read. The logger never stops a request. */
const orUnreadable = (read: () => unknown): unknown => {
  try {
    return read();
  } catch {
    return '[unreadable]';
  }
};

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
    query: orUnreadable(() => redactQuery(req.query)),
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
    requestLog.body = orUnreadable(() => redactSensitiveData(req.body));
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
        responseLog.response = orUnreadable(() => redactSensitiveData(body));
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

