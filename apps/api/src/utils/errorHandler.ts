import { Response } from 'express';
import { AppError } from './errors';

/**
 * Centralized error handler for consistent error responses
 * 
 * @param res Express response object
 * @param error Error that occurred
 * @param defaultMessage Default message to show if error doesn't have a message
 */
export const handleError = (res: Response, error: any, defaultMessage: string = 'An unexpected error occurred'): void => {
  console.error('Error:', error);

  // Handle our custom application errors
  if (error instanceof AppError) {
    res.status(error.statusCode).json({
      success: false,
      message: error.message,
      status: error.status
    });
    return;
  }

  // Handle Prisma errors
  if (error.code && error.code.startsWith('P')) {
    // Database errors start with P in Prisma
    handlePrismaError(res, error);
    return;
  }

  // Handle validation errors from express-validator or similar
  if (error.array && typeof error.array === 'function') {
    res.status(400).json({
      success: false,
      message: 'Validation error',
      errors: error.array()
    });
    return;
  }

  // Generic error handler
  res.status(500).json({
    success: false,
    message: error.message || defaultMessage
  });
};

/**
 * Handle specific Prisma errors with proper status codes
 */
const handlePrismaError = (res: Response, error: any): void => {
  switch (error.code) {
    case 'P2002': // Unique constraint violation
      res.status(409).json({
        success: false,
        message: 'A record with this data already exists',
        field: error.meta?.target?.[0]
      });
      break;
    case 'P2025': // Record not found
      res.status(404).json({
        success: false,
        message: 'Record not found',
        details: error.meta?.cause
      });
      break;
    default:
      res.status(500).json({
        success: false,
        message: 'Database error',
        code: error.code
      });
  }
};