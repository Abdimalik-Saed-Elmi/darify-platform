import { Request, Response, NextFunction } from 'express';
import multer from 'multer';

/**
 * What of an error is written to the console. A body parser's error carries the request's body whole (`err.body`) and may
 * quote it in its message: of such an error only its kind and status are written. Any other error is written as it is.
 */
const loggable = (err: any): unknown => {
  const ofParser = typeof err?.type === 'string' && err.type.startsWith('entity.');
  if (!ofParser && !(typeof err === 'object' && err !== null && 'body' in err)) return err;
  return { name: err.name, type: err.type, status: err.status ?? err.statusCode };
};

export const fileUploadErrorHandler = (err: any, req: Request, res: Response, next: NextFunction): void => {
  if (err instanceof multer.MulterError) {
    // Multer-specific errors
    let errorMessage = "File upload error";
    let statusCode = 400;
    
    switch (err.code) {
      case 'LIMIT_FILE_SIZE':
        errorMessage = "File size is too large. Maximum size is 20MB";
        break;
      case 'LIMIT_UNEXPECTED_FILE':
        errorMessage = `Unexpected field: ${err.field}`;
        break;
      case 'LIMIT_FILE_COUNT':
        errorMessage = "Too many files uploaded";
        break;
      default:
        errorMessage = err.message || "File upload error";
        break;
    }
    
    res.status(statusCode).json({
      success: false,
      error: errorMessage,
      code: err.code,
    });
  } else if (err) {
    // Generic file upload errors
    console.error('File Upload Error:', loggable(err));
    res.status(500).json({
      success: false,
      error: err.message || 'File upload failed',
    });
  } else {
    next();
  }
};

export default fileUploadErrorHandler;