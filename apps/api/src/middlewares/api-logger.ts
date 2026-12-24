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

const SENSITIVE_FIELDS_LOWER = SENSITIVE_FIELDS.map(field => field.toLowerCase());

const isDigits = (value: unknown): boolean =>
  (typeof value === 'string' || typeof value === 'number') && /^\s*\d[\d\s-]*$/.test(String(value));

// Only text and numbers are turned into text: an object may have no text form (`?code[toString]=1`), and String() of it throws.
const holdsDigits = (value: unknown, depth: number = 0): boolean =>
  Array.isArray(value) ? depth < 5 && value.some(item => holdsDigits(item, depth + 1)) : isDigits(value);

/**
 * A one-time code sent under a short name: `otp` always, `code` only when it is digits, so the word codes that
 * answers carry (EMAIL_IS_LOGIN_IDENTITY) stay readable.
 */
const isOneTimeCode = (lowerKey: string, value: unknown): boolean =>
  lowerKey === 'otp' || (lowerKey === 'code' && holdsDigits(value));

const isSensitiveField = (lowerKey: string, value: unknown): boolean =>
  SENSITIVE_FIELDS_LOWER.some(field => lowerKey.includes(field)) || isOneTimeCode(lowerKey, value);

/** What a request log writes in place of a query value that is a secret. */
const HIDDEN_QUERY_VALUE = '[redacted]';

/**
 * A query value that is a secret by its name: the body's names above, a signature, `key` as a whole name, and a
 * one-time code under its short name, also as the last name of `a[otp]`.
 */
const isSecretQueryName = (name: string, value: unknown): boolean => {
  const lower = name.toLowerCase();
  if (isSensitiveField(lower, value) || lower.includes('signature')) return true;
  const names = lower.split(/[[\]]+/).filter(Boolean);
  return names.includes('key') || isOneTimeCode(names[names.length - 1] ?? '', value);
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
  if (!/[%+]/.test(text)) return text;
  try {
    return decodeURIComponent(text.replace(/\+/g, ' '));
  } catch {
    return text;
  }
};

/** The most query parts of one address that are looked at one by one; what follows them is hidden whole. */
const MAX_QUERY_PARTS = 100;
/** What follows an `&` that sanitizeAll wrote for a quote or a bracket inside a value: it continues the value, it begins no part. */
const ENTITY_TAIL = /^(?:#x?[0-9a-f]+|quot|lt|gt|apos);/i;

/**
 * A request's address as it may be logged: `?token=abc&page=2` is written `?token=[redacted]&page=2`. The work is
 * bounded whatever the length: MAX_QUERY_PARTS parts are looked at, and only a short value is decoded.
 */
export function redactUrl(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  const parts = url.slice(start + 1).split('&', MAX_QUERY_PARTS + 1);
  const written: string[] = [];
  let hiding = false;
  for (const part of parts.slice(0, MAX_QUERY_PARTS)) {
    if (ENTITY_TAIL.test(part)) {
      if (!hiding) written.push(part);
      continue;
    }
    // sanitizeAll writes the `&` between two parts of an address in a body as `&amp;`.
    const lead = part.startsWith('amp;') ? 'amp;' : '';
    const equals = part.indexOf('=', lead.length);
    if (equals === -1) {
      hiding = false;
      written.push(part);
      continue;
    }
    const name = part.slice(lead.length, equals);
    const value = part.length - equals <= 64 ? decoded(part.slice(equals + 1)) : '';
    hiding = isSecretQueryName(decoded(name), value);
    written.push(hiding ? `${lead}${name}=${HIDDEN_QUERY_VALUE}` : part);
  }
  if (parts.length > MAX_QUERY_PARTS) written.push(HIDDEN_QUERY_VALUE);
  return `${url.slice(0, start)}?${written.join('&')}`;
}

/** A field of a logged body that holds an address by its name: `path`, `callbackUrl`, `redirect_uri`, `href`, `link`. */
const isAddressField = (lowerKey: string): boolean => /(?:path|url|uri|href|link)$/.test(lowerKey);
const MAX_ADDRESS_LENGTH = 2048;

/** An address inside a logged body, such as the `path` of the "Route not found" answer. Past the length, its whole query is hidden. */
function redactAddress(text: string): string {
  if (text.length <= MAX_ADDRESS_LENGTH) return redactUrl(text);
  const start = text.indexOf('?');
  return start === -1 ? text : `${text.slice(0, start)}?${HIDDEN_QUERY_VALUE}`;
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
    return obj;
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
      redacted[key] = typeof value === 'string' && isAddressField(lowerKey) ? redactAddress(value) : value;
    }
  }

  return redacted;
}

/** What is logged in place of a part of a request that could not be read, with why. The logger never stops a request. */
const orUnreadable = (read: () => unknown): unknown => {
  try {
    return read();
  } catch (error) {
    return `[unreadable: ${error instanceof Error ? error.message : 'unknown error'}]`;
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

  // Log request (only in development or if explicitly enabled). Nothing of the request is read for the log otherwise:
  // a body may be 50 MB, and walking it for a log that is not written is work a caller could make the server do.
  if (process.env.NODE_ENV === 'development' || process.env.ENABLE_API_LOGGING === 'true') {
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

