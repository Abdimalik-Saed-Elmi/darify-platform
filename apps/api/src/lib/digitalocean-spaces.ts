import { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
// ----- brief 9 AC -----
import { PutObjectAclCommand, CopyObjectCommand } from '@aws-sdk/client-s3';
// ----- end brief 9 AC -----
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { nanoid } from 'nanoid';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

// DigitalOcean Spaces configuration
const spacesConfig = {
  endpoint: process.env.DO_SPACES_ENDPOINT || 'https://fra1.digitaloceanspaces.com',
  region: process.env.DO_SPACES_REGION || 'fra1',
  accessKeyId: process.env.DO_SPACES_ACCESS_KEY_ID || '',
  secretAccessKey: process.env.DO_SPACES_SECRET_ACCESS_KEY || '',
  bucket: process.env.DO_SPACES_BUCKET || 'skyport-documents',
};

// Check if DigitalOcean Spaces is properly configured
const isSpacesConfigured = spacesConfig.accessKeyId && spacesConfig.secretAccessKey;

// ----- brief 11 S9 (demo) -----
/**
 * Dev-only local storage, for the runnable demo (docs/DEMO.md). When LOCAL_STORAGE_DIR is set
 * (scripts/demo sets it; nothing else does) every upload is written to that folder under its object
 * key, with no credentials and no network, and is read back by a file:// URL. It takes precedence
 * over Spaces so a developer's shell can never upload demo files to a real bucket. Never set it in
 * production: the folder is on one machine and the URLs are not shareable.
 */
const localStorageDir = process.env.LOCAL_STORAGE_DIR ? path.resolve(process.env.LOCAL_STORAGE_DIR) : null;
const LOCAL_URL_PREFIX = 'local://';
const localPathForKey = (key: string) => path.join(localStorageDir!, ...key.split('/'));
function writeLocalObject(key: string, body: Buffer): string {
  const file = localPathForKey(key);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return `${LOCAL_URL_PREFIX}${key}`;
}
/** Where the local driver keeps its files, or null when it is off. */
export function localStorageFolder(): string | null {
  return localStorageDir;
}
// ----- end brief 11 S9 -----

// Initialize S3 client for DigitalOcean Spaces (only if configured)
const s3Client = isSpacesConfigured ? new S3Client({
  endpoint: spacesConfig.endpoint,
  region: spacesConfig.region,
  credentials: {
    accessKeyId: spacesConfig.accessKeyId,
    secretAccessKey: spacesConfig.secretAccessKey,
  },
  forcePathStyle: true, // Using path-style URLs for better compatibility
}) : null;

// Document types and their allowed file extensions
export const DOCUMENT_TYPES = {
  LOGO: {
    name: 'Company Logo',
    extensions: ['.jpg', '.jpeg', '.png', '.svg'],
    maxSize: 5 * 1024 * 1024, // 5MB
    required: false,
  },
  LICENSE: {
    name: 'Business License',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: true,
  },
  TAX_CERTIFICATE: {
    name: 'Tax Certificate',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: true,
  },
  REGISTRATION: {
    name: 'Company Registration',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: true,
  },
  INSURANCE: {
    name: 'Insurance Certificate',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: false,
  },
  OTHER: {
    name: 'Other Document',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx', '.txt', '.xlsx', '.xls'],
    maxSize: 20 * 1024 * 1024, // 20MB
    required: false,
  },
  // Application-specific document types
  IDENTITY_CARD: {
    name: 'Identity Card / Passport',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: false,
  },
  COMPANY_PROFILE: {
    name: 'Company Profile',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 20 * 1024 * 1024, // 20MB
    required: false,
  },
  CEO_PROFILE: {
    name: 'CEO/MD & Technical Personnel Profile',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 20 * 1024 * 1024, // 20MB
    required: false,
  },
  INCORPORATION_CERTIFICATE: {
    name: 'Certificate of Incorporation',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: false,
  },
  MEMORANDUM: {
    name: 'Memorandum & Articles of Association',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 20 * 1024 * 1024, // 20MB
    required: false,
  },
  IATA_ACCREDITATION: {
    name: 'IATA Accreditation',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: false,
  },
  BANK_STATEMENT: {
    name: 'Bank Statement',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: false,
  },
  POWER_OF_ATTORNEY: {
    name: 'Power of Attorney',
    extensions: ['.pdf', '.jpg', '.jpeg', '.png', '.doc', '.docx'],
    maxSize: 10 * 1024 * 1024, // 10MB
    required: false,
  },
  PASSPORT_PHOTO: {
    name: 'Passport-sized Photographs',
    extensions: ['.jpg', '.jpeg', '.png'],
    maxSize: 5 * 1024 * 1024, // 5MB
    required: false,
  },
} as const;

export type DocumentType = keyof typeof DOCUMENT_TYPES;

// Interface for document metadata
export interface DocumentMetadata {
  id: string;
  name: string;
  description?: string;
  documentType: DocumentType;
  fileUrl: string;
  fileType: string;
  fileSize: number;
  uploadDate: Date;
  required: boolean;
  uploadedBy?: string;
  companyId: string;
  // ----- brief 9 AC -----
  /** Set only by a private upload (`metadata.visibility: 'private'`); absent on every public one. */
  visibility?: UploadVisibility;
  // ----- end brief 9 AC -----
}

// Interface for upload result
export interface UploadResult {
  success: boolean;
  document?: DocumentMetadata;
  error?: string;
}

// Context for file uploads — owner id in the key is the entity, not always the company
export type UploadContext =
  | 'company'
  | 'application'
  | 'complaint'
  | 'tenant'
  | 'lease'
  | 'building'
  | 'unit';

function folderForContext(context: UploadContext): string {
  switch (context) {
    case 'application':
      return 'applications';
    case 'complaint':
      return 'complaints';
    case 'tenant':
      return 'tenants';
    case 'lease':
      return 'leases';
    case 'building':
      return 'buildings';
    case 'unit':
      return 'units';
    default:
      return 'companies';
  }
}

/** Unique object key: `{context}/{ownerId}/{docType}/{nanoid}-{safeName}` */
function generateFileKey(
  ownerId: string,
  documentType: DocumentType,
  originalName: string,
  context: UploadContext = 'company'
): string {
  const extension = path.extname(originalName).toLowerCase();
  const baseName = path.basename(originalName, path.extname(originalName));
  const safeName = (baseName || 'file')
    .replace(/[^a-zA-Z0-9.-]/g, '_')
    .slice(0, 80);
  const owner = ownerId.replace(/[^a-zA-Z0-9.-]/g, '_') || nanoid();
  const folder = folderForContext(context);
  return `${folder}/${owner}/${documentType.toLowerCase()}/${nanoid()}-${safeName}${extension}`;
}

// ----- brief 9 AC -----
/**
 * Brief 9 AC, ADR-047(b) (F1), R6-H-6: the private-upload option. A private object is stored with
 * `ACL: 'private'` and is served only through `generateSignedUrl`, with a short expiry, signed
 * when it is read. Public uploads (every PM upload today) are unchanged: `visibility` defaults to
 * 'public', and that path is the code it was.
 */
export type UploadVisibility = 'public' | 'private';

/** Expiry, in seconds, of a signed URL for a private object: short, because URLs leak. */
export const PRIVATE_URL_TTL_SECONDS = 300;

/** Every private key starts with this, so the bucket can be audited and policed by prefix. */
export const PRIVATE_KEY_PREFIX = 'private/';

/**
 * The key of a private object: `private/{context}/{ownerId}/{nanoid}{ext}`. Nothing from the
 * original filename, and not the document type either (`identity_card` in a path says what the
 * file is as plainly as `passport-ahmed.pdf` does). The extension is kept: it is one of the
 * validated allowed extensions and carries no content.
 */
export function generatePrivateFileKey(
  ownerId: string,
  originalName: string,
  context: UploadContext = 'company'
): string {
  const extension = path.extname(originalName).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 10);
  const owner = ownerId.replace(/[^a-zA-Z0-9.-]/g, '_') || nanoid();
  return `${PRIVATE_KEY_PREFIX}${folderForContext(context)}/${owner}/${nanoid()}${extension}`;
}

/** The object key of a stored file URL, derived the way deleteFile and generateSignedUrl derive it. */
export function fileKeyFromUrl(fileUrl: string): string {
  const baseUrl = spacesConfig.endpoint.endsWith('/') ? spacesConfig.endpoint : `${spacesConfig.endpoint}/`;
  let fileKey = fileUrl.replace(baseUrl, '');
  const bucketPrefix = `${spacesConfig.bucket}/`;
  if (fileKey.startsWith(bucketPrefix)) fileKey = fileKey.replace(bucketPrefix, '');
  return fileKey;
}

/** The stored URL of an object key (the shape uploadFile returns). */
export function fileUrlForKey(fileKey: string): string {
  return `${spacesConfig.endpoint}/${spacesConfig.bucket}/${fileKey}`;
}

/** Which bucket this process would act on, for the ACL-change script's confirmation. */
export function configuredBucket(): { bucket: string; endpoint: string; configured: boolean } {
  return { bucket: spacesConfig.bucket, endpoint: spacesConfig.endpoint, configured: !!isSpacesConfigured };
}

/**
 * Switch an existing object's ACL. Used only by scripts/b9-ac-private-acl-batch.ts (written, not
 * run). Refuses when Spaces is not configured, rather than pretending to succeed.
 */
export async function setObjectAcl(fileUrl: string, acl: 'private' | 'public-read'): Promise<void> {
  if (!isSpacesConfigured || !s3Client) throw new Error('DigitalOcean Spaces is not configured');
  await s3Client.send(new PutObjectAclCommand({ Bucket: spacesConfig.bucket, Key: fileKeyFromUrl(fileUrl), ACL: acl }));
}

/**
 * Copy an existing object to a new private key with no filename, replacing its metadata so that
 * `original-name` does not travel with it. Returns the new stored URL. The old object is left in
 * place: deleting it is a separate, explicit step of the script.
 */
export async function copyToPrivateKey(fileUrl: string, ownerId: string, context: UploadContext): Promise<string> {
  if (!isSpacesConfigured || !s3Client) throw new Error('DigitalOcean Spaces is not configured');
  const oldKey = fileKeyFromUrl(fileUrl);
  const newKey = generatePrivateFileKey(ownerId, oldKey, context);
  await s3Client.send(
    new CopyObjectCommand({
      Bucket: spacesConfig.bucket,
      Key: newKey,
      CopySource: `${spacesConfig.bucket}/${oldKey.split('/').map(encodeURIComponent).join('/')}`,
      ACL: 'private',
      MetadataDirective: 'REPLACE',
      Metadata: { 'owner-id': ownerId, visibility: 'private', 'rekeyed-date': new Date().toISOString() },
    })
  );
  return fileUrlForKey(newKey);
}
// ----- end brief 9 AC -----

// Validate file type and size
export function validateFile(file: Express.Multer.File, documentType: DocumentType): { valid: boolean; error?: string } {
  // Handle custom document types (CUSTOM_*) by treating them as 'OTHER'
  const actualDocumentType = (documentType as string).startsWith('CUSTOM_') ? 'OTHER' : documentType;
  const config = DOCUMENT_TYPES[actualDocumentType as DocumentType];
  
  if (!config) {
    return { valid: false, error: `Invalid document type: ${documentType}` };
  }

  const extension = path.extname(file.originalname).toLowerCase() as any;
  if (!config.extensions.includes(extension)) {
    return { 
      valid: false, 
      error: `Invalid file type. Allowed types: ${config.extensions.join(', ')}` 
    };
  }

  if (file.size > config.maxSize) {
    return { 
      valid: false, 
      error: `File too large. Maximum size: ${config.maxSize / (1024 * 1024)}MB` 
    };
  }

  return { valid: true };
}

// Upload file to DigitalOcean Spaces
export async function uploadFile(
  file: Express.Multer.File,
  ownerId: string,
  documentType: DocumentType,
  metadata: {
    name: string;
    description?: string;
    uploadedBy?: string;
    context?: UploadContext;
    companyId?: string;
    // ----- brief 9 AC -----
    /** 'private': stored private, with no filename in its key or metadata. Default 'public'. */
    visibility?: UploadVisibility;
    // ----- end brief 9 AC -----
  }
): Promise<UploadResult> {
  // ----- brief 9 AC -----
  if (metadata.visibility === 'private') return uploadPrivateFile(file, ownerId, documentType, metadata);
  // ----- end brief 9 AC -----

  // Handle custom document types (CUSTOM_*) by treating them as 'OTHER' for validation and storage
  const actualDocumentType = (documentType as string).startsWith('CUSTOM_') ? 'OTHER' : documentType;
  
  const companyIdForMeta = metadata.companyId || ownerId;

  console.log('uploadFile called with:', {
    fileName: file.originalname,
    ownerId,
    documentType,
    actualDocumentType,
    spacesBucket: spacesConfig.bucket,
    spacesEndpoint: spacesConfig.endpoint,
    spacesRegion: spacesConfig.region,
    spacesConfigured: isSpacesConfigured,
  });
  
  // Don't use temporary IDs in file paths
  const actualOwnerId = ownerId === 'temporary-company-id' ? '' : ownerId;
  try {
    // ----- brief 11 S9 (demo) -----
    if (localStorageDir) {
      const validation = validateFile(file, documentType);
      if (!validation.valid) return { success: false, error: validation.error };
      const key = generateFileKey(actualOwnerId, actualDocumentType as DocumentType, file.originalname, metadata.context || 'company');
      const document: DocumentMetadata = {
        id: nanoid(),
        name: metadata.name,
        description: metadata.description,
        documentType: actualDocumentType as DocumentType,
        fileUrl: writeLocalObject(key, file.buffer),
        fileType: file.mimetype,
        fileSize: file.size,
        uploadDate: new Date(),
        required: DOCUMENT_TYPES[actualDocumentType as DocumentType].required,
        uploadedBy: metadata.uploadedBy,
        companyId: companyIdForMeta,
      };
      return { success: true, document };
    }
    // ----- end brief 11 S9 -----
    // Check if DigitalOcean Spaces is configured
    if (!isSpacesConfigured || !s3Client) {
      console.warn('DigitalOcean Spaces not configured, using fallback file storage');

      // Fallback: Store file info without actual upload
      const document: DocumentMetadata = {
        id: nanoid(),
        name: metadata.name,
        description: metadata.description,
        documentType: actualDocumentType as DocumentType,
        fileUrl: `fallback://${nanoid()}-${file.originalname}`,
        fileType: file.mimetype,
        fileSize: file.size,
        uploadDate: new Date(),
        required: DOCUMENT_TYPES[actualDocumentType as DocumentType].required,
        uploadedBy: metadata.uploadedBy,
        companyId: companyIdForMeta,
      };

      return {
        success: true,
        document,
      };
    }

    // Validate file
    const validation = validateFile(file, documentType);
    if (!validation.valid) {
      return { success: false, error: validation.error };
    }

    // Generate unique file key with context (use actualDocumentType for file path)
    const context = metadata.context || 'company';
    const fileKey = generateFileKey(actualOwnerId, actualDocumentType as DocumentType, file.originalname, context);
    
    // Prepare upload parameters
    const uploadParams = {
      Bucket: spacesConfig.bucket,
      Key: fileKey,
      Body: file.buffer,
      ContentType: file.mimetype,
      ACL: 'public-read' as const, // Make files public by default
      Metadata: {
        'company-id': companyIdForMeta,
        'owner-id': ownerId,
        'document-type': documentType, // Keep original documentType in metadata for reference
        'original-name': file.originalname,
        'uploaded-by': metadata.uploadedBy || 'system',
        'upload-date': new Date().toISOString(),
      },
    };

    // Upload to DigitalOcean Spaces
    const command = new PutObjectCommand(uploadParams);
    console.log('Uploading with parameters:', {
      Bucket: uploadParams.Bucket,
      Key: uploadParams.Key,
      ContentType: uploadParams.ContentType,
      ACL: uploadParams.ACL,
    });
    
    try {
      const response = await s3Client.send(command);
      console.log('Upload successful, response:', response);
    } catch (uploadError: any) {
      console.error('Upload error:', uploadError);
      // Handle bucket not found or other upload errors
      if (uploadError.name === 'NoSuchBucket' || uploadError.Code === 'NoSuchBucket') {
        console.warn('DigitalOcean Spaces bucket not found, using fallback file storage');
        
        // Fallback: Store file info without actual upload
        const document: DocumentMetadata = {
          id: nanoid(),
          name: metadata.name,
          description: metadata.description,
          documentType: actualDocumentType as DocumentType,
          fileUrl: `fallback://${nanoid()}-${file.originalname}`,
          fileType: file.mimetype,
          fileSize: file.size,
          uploadDate: new Date(),
          required: DOCUMENT_TYPES[actualDocumentType as DocumentType].required,
          uploadedBy: metadata.uploadedBy,
          companyId: companyIdForMeta,
        };

        return {
          success: true,
          document,
        };
      }
      throw uploadError; // Re-throw other errors
    }

    // Generate proper public URL - always include bucket name in path
    // Format: https://bucket-name.region.digitaloceanspaces.com/bucket-name/path/to/file
    const fileUrl = `${spacesConfig.endpoint}/${spacesConfig.bucket}/${fileKey}`;

    // Create document metadata
    const document: DocumentMetadata = {
      id: nanoid(),
      name: metadata.name,
      description: metadata.description,
      documentType: actualDocumentType as DocumentType,
      fileUrl,
      fileType: file.mimetype,
      fileSize: file.size,
      uploadDate: new Date(),
      required: DOCUMENT_TYPES[actualDocumentType as DocumentType].required,
      uploadedBy: metadata.uploadedBy,
      companyId: companyIdForMeta,
    };

    return { success: true, document };
  } catch (error) {
    console.error('Error uploading file to DigitalOcean Spaces:', error);
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Upload failed' 
    };
  }
}

// ----- brief 9 AC -----
/**
 * The private branch of uploadFile, kept apart so the public path above is unchanged. It differs in:
 * ACL 'private'; the key from generatePrivateFileKey; no `original-name` (or `document-type`)
 * metadata; the original filename is never logged; and the not-configured fallback URL carries no
 * filename either.
 */
async function uploadPrivateFile(
  file: Express.Multer.File,
  ownerId: string,
  documentType: DocumentType,
  metadata: { name: string; description?: string; uploadedBy?: string; context?: UploadContext; companyId?: string }
): Promise<UploadResult> {
  const actualDocumentType = (documentType as string).startsWith('CUSTOM_') ? 'OTHER' : documentType;
  const companyIdForMeta = metadata.companyId || ownerId;
  const actualOwnerId = ownerId === 'temporary-company-id' ? '' : ownerId;
  const context = metadata.context || 'company';
  const build = (fileUrl: string): UploadResult => ({
    success: true,
    document: {
      id: nanoid(),
      name: metadata.name,
      description: metadata.description,
      documentType: actualDocumentType as DocumentType,
      fileUrl,
      fileType: file.mimetype,
      fileSize: file.size,
      uploadDate: new Date(),
      required: DOCUMENT_TYPES[actualDocumentType as DocumentType].required,
      uploadedBy: metadata.uploadedBy,
      companyId: companyIdForMeta,
      visibility: 'private',
    },
  });
  try {
    const fileKey = generatePrivateFileKey(actualOwnerId, file.originalname, context);
    // ----- brief 11 S9 (demo) -----
    if (localStorageDir) {
      const validation = validateFile(file, documentType);
      if (!validation.valid) return { success: false, error: validation.error };
      return build(writeLocalObject(fileKey, file.buffer));
    }
    // ----- end brief 11 S9 -----
    if (!isSpacesConfigured || !s3Client) {
      console.warn('DigitalOcean Spaces not configured, using fallback file storage (private)');
      return build(`fallback://${fileKey}`);
    }
    const validation = validateFile(file, documentType);
    if (!validation.valid) return { success: false, error: validation.error };

    const uploadParams = {
      Bucket: spacesConfig.bucket,
      Key: fileKey,
      Body: file.buffer,
      ContentType: file.mimetype,
      ACL: 'private' as const,
      Metadata: {
        'company-id': companyIdForMeta,
        'owner-id': ownerId,
        visibility: 'private',
        'uploaded-by': metadata.uploadedBy || 'system',
        'upload-date': new Date().toISOString(),
      },
    };
    console.log('Uploading private object:', { Bucket: uploadParams.Bucket, Key: uploadParams.Key, ContentType: uploadParams.ContentType, ACL: uploadParams.ACL });
    try {
      await s3Client.send(new PutObjectCommand(uploadParams));
    } catch (uploadError: any) {
      if (uploadError?.name === 'NoSuchBucket' || uploadError?.Code === 'NoSuchBucket') {
        console.warn('DigitalOcean Spaces bucket not found, using fallback file storage (private)');
        return build(`fallback://${fileKey}`);
      }
      throw uploadError;
    }
    return build(fileUrlForKey(fileKey));
  } catch (error) {
    console.error('Error uploading private file to DigitalOcean Spaces:', error instanceof Error ? error.message : error);
    return { success: false, error: error instanceof Error ? error.message : 'Upload failed' };
  }
}
// ----- end brief 9 AC -----

// Delete file from DigitalOcean Spaces
export async function deleteFile(fileUrl: string): Promise<{ success: boolean; error?: string }> {
  try {
    // ----- brief 11 S9 (demo) -----
    if (localStorageDir && fileUrl.startsWith(LOCAL_URL_PREFIX)) {
      fs.rmSync(localPathForKey(fileUrl.slice(LOCAL_URL_PREFIX.length)), { force: true });
      return { success: true };
    }
    // ----- end brief 11 S9 -----
    // Check if DigitalOcean Spaces is configured
    if (!isSpacesConfigured || !s3Client) {
      console.warn('DigitalOcean Spaces not configured, skipping file deletion');
      return { success: true };
    }

    // Extract file key from URL properly
    // First remove the endpoint part from the URL
    const baseUrl = spacesConfig.endpoint.endsWith('/')
      ? spacesConfig.endpoint
      : `${spacesConfig.endpoint}/`;
    
    let fileKey = fileUrl.replace(baseUrl, '');
    
    // If the URL contains the bucket name, remove it
    const bucketPrefix = `${spacesConfig.bucket}/`;
    if (fileKey.startsWith(bucketPrefix)) {
      fileKey = fileKey.replace(bucketPrefix, '');
    }
    
    const deleteParams = {
      Bucket: spacesConfig.bucket,
      Key: fileKey,
    };

    const command = new DeleteObjectCommand(deleteParams);
    await s3Client.send(command);

    return { success: true };
  } catch (error) {
    console.error('Error deleting file from DigitalOcean Spaces:', error);
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Delete failed' 
    };
  }
}

// Generate signed URL for private file access
export async function generateSignedUrl(fileUrl: string, expiresIn: number = 3600): Promise<string> {
  try {
    // ----- brief 11 S9 (demo) -----
    // A local object is read straight from disk: a file:// URL on this machine, nothing signed.
    if (localStorageDir && fileUrl.startsWith(LOCAL_URL_PREFIX)) {
      return pathToFileURL(localPathForKey(fileUrl.slice(LOCAL_URL_PREFIX.length))).href;
    }
    // ----- end brief 11 S9 -----
    // Check if DigitalOcean Spaces is configured
    if (!isSpacesConfigured || !s3Client) {
      console.warn('DigitalOcean Spaces not configured, returning fallback URL');
      return fileUrl; // Return original URL as fallback
    }

    // Extract file key from URL properly
    // First remove the endpoint part from the URL
    const baseUrl = spacesConfig.endpoint.endsWith('/')
      ? spacesConfig.endpoint
      : `${spacesConfig.endpoint}/`;
    
    let fileKey = fileUrl.replace(baseUrl, '');
    
    // If the URL contains the bucket name, remove it
    const bucketPrefix = `${spacesConfig.bucket}/`;
    if (fileKey.startsWith(bucketPrefix)) {
      fileKey = fileKey.replace(bucketPrefix, '');
    }
    
    const command = new GetObjectCommand({
      Bucket: spacesConfig.bucket,
      Key: fileKey,
    });

    const signedUrl = await getSignedUrl(s3Client, command, { expiresIn });
    return signedUrl;
  } catch (error) {
    console.error('Error generating signed URL:', error);
    throw new Error('Failed to generate signed URL');
  }
}

// Get file info from DigitalOcean Spaces
export async function getFileInfo(fileUrl: string): Promise<{ success: boolean; info?: any; error?: string }> {
  try {
    // Check if DigitalOcean Spaces is configured
    if (!isSpacesConfigured || !s3Client) {
      console.warn('DigitalOcean Spaces not configured, returning fallback info');
      return {
        success: true,
        info: {
          contentType: 'application/octet-stream',
          contentLength: 0,
          lastModified: new Date(),
          metadata: {},
        },
      };
    }

    // Extract file key from URL properly
    // First remove the endpoint part from the URL
    const baseUrl = spacesConfig.endpoint.endsWith('/')
      ? spacesConfig.endpoint
      : `${spacesConfig.endpoint}/`;
    
    let fileKey = fileUrl.replace(baseUrl, '');
    
    // If the URL contains the bucket name, remove it
    const bucketPrefix = `${spacesConfig.bucket}/`;
    if (fileKey.startsWith(bucketPrefix)) {
      fileKey = fileKey.replace(bucketPrefix, '');
    }
    
    const command = new GetObjectCommand({
      Bucket: spacesConfig.bucket,
      Key: fileKey,
    });

    const response = await s3Client.send(command);
    
    return {
      success: true,
      info: {
        contentType: response.ContentType,
        contentLength: response.ContentLength,
        lastModified: response.LastModified,
        metadata: response.Metadata,
      },
    };
  } catch (error) {
    console.error('Error getting file info:', error);
    return { 
      success: false, 
      error: error instanceof Error ? error.message : 'Failed to get file info' 
    };
  }
}

// Helper function to get document type configuration
export function getDocumentTypeConfig(documentType: DocumentType) {
  return DOCUMENT_TYPES[documentType];
}

// Helper function to get all document types
export function getAllDocumentTypes() {
  return Object.entries(DOCUMENT_TYPES).map(([key, config]) => ({
    type: key as DocumentType,
    name: config.name,
    extensions: config.extensions,
    maxSize: config.maxSize,
    required: config.required,
  }));
}

// Helper function to validate multiple files
export function validateFiles(files: Express.Multer.File[], documentTypes: DocumentType[]): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  
  if (files.length !== documentTypes.length) {
    errors.push('Number of files must match number of document types');
    return { valid: false, errors };
  }

  files.forEach((file, index) => {
    const validation = validateFile(file, documentTypes[index]);
    if (!validation.valid) {
      errors.push(`File ${index + 1}: ${validation.error}`);
    }
  });

  return { valid: errors.length === 0, errors };
}
