import { Request, Response, NextFunction } from 'express';
import { sanitizeInput, sanitizeObject, sanitizeFilename, sanitizeUrl } from '../lib/sanitize';

/**
 * Middleware to sanitize request body
 * Prevents XSS attacks by escaping HTML characters
 */
export const sanitizeBody = (req: Request, res: Response, next: NextFunction): void => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body);
  }
  next();
};

/**
 * Middleware to sanitize query parameters
 */
export const sanitizeQuery = (req: Request, res: Response, next: NextFunction): void => {
  if (req.query && typeof req.query === 'object') {
    for (const key in req.query) {
      if (typeof req.query[key] === 'string') {
        req.query[key] = sanitizeInput(req.query[key] as string);
      }
    }
  }
  next();
};

/**
 * Middleware to sanitize URL parameters
 */
export const sanitizeParams = (req: Request, res: Response, next: NextFunction): void => {
  if (req.params && typeof req.params === 'object') {
    for (const key in req.params) {
      if (typeof req.params[key] === 'string') {
        // For IDs and similar, just remove dangerous characters
        req.params[key] = sanitizeInput(req.params[key] as string);
      }
    }
  }
  next();
};

/**
 * Combined sanitization middleware
 * Sanitizes body, query, and params
 */
export const sanitizeAll = (req: Request, res: Response, next: NextFunction): void => {
  if (
    req.originalUrl?.includes("/webhooks/hormuud") ||
    req.originalUrl?.includes("/webhooks/waafipay")
  ) {
    next();
    return;
  }
  sanitizeBody(req, res, () => {
    sanitizeQuery(req, res, () => {
      sanitizeParams(req, res, next);
    });
  });
};

/**
 * Sanitize filename in file uploads
 */
export const sanitizeFileUpload = (req: Request, res: Response, next: NextFunction): void => {
  if (req.file) {
    if (req.file.originalname) {
      req.file.originalname = sanitizeFilename(req.file.originalname);
    }
  }
  
  if (req.files && Array.isArray(req.files)) {
    req.files.forEach((file: Express.Multer.File) => {
      if (file.originalname) {
        file.originalname = sanitizeFilename(file.originalname);
      }
    });
  }
  
  next();
};

