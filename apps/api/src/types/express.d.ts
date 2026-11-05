import multer from 'multer';

// Extend Express Request interface to include multer files
declare global {
  namespace Express {
    interface Request {
      files?: {
        [fieldname: string]: Express.Multer.File[];
      } & Express.Multer.File[];
      /** Raw HTTP body bytes captured before JSON parsing (WaafiPay webhooks). */
      rawBody?: Buffer;
    }
    
    namespace Multer {
      interface File {
        fieldname: string;
        originalname: string;
        encoding: string;
        mimetype: string;
        size: number;
        destination: string;
        filename: string;
        path: string;
        buffer: Buffer;
      }
    }
  }
}

export {};
