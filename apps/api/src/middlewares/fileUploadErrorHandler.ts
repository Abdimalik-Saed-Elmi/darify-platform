import { Request, Response, NextFunction } from 'express';
import multer from 'multer';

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
    console.error('File Upload Error:', err);
    res.status(500).json({
      success: false,
      error: err.message || 'File upload failed',
    });
  } else {
    next();
  }
};

export default fileUploadErrorHandler;