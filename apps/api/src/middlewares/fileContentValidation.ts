import { Request, Response, NextFunction } from 'express';
import { validateFileContent } from '../lib/file-validation';
import logger from '../lib/logger';

/**
 * Middleware to validate uploaded file content using magic bytes
 * This should be used after multer processes the file
 */
export const validateUploadedFileContent = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    // Validate single file
    if (req.file) {
      const validation = await validateFileContent(
        req.file.buffer,
        req.file.mimetype
      );

      if (!validation.valid) {
        logger.warn(
          `File content validation failed for ${req.file.originalname}: ${validation.error}`
        );
        res.status(400).json({
          success: false,
          error: validation.error || 'Invalid file content',
          code: 'INVALID_FILE_CONTENT',
          detectedType: validation.detectedType,
        });
        return;
      }

      if (validation.detectedType && validation.detectedType !== req.file.mimetype) {
        req.file.mimetype = validation.detectedType;
      }
    }

    // Validate multiple files
    if (req.files) {
      const files = Array.isArray(req.files) ? req.files : Object.values(req.files).flat();

      for (const file of files) {
        const validation = await validateFileContent(file.buffer, file.mimetype);

        if (!validation.valid) {
          logger.warn(
            `File content validation failed for ${file.originalname}: ${validation.error}`
          );
          res.status(400).json({
            success: false,
            error: validation.error || 'Invalid file content',
            code: 'INVALID_FILE_CONTENT',
            fileName: file.originalname,
            detectedType: validation.detectedType,
          });
          return;
        }

        if (validation.detectedType && validation.detectedType !== file.mimetype) {
          file.mimetype = validation.detectedType;
        }
      }
    }

    next();
  } catch (error) {
    logger.error('Error in file content validation:', error);
    res.status(500).json({
      success: false,
      error: 'File validation error',
      code: 'VALIDATION_ERROR',
    });
    return;
  }
};

