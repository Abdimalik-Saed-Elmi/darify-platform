import multer from 'multer';
import { Request } from 'express';
import { DOCUMENT_TYPES } from '../lib/digitalocean-spaces';

// Set up multer in-memory storage
const storage = multer.memoryStorage();

// Create multer upload instance with file size limits
const upload = multer({
  storage,
  limits: {
    fileSize: 20 * 1024 * 1024, // 20MB max file size
  },
  fileFilter: (req: Request, file: Express.Multer.File, callback: multer.FileFilterCallback) => {
    // Check if the file mimetype is acceptable
    const allowedMimeTypes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ];

    // Additional validation based on field name
    const validationByField: Record<string, string[]> = {
      logo: ['image/jpeg', 'image/jpg', 'image/png'],
      banner: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'],
    };

    // Check if it's a logo (image only)
    if (file.fieldname === 'logo') {
      const logoTypes = ['image/jpeg', 'image/jpg', 'image/png'];
      if (logoTypes.includes(file.mimetype)) {
        callback(null, true);
      } else {
        callback(new Error(`Logo must be an image file (JPEG, JPG, PNG). Got: ${file.mimetype}`));
      }
    }
    // Check if it's a banner (image only, including webp)
    else if (file.fieldname === 'banner') {
      const bannerTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (bannerTypes.includes(file.mimetype)) {
        callback(null, true);
      } else {
        callback(new Error(`Banner must be an image file (JPEG, JPG, PNG, WebP). Got: ${file.mimetype}`));
      }
    } 
    // Check if it's a document field (starts with 'document_')
    else if (file.fieldname.startsWith('document_')) {
      if (allowedMimeTypes.includes(file.mimetype)) {
        callback(null, true);
      } else {
        callback(new Error(`Unsupported file type: ${file.mimetype} for document field: ${file.fieldname}`));
      }
    } 
    // For other fields, use general validation
    else if (allowedMimeTypes.includes(file.mimetype)) {
      callback(null, true);
    } else {
      callback(new Error(`Unsupported file type: ${file.mimetype} for field: ${file.fieldname}`));
    }
  },
});

// Company document upload fields - dynamic document support
export const companyDocumentsUpload = upload.any();

// Generic single file upload middleware
export const singleFileUpload = upload.single('file');

// Banner upload middleware
export const bannerUpload = upload.single('banner');

// Business license upload middleware (for registration requests)
export const businessLicenseUpload = upload.single('businessLicense');

// Application document upload middleware
export const applicationDocumentUpload = upload.single('document');

// Complaint document upload middleware
export const complaintDocumentUpload = upload.single('document');

// Get document type from field name
export const getDocumentTypeFromFieldName = (fieldName: string) => {
  if (fieldName === 'logo') {
    return 'LOGO';
  } else if (fieldName === 'banner') {
    return 'OTHER'; // Use OTHER for banners
  } else if (fieldName.startsWith('document_')) {
    return 'OTHER'; // Use OTHER for custom/dynamic documents
  } else {
    return 'OTHER';
  }
};

// Function to process file uploads from multer
export const processFileUploads = (files: { [fieldname: string]: Express.Multer.File[] }) => {
  const processedFiles: Record<string, Express.Multer.File> = {};
  
  if (files) {
    Object.keys(files).forEach(fieldName => {
      if (files[fieldName] && files[fieldName].length > 0) {
        processedFiles[fieldName] = files[fieldName][0];
      }
    });
  }
  
  return processedFiles;
};

export default upload;