import logger from './logger';

/**
 * Supported file types and their MIME types
 */
export const SUPPORTED_FILE_TYPES = {
  'image/jpeg': ['jpg', 'jpeg'],
  'image/png': ['png'],
  'image/jpg': ['jpg'],
  'application/pdf': ['pdf'],
  'application/msword': ['doc'],
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['docx'],
} as const;

const IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png']);

function isAllowedImageMime(mimeType: string): boolean {
  return IMAGE_MIME_TYPES.has(mimeType);
}

function imageMimeTypesCompatible(declared: string, detected: string): boolean {
  return isAllowedImageMime(declared) && isAllowedImageMime(detected);
}

/**
 * Magic bytes (file signatures) for common file types
 * Format: [signature bytes, MIME type, offset]
 */
const MAGIC_BYTES: Array<{ signature: number[]; mimeType: string; offset?: number }> = [
  // JPEG: FF D8 FF
  { signature: [0xff, 0xd8, 0xff], mimeType: 'image/jpeg' },
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  { signature: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], mimeType: 'image/png' },
  // PDF: %PDF
  { signature: [0x25, 0x50, 0x44, 0x46], mimeType: 'application/pdf' },
  // DOC (MS Office 97-2003): D0 CF 11 E0 A1 B1 1A E1
  { signature: [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], mimeType: 'application/msword' },
  // DOCX (ZIP-based, starts with PK): 50 4B 03 04
  { signature: [0x50, 0x4b, 0x03, 0x04], mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
];

/**
 * Detect file type from magic bytes
 */
function detectFileTypeFromMagicBytes(buffer: Buffer): string | null {
  if (!buffer || buffer.length < 4) {
    return null;
  }

  // Check each magic byte signature
  for (const { signature, mimeType } of MAGIC_BYTES) {
    if (buffer.length < signature.length) {
      continue;
    }

    let matches = true;
    for (let i = 0; i < signature.length; i++) {
      if (buffer[i] !== signature[i]) {
        matches = false;
        break;
      }
    }

    if (matches) {
      // Special check for DOCX: must be a ZIP file (PK) and contain specific XML files
      if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
        // Check if it's actually a DOCX by looking for word/document.xml in the ZIP
        // This is a simplified check - full ZIP parsing would be more accurate
        const bufferString = buffer.toString('binary', 0, Math.min(1024, buffer.length));
        if (bufferString.includes('word/document.xml') || bufferString.includes('word/')) {
          return mimeType;
        }
        // If it's a ZIP but not DOCX, it might be another Office format, but we'll accept it
        return mimeType;
      }
      return mimeType;
    }
  }

  return null;
}

/**
 * Validate file content using magic bytes
 * This is more secure than relying on MIME type alone
 */
export async function validateFileContent(
  buffer: Buffer,
  declaredMimeType: string
): Promise<{ valid: boolean; detectedType?: string; error?: string }> {
  try {
    // Read magic bytes from file
    const detectedMimeType = detectFileTypeFromMagicBytes(buffer);

    if (!detectedMimeType) {
      // Some file types (like DOCX) might not be detected if the buffer is too small
      // In that case, we'll allow it if it's in our supported list
      if (SUPPORTED_FILE_TYPES[declaredMimeType as keyof typeof SUPPORTED_FILE_TYPES]) {
        logger.warn(`File type could not be detected by magic bytes, but MIME type ${declaredMimeType} is supported`);
        return { valid: true };
      }
      return {
        valid: false,
        error: 'File type could not be determined from file content',
      };
    }

    // Check if detected type matches declared type
    if (detectedMimeType !== declaredMimeType) {
      // image/jpg and image/jpeg are equivalent
      if (
        (detectedMimeType === 'image/jpeg' || detectedMimeType === 'image/jpg') &&
        (declaredMimeType === 'image/jpeg' || declaredMimeType === 'image/jpg')
      ) {
        return { valid: true, detectedType: detectedMimeType };
      }

      // Browsers often mislabel images (e.g. .jpeg filename with PNG bytes from converters)
      if (imageMimeTypesCompatible(declaredMimeType, detectedMimeType)) {
        logger.warn(
          `Image MIME corrected: declared ${declaredMimeType}, detected ${detectedMimeType}`,
        );
        return { valid: true, detectedType: detectedMimeType };
      }

      return {
        valid: false,
        detectedType: detectedMimeType,
        error: `File content type (${detectedMimeType}) does not match declared type (${declaredMimeType})`,
      };
    }

    return { valid: true, detectedType: detectedMimeType };
  } catch (error) {
    logger.error('Error validating file content:', error);
    return {
      valid: false,
      error: 'Failed to validate file content',
    };
  }
}

/**
 * Check if MIME type is supported
 */
export function isSupportedMimeType(mimeType: string): boolean {
  return mimeType in SUPPORTED_FILE_TYPES;
}

/**
 * Get file extension from MIME type
 */
export function getExtensionFromMimeType(mimeType: string): string | null {
  const extensions = SUPPORTED_FILE_TYPES[mimeType as keyof typeof SUPPORTED_FILE_TYPES];
  return extensions ? extensions[0] : null;
}

