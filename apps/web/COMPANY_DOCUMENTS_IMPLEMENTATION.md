# Company Documents Implementation

## Overview

This implementation adds comprehensive document management capabilities to the company system, including file uploads, document type management, and DigitalOcean Spaces integration.

## Features Implemented

### 1. Server-Side Features

#### Document Types
- **LOGO**: Company logo (JPG, PNG, SVG, WebP) - 5MB max
- **LICENSE**: Business license (PDF, images, Word) - 10MB max - Required
- **TAX_CERTIFICATE**: Tax certificate (PDF, images, Word) - 10MB max - Required
- **REGISTRATION**: Company registration (PDF, images, Word) - 10MB max - Required
- **INSURANCE**: Insurance certificate (PDF, images, Word) - 10MB max - Optional
- **OTHER**: Other documents (PDF, images, Word, Excel, text) - 20MB max - Optional

#### API Endpoints
- `POST /api/global/company/setup` - Create company with documents
- `GET /api/global/company/documents/types` - Get document types
- `POST /api/global/company/documents/:companyId/upload` - Upload document
- `GET /api/global/company/documents/:companyId` - Get company documents
- `PUT /api/global/company/documents/:companyId/:documentId` - Update document
- `DELETE /api/global/company/documents/:companyId/:documentId` - Delete document
- `GET /api/global/company/documents/:companyId/:documentId/signed-url` - Generate signed URL

#### DigitalOcean Spaces Integration
- Secure file storage with private access
- Signed URLs for temporary access
- Organized file structure: `companies/{companyId}/documents/{type}/{filename}`
- File validation (type, size)
- Automatic cleanup on deletion

### 2. Frontend Features

#### Company Creation Form
- **3-Step Process**: Company Details → Documents → Admin Account
- **File Upload**: Drag & drop interface with preview
- **Document Type Selection**: Smart selector with validation
- **Real-time Validation**: File type, size, and required document checks
- **Progress Tracking**: Visual progress indicator

#### Company List Enhancements
- **Document Status Column**: Shows document count and status
- **Visual Indicators**: 
  - 🖼️ Logo indicator
  - ✅ All required documents
  - ⚠️ Missing required documents
- **Document Management Button**: Direct access to document management

#### Document Management Page
- **Document Overview**: Status dashboard with counts
- **Upload Interface**: Drag & drop with type selection
- **Document List**: Grid view with thumbnails and metadata
- **Edit/Delete**: In-place document management
- **Required Document Tracking**: Visual indicators for missing documents

### 3. UI Components

#### FileUpload Component
- Drag & drop interface
- File preview (images)
- Progress tracking
- File validation
- Multiple file support
- Customizable file types and sizes

#### DocumentTypeSelector Component
- Document type selection
- Metadata input (name, description)
- Required document indicators
- File type and size information
- Validation feedback

### 4. Security Features

- **Private File Storage**: All files stored privately in DigitalOcean Spaces
- **Signed URLs**: Temporary access with configurable expiry
- **Role-based Access**: Different access levels for different user roles
- **File Validation**: Type and size validation before upload
- **Audit Logging**: Complete audit trail for all operations

### 5. File Storage Structure

```
companies/
  └── {companyId}/
      └── documents/
          ├── logo/
          │   └── {timestamp}_{uuid}_{filename}
          ├── license/
          │   └── {timestamp}_{uuid}_{filename}
          ├── tax_certificate/
          │   └── {timestamp}_{uuid}_{filename}
          └── ...
```

## Usage Examples

### 1. Create Company with Documents

```typescript
// Frontend form submission
const formData = new FormData();
formData.append('type', 'AIRLINE');
formData.append('name', 'Example Airlines');
formData.append('email', 'contact@example.com');
formData.append('phone', '+1234567890');
formData.append('superAdminName', 'John Doe');
formData.append('superAdminEmail', 'admin@example.com');
formData.append('password', 'securepassword123');

// Add document metadata
formData.append('documentTypes[0][documentType]', 'LICENSE');
formData.append('documentTypes[0][name]', 'Business License');
formData.append('documentTypes[0][description]', 'Official business license');

// Add file
formData.append('documents', file);

// Submit
fetch('/api/v1/global/company/setup', {
  method: 'POST',
  body: formData,
  headers: {
    'Authorization': `Bearer ${token}`,
  },
});
```

### 2. Upload Additional Document

```typescript
const formData = new FormData();
formData.append('file', file);
formData.append('documentType', 'TAX_CERTIFICATE');
formData.append('name', 'Tax Certificate');
formData.append('description', 'Annual tax certificate');

fetch(`/api/v1/global/company/documents/${companyId}/upload`, {
  method: 'POST',
  body: formData,
  headers: {
    'Authorization': `Bearer ${token}`,
  },
});
```

### 3. Get Documents with Signed URLs

```typescript
const response = await fetch(
  `/api/v1/global/company/documents/${companyId}?includeSignedUrls=true`,
  {
    headers: {
      'Authorization': `Bearer ${token}`,
    },
  }
);
```

## Environment Variables

```env
# DigitalOcean Spaces Configuration
DO_SPACES_ENDPOINT="https://fra1.digitaloceanspaces.com"
DO_SPACES_REGION="fra1"
DO_SPACES_ACCESS_KEY_ID="your-access-key-id"
DO_SPACES_SECRET_ACCESS_KEY="your-secret-access-key"
DO_SPACES_BUCKET="skyport-documents"
```

## Dependencies Added

### Frontend
- `react-dropzone` - File upload with drag & drop

### Backend
- `uuid` - Unique file naming
- `@aws-sdk/client-s3` - DigitalOcean Spaces integration
- `@aws-sdk/s3-request-presigner` - Signed URL generation

## File Validation

### Supported File Types
- **Images**: JPG, JPEG, PNG, SVG, WebP
- **Documents**: PDF, DOC, DOCX, TXT
- **Spreadsheets**: XLS, XLSX

### Size Limits
- **Logo**: 5MB
- **Required Documents**: 10MB
- **Other Documents**: 20MB

## Error Handling

- File type validation
- File size limits
- Upload failures
- Network errors
- Storage errors
- Database errors

## Performance Optimizations

- Parallel file uploads
- Image previews
- Lazy loading
- Efficient file storage structure
- Signed URL caching

## Future Enhancements

1. **Document Versioning**: Track document versions
2. **Document Approval Workflow**: Review and approval process
3. **Bulk Operations**: Upload multiple documents at once
4. **Document Templates**: Predefined document templates
5. **OCR Integration**: Extract text from documents
6. **Document Search**: Full-text search within documents
7. **Document Analytics**: Usage and access analytics

## Testing

### Manual Testing Checklist
- [ ] Upload different file types
- [ ] Test file size limits
- [ ] Verify document type validation
- [ ] Test required document enforcement
- [ ] Check signed URL generation
- [ ] Test document deletion
- [ ] Verify audit logging
- [ ] Test error handling

### Automated Testing
- Unit tests for validation functions
- Integration tests for API endpoints
- E2E tests for document upload flow
- Performance tests for large files

## Deployment Notes

1. **DigitalOcean Spaces Setup**: Create bucket and configure CORS
2. **Environment Variables**: Set all required environment variables
3. **Database Migration**: Run Prisma migrations
4. **File Permissions**: Ensure proper file permissions
5. **CDN Configuration**: Configure CDN for better performance

## Support

For issues or questions:
1. Check the audit logs for detailed error information
2. Verify environment variables are correctly set
3. Ensure DigitalOcean Spaces credentials are valid
4. Check file permissions and network connectivity
5. Review the browser console for client-side errors
