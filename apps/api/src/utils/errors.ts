/**
 * Custom error classes for consistent error handling
 */

// Base error class
export class AppError extends Error {
  statusCode: number;
  status: string;
  isOperational: boolean;

  constructor(message: string, statusCode: number) {
    super(message);
    this.statusCode = statusCode;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';
    this.isOperational = true;

    Error.captureStackTrace(this, this.constructor);
  }
}

// 404 Not Found error
export class NotFoundError extends AppError {
  constructor(message: string = 'Resource not found') {
    super(message, 404);
  }
}

// 400 Bad Request error
export class ValidationError extends AppError {
  constructor(message: string = 'Invalid input data') {
    super(message, 400);
  }
}

// 401 Unauthorized error
export class UnauthorizedError extends AppError {
  constructor(message: string = 'Unauthorized access') {
    super(message, 401);
  }
}

// 403 Forbidden error
export class ForbiddenError extends AppError {
  constructor(message: string = 'Access forbidden') {
    super(message, 403);
  }
}

// 409 Conflict error
export class ConflictError extends AppError {
  constructor(message: string = 'Resource conflict') {
    super(message, 409);
  }
}

// 500 Internal Server error
export class InternalError extends AppError {
  constructor(message: string = 'Something went wrong') {
    super(message, 500);
  }
}